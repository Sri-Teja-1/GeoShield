"""Health route (§6.3.5). Reports service status, Qdrant reachability, and the
configured model identifiers. Not rate-limited."""

from __future__ import annotations

import logging

from fastapi import APIRouter

from api.schemas import HealthResponse
from config import get_settings
from services.qdrant import get_client

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    settings = get_settings()
    qdrant_status = "ok"
    try:
        get_client().get_collections()
    except Exception as exc:
        logger.warning("health: Qdrant unreachable: %s", exc)
        qdrant_status = "unreachable"

    return HealthResponse(
        status="ok" if qdrant_status == "ok" else "degraded",
        qdrant=qdrant_status,
        vllm_model=settings.vllm_model,
        llm_model=settings.llm_model,
        embedding_model=settings.embedding_model,
    )
