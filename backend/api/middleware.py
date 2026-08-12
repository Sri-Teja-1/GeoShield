"""Middleware: CORS, rate limiting (slowapi), and exception handlers (§6.2).

CORS allows the configured frontend origin + localhost (no wildcard). The
slowapi ``limiter`` is shared by the analyze routes via the ``@limiter.limit``
decorator. Unhandled exceptions become a consistent 500 envelope; Pydantic
``ValidationError`` (raised when building ``AnalyzeRequest`` from form fields)
becomes a 400.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from config import get_settings

logger = logging.getLogger(__name__)

# Shared limiter; routes apply it via @limiter.limit(...). Keyed by client IP.
limiter = Limiter(key_func=get_remote_address)

# Server-side bound on uploaded image size (§1.4: target 100 MB). The frontend
# enforces the same limit, but only this check is authoritative.
MAX_UPLOAD_BYTES = 100 * 1024 * 1024
_READ_CHUNK = 1024 * 1024


async def read_upload_limited(upload: UploadFile, max_bytes: int = MAX_UPLOAD_BYTES) -> bytes:
    """Read an UploadFile in chunks, rejecting with 413 once it exceeds
    ``max_bytes`` — never buffers an unbounded body into memory."""
    chunks: list[bytes] = []
    total = 0
    while chunk := await upload.read(_READ_CHUNK):
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Image exceeds the {max_bytes // (1024 * 1024)}MB upload limit",
            )
        chunks.append(chunk)
    return b"".join(chunks)


async def _validation_handler(request: Request, exc: ValidationError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"error": "Invalid request", "details": str(exc)})


async def _unhandled_handler(request: Request, exc: Exception) -> JSONResponse:
    # Full detail goes to the server log only — exception text can leak file
    # paths and provider internals on a public, unauthenticated API.
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"error": "Internal server error", "details": None})


def configure_middleware(app: FastAPI) -> None:
    settings = get_settings()
    origins = sorted({settings.frontend_origin, "http://localhost:5173", "http://127.0.0.1:5173"})
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_exception_handler(ValidationError, _validation_handler)
    app.add_exception_handler(Exception, _unhandled_handler)
