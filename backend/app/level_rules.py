"""Deterministic, faculty-authored rubric level rules.

The LLM never assigns a rubric level. It reports per-sub-criterion
observations (OBSERVED | NOT_OBSERVED | CANNOT_DETERMINE); this module turns
those observations into a level using the rule stored in the locked rubric.

Rule semantics (identical for every TEXT_ASSESSABLE criterion):
  1. Any sub-criterion missing, duplicated, unknown, or CANNOT_DETERMINE -> NEEDS_HUMAN
  2. Any REQUIRED sub-criterion NOT_OBSERVED                          -> DOES_NOT_MEET
  3. All REQUIRED and all EXCEEDS differentiators OBSERVED            -> EXCEEDS
  4. All REQUIRED OBSERVED, a differentiator NOT_OBSERVED              -> MEETS
"""
from __future__ import annotations

from typing import Any, Iterable, Literal, Mapping

Level = Literal["DOES_NOT_MEET", "MEETS", "EXCEEDS", "NEEDS_HUMAN"]
FinalLevel = Literal["DOES_NOT_MEET", "MEETS", "EXCEEDS"]

LEVEL_ORDER: dict[str, int] = {"DOES_NOT_MEET": 0, "MEETS": 1, "EXCEEDS": 2}
FINAL_LEVELS: tuple[str, ...] = ("DOES_NOT_MEET", "MEETS", "EXCEEDS")
VERDICTS: frozenset[str] = frozenset({"OBSERVED", "NOT_OBSERVED", "CANNOT_DETERMINE"})


def level_rank(level: str) -> int | None:
    """Ordinal rank for a final level; None for NEEDS_HUMAN or unknown."""
    return LEVEL_ORDER.get(level)


def meets_benchmark(level: str, benchmark: str = "MEETS") -> bool | None:
    """True/False if level is at/above benchmark; None if level is not a final level."""
    r = level_rank(level)
    if r is None:
        return None
    return r >= LEVEL_ORDER[benchmark]


def _verdict_map(sub_judgments: Iterable[Mapping[str, Any]]) -> tuple[dict[str, str], bool]:
    """Return {sub_criterion_id: verdict} and whether duplicates/bad verdicts were seen."""
    verdicts: dict[str, str] = {}
    malformed = False
    for sj in sub_judgments:
        sid = sj.get("sub_criterion_id")
        verdict = sj.get("verdict")
        if not isinstance(sid, str) or verdict not in VERDICTS or sid in verdicts:
            malformed = True
            continue
        verdicts[sid] = verdict
    return verdicts, malformed


def compute_level(criterion: Mapping[str, Any], sub_judgments: Iterable[Mapping[str, Any]] | None) -> Level:
    """Compute a rubric level from sub-judgments using the criterion's locked rule.

    ``criterion`` is one entry of ``rubric_json["criteria"]``. ``sub_judgments``
    are dicts with at least ``sub_criterion_id`` and ``verdict``. Passing
    ``None`` (e.g. a VALIDATION_FAILED output) yields NEEDS_HUMAN.
    """
    if criterion.get("modality") != "TEXT_ASSESSABLE" or sub_judgments is None:
        return "NEEDS_HUMAN"

    rule = criterion["level_rule"]
    required: list[str] = list(rule["required"])
    differentiators: list[str] = list(rule["exceeds_differentiators"])
    expected = set(required) | set(differentiators)

    verdicts, malformed = _verdict_map(sub_judgments)
    if malformed or set(verdicts) != expected:
        return "NEEDS_HUMAN"
    if any(v == "CANNOT_DETERMINE" for v in verdicts.values()):
        return "NEEDS_HUMAN"
    if any(verdicts[s] == "NOT_OBSERVED" for s in required):
        return "DOES_NOT_MEET"
    if all(verdicts[s] == "OBSERVED" for s in differentiators):
        return "EXCEEDS"
    return "MEETS"


def explain_level(criterion: Mapping[str, Any], sub_judgments: Iterable[Mapping[str, Any]] | None) -> str:
    """Human-readable trace of which rule branch fired (shown in the UI level box)."""
    level = compute_level(criterion, sub_judgments)
    rule_id = criterion.get("level_rule", {}).get("rule_id", "n/a")
    if sub_judgments is None:
        return f"{rule_id}: no valid model output -> NEEDS_HUMAN"
    verdicts, _ = _verdict_map(sub_judgments)
    parts = ", ".join(f"{k}={v}" for k, v in sorted(verdicts.items()))
    return f"{rule_id}: [{parts}] -> {level}"


def find_criterion(rubric: Mapping[str, Any], criterion_id: str) -> Mapping[str, Any]:
    for c in rubric["criteria"]:
        if c["criterion_id"] == criterion_id:
            return c
    raise KeyError(f"Criterion {criterion_id} not in rubric {rubric.get('rubric_id')}")
