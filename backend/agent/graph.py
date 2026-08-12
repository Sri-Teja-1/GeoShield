"""LangGraph graph definition and compilation (ARCHITECTURE.md §4.4).

``build_graph()`` wires the full topology and returns a compiled graph. It is
compiled once at app startup and stored on ``app.state.graph`` — never per
request (CLAUDE.md §8).

The full topology is wired (§4.4): the clustering branch, the targeted-retry
loop (classify → retry_vllm_targeted → describe_patches → synthesize → classify,
skipping retrieval), and the CLIP fallback.
"""

from __future__ import annotations

from langgraph.graph import END, START, StateGraph

from agent.edges import (
    fan_out_patches,
    route_after_classify,
    route_after_decide_cluster,
    route_after_preprocess,
    route_after_synthesize,
    route_after_validate,
)
from agent.nodes.classify import classify
from agent.nodes.clip_fallback import clip_fallback
from agent.nodes.cluster import cluster, decide_cluster
from agent.nodes.describe import describe_patches, describe_single_patch
from agent.nodes.format import format_result
from agent.nodes.preprocess import preprocess
from agent.nodes.retrieve import retrieve
from agent.nodes.retry import retry_vllm_targeted
from agent.nodes.store import store
from agent.nodes.synthesize import synthesize
from agent.nodes.validate import validate
from agent.state import AgentState


def build_graph():
    """Wire and compile the GeoShield agent graph."""
    graph = StateGraph(AgentState)

    graph.add_node("validate", validate)
    graph.add_node("preprocess", preprocess)
    graph.add_node("decide_cluster", decide_cluster)
    graph.add_node("cluster", cluster)
    graph.add_node("describe_patches", describe_patches)
    graph.add_node("describe_single_patch", describe_single_patch)
    graph.add_node("synthesize", synthesize)
    graph.add_node("retrieve", retrieve)
    graph.add_node("classify", classify)
    graph.add_node("retry_vllm_targeted", retry_vllm_targeted)
    graph.add_node("clip_fallback", clip_fallback)
    graph.add_node("store", store)
    graph.add_node("format", format_result)

    graph.add_edge(START, "validate")
    graph.add_conditional_edges("validate", route_after_validate, {"preprocess": "preprocess", END: END})
    graph.add_conditional_edges("preprocess", route_after_preprocess, {"decide_cluster": "decide_cluster", END: END})
    graph.add_conditional_edges(
        "decide_cluster", route_after_decide_cluster, {"cluster": "cluster", "describe_patches": "describe_patches"}
    )
    graph.add_edge("cluster", "describe_patches")
    graph.add_conditional_edges("describe_patches", fan_out_patches, ["describe_single_patch"])
    graph.add_edge("describe_single_patch", "synthesize")
    # First pass -> retrieve; retry pass -> straight back to classify.
    graph.add_conditional_edges(
        "synthesize", route_after_synthesize, {"retrieve": "retrieve", "classify": "classify"}
    )
    graph.add_edge("retrieve", "classify")
    # Confidence gate (§2.8): store / targeted retry / CLIP fallback.
    graph.add_conditional_edges(
        "classify",
        route_after_classify,
        {"store": "store", "retry": "retry_vllm_targeted", "clip_fallback": "clip_fallback"},
    )
    graph.add_edge("retry_vllm_targeted", "describe_patches")
    graph.add_edge("clip_fallback", "store")
    graph.add_edge("store", "format")
    graph.add_edge("format", END)

    return graph.compile()
