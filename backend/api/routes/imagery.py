"""Imagery helpers route.

``POST /imagery/geotiff-coords`` extracts the WGS84 center coordinate from an
uploaded GeoTIFF so the frontend can pre-fill the coordinate picker. Returns
``{lat: null, lon: null}`` when the file isn't geo-referenced — the user then
picks coordinates manually. Not rate-limited (cheap, read-only tag parsing).
"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, File, UploadFile

from api.middleware import read_upload_limited
from services.geotiff import extract_latlon

router = APIRouter()


@router.post("/imagery/geotiff-coords")
async def geotiff_coords(image: UploadFile = File(...)) -> dict:
    data = await read_upload_limited(image)
    coords = await asyncio.to_thread(extract_latlon, data)
    if coords is None:
        return {"lat": None, "lon": None}
    lat, lon = coords
    return {"lat": lat, "lon": lon}
