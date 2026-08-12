"""validate node (ARCHITECTURE.md §2.1, §4.3.1).

Validates inputs, computes deterministic hashes, and generates the analysis UUID.
This is a fatal-fail node: on any invalid input it appends a ``FATAL`` error to
``pipeline_errors`` and the conditional edge ``route_after_validate`` routes the
graph straight to END (the API surface then returns HTTP 400).
"""

from __future__ import annotations

import hashlib
import io
import logging
import uuid
from datetime import datetime, timezone

from PIL import Image

from agent.state import AgentState

logger = logging.getLogger(__name__)

FATAL = "FATAL"
_MIN_CLASSES = 2
_MAX_CLASSES = 50
_ALLOWED_FORMATS = {"PNG", "JPEG", "TIFF"}  # TIFF covers GeoTIFF (geo tags ignored here)


def _fatal(message: str) -> dict:
    logger.warning("validate failed: %s", message)
    return {"pipeline_errors": [f"{FATAL}: validate: {message}"]}


def class_list_hash(classes: list[str]) -> str:
    """Stable SHA-256 of the sorted, normalized (lowercased, trimmed) class list."""
    normalized = sorted(c.strip().lower() for c in classes)
    joined = "\x00".join(normalized)
    return hashlib.sha256(joined.encode("utf-8")).hexdigest()


async def validate(state: AgentState) -> dict:
    image_bytes = state.get("image_bytes")
    if not image_bytes:
        return _fatal("image is empty")

    # Valid image header/structure? verify() checks integrity without a full
    # pixel decode (preprocess does the one real decode for up-to-100MB rasters).
    try:
        image = Image.open(io.BytesIO(image_bytes))
        fmt = (image.format or "").upper()
        image.verify()
    except Exception as exc:
        return _fatal(f"not a decodable image: {exc}")
    if fmt not in _ALLOWED_FORMATS:
        return _fatal(f"unsupported format {fmt!r} (PNG, JPEG, or TIFF/GeoTIFF only)")

    # Coordinates.
    lat, lon = state.get("lat"), state.get("lon")
    if lat is None or not (-90.0 <= lat <= 90.0):
        return _fatal(f"lat {lat!r} out of range [-90, 90]")
    if lon is None or not (-180.0 <= lon <= 180.0):
        return _fatal(f"lon {lon!r} out of range [-180, 180]")

    # Class list: normalize, length, duplicates.
    classes = [c.strip() for c in (state.get("class_list") or []) if c and c.strip()]
    if not (_MIN_CLASSES <= len(classes) <= _MAX_CLASSES):
        return _fatal(f"class_list must have {_MIN_CLASSES}-{_MAX_CLASSES} entries, got {len(classes)}")
    seen: set[str] = set()
    for c in classes:
        key = c.lower()
        if key in seen:
            return _fatal(f"duplicate class {c!r}")
        seen.add(key)

    return {
        "class_list": classes,
        "class_list_hash": class_list_hash(classes),
        "image_hash": hashlib.sha256(image_bytes).hexdigest(),
        "analysis_id": str(uuid.uuid4()),
        "timestamp": state.get("timestamp") or datetime.now(timezone.utc),
    }
