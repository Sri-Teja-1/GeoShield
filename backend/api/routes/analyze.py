"""Analyze routes (§6.3.1, §6.3.2).

Both endpoints accept multipart/form-data, build the initial agent state, and
invoke the same compiled graph on ``app.state.graph``. ``/analyze`` returns the
full ``AnalyzeResponse`` synchronously; ``/analyze/stream`` emits SSE
``stage_update`` events per node and a final ``complete`` event. Rate-limited.
"""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse

from api.middleware import limiter, read_upload_limited
from api.schemas import AnalyzeRequest, AnalyzeResponse, build_analyze_request
from config import get_settings

logger = logging.getLogger(__name__)
router = APIRouter()

_RATE = get_settings().rate_limit

# Graph node names emitted as SSE stage events. describe_single_patch is included
# so the frontend can collect per-patch descriptions; it handles those events
# specially (collecting, not treating them as a visible progress stage).
_NODE_NAMES = {
    "validate", "preprocess", "decide_cluster", "cluster", "describe_patches",
    "describe_single_patch", "synthesize", "retrieve", "classify",
    "retry_vllm_targeted", "clip_fallback", "store", "format",
}


async def _analyze_inputs(
    image: UploadFile = File(...),
    lat: float = Form(...),
    lon: float = Form(...),
    class_list: str = Form(...),
    class_descriptions: str | None = Form(None),
    retrieval_radius_km: float = Form(5.0),
    retrieval_time_window_days: int | None = Form(None),
    timestamp: str | None = Form(None),
) -> tuple[bytes, AnalyzeRequest]:
    """Read the upload (bounded, 413 beyond the limit) and validate the form
    fields into an AnalyzeRequest. Malformed fields (bad JSON, bad ISO
    timestamp) raise ValueError, converted to a 400 here; Pydantic
    ValidationError becomes 400 via the global handler."""
    image_bytes = await read_upload_limited(image)
    try:
        request_model = build_analyze_request(
            lat=lat,
            lon=lon,
            class_list=class_list,
            class_descriptions=class_descriptions,
            retrieval_radius_km=retrieval_radius_km,
            retrieval_time_window_days=retrieval_time_window_days,
            timestamp=timestamp,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return image_bytes, request_model


def _initial_state(req: AnalyzeRequest, image_bytes: bytes) -> dict:
    state: dict = {
        "image_bytes": image_bytes,
        "lat": req.lat,
        "lon": req.lon,
        "class_list": req.class_list,
        "class_descriptions": req.class_descriptions,
        "retrieval_radius_km": req.retrieval_radius_km,
        "retrieval_time_window_days": req.retrieval_time_window_days,
    }
    if req.timestamp is not None:
        state["timestamp"] = req.timestamp
    return state


@router.post("/analyze", response_model=AnalyzeResponse)
@limiter.limit(_RATE)
async def analyze(request: Request, inputs: tuple = Depends(_analyze_inputs)) -> AnalyzeResponse:
    image_bytes, req = inputs
    final = await request.app.state.graph.ainvoke(_initial_state(req, image_bytes))

    result = final.get("final_result")
    if result is None:
        detail = next((e for e in final.get("pipeline_errors", []) if "FATAL" in e), "Analysis failed")
        raise HTTPException(status_code=400, detail=detail)
    return result


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _sanitize(obj):
    """JSON-safe view of a node output for the SSE partial_result (drops bytes/patches)."""
    if obj is None or isinstance(obj, (str, int, float, bool)):
        return obj
    if isinstance(obj, bytes):
        return f"<{len(obj)} bytes>"
    if isinstance(obj, dict):
        dropped = ("image_bytes", "processed_patches", "preview_jpeg", "description_embedding")
        return {k: _sanitize(v) for k, v in obj.items() if k not in dropped}
    if isinstance(obj, list):
        return [_sanitize(x) for x in obj]
    if hasattr(obj, "model_dump"):
        try:
            return obj.model_dump(mode="json")
        except Exception:
            return str(obj)
    return str(obj)


@router.post("/analyze/stream")
@limiter.limit(_RATE)
async def analyze_stream(request: Request, inputs: tuple = Depends(_analyze_inputs)) -> StreamingResponse:
    image_bytes, req = inputs
    graph = request.app.state.graph
    initial = _initial_state(req, image_bytes)

    async def event_stream():
        final_payload = None
        pipeline_errors: list[str] = []
        try:
            async for event in graph.astream_events(initial, version="v2"):
                name = event.get("name")
                kind = event.get("event")
                if name not in _NODE_NAMES:
                    continue
                if kind == "on_chain_start":
                    yield _sse("stage_update", {"stage": name, "status": "in_progress"})
                elif kind == "on_chain_end":
                    output = (event.get("data") or {}).get("output")
                    if isinstance(output, dict):
                        pipeline_errors.extend(output.get("pipeline_errors") or [])
                    if name == "format" and isinstance(output, dict) and output.get("final_result") is not None:
                        final_payload = output["final_result"].model_dump(mode="json")
                    yield _sse(
                        "stage_update",
                        {"stage": name, "status": "complete", "partial_result": _sanitize(output) if isinstance(output, dict) else None},
                    )
            if final_payload is not None:
                yield _sse("complete", final_payload)
            else:
                # A missing result means a fatal validation/preprocess error
                # ended the graph early — surface that message, not a generic one.
                fatal = next((e for e in pipeline_errors if "FATAL" in e), None)
                yield _sse("error", {"error": fatal or "Analysis did not produce a result"})
        except Exception as exc:  # pragma: no cover - defensive stream guard
            logger.exception("analyze/stream failed")
            yield _sse("error", {"error": "Analysis failed", "details": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
