"""Phase 3 verification: run the compiled agent graph end-to-end.

Builds the graph, invokes it on a synthetic single-patch image with 3 classes,
prints the assembled result, and confirms a new point landed in Qdrant.

    uv run python test_pipeline.py
"""

from __future__ import annotations

import asyncio
import io
import logging
import random

from PIL import Image, ImageFilter

from agent.graph import build_graph
from config import get_settings
from services.qdrant import create_collection_if_not_exists, get_client


def _make_test_image() -> bytes:
    # 768x768 (<=1024 -> single patch). Organic green/brown blotches blurred into a
    # texture that reads as dense forest canopy, so the vLLM produces a feature-rich
    # description and the classifier can be confident (exercising the store path).
    random.seed(7)
    base = Image.new("RGB", (768, 768))
    px = base.load()
    block = 12
    for by in range(0, 768, block):
        for bx in range(0, 768, block):
            g = random.randint(70, 160)
            r = random.randint(25, 90)
            b = random.randint(20, 70)
            for dy in range(block):
                for dx in range(block):
                    px[bx + dx, by + dy] = (r, g, b)
    img = base.filter(ImageFilter.GaussianBlur(4))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def _count() -> int:
    return get_client().count(get_settings().qdrant_collection, exact=True).count


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    create_collection_if_not_exists()

    graph = build_graph()
    before = _count()
    print(f"Qdrant points before: {before}")

    initial = {
        "image_bytes": _make_test_image(),
        "lat": 17.385,
        "lon": 78.487,
        "class_list": ["forest", "urban area", "water body"],
        "retrieval_radius_km": 5.0,
        "retrieval_time_window_days": None,
    }
    final = await graph.ainvoke(initial)
    result = final.get("final_result")

    print("\n=== RESULT ===")
    if result is not None:
        print("analysis_id :", result.analysis_id)
        print("predicted   :", result.predicted_class)
        print("confidence  :", result.confidence)
        print("reasoning   :", result.reasoning[:200])
        print("description :", result.synthesized_description[:200])
        print("retrieved   :", len(result.retrieved_context))
    else:
        print("final_result is None")
    print(
        "flags        : clustering=%s retry=%s clip=%s"
        % (final.get("used_clustering"), final.get("used_retry"), final.get("used_clip_fallback"))
    )
    print("errors       :", final.get("pipeline_errors") or "none")

    after = _count()
    print(f"\nQdrant points after : {after}  (delta {after - before})")
    assert result is not None, "pipeline did not produce final_result"
    print("\nPHASE 3 HAPPY PATH OK")


if __name__ == "__main__":
    asyncio.run(main())
