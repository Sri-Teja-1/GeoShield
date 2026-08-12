"""GeoTIFF coordinate extraction.

Best-effort: reads the GeoTIFF geo-referencing tags via Pillow, computes the
center pixel's model coordinate, and reprojects it to WGS84 (lat/lon) with
pyproj. Returns ``None`` on any missing tag, unknown CRS, or failure — the caller
falls back to manual coordinate entry.
"""

from __future__ import annotations

import io
import logging

from PIL import Image

logger = logging.getLogger(__name__)

# GeoTIFF tag numbers (OGC GeoTIFF spec).
_MODEL_PIXEL_SCALE = 33550
_MODEL_TIEPOINT = 33922
_MODEL_TRANSFORMATION = 34264
_GEO_KEY_DIRECTORY = 34735
# GeoKey IDs within the GeoKeyDirectory.
_PROJECTED_CS_KEY = 3072  # ProjectedCSTypeGeoKey
_GEOGRAPHIC_CS_KEY = 2048  # GeographicTypeGeoKey
_UNDEFINED = (0, 32767)


def _epsg_from_geokeys(geokeys) -> int | None:
    """Parse the EPSG code from a GeoKeyDirectory (prefers projected over geographic)."""
    if not geokeys or len(geokeys) < 4:
        return None
    num_keys = geokeys[3]
    projected = geographic = None
    for k in range(num_keys):
        base = 4 + k * 4
        if base + 3 >= len(geokeys):
            break
        key_id, location, _count, value = geokeys[base : base + 4]
        if location != 0:  # value stored in another tag — uncommon for CS keys; skip
            continue
        if key_id == _PROJECTED_CS_KEY and value not in _UNDEFINED:
            projected = value
        elif key_id == _GEOGRAPHIC_CS_KEY and value not in _UNDEFINED:
            geographic = value
    return projected or geographic


def _center_model_xy(tags, width: int, height: int) -> tuple[float, float] | None:
    """Model-space (x, y) of the image center, from a transformation matrix or
    tiepoint + pixel-scale."""
    cx, cy = width / 2.0, height / 2.0

    transform = tags.get(_MODEL_TRANSFORMATION)
    if transform and len(transform) >= 16:
        m = list(transform)
        return m[0] * cx + m[1] * cy + m[3], m[4] * cx + m[5] * cy + m[7]

    tie = tags.get(_MODEL_TIEPOINT)
    scale = tags.get(_MODEL_PIXEL_SCALE)
    if tie and scale and len(tie) >= 6 and len(scale) >= 2:
        i0, j0, x0, y0 = tie[0], tie[1], tie[3], tie[4]
        sx, sy = scale[0], scale[1]
        return x0 + (cx - i0) * sx, y0 - (cy - j0) * sy  # raster y increases downward

    return None


def extract_latlon(image_bytes: bytes) -> tuple[float, float] | None:
    """Return (lat, lon) of the GeoTIFF center, or None if not geo-referenced/parseable."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            if (img.format or "").upper() != "TIFF":
                return None
            tags = getattr(img, "tag_v2", None)
            if tags is None:
                return None
            width, height = img.size
            xy = _center_model_xy(tags, width, height)
            epsg = _epsg_from_geokeys(tags.get(_GEO_KEY_DIRECTORY))
            if xy is None or epsg is None:
                return None

        x, y = xy
        if epsg == 4326:
            lon, lat = x, y
        else:
            from pyproj import Transformer

            transformer = Transformer.from_crs(epsg, 4326, always_xy=True)
            lon, lat = transformer.transform(x, y)

        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            logger.warning("geotiff: extracted coords out of range (%s, %s)", lat, lon)
            return None
        return round(float(lat), 6), round(float(lon), 6)
    except Exception as exc:  # noqa: BLE001 — best-effort; any failure -> manual entry
        logger.info("geotiff: coordinate extraction failed: %s", exc)
        return None
