"""preprocess node (ARCHITECTURE.md §2.2, §4.3.2).

EXIF orientation correction, normalization to 8-bit RGB (incl. 16-bit / float /
multi-band GeoTIFF rasters via a percentile contrast stretch), minimum-dimension
check, an upper-bound downscale (so very large GeoTIFFs don't explode into
hundreds of patches), and tiling. ≤1024px passes through whole; larger images
tile into ~512px patches with 10% overlap. Below 224px is fatal.
"""

from __future__ import annotations

import io
import logging

import numpy as np
from PIL import Image, ImageOps

from agent.state import AgentState
from models.types import PatchData

logger = logging.getLogger(__name__)

FATAL = "FATAL"
_MIN_DIM = 224
_PASSTHROUGH_MAX = 1024
# Cap the long edge before tiling so a large GeoTIFF stays bounded (~16 patches).
_MAX_TILED_DIM = 1536
_PREVIEW_MAX = 1024
_TILE = 512
_OVERLAP = 0.10

_DIRECT_RGB_MODES = {"RGB", "RGBA", "LA", "L", "P", "1", "CMYK", "YCbCr"}


def _stretch_to_uint8(band: np.ndarray) -> np.ndarray:
    """2–98 percentile contrast stretch of a single band to uint8 (good for
    high-bit-depth satellite rasters)."""
    band = band.astype("float64")
    if band.size == 0:
        return band.astype("uint8")
    lo, hi = np.percentile(band, [2, 98])
    if hi <= lo:
        hi = lo + 1.0
    return np.clip((band - lo) / (hi - lo) * 255.0, 0, 255).astype("uint8")


def _normalize_rgb(image: Image.Image) -> Image.Image:
    """Convert any input (incl. 16-bit / float / multi-band TIFF) to 8-bit RGB."""
    if image.mode == "RGB":
        return image
    if image.mode in _DIRECT_RGB_MODES:
        return image.convert("RGB")

    # High-bit-depth or multi-band: contrast-stretch each band to 8-bit.
    arr = np.asarray(image)
    if arr.ndim == 2:
        gray = _stretch_to_uint8(arr)
        return Image.fromarray(gray, "L").convert("RGB")
    if arr.ndim == 3:
        bands = [_stretch_to_uint8(arr[:, :, i]) for i in range(min(3, arr.shape[2]))]
        while len(bands) < 3:
            bands.append(bands[0])  # pad grayscale/2-band up to RGB
        return Image.fromarray(np.dstack(bands), "RGB")
    return image.convert("RGB")


def _downscale(image: Image.Image, max_dim: int) -> Image.Image:
    """Shrink so the long edge ≤ max_dim (never upscales)."""
    width, height = image.size
    longest = max(width, height)
    if longest <= max_dim:
        return image
    scale = max_dim / longest
    return image.resize((max(1, round(width * scale)), max(1, round(height * scale))), Image.LANCZOS)


def _encode_jpeg(image: Image.Image, quality: int = 90) -> bytes:
    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def to_preview_jpeg(image_bytes: bytes) -> bytes:
    """A web-renderable JPEG preview of any uploaded image (used by the store node,
    so TIFF/GeoTIFF analyses still show a thumbnail in the Archive)."""
    image = Image.open(io.BytesIO(image_bytes))
    image = ImageOps.exif_transpose(image)
    image = _normalize_rgb(image)
    image = _downscale(image, _PREVIEW_MAX)
    return _encode_jpeg(image, quality=85)


def _tile_starts(total: int, size: int, stride: int) -> list[int]:
    if total <= size:
        return [0]
    starts = list(range(0, total - size + 1, stride))
    if starts[-1] != total - size:
        starts.append(total - size)
    return starts


def _tile(image: Image.Image) -> list[PatchData]:
    width, height = image.size
    stride = int(_TILE * (1 - _OVERLAP))  # ~460px
    ys = _tile_starts(height, _TILE, stride)
    xs = _tile_starts(width, _TILE, stride)
    patches: list[PatchData] = []
    index = 0
    for row, y in enumerate(ys):
        for col, x in enumerate(xs):
            crop = image.crop((x, y, min(x + _TILE, width), min(y + _TILE, height)))
            patches.append(PatchData(image_bytes=_encode_jpeg(crop), row=row, col=col, index=index))
            index += 1
    return patches


async def preprocess(state: AgentState) -> dict:
    try:
        image = Image.open(io.BytesIO(state["image_bytes"]))
        image = ImageOps.exif_transpose(image)  # honor camera/drone orientation
        image = _normalize_rgb(image)  # 8-bit RGB (handles GeoTIFF bit depth / bands)
    except Exception as exc:
        logger.warning("preprocess failed to open image: %s", exc)
        return {"pipeline_errors": [f"{FATAL}: preprocess: cannot open image: {exc}"]}

    width, height = image.size
    if width < _MIN_DIM or height < _MIN_DIM:
        return {"pipeline_errors": [f"{FATAL}: preprocess: image too small ({width}x{height}); min {_MIN_DIM}px"]}

    # Web-renderable preview from this decode (the store node persists it —
    # regenerating there would mean decoding the original a second time).
    preview_jpeg = _encode_jpeg(_downscale(image, _PREVIEW_MAX), quality=85)

    # Bound very large rasters before tiling to keep the patch count (and vLLM cost) sane.
    if max(width, height) > _MAX_TILED_DIM:
        image = _downscale(image, _MAX_TILED_DIM)
        logger.info("Downscaled %dx%d raster to %dx%d before tiling", width, height, *image.size)
        width, height = image.size

    if width <= _PASSTHROUGH_MAX and height <= _PASSTHROUGH_MAX:
        patch = PatchData(image_bytes=_encode_jpeg(image), row=0, col=0, index=0)
        return {"processed_patches": [patch], "was_tiled": False, "num_patches": 1, "preview_jpeg": preview_jpeg}

    try:
        patches = _tile(image)
        logger.info("Tiled %dx%d image into %d patches", width, height, len(patches))
        return {"processed_patches": patches, "was_tiled": True, "num_patches": len(patches), "preview_jpeg": preview_jpeg}
    except Exception as exc:  # non-fatal: degrade to whole-image processing
        patch = PatchData(image_bytes=_encode_jpeg(image), row=0, col=0, index=0)
        return {
            "processed_patches": [patch],
            "was_tiled": False,
            "num_patches": 1,
            "preview_jpeg": preview_jpeg,
            "pipeline_errors": [f"preprocess: tiling failed, using whole image: {exc}"],
        }
