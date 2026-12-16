"""Deterministic section & sentence segmentation plus canonical hashing.

Every artifact is split once, at ingest, into immutable numbered sentences
(S1..Sn) grouped under named sections. Models cite these IDs instead of
re-typing student text, which eliminates quote drift and silent "grammar
correction" of non-native writers.

The splitter is intentionally simple and fully deterministic: the same raw
text always yields the same sentence list and the same content hash.
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from typing import Any

# Section header lines look like: "Section 2: Evidence & Analysis"
SECTION_HEADER_RE = re.compile(r"^Section\s+(\d+)\s*:\s*(.+?)\s*$")

# Stable short IDs for the three rubric-expected sections.
SECTION_ID_BY_NUMBER: dict[int, str] = {1: "S_CTX", 2: "S_EVD", 3: "S_REC"}

# Tokens that end in a period but do not end a sentence.
ABBREVIATIONS: frozenset[str] = frozenset(
    {
        "mr", "mrs", "ms", "dr", "prof", "inc", "ltd", "co", "corp", "vs",
        "etc", "e.g", "i.e", "u.s", "u.k", "st", "no", "fig", "approx", "dept",
        "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct",
        "nov", "dec",
    }
)

_TERMINATORS = ".!?"
_CLOSERS = "\"')]”’"
_OPENERS = "\"'([“‘"


class SegmentationError(ValueError):
    """Raised when raw artifact text cannot be segmented deterministically."""


@dataclass(frozen=True)
class Sentence:
    id: str
    section_id: str
    text: str

    def to_dict(self) -> dict[str, str]:
        return {"id": self.id, "section_id": self.section_id, "text": self.text}


@dataclass
class Section:
    section_id: str
    title: str
    sentence_ids: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {"section_id": self.section_id, "title": self.title, "sentence_ids": list(self.sentence_ids)}


@dataclass
class SegmentedArtifact:
    sections: list[Section]
    sentences: list[Sentence]
    content_sha256: str

    def sections_json(self) -> list[dict[str, Any]]:
        return [s.to_dict() for s in self.sections]

    def sentences_json(self) -> list[dict[str, str]]:
        return [s.to_dict() for s in self.sentences]


# --------------------------------------------------------------------------- #
# Hashing helpers (shared by rubric locking, prompts, and the audit ledger)
# --------------------------------------------------------------------------- #
def canonical_json(obj: Any) -> str:
    """Canonical JSON: sorted keys, no insignificant whitespace, UTF-8 preserved."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_hex(data: str | bytes) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def sha256_canonical(obj: Any) -> str:
    return sha256_hex(canonical_json(obj))


# --------------------------------------------------------------------------- #
# Sentence splitting
# --------------------------------------------------------------------------- #
def _normalize_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _is_abbreviation(body: str, end: int) -> bool:
    """True if the period at index ``end`` terminates a known abbreviation or an initial."""
    start = end
    while start > 0 and not body[start - 1].isspace() and body[start - 1] not in _OPENERS:
        start -= 1
    token = body[start:end].lower()
    if token in ABBREVIATIONS:
        return True
    # Single-letter initial such as "J." (but not a number like "7.")
    return len(token) == 1 and token.isalpha()


def split_sentences(body: str) -> list[str]:
    """Split one section body into sentences.

    A boundary is a terminator (. ! ?) optionally followed by closing quotes or
    brackets, then whitespace, then an uppercase letter, digit, or opening
    bracket/quote. Decimals (2.7) and known abbreviations never split.
    """
    text = _normalize_ws(body)
    if not text:
        return []
    sentences: list[str] = []
    start = 0
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in _TERMINATORS:
            j = i + 1
            while j < n and text[j] in _CLOSERS:
                j += 1
            if j < n and text[j] == " ":
                k = j + 1
                nxt = text[k] if k < n else ""
                starts_new = nxt.isupper() or nxt.isdigit() or nxt in _OPENERS or nxt == "$"
                if starts_new and not (ch == "." and _is_abbreviation(text, i)):
                    sentences.append(text[start:j].strip())
                    start = k
                    i = k
                    continue
            i = j
            continue
        i += 1
    tail = text[start:].strip()
    if tail:
        sentences.append(tail)
    return sentences


def segment_artifact(raw_text: str) -> SegmentedArtifact:
    """Segment raw memo text into sections and globally numbered sentences.

    Raw text must start with a ``Section N: Title`` header line. Sentence IDs
    are numbered continuously across sections (S1..Sn).
    """
    sections: list[Section] = []
    bodies: list[list[str]] = []
    for line in raw_text.splitlines():
        m = SECTION_HEADER_RE.match(line.strip())
        if m:
            number = int(m.group(1))
            section_id = SECTION_ID_BY_NUMBER.get(number, f"S_X{number}")
            if any(s.section_id == section_id for s in sections):
                raise SegmentationError(f"Duplicate section header for {section_id}")
            sections.append(Section(section_id=section_id, title=f"Section {number}: {m.group(2)}"))
            bodies.append([])
            continue
        if not line.strip():
            continue
        if not sections:
            raise SegmentationError("Artifact text must begin with a 'Section N: Title' header.")
        bodies[-1].append(line)

    if not sections:
        raise SegmentationError("No section headers found.")

    sentences: list[Sentence] = []
    counter = 0
    for section, body_lines in zip(sections, bodies):
        for sent in split_sentences(" ".join(body_lines)):
            counter += 1
            sid = f"S{counter}"
            sentences.append(Sentence(id=sid, section_id=section.section_id, text=sent))
            section.sentence_ids.append(sid)

    return SegmentedArtifact(
        sections=sections,
        sentences=sentences,
        content_sha256=sha256_hex(raw_text),
    )


def render_numbered(sections: list[dict[str, Any]], sentences: list[dict[str, str]]) -> str:
    """Render an artifact as the numbered, section-tagged text models see.

    Example::

        ## [S_CTX] Section 1: Organizational Context & Problem
        [S1] Riverside Regional Health operates ...
    """
    by_id = {s["id"]: s for s in sentences}
    lines: list[str] = []
    for sec in sections:
        lines.append(f"## [{sec['section_id']}] {sec['title']}")
        for sid in sec["sentence_ids"]:
            lines.append(f"[{sid}] {by_id[sid]['text']}")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"
