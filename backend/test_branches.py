"""Phase 4 verification: clustering, targeted retry, and CLIP fallback branches.

Clustering is exercised against the live LLM; the retry and fallback branches use
mocked service calls so the confidence gate is driven deterministically and
cheaply.

    uv run python test_branches.py
"""

from __future__ import annotations

import asyncio
import io
import logging
import random

from PIL import Image, ImageFilter

import agent.nodes.classify as classify_mod
import agent.nodes.describe as describe_mod
import agent.nodes.retrieve as retrieve_mod
import agent.nodes.store as store_mod
from agent.graph import build_graph
from agent.nodes.cluster import cluster, decide_cluster

TWELVE = [
    "wheat field", "rice paddy", "orchard", "pasture", "dense forest", "sparse woodland",
    "river", "lake", "reservoir", "highway", "residential block", "industrial zone",
]


def _img() -> bytes:
    random.seed(7)
    base = Image.new("RGB", (768, 768))
    px = base.load()
    for by in range(0, 768, 12):
        for bx in range(0, 768, 12):
            g, r, b = random.randint(70, 160), random.randint(25, 90), random.randint(20, 70)
            for dy in range(12):
                for dx in range(12):
                    px[bx + dx, by + dy] = (r, g, b)
    buf = io.BytesIO()
    base.filter(ImageFilter.GaussianBlur(4)).save(buf, "JPEG", quality=90)
    return buf.getvalue()


def _mock_services() -> None:
    describe_mod.describe_image = lambda image_bytes, prompt: "A green area, possibly forest or grassland."
    retrieve_mod.embed_text = lambda text: [0.01] * 1536
    store_mod.embed_text = lambda text: [0.01] * 1536


async def test_clustering() -> None:
    state = {"class_list": TWELVE, "class_list_hash": "hash-twelve"}
    state.update(await decide_cluster(state))
    assert state["clustering_strategy"] == "hierarchical_d1", state["clustering_strategy"]

    result = await cluster(state)
    assert result["used_clustering"] is True
    metas = result["effective_class_list"]
    assert 0 < len(metas) < len(TWELVE), metas
    print(f"[1] clustering    : {len(TWELVE)} classes -> {len(metas)} meta-classes {metas}  PASS")


async def test_retry() -> None:
    _mock_services()
    counts = {"classify": 0, "describe": 0}

    def counting_describe(image_bytes, prompt):
        counts["describe"] += 1
        return "A green area; ambiguous between forest and grassland."

    def fake_classify(prompt):
        counts["classify"] += 1
        if counts["classify"] == 1:  # medium confidence -> triggers retry
            return {
                "predicted_class": "forest", "confidence": 2, "reasoning": "ambiguous",
                "alternative_classes": ["grassland"], "ambiguity_reason": "sparse trees vs grass",
            }
        return {"predicted_class": "forest", "confidence": 4, "reasoning": "clearer on re-examination"}

    describe_mod.describe_image = counting_describe
    classify_mod.classify_structured = fake_classify

    out = await build_graph().ainvoke(
        {"image_bytes": _img(), "lat": 1.0, "lon": 1.0, "class_list": ["forest", "grassland", "water"], "retrieval_radius_km": 5.0}
    )
    assert out.get("used_retry") is True, out.get("used_retry")
    assert counts["classify"] == 2, counts["classify"]  # classified before + after retry
    assert counts["describe"] == 2, counts["describe"]  # re-described on retry (single patch)
    assert out["final_result"].confidence == 4, out["final_result"].confidence
    print(
        f"[2] retry         : classify x{counts['classify']}, describe x{counts['describe']}, "
        f"used_retry={out['used_retry']}, conf={out['final_result'].confidence}  PASS"
    )


async def test_clip_fallback() -> None:
    _mock_services()
    classify_mod.classify_structured = lambda prompt: {"predicted_class": "forest", "confidence": 1, "reasoning": "too unclear"}

    classes = ["forest", "urban area", "water body"]
    out = await build_graph().ainvoke(
        {"image_bytes": _img(), "lat": 2.0, "lon": 2.0, "class_list": classes, "retrieval_radius_km": 5.0}
    )
    assert out.get("used_clip_fallback") is True, out.get("used_clip_fallback")
    result = out["final_result"]
    assert result.confidence == 2, result.confidence  # CLIP marker confidence
    assert result.predicted_class in classes, result.predicted_class
    print(
        f"[3] clip_fallback : used_clip_fallback={out['used_clip_fallback']}, "
        f"predicted={result.predicted_class!r}, conf={result.confidence}  PASS"
    )


async def main() -> None:
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    await test_clustering()
    await test_retry()
    await test_clip_fallback()
    print("\nPHASE 4 BRANCHES OK")


if __name__ == "__main__":
    asyncio.run(main())
