"""clip_fallback node (ARCHITECTURE.md §2.8, §4.3.11).

Absolute last-resort path when the LLM classification bottoms out (confidence
<=1, or <=2 after a retry). Uses local CLIP image-to-text similarity against the
class labels and pins confidence to 2 as a "fallback was used" marker. The
result (confidence 2) is below the storage floor, so it is never written to the
RAG pool.
"""

from __future__ import annotations

import asyncio
import logging

from agent.state import AgentState
from services.clip import classify_with_clip

logger = logging.getLogger(__name__)

_FALLBACK_REASON = (
    "CLIP fallback was used because the primary classification pipeline did not "
    "produce a confident result."
)


async def clip_fallback(state: AgentState) -> dict:
    # Always classify against the user's original classes: CLIP compares each
    # label embedding to the image independently, so it has no prompt-dilution
    # problem with large lists — and returning an LLM-invented meta-class here
    # would leak the clustering abstraction to the user.
    classes = state.get("class_list") or state.get("effective_class_list") or []
    image_bytes = state["image_bytes"]

    try:
        label, score = await asyncio.to_thread(classify_with_clip, image_bytes, classes)
        logger.info("clip_fallback: %r (cosine=%.4f)", label, score)
        return {
            "predicted_class": label,
            "predicted_meta_class": None,  # CLIP predicts directly from the original list
            "confidence": 2,
            "reasoning": _FALLBACK_REASON,
            "alternative_classes": None,
            "ambiguity_reason": None,
            "used_clip_fallback": True,
        }
    except Exception as exc:  # true last resort
        logger.warning("clip_fallback failed: %s", exc)
        return {
            "predicted_class": classes[0] if classes else "unknown",
            "confidence": 0,
            "reasoning": f"CLIP fallback failed: {exc}",
            "used_clip_fallback": True,
            "pipeline_errors": [f"clip_fallback: {exc}"],
        }
