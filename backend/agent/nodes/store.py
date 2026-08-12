"""store node (ARCHITECTURE.md §2.9).

Writes a web-renderable JPEG preview of the image to object storage (so TIFF/
GeoTIFF analyses still display a thumbnail), and a Qdrant point only when
``confidence >= 3`` (the storage guard that keeps the RAG pool clean). Every
failure here is non-fatal — the response is delivered regardless; errors go to
``pipeline_errors``.
"""

from __future__ import annotations

import asyncio
import logging

from qdrant_client.models import (
    FieldCondition,
    Filter,
    FilterSelector,
    MatchValue,
    PointStruct,
)

from agent.nodes.describe import ordered_clean_descriptions
from agent.nodes.preprocess import to_preview_jpeg
from agent.state import AgentState
from config import get_settings
from services.embeddings import embed_text
from services.qdrant import get_client
from services.storage import get_storage

logger = logging.getLogger(__name__)

_STORE_FLOOR = 3


def _build_payload(state: AgentState, image_ref: str) -> dict:
    settings = get_settings()
    timestamp = state["timestamp"]
    return {
        "location": {"lat": state["lat"], "lon": state["lon"]},
        "timestamp": timestamp.isoformat(),
        "image_hash": state.get("image_hash"),
        "image_ref": image_ref,
        "was_tiled": state.get("was_tiled", False),
        "num_patches": state.get("num_patches", 1),
        "vllm_description": state.get("synthesized_description", ""),
        "patch_descriptions": ordered_clean_descriptions(state.get("patch_descriptions", [])),
        # Snapshot of the priors the classifier saw (compact card form), not ID
        # references: the idempotent dedup can delete a referenced point later,
        # and the audit record should be what was actually in the prompt.
        "retrieved_context": [ra.to_context().model_dump(mode="json") for ra in (state.get("retrieved_context") or [])],
        "retrieval_relaxation_applied": state.get("retrieval_relaxation_applied") or [],
        "retrieval_radius_km": state.get("retrieval_radius_km"),
        "retrieval_time_window_days": state.get("retrieval_time_window_days"),
        "predicted_class": state.get("predicted_class"),
        "predicted_meta_class": state.get("predicted_meta_class"),
        "confidence": state.get("confidence", 0),
        "class_list_hash": state.get("class_list_hash"),
        "class_list": state.get("class_list", []),
        "reasoning": state.get("reasoning", ""),
        "alternative_classes": state.get("alternative_classes"),
        "ambiguity_reason": state.get("ambiguity_reason"),
        "used_clustering": state.get("used_clustering", False),
        "clustering_strategy": state.get("clustering_strategy", "none"),
        "used_retry": state.get("used_retry", False),
        "used_clip_fallback": state.get("used_clip_fallback", False),
        "vllm_model": settings.vllm_model,
        "llm_model": settings.llm_model,
        "embedding_model": settings.embedding_model,
        "user_id": None,
    }


async def store(state: AgentState) -> dict:
    errors: list[str] = []

    # 1) Always persist a web-renderable JPEG preview (keyed by the original
    # hash). Preprocess already generated one from its single decode; fall back
    # to re-decoding only if it's missing.
    image_ref = None
    try:
        preview = state.get("preview_jpeg") or await asyncio.to_thread(to_preview_jpeg, state["image_bytes"])
        image_ref = await asyncio.to_thread(get_storage().save_image, preview, state["image_hash"])
    except Exception as exc:
        logger.warning("store: image save failed: %s", exc)
        errors.append(f"store(image): {exc}")

    # 2) Persist the Qdrant point only if confident enough.
    confidence = state.get("confidence") or 0
    if confidence < _STORE_FLOOR:
        logger.info("store: confidence %d < %d — skipping Qdrant write", confidence, _STORE_FLOOR)
        return {"pipeline_errors": errors} if errors else {}

    try:
        client = get_client()
        collection = get_settings().qdrant_collection

        # Idempotency: re-analyzing the same image against the same taxonomy
        # replaces the prior point instead of accumulating near-duplicate
        # vectors (which would then retrieve each other as "prior context").
        dedup = Filter(
            must=[
                FieldCondition(key="image_hash", match=MatchValue(value=state["image_hash"])),
                FieldCondition(key="class_list_hash", match=MatchValue(value=state["class_list_hash"])),
            ]
        )
        await asyncio.to_thread(client.delete, collection, FilterSelector(filter=dedup))

        # Reuse the retrieve-time embedding when the description is unchanged
        # (it changes only when a retry pass re-described the image).
        description = state.get("synthesized_description", "")
        cached = state.get("description_embedding") or {}
        if cached.get("text") == description and cached.get("vector"):
            vector = cached["vector"]
        else:
            vector = await asyncio.to_thread(embed_text, description)
        point = PointStruct(
            id=state["analysis_id"],
            vector=vector,
            payload=_build_payload(state, image_ref or ""),
        )
        await asyncio.to_thread(client.upsert, collection, [point])
        logger.info("store: wrote point %s (confidence %d)", state["analysis_id"], confidence)
    except Exception as exc:
        logger.warning("store: Qdrant write failed: %s", exc)
        errors.append(f"store(qdrant): {exc}")

    return {"pipeline_errors": errors} if errors else {}
