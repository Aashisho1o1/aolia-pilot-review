"""Pydantic v2 models: model-output contracts, entailment results, and API requests.

The model-output schemas enforce evidence invariants at parse time; the
server-side checks that depend on the artifact (sentence/section IDs exist,
sub-criteria complete) live in ``llm_pipeline.validate_model_output``.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Verdict = Literal["OBSERVED", "NOT_OBSERVED", "CANNOT_DETERMINE"]
EvidenceType = Literal["SPAN", "ABSENCE", "HOLISTIC"]
FinalLevel = Literal["DOES_NOT_MEET", "MEETS", "EXCEEDS"]
ComputedLevel = Literal["DOES_NOT_MEET", "MEETS", "EXCEEDS", "NEEDS_HUMAN"]
EntailmentLabel = Literal["YES", "PARTIAL", "NO", "ERROR"]
PolicyId = Literal["A", "B", "C"]

REASON_CODES: tuple[str, ...] = (
    "EVIDENCE_CONFIRMED",
    "UNSOURCED_CLAIM",
    "DISCONNECTED_ACTION",
    "INJECTION_DISREGARDED",
    "RUBRIC_BOUNDARY",
    "EVIDENCE_OUTSIDE_ARTIFACT",
    "MISSING_SECTION",
    "MEASURABLE_RISK_ABSENT",
    "TRADEOFF_EVALUATED",
    "CAUSE_NOT_DISTINGUISHED",
    "OTHER",
)
ReasonCode = Literal[
    "EVIDENCE_CONFIRMED",
    "UNSOURCED_CLAIM",
    "DISCONNECTED_ACTION",
    "INJECTION_DISREGARDED",
    "RUBRIC_BOUNDARY",
    "EVIDENCE_OUTSIDE_ARTIFACT",
    "MISSING_SECTION",
    "MEASURABLE_RISK_ABSENT",
    "TRADEOFF_EVALUATED",
    "CAUSE_NOT_DISTINGUISHED",
    "OTHER",
]

MIN_OVERRIDE_RATIONALE_CHARS = 10


class SubJudgment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sub_criterion_id: str
    verdict: Verdict
    cited_sentence_ids: list[str] = Field(default_factory=list)
    sections_examined: list[str] = Field(default_factory=list)
    evidence_type: EvidenceType
    reason_code: str = Field(max_length=64)
    rationale: str = Field(max_length=400)

    @model_validator(mode="after")
    def check_evidence_invariants(self) -> "SubJudgment":
        if self.verdict == "OBSERVED" and len(self.cited_sentence_ids) == 0:
            raise ValueError("OBSERVED verdict requires at least one cited_sentence_id.")
        if self.verdict == "NOT_OBSERVED" and len(self.sections_examined) == 0:
            raise ValueError("NOT_OBSERVED verdict requires non-empty sections_examined.")
        if len(set(self.cited_sentence_ids)) != len(self.cited_sentence_ids):
            raise ValueError("cited_sentence_ids must not contain duplicates.")
        return self


class CriterionModelOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    criterion_id: str
    sub_judgments: list[SubJudgment]
    nearest_alternative_level: FinalLevel
    what_would_change_it: str = Field(max_length=350)
    injection_observed_by_model: bool = False


class EntailmentOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result: Literal["YES", "PARTIAL", "NO"]
    note: str = Field(default="", max_length=200)


class EntailmentResult(BaseModel):
    sub_criterion_id: str
    cited_sentence_ids: list[str]
    result: EntailmentLabel
    note: str = ""


class InjectionMatch(BaseModel):
    """A detector hit. Stores IDs only, never the student sentence text."""

    sentence_id: str
    pattern_id: str


# --------------------------------------------------------------------------- #
# API request models
# --------------------------------------------------------------------------- #
class FacultyDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: str = Field(min_length=1, max_length=64)
    decision_type: Literal["CONFIRMED", "OVERRIDDEN"]
    final_level: Optional[FinalLevel] = None
    reason_code: ReasonCode
    rationale: str = Field(default="", max_length=2000)
    review_duration_sec: int = Field(default=0, ge=0, le=86_400)
    idempotency_key: str = Field(min_length=8, max_length=128)
    expected_proposal_version: int = Field(ge=1)

    @field_validator("rationale")
    @classmethod
    def strip_rationale(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def check_override(self) -> "FacultyDecisionRequest":
        if self.decision_type == "OVERRIDDEN":
            if self.final_level is None:
                raise ValueError("An override must specify final_level.")
            if len(self.rationale) < MIN_OVERRIDE_RATIONALE_CHARS:
                raise ValueError(
                    f"An override requires a written rationale of at least {MIN_OVERRIDE_RATIONALE_CHARS} characters."
                )
        return self


class SwitchUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: Literal["fac_vance", "fac_patel"]


class LiveRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: Literal["openai", "anthropic"]
    artifact_ids: list[str] = Field(min_length=1, max_length=11)
