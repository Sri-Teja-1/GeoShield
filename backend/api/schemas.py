"""API boundary: the HTTP request/response contract for the FastAPI routes.

Response models are the domain models from ``models/types.py`` (re-exported here
so route handlers have a single, obvious import site, and to avoid schema drift
between layers). The API-only concerns live here: the error envelope (§6.2),
confidence-tier mapping for /history (§6.3.3), and defensive parsing of the
multipart-form fields that can't be expressed as a single Pydantic body —
``class_list`` arrives JSON-encoded or comma-separated; ``class_descriptions``
arrives JSON-encoded (CLAUDE.md §9).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel

from models.types import (
    AnalyzeRequest,
    AnalyzeResponse,
    FullAnalysisResponse,
    HealthResponse,
    RetrievedContext,
)

__all__ = [
    "AnalyzeRequest",
    "AnalyzeResponse",
    "FullAnalysisResponse",
    "HealthResponse",
    "RetrievedContext",
    "ErrorResponse",
    "ConfidenceTier",
    "confidence_range_for_tier",
    "parse_class_list",
    "parse_class_descriptions",
    "build_analyze_request",
    "parse_timestamp",
    "payload_to_context",
    "payload_to_full",
]

_SNIPPET_LEN = 240


# ─────────────────────────── Error envelope ────────────────────────────


class ErrorResponse(BaseModel):
    """Consistent error body for the global exception handler (§6.2)."""

    error: str
    details: str | None = None


# ───────────────────── /history confidence tiers ───────────────────────

ConfidenceTier = Literal["all", "high", "medium", "low"]

# Inclusive (min, max) integer ranges; None means no bound on that side.
_TIER_RANGES: dict[str, tuple[int | None, int | None]] = {
    "all": (None, None),
    "high": (4, 5),
    "medium": (3, 3),
    "low": (1, 2),
}


def confidence_range_for_tier(tier: str | None) -> tuple[int | None, int | None]:
    """Map a confidence tier label to an inclusive integer range for Qdrant filters."""
    if not tier:
        return (None, None)
    return _TIER_RANGES.get(tier.lower(), (None, None))


# ─────────────────── multipart form-field parsing ──────────────────────


def parse_class_list(raw: str | None) -> list[str]:
    """Parse the ``class_list`` form field, which may be a JSON array string or a
    comma-separated string. Returns the raw list (trimming/validation happens in
    :class:`AnalyzeRequest`)."""
    text = (raw or "").strip()
    if not text:
        return []
    if text.startswith("["):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, list):
                return [str(item) for item in parsed]
        except json.JSONDecodeError:
            pass  # fall through to comma-separated parsing
    return [part.strip() for part in text.split(",") if part.strip()]


def parse_request_timestamp(raw: str | None) -> datetime | None:
    """Parse the optional ``timestamp`` form field (ISO-8601). Strict: a
    malformed value is a 400, unlike the lenient stored-payload parser below.
    Naive datetimes are assumed UTC. Lets archival imagery (e.g. SpaceNet
    mosaics) be analyzed under its capture date so temporal retrieval works."""
    text = (raw or "").strip()
    if not text:
        return None
    try:
        ts = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"timestamp must be an ISO-8601 datetime: {exc}") from exc
    return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)


def parse_class_descriptions(raw: str | None) -> dict[str, str] | None:
    """Parse the optional ``class_descriptions`` JSON-encoded dict form field."""
    text = (raw or "").strip()
    if not text:
        return None
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"class_descriptions must be valid JSON: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("class_descriptions must be a JSON object")
    return {str(key): str(value) for key, value in parsed.items()}


def build_analyze_request(
    *,
    lat: float,
    lon: float,
    class_list: str | None,
    class_descriptions: str | None = None,
    retrieval_radius_km: float | None = 5.0,
    retrieval_time_window_days: int | None = None,
    timestamp: str | None = None,
) -> AnalyzeRequest:
    """Assemble a validated :class:`AnalyzeRequest` from raw multipart-form fields.

    Raises ``ValueError``/``ValidationError`` on malformed fields; the route
    converts both to HTTP 400 (§6.3.1).
    """
    return AnalyzeRequest(
        lat=lat,
        lon=lon,
        class_list=parse_class_list(class_list),
        class_descriptions=parse_class_descriptions(class_descriptions),
        retrieval_radius_km=retrieval_radius_km if retrieval_radius_km is not None else 5.0,
        retrieval_time_window_days=retrieval_time_window_days,
        timestamp=parse_request_timestamp(timestamp),
    )


# ─────────────── Qdrant payload -> API model mappers ────────────────


def parse_timestamp(value: object) -> datetime:
    """Parse a stored ISO-8601 timestamp string back to a datetime."""
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return datetime.now(timezone.utc)


def _snippet(text: str) -> str:
    text = (text or "").strip()
    return text[: _SNIPPET_LEN - 1].rstrip() + "…" if len(text) > _SNIPPET_LEN else text


def payload_to_context(point_id: str, payload: dict, distance_km: float | None = None) -> RetrievedContext:
    """Map a stored Qdrant point to the compact card used by /history."""
    location = payload.get("location") or {}
    return RetrievedContext(
        analysis_id=point_id,
        timestamp=parse_timestamp(payload.get("timestamp")),
        lat=location.get("lat", 0.0),
        lon=location.get("lon", 0.0),
        distance_km=distance_km,
        predicted_class=payload.get("predicted_class", "unknown"),
        confidence=int(payload.get("confidence", 0)),
        description_snippet=_snippet(payload.get("vllm_description", "")),
        reasoning=payload.get("reasoning", ""),
        prior_count=len(payload.get("retrieved_context") or []),
    )


def _parse_stored_contexts(items: object) -> list[RetrievedContext]:
    """Rehydrate the prior-context snapshots persisted by the store node.
    Defensive per-item: points written before this field existed (or with a
    drifted shape) degrade to an empty/partial list, never a 500."""
    contexts: list[RetrievedContext] = []
    if isinstance(items, list):
        for item in items:
            try:
                contexts.append(RetrievedContext.model_validate(item))
            except Exception:
                continue
    return contexts


def payload_to_full(point_id: str, payload: dict, image_url: str | None = None) -> FullAnalysisResponse:
    """Map a stored Qdrant point to the full detail response used by /analyses/{id}."""
    location = payload.get("location") or {}
    confidence = int(payload.get("confidence", 0))
    return FullAnalysisResponse(
        analysis_id=point_id,
        predicted_class=payload.get("predicted_class", "unknown"),
        predicted_meta_class=payload.get("predicted_meta_class"),
        confidence=confidence,
        reasoning=payload.get("reasoning", ""),
        synthesized_description=payload.get("vllm_description", ""),
        retrieved_context=_parse_stored_contexts(payload.get("retrieved_context")),
        retrieval_relaxation_applied=payload.get("retrieval_relaxation_applied") or [],
        retrieval_radius_km=payload.get("retrieval_radius_km"),
        retrieval_time_window_days=payload.get("retrieval_time_window_days"),
        used_clustering=payload.get("used_clustering", False),
        used_retry=payload.get("used_retry", False),
        used_clip_fallback=payload.get("used_clip_fallback", False),
        alternative_classes=payload.get("alternative_classes") if confidence < 4 else None,
        timestamp=parse_timestamp(payload.get("timestamp")),
        lat=location.get("lat", 0.0),
        lon=location.get("lon", 0.0),
        class_list=payload.get("class_list", []),
        image_ref=payload.get("image_ref"),
        image_url=image_url,
        was_tiled=payload.get("was_tiled", False),
        num_patches=payload.get("num_patches", 1),
        patch_descriptions=payload.get("patch_descriptions", []),
        clustering_strategy=payload.get("clustering_strategy", "none"),
        ambiguity_reason=payload.get("ambiguity_reason"),
        vllm_model=payload.get("vllm_model"),
        llm_model=payload.get("llm_model"),
        embedding_model=payload.get("embedding_model"),
    )
