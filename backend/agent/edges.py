"""Conditional edge functions for the agent graph (ARCHITECTURE.md §4.4, §2.8).

Pure routing decisions — they read state and return the next node key (or a list
of ``Send`` for the fan-out). Nodes never embed routing logic; it lives here.
"""

from __future__ import annotations

from langgraph.graph import END
from langgraph.types import Send

from agent.state import AgentState


def _is_fatal(state: AgentState) -> bool:
    return any("FATAL" in e for e in state.get("pipeline_errors", []))


def route_after_validate(state: AgentState) -> str:
    """Stop the graph on a fatal validation error; otherwise continue."""
    return END if _is_fatal(state) else "preprocess"


def route_after_preprocess(state: AgentState) -> str:
    """Stop on a fatal preprocess error (e.g. below minimum dimension)."""
    return END if _is_fatal(state) else "decide_cluster"


def route_after_decide_cluster(state: AgentState) -> str:
    """Skip clustering for small taxonomies; otherwise run the cluster node first."""
    return "describe_patches" if state.get("clustering_strategy") == "none" else "cluster"


def fan_out_patches(state: AgentState) -> list[Send]:
    """Emit one parallel Send per patch to the describe_single_patch worker.

    On the retry pass (``used_retry``), each Send carries the disambiguation
    context so the worker re-describes with the focused prompt (§2.8)."""
    patches = state.get("processed_patches") or []
    class_descriptions = state.get("class_descriptions")
    num_patches = state.get("num_patches", len(patches))

    retry_ctx = None
    if state.get("used_retry"):
        retry_ctx = {
            "predicted_class": state.get("predicted_class"),
            "alternative_classes": state.get("alternative_classes") or [],
            "ambiguity_reason": state.get("ambiguity_reason"),
        }

    return [
        Send(
            "describe_single_patch",
            {
                "patch": p,
                "class_descriptions": class_descriptions,
                "num_patches": num_patches,
                "retry": retry_ctx,
            },
        )
        for p in patches
    ]


def route_after_synthesize(state: AgentState) -> str:
    """First pass goes to retrieval; the retry pass skips it (location unchanged)
    and re-enters classify with the same retrieved context (§2.8)."""
    return "classify" if state.get("used_retry") else "retrieve"


def route_after_classify(state: AgentState) -> str:
    """Confidence gate (§2.8). Returns a semantic key the graph maps to a node.

    Pre-retry:  >=4 -> store; 2-3 -> retry; <=1 -> clip_fallback.
    Post-retry: >=3 -> store; else -> clip_fallback (prevents infinite retries).

    In Phase 3 the graph maps "retry"/"clip_fallback" to "store" (those branches
    are wired in Phase 4); store's confidence guard keeps low-confidence results
    out of Qdrant in the meantime.
    """
    confidence = state.get("confidence") or 0
    if state.get("used_retry", False):
        return "store" if confidence >= 3 else "clip_fallback"
    if confidence >= 4:
        return "store"
    if confidence <= 1:
        return "clip_fallback"
    return "retry"
