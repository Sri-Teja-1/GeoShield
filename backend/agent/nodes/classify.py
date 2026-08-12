"""classify node (ARCHITECTURE.md §2.7).

Builds a structured-output prompt (classes, optional descriptions, the
synthesized description, and retrieved priors framed as "reference only"), calls
Gemini in JSON mode, and validates that the predicted class is in vocabulary.

When clustering was used the classification is two-stage: stage 1 picks among
the meta-classes in ``effective_class_list``; stage 2 refines the winning
meta-class down to one of its original member classes, so the user always gets
back a class from their own taxonomy. The winning meta-class is surfaced as
``predicted_meta_class``.

On the retry pass, the node commits whichever attempt (pre-retry snapshot in
``first_attempt`` vs. this one) has the higher confidence (§2.8), so a retry can
never degrade a storable result.

On an out-of-vocabulary class, an empty description, or an API failure it sets
``confidence = 0`` so the confidence gate routes to the CLIP fallback.
"""

from __future__ import annotations

import asyncio
import logging

from agent.state import AgentState
from services.llm import classify_structured

logger = logging.getLogger(__name__)

# Fields restored when the pre-retry attempt wins the best-of-two comparison.
_ATTEMPT_FIELDS = (
    "predicted_class",
    "predicted_meta_class",
    "confidence",
    "reasoning",
    "alternative_classes",
    "ambiguity_reason",
    "synthesized_description",
)


def _build_prompt(
    description: str,
    classes: list[str],
    class_descriptions: dict | None,
    retrieved: list,
    group_note: str | None = None,
) -> str:
    class_lines = []
    for c in classes:
        if class_descriptions and c in class_descriptions:
            class_lines.append(f"- {c}: {class_descriptions[c]}")
        else:
            class_lines.append(f"- {c}")

    prior_block = ""
    if retrieved:
        priors = []
        for r in retrieved:
            priors.append(
                f"- Prior at {getattr(r, 'distance_km', '?')} km, "
                f"class={r.predicted_class} (confidence {r.confidence}): {r.vllm_description[:200]}"
            )
        prior_block = (
            "\n\nPrior classifications at nearby locations (REFERENCE ONLY — "
            "classify based on the current description, not these priors):\n"
            + "\n".join(priors)
        )

    note = f"{group_note}\n\n" if group_note else ""
    return (
        "You are classifying a satellite image into exactly one of the provided "
        f"land-use classes, based on its description.\n\n{note}"
        f"Classes:\n" + "\n".join(class_lines) + "\n\n"
        f"Image description:\n{description}"
        f"{prior_block}\n\n"
        "Respond with JSON only, matching this schema:\n"
        "{\n"
        '  "predicted_class": string (must be exactly one of the classes above),\n'
        '  "confidence": integer 1-5,\n'
        '  "reasoning": string,\n'
        '  "alternative_classes": array of strings (only if confidence < 4, else []),\n'
        '  "ambiguity_reason": string (only if confidence < 4, else "")\n'
        "}"
    )


def _match_class(candidate: str, classes: list[str]) -> str | None:
    """Resolve a model-emitted class name to its canonical casing, or None if
    out of vocabulary."""
    candidate = candidate.strip()
    if candidate in classes:
        return candidate
    by_lower = {c.lower(): c for c in classes}
    return by_lower.get(candidate.lower())


def _parse_result(result: dict, classes: list[str]) -> dict | None:
    """Parse and vocabulary-validate one structured classification result.
    Returns None if the predicted class is out of vocabulary."""
    predicted = _match_class(str(result.get("predicted_class", "")), classes)
    if predicted is None:
        return None
    try:
        confidence = int(result.get("confidence", 0))
    except (TypeError, ValueError):
        confidence = 0
    confidence = max(0, min(5, confidence))
    # Alternatives the model suggests are only useful (retry prompt, UI) if
    # they exist in the vocabulary — drop hallucinated names.
    alternatives = [
        m for a in (result.get("alternative_classes") or []) if (m := _match_class(str(a), classes)) and m != predicted
    ]
    return {
        "predicted_class": predicted,
        "confidence": confidence,
        "reasoning": str(result.get("reasoning", "")),
        "alternative_classes": alternatives or None,
        "ambiguity_reason": result.get("ambiguity_reason") or None,
    }


def _leaf_members(hierarchy: dict, meta: str, class_list: list[str]) -> list[str]:
    """Flatten the (possibly two-level) hierarchy under ``meta`` into original
    classes, canonicalized against ``class_list``."""
    node = hierarchy.get(meta)
    raw: list[str] = []
    if isinstance(node, dict):  # hierarchical_d2: {sub_meta: [members]}
        for members in node.values():
            if isinstance(members, list):
                raw.extend(members)
    elif isinstance(node, list):  # hierarchical_d1: [members]
        raw = list(node)
    seen: set[str] = set()
    leaves: list[str] = []
    for m in raw:
        matched = _match_class(str(m), class_list)
        if matched and matched not in seen:
            seen.add(matched)
            leaves.append(matched)
    return leaves


def _failure(state: AgentState, reason: str, error: str) -> dict:
    classes = state.get("effective_class_list") or state.get("class_list") or []
    return {
        "predicted_class": classes[0] if classes else "unknown",
        "predicted_meta_class": None,
        "confidence": 0,  # routes to CLIP fallback
        "reasoning": reason,
        "pipeline_errors": [f"classify: {error}"],
    }


def _commit_best(state: AgentState, update: dict) -> dict:
    """On the retry pass, commit whichever attempt has the higher confidence
    (§2.8). The pre-retry snapshot includes its synthesized description so the
    stored/embedded text stays consistent with the committed classification."""
    first = state.get("first_attempt")
    if not state.get("used_retry") or not first:
        return update
    first_conf = int(first.get("confidence") or 0)
    new_conf = int(update.get("confidence") or 0)
    if first_conf <= new_conf:
        return update
    logger.info(
        "classify: retry produced confidence %d < first attempt's %d — keeping first attempt",
        new_conf,
        first_conf,
    )
    restored = {k: first.get(k) for k in _ATTEMPT_FIELDS}
    if update.get("pipeline_errors"):
        restored["pipeline_errors"] = update["pipeline_errors"]
    return restored


async def _call(prompt: str) -> dict:
    return await asyncio.to_thread(classify_structured, prompt)


async def classify(state: AgentState) -> dict:
    description = (state.get("synthesized_description") or "").strip()
    classes = state.get("effective_class_list") or state.get("class_list") or []
    class_descriptions = state.get("class_descriptions")
    retrieved = state.get("retrieved_context") or []

    # No visual evidence at all (every vLLM call failed): classifying an empty
    # description would produce confident nonsense — hand off to CLIP instead.
    if not description:
        return _commit_best(
            state,
            _failure(state, "No visual description was produced.", "empty description; deferring to CLIP"),
        )

    # ── Stage 1: classify among effective classes (meta-classes if clustered) ──
    try:
        raw = await _call(_build_prompt(description, classes, class_descriptions, retrieved))
    except Exception as exc:
        logger.warning("classify failed: %s", exc)
        return _commit_best(state, _failure(state, f"Classification failed: {exc}", str(exc)))

    parsed = _parse_result(raw, classes)
    if parsed is None:
        logger.warning("classify returned out-of-vocab class %r", raw.get("predicted_class"))
        return _commit_best(
            state,
            _failure(
                state,
                "Predicted class not in the provided taxonomy.",
                f"out-of-vocabulary class {raw.get('predicted_class')!r}",
            ),
        )

    update: dict = {**parsed, "predicted_meta_class": None}

    # ── Stage 2: refine the winning meta-class to an original class (§2.7) ──
    hierarchy = state.get("class_hierarchy") or {}
    if state.get("used_clustering") and hierarchy:
        meta = parsed["predicted_class"]
        members = _leaf_members(hierarchy, meta, state.get("class_list") or [])
        if not members:
            logger.warning("classify: meta-class %r has no valid members", meta)
            return _commit_best(
                state, _failure(state, "Meta-class could not be mapped to a class.", f"empty meta-class {meta!r}")
            )
        if len(members) == 1:
            update = {**update, "predicted_class": members[0], "predicted_meta_class": meta}
        else:
            group_note = (
                f"The image was first assigned to the broader group {meta!r}. "
                "Now pick the single best-fitting class within that group."
            )
            try:
                raw2 = await _call(
                    _build_prompt(description, members, class_descriptions, retrieved, group_note=group_note)
                )
            except Exception as exc:
                logger.warning("classify refinement failed: %s", exc)
                return _commit_best(state, _failure(state, f"Refinement failed: {exc}", f"refine: {exc}"))
            refined = _parse_result(raw2, members)
            if refined is None:
                logger.warning("classify refinement out-of-vocab: %r", raw2.get("predicted_class"))
                return _commit_best(
                    state,
                    _failure(
                        state,
                        "Refined class not in the meta-class group.",
                        f"refine out-of-vocabulary class {raw2.get('predicted_class')!r}",
                    ),
                )
            # Overall confidence is bounded by the weaker of the two stages.
            update = {
                **refined,
                "confidence": min(parsed["confidence"], refined["confidence"]),
                "predicted_meta_class": meta,
            }

    if update["confidence"] >= 4:
        update["alternative_classes"] = None
        update["ambiguity_reason"] = None
    return _commit_best(state, update)
