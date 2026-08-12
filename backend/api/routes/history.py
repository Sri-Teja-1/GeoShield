"""History route (§6.3.3). Lists stored analyses for the Archive map/list, with
optional geo, confidence-tier, and class filters. Uses Qdrant ``scroll`` (a list
query, no query vector). Not rate-limited."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Query, Request

from api.schemas import RetrievedContext, confidence_range_for_tier, payload_to_context
from config import get_settings
from qdrant_client.models import (
    Direction,
    FieldCondition,
    Filter,
    GeoPoint,
    GeoRadius,
    MatchValue,
    OrderBy,
    Range,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_MAX_LIMIT = 200
# Hard bound on how deep integer-offset pagination can reach in one scan.
_MAX_SCAN = 1000


def _build_filter(
    lat: float | None,
    lon: float | None,
    radius_km: float,
    confidence_tier: str | None,
    class_name: str | None,
) -> Filter | None:
    must: list[FieldCondition] = []
    if lat is not None and lon is not None:
        must.append(
            FieldCondition(
                key="location",
                geo_radius=GeoRadius(center=GeoPoint(lat=lat, lon=lon), radius=radius_km * 1000.0),
            )
        )
    lo, hi = confidence_range_for_tier(confidence_tier)
    if lo is not None or hi is not None:
        must.append(FieldCondition(key="confidence", range=Range(gte=lo, lte=hi)))
    if class_name:
        must.append(FieldCondition(key="predicted_class", match=MatchValue(value=class_name)))
    return Filter(must=must) if must else None


@router.get("/history", response_model=list[RetrievedContext])
async def history(
    request: Request,
    lat: float | None = None,
    lon: float | None = None,
    radius_km: float = 10.0,
    confidence_tier: str | None = None,
    class_name: str | None = Query(None, alias="class"),
    limit: int = Query(50, ge=1, le=_MAX_LIMIT),
    offset: int = Query(0, ge=0),
) -> list[RetrievedContext]:
    client = request.app.state.qdrant
    collection = get_settings().qdrant_collection
    query_filter = _build_filter(lat, lon, radius_km, confidence_tier, class_name)

    # Qdrant scroll paginates by cursor, not integer offset; for the demo scale
    # we fetch offset+limit (bounded by _MAX_SCAN) and slice, keeping the
    # integer-offset API contract simple. Ordered newest-first via the
    # timestamp payload index.
    fetch = min(offset + limit, _MAX_SCAN)
    points, _ = client.scroll(
        collection_name=collection,
        scroll_filter=query_filter,
        limit=fetch,
        order_by=OrderBy(key="timestamp", direction=Direction.DESC),
        with_payload=True,
        with_vectors=False,
    )
    window = points[offset : offset + limit]
    return [payload_to_context(str(p.id), p.payload or {}) for p in window]
