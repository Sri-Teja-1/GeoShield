"""Single-analysis route (§6.3.4). Returns the full stored payload for the
Archive detail view; 404 if the id is unknown. Not rate-limited."""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, HTTPException, Request

from api.schemas import FullAnalysisResponse, payload_to_full
from config import get_settings
from services.storage import get_storage

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/analyses/{analysis_id}", response_model=FullAnalysisResponse)
async def get_analysis(request: Request, analysis_id: str) -> FullAnalysisResponse:
    client = request.app.state.qdrant
    collection = get_settings().qdrant_collection

    # Our analysis ids are UUIDs; a non-UUID id can't be one of ours -> 404
    # (and avoids Qdrant rejecting a malformed point id).
    try:
        uuid.UUID(analysis_id)
    except ValueError:
        raise HTTPException(status_code=404, detail=f"Analysis {analysis_id} not found")

    points = client.retrieve(collection_name=collection, ids=[analysis_id], with_payload=True)
    if not points:
        raise HTTPException(status_code=404, detail=f"Analysis {analysis_id} not found")

    payload = points[0].payload or {}
    image_ref = payload.get("image_ref")
    image_url = get_storage().get_image_url(image_ref) if image_ref else None
    return payload_to_full(str(points[0].id), payload, image_url)
