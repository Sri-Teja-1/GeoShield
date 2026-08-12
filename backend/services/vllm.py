"""Vision-language model wrapper (Llama Vision via Groq).

``describe_image`` sends image bytes + a text prompt to Groq's hosted Llama
Vision model and returns the description string, retrying once on a transient
error (ARCHITECTURE.md §2.4, §4.3.6). The exact model ID is read from config
(``vllm_model``) and confirmed against Groq's live model list during Phase 2
verification, since Groq rotates which Llama vision checkpoints it hosts.
"""

from __future__ import annotations

import base64
import logging
import time
from functools import lru_cache

from groq import Groq

from config import get_settings

logger = logging.getLogger(__name__)

_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_MAX_TOKENS = 1024
# The reasoning pass emits its thinking as completion tokens before the answer;
# give it enough budget that the final description is never truncated.
_MAX_TOKENS_REASONING = 3072

# Role + pipeline context: the model writes better evidence when it knows the
# description is the classifier's only view of the image (§2.4).
_SYSTEM_PROMPT = (
    "You are the visual-analysis stage of a satellite land-use monitoring "
    "pipeline. The description you produce is the ONLY evidence a downstream "
    "classifier will see — it never sees the image itself. Describe exactly "
    "what is visible: land cover, structures, vegetation, water, terrain, and "
    "their spatial arrangement, with specific, concrete detail. Do not "
    "classify the scene and do not speculate beyond what is visible."
)
_RETRY_DELAY_S = 2.0
_TRANSIENT_STATUS = {408, 429, 500, 502, 503, 504}


def _is_transient(exc: Exception) -> bool:
    """Only rate limits, timeouts, 5xx, and connection drops are worth a retry;
    a 400/401/404 will fail identically the second time."""
    status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if isinstance(status, int):
        return status in _TRANSIENT_STATUS
    return isinstance(exc, (TimeoutError, ConnectionError)) or type(exc).__name__ in (
        "APIConnectionError",
        "APITimeoutError",
    )


@lru_cache
def _client() -> Groq:
    return Groq(api_key=get_settings().groq_api_key)


def _data_url(image_bytes: bytes) -> str:
    mime = "image/png" if image_bytes.startswith(_PNG_MAGIC) else "image/jpeg"
    encoded = base64.b64encode(image_bytes).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def _strip_think(text: str) -> str:
    """Drop a leaked ``<think>…</think>`` reasoning block (Qwen thinking mode).
    Thinking is disabled via ``reasoning_effort``; this is defense in depth."""
    if "</think>" in text:
        text = text.rsplit("</think>", 1)[-1]
    return text.strip()


def describe_image(image_bytes: bytes, prompt: str, *, reasoning: bool = False) -> str:
    """Return a natural-language description of ``image_bytes`` guided by ``prompt``.

    ``reasoning`` enables the model's thinking mode (Groq: ``reasoning_effort``
    is binary ``none``/``default`` for Qwen). Tiered by design: the standard
    pass runs without thinking (perception task, 16 patches would multiply
    latency and token spend), while the targeted retry — rare and focused on a
    hard discrimination — spends the extra compute (§2.4, §2.8). Thinking
    tokens are stripped either way: the stored description stays evidence-only.

    Retries once on a transient API error before re-raising (the caller — the
    ``describe_single_patch`` worker — degrades gracefully on persistent failure).
    """
    settings = get_settings()
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": _data_url(image_bytes)}},
            ],
        },
    ]

    last_error: Exception | None = None
    for attempt in range(2):  # initial attempt + one retry (transient errors only)
        try:
            response = _client().chat.completions.create(
                model=settings.vllm_model,
                messages=messages,
                temperature=0.2,
                max_tokens=_MAX_TOKENS_REASONING if reasoning else _MAX_TOKENS,
                reasoning_effort="default" if reasoning else "none",
            )
            choice = response.choices[0]
            text = _strip_think(choice.message.content or "")
            # Thinking length varies run to run; if it ate the token budget and
            # truncated (or swallowed) the answer, a fast no-thinking pass beats
            # returning a stub.
            if reasoning and (choice.finish_reason == "length" or not text):
                logger.warning(
                    "vLLM reasoning pass truncated (finish_reason=%s, %d chars); falling back to fast pass",
                    choice.finish_reason,
                    len(text),
                )
                return describe_image(image_bytes, prompt, reasoning=False)
            return text
        except Exception as exc:
            last_error = exc
            logger.warning("vLLM call failed (attempt %d/2): %s", attempt + 1, exc)
            if attempt == 0 and _is_transient(exc):
                time.sleep(_RETRY_DELAY_S)  # runs in a worker thread; blocking is fine
            else:
                break

    assert last_error is not None
    raise last_error


if __name__ == "__main__":
    # Minimal smoke test: describe a tiny solid-color PNG. Confirms the key works
    # and the configured model responds.
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (256, 256), (34, 139, 34)).save(buf, format="PNG")
    text = describe_image(buf.getvalue(), "Describe this image patch in one sentence.")
    print(f"model: {get_settings().vllm_model}")
    print(f"reply: {text}")
