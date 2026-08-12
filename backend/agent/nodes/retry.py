"""retry_vllm_targeted node (ARCHITECTURE.md §2.8, §4.3.10).

Fires when the first classification is medium-confidence (2-3). It activates a
focused re-description pass: setting ``used_retry = True`` both (a) makes the
confidence gate apply the stricter post-retry rule and (b) signals
``fan_out_patches`` / ``describe_single_patch`` to re-describe every patch with
the disambiguation directive built here. The graph then loops
describe_patches → synthesize → classify (retrieval is not re-run; the location
hasn't changed). Bounded to one retry by the ``used_retry`` flag.
"""

from __future__ import annotations

import logging

from agent.state import AgentState

logger = logging.getLogger(__name__)


def build_disambiguation_directive(
    predicted_class: str | None,
    alternatives: list[str],
    ambiguity_reason: str | None,
) -> str:
    """The focused re-examination instruction injected into each patch's prompt (§2.8)."""
    alts = ", ".join(alternatives) if alternatives else "other plausible classes"
    directive = (
        f"The previous description was classified as {predicted_class} but could "
        f"plausibly be {alts}. Re-examine the image and describe the specific "
        f"features that would distinguish {predicted_class} from {alts}."
    )
    if ambiguity_reason:
        directive += f" Focus on: {ambiguity_reason}."
    return directive


async def retry_vllm_targeted(state: AgentState) -> dict:
    logger.info(
        "retry_vllm_targeted: re-describing — predicted=%r, alternatives=%r, reason=%r",
        state.get("predicted_class"),
        state.get("alternative_classes"),
        state.get("ambiguity_reason"),
    )
    # Snapshot the pre-retry attempt (including the description it was based
    # on): after the retry pass, classify commits whichever attempt has the
    # higher confidence (§2.8), so a retry can never degrade the result.
    first_attempt = {
        "predicted_class": state.get("predicted_class"),
        "predicted_meta_class": state.get("predicted_meta_class"),
        "confidence": state.get("confidence"),
        "reasoning": state.get("reasoning"),
        "alternative_classes": state.get("alternative_classes"),
        "ambiguity_reason": state.get("ambiguity_reason"),
        "synthesized_description": state.get("synthesized_description"),
    }
    return {"used_retry": True, "first_attempt": first_attempt}
