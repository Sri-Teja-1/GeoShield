"""retrieve node (ARCHITECTURE.md §2.6).

Hybrid filter-then-rank RAG: embed the synthesized description, pre-filter Qdrant
by geo radius + class_list_hash + confidence floor (>=3) + optional time window,
then rank survivors by cosine similarity and take the top 3. On zero results,
progressively relax (drop the time filter, then the class-hash filter), recording
each relaxation. All failures are non-fatal — an empty context lets the pipeline
proceed.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timedelta, timezone

from qdrant_client.models import (
    DatetimeRange,
    FieldCondition,
    Filter,
    GeoPoint,
    GeoRadius,
    MatchValue,
    Range,
)

from agent.state import AgentState
from models.types import RetrievedAnalysis
from services.embeddings import embed_text
from services.qdrant import get_client
from config import get_settings

logger = logging.getLogger(__name__)

_TOP_K = 3
_CONFIDENCE_FLOOR = 3
_EARTH_RADIUS_KM = 6371.0088


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * _EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def _base_conditions(lat: float, lon: float, radius_km: float, analysis_ts: datetime | None) -> list[FieldCondition]:
    conditions = [
        FieldCondition(
            key="location",
            geo_radius=GeoRadius(center=GeoPoint(lat=lat, lon=lon), radius=radius_km * 1000.0),
        ),
        FieldCondition(key="confidence", range=Range(gte=_CONFIDENCE_FLOOR)),
    ]
    if analysis_ts is not None:
        # Causality: a "prior" must predate this analysis. Matters for archival
        # imagery analyzed under its capture date (e.g. SpaceNet backfills) —
        # a 2018 analysis must never be informed by a 2020 one. No-op in the
        # live case where the timestamp defaults to now.
        conditions.append(FieldCondition(key="timestamp", range=DatetimeRange(lte=analysis_ts.isoformat())))
    return conditions


def _parse_timestamp(value) -> datetime:
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return datetime.now(timezone.utc)


def _to_retrieved(point, lat: float, lon: float) -> RetrievedAnalysis:
    payload = point.payload or {}
    loc = payload.get("location") or {}
    plat, plon = loc.get("lat", lat), loc.get("lon", lon)
    return RetrievedAnalysis(
        analysis_id=str(point.id),
        score=getattr(point, "score", None),
        timestamp=_parse_timestamp(payload.get("timestamp")),
        lat=plat,
        lon=plon,
        distance_km=round(_haversine_km(lat, lon, plat, plon), 3),
        predicted_class=payload.get("predicted_class", "unknown"),
        confidence=int(payload.get("confidence", 0)),
        vllm_description=payload.get("vllm_description", ""),
        reasoning=payload.get("reasoning", ""),
    )


async def retrieve(state: AgentState) -> dict:
    description = state.get("synthesized_description") or ""
    lat, lon = state["lat"], state["lon"]
    radius_km = state.get("retrieval_radius_km", 5.0)
    class_list_hash = state.get("class_list_hash")
    time_window_days = state.get("retrieval_time_window_days")

    try:
        query_vector = embed_text(description)
    except Exception as exc:
        logger.warning("retrieve: embedding failed, skipping RAG: %s", exc)
        return {"retrieved_context": [], "retrieval_relaxation_applied": [], "pipeline_errors": [f"retrieve(embed): {exc}"]}
    # Cache alongside the text it embeds; store reuses it if unchanged.
    embedding_update = {"description_embedding": {"text": description, "vector": query_vector}}

    # Build the progressive-relaxation ladder: most-specific filter first.
    time_cond = None
    if time_window_days:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=time_window_days)).isoformat()
        time_cond = FieldCondition(key="timestamp", range=DatetimeRange(gte=cutoff))
    hash_cond = FieldCondition(key="class_list_hash", match=MatchValue(value=class_list_hash)) if class_list_hash else None

    base = _base_conditions(lat, lon, radius_km, state.get("timestamp"))
    attempts: list[tuple[str, list[FieldCondition]]] = []
    full = base + [c for c in (hash_cond, time_cond) if c is not None]
    attempts.append(("", full))
    if time_cond is not None:
        attempts.append(("dropped time window", base + [c for c in (hash_cond,) if c is not None]))
    if hash_cond is not None:
        attempts.append(("dropped class-taxonomy match", base))

    client = get_client()
    collection = get_settings().qdrant_collection
    relaxations: list[str] = []

    # Never retrieve a prior analysis of this exact image: it would echo the
    # current evidence back to the classifier as independent confirmation.
    exclude_self = []
    if state.get("image_hash"):
        exclude_self = [FieldCondition(key="image_hash", match=MatchValue(value=state["image_hash"]))]

    try:
        for note, conditions in attempts:
            # The note names the relaxation this attempt applies — record it
            # before querying so a successful relaxed query reports it.
            if note:
                relaxations.append(note)
            response = client.query_points(
                collection_name=collection,
                query=query_vector,
                query_filter=Filter(must=conditions, must_not=exclude_self),
                limit=_TOP_K,
                with_payload=True,
            )
            if response.points:
                results = [_to_retrieved(p, lat, lon) for p in response.points]
                return {**embedding_update, "retrieved_context": results, "retrieval_relaxation_applied": relaxations}
        return {**embedding_update, "retrieved_context": [], "retrieval_relaxation_applied": relaxations}
    except Exception as exc:
        logger.warning("retrieve: Qdrant query failed: %s", exc)
        return {
            **embedding_update,
            "retrieved_context": [],
            "retrieval_relaxation_applied": relaxations,
            "pipeline_errors": [f"retrieve(query): {exc}"],
        }
