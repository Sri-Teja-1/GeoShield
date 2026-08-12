"""describe_patches (fan-out) + describe_single_patch (worker) — ARCHITECTURE.md §2.4.

``describe_patches`` is a passthrough node; the actual fan-out is the
``fan_out_patches`` conditional edge (edges.py), which emits one ``Send`` per
patch to ``describe_single_patch``. A module-level semaphore caps in-flight vLLM
calls at 4 (the sync Groq SDK call runs in a worker thread so the fan-out is
genuinely concurrent).

Patch descriptions are appended to the reducer-backed ``patch_descriptions`` list
in completion order, so each description is tagged with its patch index
(``encode_indexed``); synthesize/store/format read them back in patch order via
``ordered_clean_descriptions``.
"""

from __future__ import annotations

import asyncio
import logging

from agent.nodes.retry import build_disambiguation_directive
from agent.state import AgentState
from models.types import PatchData
from services.vllm import describe_image

logger = logging.getLogger(__name__)

_MAX_CONCURRENCY = 4
_SEP = "\x1f"  # ASCII unit separator — never present in model text
# Keyed by event loop: a Semaphore binds to the loop it first awaits on, and a
# single module-level instance breaks scripts that call asyncio.run() twice.
_semaphores: dict[int, asyncio.Semaphore] = {}


def _get_semaphore() -> asyncio.Semaphore:
    loop_id = id(asyncio.get_running_loop())
    if loop_id not in _semaphores:
        _semaphores[loop_id] = asyncio.Semaphore(_MAX_CONCURRENCY)
    return _semaphores[loop_id]


def encode_indexed(index: int, text: str) -> str:
    return f"{index}{_SEP}{text}"


def decode_indexed(tagged: str) -> tuple[int, str]:
    head, sep, text = tagged.partition(_SEP)
    if not sep:
        return 0, tagged  # untagged fallback
    try:
        return int(head), text
    except ValueError:
        return 0, tagged


def latest_by_index(raw: list[str]) -> list[tuple[int, str]]:
    """Decode index tags and return (index, text) sorted by index, keeping the last
    description per index. The retry loop appends a second description per patch via
    the operator.add reducer; the later (retry) one wins."""
    latest: dict[int, str] = {}
    for tagged in raw:
        index, text = decode_indexed(tagged)
        latest[index] = text
    return [(i, latest[i]) for i in sorted(latest)]


def ordered_clean_descriptions(raw: list[str]) -> list[str]:
    """Clean patch descriptions in patch order (retry overwrites originals)."""
    return [text for _, text in latest_by_index(raw)]


def _build_patch_prompt(patch: PatchData, num_patches: int, class_descriptions: dict | None) -> str:
    parts = ["This is a satellite image"]
    if num_patches > 1:
        parts.append(f" patch at grid position row {patch.row}, column {patch.col}")
    parts.append(
        ". Describe the visible land cover, structures, vegetation, water, and "
        "terrain in detail. Be specific and factual; do not classify or speculate "
        "beyond what is visible."
    )
    prompt = "".join(parts)
    if class_descriptions:
        hints = "; ".join(f"{k}: {v}" for k, v in class_descriptions.items())
        prompt += f"\n\nContext on classes of interest — {hints}"
    return prompt


def _build_retry_prompt(patch: PatchData, num_patches: int, retry_ctx: dict) -> str:
    position = ""
    if num_patches > 1:
        position = f" at grid position row {patch.row}, column {patch.col}"
    directive = build_disambiguation_directive(
        retry_ctx.get("predicted_class"),
        retry_ctx.get("alternative_classes") or [],
        retry_ctx.get("ambiguity_reason"),
    )
    return (
        f"This is a satellite image patch{position}. {directive} "
        "Give a detailed, factual visual description focused on those distinguishing features."
    )


async def describe_patches(state: AgentState) -> dict:
    """Passthrough join/fan-out anchor node. The Send fan-out lives in the
    ``fan_out_patches`` conditional edge; re-entered by the Phase 4 retry path."""
    return {}


async def describe_single_patch(state: dict) -> dict:
    """Worker: describe one patch via the vLLM. Receives a Send payload with the
    patch (not the full agent state). Degrades gracefully on persistent failure."""
    patch: PatchData = state["patch"]
    num_patches: int = state.get("num_patches", 1)
    class_descriptions = state.get("class_descriptions")
    retry_ctx = state.get("retry")  # set by fan_out_patches on the retry pass
    if retry_ctx:
        prompt = _build_retry_prompt(patch, num_patches, retry_ctx)
    else:
        prompt = _build_patch_prompt(patch, num_patches, class_descriptions)

    try:
        async with _get_semaphore():
            # The retry pass enables the vLLM's thinking mode: it is rare,
            # focused on a hard discrimination, and worth the extra tokens (§2.8).
            description = await asyncio.to_thread(
                describe_image, patch.image_bytes, prompt, reasoning=bool(retry_ctx)
            )
        return {"patch_descriptions": [encode_indexed(patch.index, description)]}
    except Exception as exc:
        logger.warning("describe_single_patch[%d] failed: %s", patch.index, exc)
        return {
            "patch_descriptions": [encode_indexed(patch.index, "")],
            "pipeline_errors": [f"describe_single_patch[{patch.index}]: {exc}"],
        }
