"""Seed the archive with real SpaceNet 7 imagery (CLAUDE.md Phase 10).

Samples random AOIs from the local SpaceNet 7 training set (the multi-temporal
dataset used by the GVL paper) and submits a few monthly mosaics per AOI to
``POST /analyze``, passing each mosaic's capture month as the analysis
timestamp. Because months are submitted chronologically, the seeded archive
contains genuine temporal chains: later analyses retrieve the earlier ones at
the same location as prior context.

Coordinates are auto-extracted from each GeoTIFF's geo-referencing; images the
model can't confidently classify simply don't clear the storage floor (that's
the designed behavior, not a seeding failure).

    uv run python seed.py [--aois 4] [--months 2] [--rng 42]

Requires the API server running (``uv run uvicorn main:app``) and the SpaceNet
7 dataset on disk — default path below, overridable via the SPACENET_DIR env
var.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
from datetime import datetime, timezone
from pathlib import Path

import httpx

from services.geotiff import extract_latlon

BASE_URL = "http://localhost:8000"
DEFAULT_DATASET = r"D:\Sriteja Work\3-1 PS\SpaceNet dataset\SN7_buildings_train\train"

# One taxonomy for every seed so all points share a class_list_hash — retrieval
# compatibility is keyed on it (§2.6). Use the same list in demos.
CLASSES = ["dense urban development", "sparse rural settlement", "cropland", "forest", "bare land", "water body"]

_MONTH_RE = re.compile(r"global_monthly_(\d{4})_(\d{2})")


def _month_of(path: Path) -> datetime:
    m = _MONTH_RE.search(path.name)
    if not m:
        raise ValueError(f"unexpected SpaceNet filename: {path.name}")
    return datetime(int(m.group(1)), int(m.group(2)), 15, tzinfo=timezone.utc)


def _spread(items: list[Path], n: int) -> list[Path]:
    """n items spread evenly across the timeline (first … last), oldest first."""
    if n >= len(items):
        return items
    idx = sorted({round(i * (len(items) - 1) / (n - 1)) for i in range(n)})
    return [items[i] for i in idx]


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed the archive from SpaceNet 7")
    parser.add_argument("--aois", type=int, default=4, help="number of AOIs to sample (default 4)")
    parser.add_argument("--months", type=int, default=2, help="mosaics per AOI, spread across the timeline (default 2)")
    parser.add_argument("--rng", type=int, default=42, help="random seed for reproducible AOI sampling")
    args = parser.parse_args()

    dataset = Path(os.environ.get("SPACENET_DIR", DEFAULT_DATASET))
    if not dataset.is_dir():
        raise SystemExit(
            f"SpaceNet 7 training set not found at {dataset}.\n"
            "Set SPACENET_DIR to your local copy of SN7_buildings_train/train "
            "(https://spacenet.ai/sn7-challenge/)."
        )

    random.seed(args.rng)
    aois = random.sample(sorted(p for p in dataset.iterdir() if (p / "images").is_dir()), args.aois)

    with httpx.Client(base_url=BASE_URL, timeout=300) as client:
        try:
            client.get("/health").raise_for_status()
        except Exception as exc:
            raise SystemExit(f"API not reachable at {BASE_URL} — start it with `uv run uvicorn main:app`. ({exc})")

        stored = 0
        total = 0
        for aoi in aois:
            months = _spread(sorted((aoi / "images").glob("*.tif")), args.months)
            print(f"\nAOI {aoi.name}")
            for path in months:  # chronological: later months retrieve earlier ones
                total += 1
                data = path.read_bytes()
                coords = extract_latlon(data)
                if coords is None:
                    print(f"  {path.name}: no geo-reference, skipped")
                    continue
                lat, lon = coords
                ts = _month_of(path)

                resp = client.post(
                    "/analyze",
                    files={"image": (path.name, data, "image/tiff")},
                    data={
                        "lat": str(lat),
                        "lon": str(lon),
                        "class_list": json.dumps(CLASSES),
                        "retrieval_radius_km": "5",
                        "timestamp": ts.isoformat(),
                    },
                )
                if resp.status_code != 200:
                    print(f"  {ts:%Y-%m} -> HTTP {resp.status_code}: {resp.text[:120]}")
                    continue
                body = resp.json()
                kept = body["confidence"] >= 3
                stored += kept
                priors = len(body["retrieved_context"])
                print(
                    f"  {ts:%Y-%m} ({lat:.4f},{lon:.4f}) -> {body['predicted_class']:24s} "
                    f"conf {body['confidence']}  priors={priors}  {'stored' if kept else 'below floor'}"
                )

    print(f"\nSeeding complete: {stored}/{total} analyses stored. Open the Archive page to view them.")


if __name__ == "__main__":
    main()
