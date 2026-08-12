"""LLM wrapper (Gemini Flash via Google AI Studio, ``google-genai`` SDK).

Two calls:
- ``classify_structured(prompt)`` — JSON-mode classification, returns a parsed
  dict (``predicted_class``, ``confidence``, ``reasoning``, and optionally
  ``alternative_classes`` / ``ambiguity_reason``). The prompt itself specifies
  the schema; JSON mode guarantees parseable output (ARCHITECTURE.md §2.7).
- ``synthesize(prompt)`` — free-text synthesis of patch descriptions (§2.5).

The exact JSON schema lives in the classify node's prompt (Phase 3); this
wrapper only enforces JSON output and parses it.

Note: migrated from the end-of-life ``google-generativeai`` package. The new
SDK is a plain client (no global ``configure``); errors carry the HTTP status
on ``.code`` via ``google.genai.errors.APIError``.
"""

from __future__ import annotations

import json
import logging
import time
from functools import lru_cache

from google import genai
from google.genai import types

from config import get_settings

logger = logging.getLogger(__name__)

_RETRY_DELAY_S = 2.0
_TRANSIENT_STATUS = {408, 429, 500, 502, 503, 504}


def _is_transient(exc: Exception) -> bool:
    """Only rate limits, timeouts, 5xx, and connection drops are worth a retry;
    a 400/401/404 will fail identically the second time. google-genai's
    ``APIError`` exposes the HTTP status as ``code``."""
    status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if isinstance(status, int):
        return status in _TRANSIENT_STATUS
    return isinstance(exc, (TimeoutError, ConnectionError))


@lru_cache
def _client() -> genai.Client:
    return genai.Client(api_key=get_settings().google_api_key)


def _generate(prompt: str, *, json_mode: bool) -> str:
    config = types.GenerateContentConfig(
        temperature=0.2,
        response_mime_type="application/json" if json_mode else None,
    )
    response = _client().models.generate_content(
        model=get_settings().llm_model,
        contents=prompt,
        config=config,
    )
    return response.text or ""


def classify_structured(prompt: str) -> dict:
    """Run a JSON-mode classification call and return the parsed dict.

    Retries once on a transient error. Raises ``json.JSONDecodeError`` if the
    response is not valid JSON (the classify node treats this as a failure and
    routes to the CLIP fallback)."""
    last_error: Exception | None = None
    for attempt in range(2):
        try:
            return json.loads(_generate(prompt, json_mode=True))
        except json.JSONDecodeError:
            raise
        except Exception as exc:
            last_error = exc
            logger.warning("Gemini classify failed (attempt %d/2): %s", attempt + 1, exc)
            if attempt == 0 and _is_transient(exc):
                time.sleep(_RETRY_DELAY_S)  # runs in a worker thread; blocking is fine
            else:
                break
    assert last_error is not None
    raise last_error


def synthesize(prompt: str) -> str:
    """Run a free-text synthesis call and return the response text."""
    last_error: Exception | None = None
    for attempt in range(2):
        try:
            return _generate(prompt, json_mode=False).strip()
        except Exception as exc:
            last_error = exc
            logger.warning("Gemini synthesize failed (attempt %d/2): %s", attempt + 1, exc)
            if attempt == 0 and _is_transient(exc):
                time.sleep(_RETRY_DELAY_S)
            else:
                break
    assert last_error is not None
    raise last_error


if __name__ == "__main__":
    result = classify_structured(
        'Classify the scene into one of ["forest", "urban", "water"]. '
        "Scene: dense green tree canopy covering rolling hills. "
        'Respond as JSON: {"predicted_class": string, "confidence": integer 1-5, "reasoning": string}.'
    )
    print(f"model    : {get_settings().llm_model}")
    print(f"classify : {result}")
    summary = synthesize("Summarize in one sentence: a river runs through a forested valley.")
    print(f"synthesize: {summary}")
