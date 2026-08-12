"""format node (ARCHITECTURE.md §2.10).

Assembles the user-facing ``AnalyzeResponse`` from accumulated state. Retrieved
priors are compacted to snippet cards; ``alternative_classes`` is surfaced only
when confidence < 4. Pure logic, no external calls.
"""

from __future__ import annotations

from agent.state import AgentState
from models.types import AnalyzeResponse


async def format_result(state: AgentState) -> dict:
    confidence = state.get("confidence") or 0
    contexts = [ra.to_context() for ra in (state.get("retrieved_context") or [])]

    response = AnalyzeResponse(
        analysis_id=state["analysis_id"],
        predicted_class=state.get("predicted_class") or "unknown",
        predicted_meta_class=state.get("predicted_meta_class"),
        confidence=confidence,
        reasoning=state.get("reasoning") or "",
        synthesized_description=state.get("synthesized_description") or "",
        retrieved_context=contexts,
        used_clustering=state.get("used_clustering", False),
        used_retry=state.get("used_retry", False),
        used_clip_fallback=state.get("used_clip_fallback", False),
        alternative_classes=state.get("alternative_classes") if confidence < 4 else None,
    )
    return {"final_result": response}
