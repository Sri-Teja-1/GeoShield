"""decide_cluster + cluster nodes (ARCHITECTURE.md §2.3).

``decide_cluster`` is pure logic: it picks a strategy by class count (none for
2-9, hierarchical_d1 for 10-25, hierarchical_d2 for 26+) and, when ``none``, sets
``effective_class_list`` directly so the conditional edge skips clustering.

``cluster`` generates coarse meta-classes via the LLM and writes their names to
``effective_class_list`` (the classifier then distinguishes a few well-separated
groups instead of dozens of fine classes). Results are cached by
(class_list_hash, strategy). For ``hierarchical_d2`` it recurses one level inside
large meta-classes. On LLM failure it degrades to no clustering (§4.3.4).
"""

from __future__ import annotations

import asyncio
import logging

from agent.state import AgentState
from services.llm import classify_structured

logger = logging.getLogger(__name__)

_D1_MIN = 10  # 10-25 classes
_D2_MIN = 26  # 26+ classes
_D2_SUBGROUP_MIN = 6  # recurse into a meta-class only if it has this many members

# In-memory cache keyed by (class_list_hash, strategy). The same taxonomy is
# often reused across images, so this avoids re-clustering on every request.
_CACHE: dict[tuple[str, str], dict] = {}


async def decide_cluster(state: AgentState) -> dict:
    count = len(state.get("class_list") or [])
    if count >= _D2_MIN:
        strategy = "hierarchical_d2"
    elif count >= _D1_MIN:
        strategy = "hierarchical_d1"
    else:
        strategy = "none"

    out: dict = {"clustering_strategy": strategy}
    if strategy == "none":
        out["effective_class_list"] = state.get("class_list") or []
        out["used_clustering"] = False
    logger.info("decide_cluster: %d classes -> %s", count, strategy)
    return out


def _llm_group(classes: list[str]) -> dict[str, list[str]]:
    """One structured LLM call: partition classes into non-overlapping meta-classes.
    Output is validated by ``_canonicalize_groups`` before use."""
    prompt = (
        "Group the following land-use classes into a small set (ideally 3-7) of "
        "non-overlapping, coarser meta-classes. Every class must belong to exactly "
        "one meta-class.\n\n"
        f"Classes: {classes}\n\n"
        'Return JSON only: {"meta_classes": [{"name": "<meta-class name>", '
        '"members": ["<class>", ...]}]}'
    )
    result = classify_structured(prompt)
    groups: dict[str, list[str]] = {}
    for meta in result.get("meta_classes", []):
        name = str(meta.get("name", "")).strip()
        members = [str(m).strip() for m in meta.get("members", []) if str(m).strip()]
        if name:
            groups[name] = members
    return _canonicalize_groups(groups, classes)


def _canonicalize_groups(groups: dict[str, list[str]], classes: list[str]) -> dict[str, list[str]]:
    """Enforce the partition contract on LLM output: members are canonicalized to
    the caller's casing, hallucinated names are dropped, a class claimed by two
    meta-classes stays with the first, and any class the LLM forgot becomes its
    own singleton meta-class (so no user class can silently disappear)."""
    by_lower = {c.lower(): c for c in classes}
    assigned: set[str] = set()
    clean: dict[str, list[str]] = {}
    for name, members in groups.items():
        keep: list[str] = []
        for m in members:
            canon = by_lower.get(m.lower())
            if canon and canon not in assigned:
                assigned.add(canon)
                keep.append(canon)
        if keep:
            clean[name] = keep
    for c in classes:
        if c not in assigned:
            clean[c] = [c]
    return clean


async def cluster(state: AgentState) -> dict:
    classes = state.get("class_list") or []
    strategy = state.get("clustering_strategy", "none")
    cache_key = (state.get("class_list_hash", ""), strategy)

    if cache_key in _CACHE:
        cached = _CACHE[cache_key]
        logger.info("cluster: cache hit for %s", cache_key)
        return {
            "effective_class_list": cached["effective_class_list"],
            "class_hierarchy": cached["hierarchy"],
            "used_clustering": True,
        }

    try:
        groups = await asyncio.to_thread(_llm_group, classes)
        if len(groups) < 2:
            # 0 = the LLM returned nothing usable; 1 = it lumped everything into
            # one bucket, which gives the classifier no separation benefit.
            raise ValueError(f"LLM produced {len(groups)} usable meta-class(es)")

        if strategy == "hierarchical_d2":
            hierarchy: dict = {}
            for meta, members in groups.items():
                if len(members) >= _D2_SUBGROUP_MIN:
                    sub = await asyncio.to_thread(_llm_group, members)
                    hierarchy[meta] = sub or {meta: members}
                else:
                    hierarchy[meta] = {meta: members}
        else:
            hierarchy = groups

        effective = list(groups.keys())  # classifier picks among top-level meta-classes
        _CACHE[cache_key] = {"effective_class_list": effective, "hierarchy": hierarchy}
        logger.info("cluster: %d classes -> %d meta-classes (%s)", len(classes), len(effective), strategy)
        return {"effective_class_list": effective, "class_hierarchy": hierarchy, "used_clustering": True}

    except Exception as exc:  # §4.3.4: degrade to no clustering
        logger.warning("cluster failed, using original class list: %s", exc)
        return {
            "clustering_strategy": "none",
            "effective_class_list": classes,
            "used_clustering": False,
            "pipeline_errors": [f"cluster: {exc}"],
        }
