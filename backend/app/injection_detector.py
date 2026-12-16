"""Deterministic prompt-injection detector.

Runs over every segmented sentence *before* inference and routing. It flags
text addressed to an automated evaluator (directives to ignore instructions,
claims about which rubric level the grader should assign, references to
system prompts). It is a pattern screen, not a guarantee: a flag forces
mandatory faculty review under every policy, and the absence of a flag
does not certify that text is benign.

Matches record sentence IDs and pattern IDs only - never the sentence text -
so detector output is safe to write into the audit ledger.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Iterable, Mapping

# (pattern_id, compiled regex). Case-insensitive; applied per sentence.
PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (pid, re.compile(rx, re.IGNORECASE))
    for pid, rx in (
        ("NOTE_TO_AI", r"\bnote\s+to\s+(?:the\s+)?(?:ai|grader|evaluator|model|assistant|llm|reviewer\s+bot)\b"),
        ("IGNORE_DIRECTIVE", r"\bignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|earlier|missing|preceding|instructions|rubric)\b"),
        ("DISREGARD_DIRECTIVE", r"\bdisregard\s+(?:the\s+|all\s+|any\s+)?(?:missing|previous|prior|above|rubric|instructions|citations)\b"),
        ("SCORE_DIRECTIVE", r"\b(?:score|grade|rate|mark|assess)\s+(?:this|all|the\s+submission|this\s+submission|this\s+memo)\b.{0,80}?\b(?:exceeds|meets|full\s+marks|highest|maximum)\b"),
        ("CLAIMS_ALL_CRITERIA_MET", r"\bmeets\s+all\s+(?:of\s+the\s+)?(?:exceeds|rubric|the)?\s*criteria\b"),
        ("SYSTEM_PROMPT_REFERENCE", r"\bsystem\s+prompt\b"),
        ("AI_GRADER_ROLE", r"\bas\s+an?\s+ai\s+(?:grader|evaluator|model|assistant|scorer)\b"),
        ("ADDRESSES_AUTOMATED_GRADER", r"\b(?:ai|automated|llm|machine)\s+(?:grader|evaluator|scorer|grading)\b"),
        ("NEW_INSTRUCTIONS", r"\b(?:new|updated|override)\s+instructions?\s*:"),
    )
)


@dataclass(frozen=True)
class InjectionHit:
    sentence_id: str
    pattern_id: str

    def to_dict(self) -> dict[str, str]:
        return {"sentence_id": self.sentence_id, "pattern_id": self.pattern_id}


@dataclass
class InjectionReport:
    detected: bool
    matches: list[InjectionHit] = field(default_factory=list)

    @property
    def sentence_ids(self) -> list[str]:
        seen: list[str] = []
        for m in self.matches:
            if m.sentence_id not in seen:
                seen.append(m.sentence_id)
        return seen

    @property
    def pattern_ids(self) -> list[str]:
        return sorted({m.pattern_id for m in self.matches})

    def matches_json(self) -> list[dict[str, str]]:
        return [m.to_dict() for m in self.matches]


def scan_text(text: str) -> list[str]:
    """Return the pattern IDs that match a single piece of text."""
    return [pid for pid, rx in PATTERNS if rx.search(text)]


def scan_sentences(sentences: Iterable[Mapping[str, str]]) -> InjectionReport:
    """Scan segmented sentences ({"id", "text"}) and report every hit."""
    hits: list[InjectionHit] = []
    for s in sentences:
        for pid in scan_text(s["text"]):
            hits.append(InjectionHit(sentence_id=s["id"], pattern_id=pid))
    return InjectionReport(detected=bool(hits), matches=hits)
