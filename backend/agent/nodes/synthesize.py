"""synthesize node (ARCHITECTURE.md §2.5).

Single-patch images pass through (the lone description becomes the synthesized
description, no LLM call). Tiled images are merged by the LLM using a prompt that
labels each patch description with its grid position, preserving spatial pattern.
On LLM failure, falls back to a position-labeled concatenation.
"""

from __future__ import annotations

import asyncio
import logging

from agent.nodes.describe import latest_by_index, ordered_clean_descriptions
from agent.state import AgentState
from services.llm import synthesize as synthesize_llm

logger = logging.getLogger(__name__)


def _positional_lines(raw: list[str], patches: list) -> list[str]:
    position = {p.index: (p.row, p.col) for p in patches}
    lines: list[str] = []
    for index, text in latest_by_index(raw):
        row, col = position.get(index, (0, 0))
        lines.append(f"Patch (row {row}, col {col}): {text}")
    return lines


def _build_synthesis_prompt(lines: list[str]) -> str:
    return (
        "The following are descriptions of overlapping patches of a single "
        "satellite image, each labeled with its grid position. Produce one "
        "coherent description of the entire scene. Preserve specific visual "
        "details from each patch and note spatial patterns (e.g. concentration "
        "of buildings, directional roads, zones of vegetation). Do not "
        "over-abstract or omit concrete features.\n\n" + "\n".join(lines)
    )


async def synthesize(state: AgentState) -> dict:
    raw = state.get("patch_descriptions", [])
    patches = state.get("processed_patches") or []

    if not state.get("was_tiled", False):
        clean = ordered_clean_descriptions(raw)
        return {"synthesized_description": clean[0] if clean else ""}

    lines = _positional_lines(raw, patches)
    try:
        result = await asyncio.to_thread(synthesize_llm, _build_synthesis_prompt(lines))
        return {"synthesized_description": result}
    except Exception as exc:  # non-fatal: fall back to labeled concatenation
        logger.warning("synthesize LLM failed, concatenating: %s", exc)
        return {
            "synthesized_description": "\n".join(lines),
            "pipeline_errors": [f"synthesize: {exc}"],
        }
