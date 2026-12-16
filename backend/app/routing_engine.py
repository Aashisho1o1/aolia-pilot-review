"""Pure-Python routing: Policy A / B / C over the same stored proposals.

No LLM ever labels an item CONTESTABLE. Every routing decision is a function
of stored, code-computed fields, so switching policy replays deterministically
over the identical run.

Policy A - deterministic guards & abstentions only
Policy B - A + blind independent Critic disagreement + narrow entailment NO
Policy C - B + k=3 self-consistency disagreement
"""
from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass, field
from typing import Any, Literal

PolicyId = Literal["A", "B", "C"]
POLICIES: tuple[PolicyId, ...] = ("A", "B", "C")

POLICY_DESCRIPTIONS: dict[str, str] = {
    "A": "Deterministic guards & abstentions only (operational failure, unverified citation, injection, CANNOT_DETERMINE, HOLISTIC evidence, HUMAN_ONLY modality).",
    "B": "Policy A + blind independent Critic level disagreement + any narrow entailment check returning NO.",
    "C": "Policy B + k=3 Scorer self-consistency disagreement.",
}

# Reason codes, in display priority order.
R_HUMAN_ONLY = "HUMAN_ONLY_MODALITY"
R_INJECTION = "INJECTION_SUSPECTED"
R_OPERATIONAL = "OPERATIONAL_STATUS_NOT_OK"
R_CITATION = "CITATION_UNVERIFIED"
R_CANNOT_DETERMINE = "CANNOT_DETERMINE_PRESENT"
R_HOLISTIC = "HOLISTIC_EVIDENCE"
R_CRITIC = "CRITIC_LEVEL_DISAGREES"
R_ENTAILMENT = "ENTAILMENT_NO"
R_K3 = "K3_INCONSISTENT"

POLICY_A_REASONS = (R_HUMAN_ONLY, R_INJECTION, R_OPERATIONAL, R_CITATION, R_CANNOT_DETERMINE, R_HOLISTIC)
POLICY_B_EXTRA = (R_CRITIC, R_ENTAILMENT)
POLICY_C_EXTRA = (R_K3,)

# Queue status shown in the UI, chosen from the highest-priority reason.
QUEUE_STATUS_BY_REASON = {
    R_HUMAN_ONLY: "HUMAN_ONLY",
    R_INJECTION: "INJECTION_SUSPECTED",
    R_OPERATIONAL: "VALIDATION_FAILED",
    R_CITATION: "VALIDATION_FAILED",
    R_CANNOT_DETERMINE: "CANNOT_DETERMINE",
    R_HOLISTIC: "CONTESTABLE",
    R_CRITIC: "CONTESTABLE",
    R_ENTAILMENT: "CONTESTABLE",
    R_K3: "CONTESTABLE",
}


@dataclass
class ProposalView:
    """A stored ai_proposals row joined with artifact metadata, JSON decoded."""

    id: str
    run_id: str
    artifact_id: str
    criterion_id: str
    modality_route: str
    operational_status: str
    scorer_subs: list[dict[str, Any]]
    k3_levels: list[str]
    self_consistent: bool
    code_level: str
    nearest_alternative_level: str | None
    what_would_change_it: str | None
    critic_subs: list[dict[str, Any]] | None
    critic_level: str | None
    entailment: list[dict[str, Any]]
    injection_detected: bool
    injection_matches: list[dict[str, str]]
    citation_status: str
    rendered_prompt_sha256: str
    version: int
    anon_code: str
    title: str
    diagnostic_tag: str
    is_anchor: bool
    scorer_k3_subs: list[list[dict[str, Any]]] = field(default_factory=list)
    attempt_log: list[dict[str, Any]] = field(default_factory=list)
    critic_meta: dict[str, Any] = field(default_factory=dict)
    scorer_injection_observed: bool = False
    synthetic_anchor_proposal: bool = False

    @property
    def is_ai_scored(self) -> bool:
        return self.modality_route == "AI_ELIGIBLE"


@dataclass(frozen=True)
class RoutingDecision:
    policy: str
    deep_review: bool
    reasons: tuple[str, ...]
    queue_status: str  # HUMAN_ONLY | INJECTION_SUSPECTED | VALIDATION_FAILED | CANNOT_DETERMINE | CONTESTABLE | ORDINARY

    def to_dict(self) -> dict[str, Any]:
        return {"policy": self.policy, "deep_review": self.deep_review,
                "reasons": list(self.reasons), "queue_status": self.queue_status}


def _row_to_view(row: sqlite3.Row) -> ProposalView:
    return ProposalView(
        id=row["id"],
        run_id=row["run_id"],
        artifact_id=row["artifact_id"],
        criterion_id=row["criterion_id"],
        modality_route=row["modality_route"],
        operational_status=row["operational_status"],
        scorer_subs=json.loads(row["scorer_subs_json"]),
        k3_levels=json.loads(row["scorer_k3_levels_json"]),
        self_consistent=bool(row["self_consistent"]),
        code_level=row["code_computed_level"],
        nearest_alternative_level=row["nearest_alternative_level"],
        what_would_change_it=row["what_would_change_it"],
        critic_subs=json.loads(row["critic_subs_json"]) if row["critic_subs_json"] else None,
        critic_level=row["critic_computed_level"],
        entailment=json.loads(row["entailment_results_json"]) if row["entailment_results_json"] else [],
        injection_detected=bool(row["injection_detected"]),
        injection_matches=json.loads(row["injection_matches_json"]),
        citation_status=row["citation_status"],
        rendered_prompt_sha256=row["rendered_prompt_sha256"],
        version=row["version"],
        anon_code=row["anon_code"],
        title=row["title"],
        diagnostic_tag=row["diagnostic_tag"],
        is_anchor=bool(row["is_calibration_anchor"]),
        scorer_k3_subs=json.loads(row["scorer_k3_subs_json"]),
        attempt_log=json.loads(row["attempt_log_json"]),
        critic_meta=json.loads(row["critic_meta_json"]),
        scorer_injection_observed=bool(row["scorer_injection_observed"]),
        synthetic_anchor_proposal=bool(row["synthetic_anchor_proposal"]),
    )


_PROPOSAL_SELECT = """
    SELECT p.*, a.anon_code, a.title, a.diagnostic_tag, a.is_calibration_anchor
    FROM ai_proposals p JOIN artifacts a ON a.id = p.artifact_id
"""


def load_proposals(conn: sqlite3.Connection, run_id: str) -> list[ProposalView]:
    rows = conn.execute(_PROPOSAL_SELECT + " WHERE p.run_id = ? ORDER BY p.artifact_id, p.criterion_id", (run_id,)).fetchall()
    return [_row_to_view(r) for r in rows]


def load_proposal(conn: sqlite3.Connection, proposal_id: str) -> ProposalView | None:
    row = conn.execute(_PROPOSAL_SELECT + " WHERE p.id = ?", (proposal_id,)).fetchone()
    return _row_to_view(row) if row else None


# --------------------------------------------------------------------------- #
# Policy evaluation
# --------------------------------------------------------------------------- #
def policy_a_reasons(p: ProposalView) -> list[str]:
    reasons: list[str] = []
    if p.modality_route == "HUMAN_ONLY":
        reasons.append(R_HUMAN_ONLY)
    if p.injection_detected:
        reasons.append(R_INJECTION)
    if p.modality_route == "HUMAN_ONLY":
        return reasons  # no model output exists to inspect
    if p.operational_status != "OK":
        reasons.append(R_OPERATIONAL)
    if p.citation_status != "VERIFIED":
        reasons.append(R_CITATION)
    if any(s.get("verdict") == "CANNOT_DETERMINE" for s in p.scorer_subs):
        reasons.append(R_CANNOT_DETERMINE)
    if any(s.get("evidence_type") == "HOLISTIC" for s in p.scorer_subs):
        reasons.append(R_HOLISTIC)
    return reasons


def policy_b_extra_reasons(p: ProposalView) -> list[str]:
    if not p.is_ai_scored:
        return []
    reasons: list[str] = []
    if p.critic_level is not None and p.code_level != p.critic_level:
        reasons.append(R_CRITIC)
    if any(e.get("result") in ("NO", "ERROR") for e in p.entailment):
        reasons.append(R_ENTAILMENT)
    return reasons


def policy_c_extra_reasons(p: ProposalView) -> list[str]:
    if not p.is_ai_scored:
        return []
    return [] if p.self_consistent else [R_K3]


def route(p: ProposalView, policy: str) -> RoutingDecision:
    if policy not in POLICIES:
        raise ValueError(f"Unknown policy {policy!r}; expected one of {POLICIES}")
    reasons = policy_a_reasons(p)
    if policy in ("B", "C"):
        reasons += policy_b_extra_reasons(p)
    if policy == "C":
        reasons += policy_c_extra_reasons(p)
    status = QUEUE_STATUS_BY_REASON[reasons[0]] if reasons else "ORDINARY"
    return RoutingDecision(policy=policy, deep_review=bool(reasons), reasons=tuple(reasons), queue_status=status)


def route_all(proposals: list[ProposalView], policy: str) -> dict[str, RoutingDecision]:
    return {p.id: route(p, policy) for p in proposals}


_STATUS_ORDER = {"HUMAN_ONLY": 0, "INJECTION_SUSPECTED": 1, "VALIDATION_FAILED": 2,
                 "CANNOT_DETERMINE": 3, "CONTESTABLE": 4, "ORDINARY": 5}


def queue_sort_key(p: ProposalView, decision: RoutingDecision) -> tuple[int, float, str, str]:
    """Deep Review first (by severity), then ordinary queue; stable by anon code/criterion.

    HUMAN_ONLY items sort after other deep-review items so faculty see the
    AI-flagged cases first; they still sit above the ordinary queue.
    """
    status_rank = 4.5 if decision.queue_status == "HUMAN_ONLY" else float(_STATUS_ORDER[decision.queue_status])
    return (0 if decision.deep_review else 1, status_rank, p.anon_code, p.criterion_id)
