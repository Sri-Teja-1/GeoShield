"""GeoShield FastAPI application entry point (ARCHITECTURE.md §6, CLAUDE.md §9).

On startup the Qdrant collection is created (if needed), the LangGraph agent is
compiled once onto ``app.state.graph``, and the Qdrant client is cached on
``app.state.qdrant`` — so each request invokes the agent without recompiling.
Local stored images are served under ``/images``.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from agent.graph import build_graph
from api.middleware import configure_middleware
from api.routes import analyses, analyze, health, history, imagery
from config import get_settings
from services.qdrant import create_collection_if_not_exists, get_client

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Modern lifespan startup (replaces the deprecated @app.on_event("startup")).
    logger.info("Startup: ensuring Qdrant collection and compiling agent graph…")
    try:
        create_collection_if_not_exists()
    except Exception as exc:
        # Start degraded rather than crash: /health reports the outage, and the
        # retrieve/store nodes already treat Qdrant failures as non-fatal.
        logger.warning("Startup: Qdrant unavailable, starting degraded: %s", exc)
    app.state.qdrant = get_client()
    app.state.graph = build_graph()
    logger.info("Startup complete.")
    yield


app = FastAPI(title="GeoShield API", version="0.1.0", lifespan=lifespan)

configure_middleware(app)

# Serve locally-stored images (LocalStorage.get_image_url returns /images/<name>).
_settings = get_settings()
_image_dir = Path(_settings.local_storage_path)
_image_dir.mkdir(parents=True, exist_ok=True)
app.mount("/images", StaticFiles(directory=str(_image_dir)), name="images")

app.include_router(health.router)
app.include_router(analyze.router)
app.include_router(history.router)
app.include_router(analyses.router)
app.include_router(imagery.router)
