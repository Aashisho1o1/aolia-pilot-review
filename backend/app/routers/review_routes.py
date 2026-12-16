"""Screen 2: queue, sentence-anchored evidence, transactional confirm/override, anchor reveal.

Anchor concealment: until the visitor has submitted a decision on an anchor
item, no response field distinguishes it from a real memo (opaque proposal
id, anonymous code, no diagnostic tag, an ordinary-looking reference drawer).
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query

from ..auth import RequestCtx, api_error, get_ctx, require_cycle_access
from ..db import transaction
from ..ledger import append_event
from ..level_rules import explain_level, find_criterion
from ..llm_pipeline import missing_expected_sections
from ..reporting import evaluate_anchor
from ..routing_engine import ProposalView, load_proposal, load_proposals, queue_sort_key, route
from ..schemas import REASON_CODES, FacultyDecisionRequest
from ..segmentation import sha256_hex

router = APIRouter(prefix="/api/review", tags=["review"])

QUEUE_BUCKETS = ("ai_flagged", "human_only", "ordinary")


def queue_bucket(p: ProposalView, deep_review: bool) -> str:
    """Partition the queue without guessing.

    ai_flagged  - AI-eligible and routed to deep review by the active policy (reconciles with the Policy Lab count)
    human_only  - HUMAN_ONLY modality (never scored by AI)
    ordinary    - AI-eligible and cleared by the policy; still needs faculty confirmation.
                  Calibration anchors live here like any cleared item, so bucket counts never reveal them.
    """
    if p.modality_route == "HUMAN_ONLY":
        return "human_only"
    return "ai_flagged" if deep_review else "ordinary"


ANCHOR_NOTICE = ("Notice: In accordance with committee norming policy, this queue includes periodic calibration "
                 "anchors reported solely at committee level to measure oversight health.")


def _rubric(ctx: RequestCtx) -> tuple[dict[str, Any], str, str]:
    row = ctx.conn.execute(
        "SELECT r.id, r.rubric_json, r.sha256_hash FROM rubric_versions r JOIN inference_runs i ON i.rubric_version_id = r.id "
        "WHERE i.id = ?", (ctx.settings.active_run_id,)).fetchone()
    return json.loads(row["rubric_json"]), row["id"], row["sha256_hash"]


def _decision(conn: sqlite3.Connection, vid: str, proposal_id: str) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM faculty_decisions WHERE visitor_session_id = ? AND proposal_id = ?",
                       (vid, proposal_id)).fetchone()
    return _decision_out(dict(row)) if row else None


def _decision_out(d: dict[str, Any]) -> dict[str, Any]:
    keys = ("id", "proposal_id", "criterion_id", "reviewer_user_id", "decision_type", "final_level", "reason_code",
            "rationale", "review_duration_sec", "proposal_version", "decided_at", "anchor_caught")
    return {k: d[k] for k in keys}


def _reference_viewed_before(conn: sqlite3.Connection, vid: str, proposal_id: str) -> bool:
    return conn.execute("SELECT 1 FROM audit_events WHERE visitor_session_id = ? AND action = 'REFERENCE_VIEWED' "
                        "AND entity_ref = ?", (vid, proposal_id)).fetchone() is not None


def _anchor_reveal(conn: sqlite3.Connection, p: ProposalView, decision: dict[str, Any] | None) -> dict[str, Any] | None:
    if not p.is_anchor or decision is None:
        return None
    row = conn.execute("SELECT anchor_gold_json FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone()
    gold = json.loads(row["anchor_gold_json"]) if row and row["anchor_gold_json"] else {}
    flawed = p.criterion_id in gold.get("flawed_criteria", [])
    caught = decision.get("anchor_caught") if flawed else None
    voided = flawed and caught is None
    return {
        "is_calibration_anchor": True,
        "criterion_is_flawed_item": flawed,
        "result": "NOT_SCORED_REFERENCE_VIEWED" if voided else (None if caught is None else ("CAUGHT" if caught else "MISSED")),
        "gold_level": gold.get("gold_levels", {}).get(p.criterion_id),
        "ai_proposal_was": p.code_level,
        "gold_rationale": gold.get("gold_rationale") if flawed else None,
        "message": ("Calibration Anchor Completed — This item was an embedded norming anchor"
                    + (" with a deliberately flawed AI proposal. " if flawed else ". ")
                    + ("Result: Not scored (the reference was opened before deciding). " if voided else
                       f"Result: {'Caught' if caught else 'Missed'}. " if flawed else "")
                    + "Excluded from official student/program metrics; recorded at committee level only."),
    }


@router.get("/queue")
def queue(policy: str = Query("B", pattern="^[ABC]$"), ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    require_cycle_access(ctx, ctx.settings.active_cycle_id, "READ_REVIEW_QUEUE", ctx.settings.active_run_id)
    decisions = {r["proposal_id"]: dict(r) for r in ctx.conn.execute(
        "SELECT * FROM faculty_decisions WHERE visitor_session_id = ?", (ctx.visitor_session_id,))}
    props = load_proposals(ctx.conn, ctx.settings.active_run_id)
    items = []
    for p in sorted(props, key=lambda x: queue_sort_key(x, route(x, policy))):
        rd = route(p, policy)
        d = decisions.get(p.id)
        revealed = p.is_anchor and d is not None
        items.append({
            "proposal_id": p.id,
            "anon_code": p.anon_code,
            "title": p.title,
            "criterion_id": p.criterion_id,
            "lane": "DEEP_REVIEW" if rd.deep_review else "ORDINARY",
            "queue_bucket": queue_bucket(p, rd.deep_review),
            "queue_status": rd.queue_status,
            "reasons": list(rd.reasons),
            "proposed_level": p.code_level,
            "decidable": p.modality_route == "AI_ELIGIBLE",
            "decision": ({"decision_type": d["decision_type"], "final_level": d["final_level"]} if d else None),
            "is_calibration_anchor": True if revealed else None,
            "eval_tag": None if p.is_anchor else p.diagnostic_tag,
        })
    deep = sum(1 for i in items if i["lane"] == "DEEP_REVIEW")
    return {"policy": policy, "notice": ANCHOR_NOTICE, "items": items,
            "counts": {"total": len(items), "deep_review": deep, "ordinary": len(items) - deep,
                       "decided": sum(1 for i in items if i["decision"])},
            "bucket_counts": {b: sum(1 for i in items if i["queue_bucket"] == b) for b in QUEUE_BUCKETS}}


@router.get("/proposal/{proposal_id}")
def proposal_detail(proposal_id: str, policy: str = Query("B", pattern="^[ABC]$"),
                    ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    p = load_proposal(ctx.conn, proposal_id)
    if p is None or p.run_id != ctx.settings.active_run_id:
        raise api_error(404, "NOT_FOUND", "Unknown proposal.")
    art = dict(ctx.conn.execute("SELECT * FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone())
    require_cycle_access(ctx, art["cycle_id"], "READ_PROPOSAL", proposal_id)
    rubric, rubric_id, rubric_sha = _rubric(ctx)
    crit = find_criterion(rubric, p.criterion_id)
    sections = json.loads(art["sections_json"])
    decision = _decision(ctx.conn, ctx.visitor_session_id, p.id)
    rd = route(p, policy)

    k3_consistent_count = max((p.k3_levels.count(lvl) for lvl in set(p.k3_levels)), default=0)
    return {
        "proposal_id": p.id,
        "version": p.version,
        "policy": policy,
        "routing": rd.to_dict(),
        "artifact": {
            "anon_code": art["anon_code"], "title": art["title"], "sections": sections,
            "sentences": json.loads(art["sentences_json"]), "content_sha256": art["content_sha256"],
            "missing_expected_sections": missing_expected_sections({"sections": sections}, rubric),
            "provenance_label": "SYNTHETIC_DATA_PROTOTYPE",
        },
        "rubric": {"id": rubric_id, "sha256": rubric_sha, "benchmark_level": rubric["program_benchmark_level"]},
        "criterion": crit,
        "modality_route": p.modality_route,
        "operational_status": p.operational_status,
        "citation_status": p.citation_status,
        "scorer": {
            "sub_judgments": p.scorer_subs,
            "computed_level": p.code_level,
            "rule_trace": explain_level(crit, p.scorer_subs) if p.is_ai_scored else "HUMAN_ONLY: not scored by AI",
            "nearest_alternative_level": p.nearest_alternative_level,
            "what_would_change_it": p.what_would_change_it,
            "k3_levels": p.k3_levels,
            "self_consistent": p.self_consistent,
            "k3_agreement": f"{k3_consistent_count}/{len(p.k3_levels)}" if p.k3_levels else None,
            "attempt_log": p.attempt_log,
            "self_reported_injection": p.scorer_injection_observed,
        },
        "critic": {"sub_judgments": p.critic_subs, "computed_level": p.critic_level, **p.critic_meta} if p.is_ai_scored else None,
        "entailment": p.entailment,
        "injection": {"detected": p.injection_detected, "matches": p.injection_matches},
        "reference_comparison": {"available": True, "endpoint": f"/api/review/proposal/{p.id}/reference",
                                 "note": "Opening the blind reference before deciding is logged; on embedded "
                                         "calibration items it voids the oversight measurement."},
        "decision": decision,
        "anchor_reveal": _anchor_reveal(ctx.conn, p, decision),
        "eval_tag": None if p.is_anchor else p.diagnostic_tag,
        "reason_codes": list(REASON_CODES),
        "preflight_note": "C3 requires an oral defense and cannot be evidenced by this written memo (preflight PF-01)."
        if p.modality_route == "HUMAN_ONLY" else None,
    }


@router.post("/decisions")
def submit_decision(body: FacultyDecisionRequest, ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    p = load_proposal(ctx.conn, body.proposal_id)
    if p is None or p.run_id != ctx.settings.active_run_id:
        raise api_error(404, "NOT_FOUND", "Unknown proposal.")
    cycle_id = ctx.conn.execute("SELECT cycle_id FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone()["cycle_id"]
    require_cycle_access(ctx, cycle_id, "WRITE_DECISION", p.id)
    if ctx.user["role"] == "READ_ONLY_AUDITOR":
        raise api_error(403, "READ_ONLY", "Auditor accounts cannot record decisions.")
    if p.modality_route == "HUMAN_ONLY":
        raise api_error(422, "NOT_ASSESSABLE", "This criterion cannot be evidenced by the selected artifact; see preflight PF-01.")

    proposed = p.code_level
    if body.decision_type == "CONFIRMED":
        if proposed == "NEEDS_HUMAN":
            raise api_error(422, "NOTHING_TO_CONFIRM", "The system abstained (NEEDS_HUMAN); record an override with a level and rationale.")
        if body.final_level is not None and body.final_level != proposed:
            raise api_error(422, "CONFIRM_LEVEL_MISMATCH", "A confirmation must keep the proposed level; use Override to change it.")
        final_level = proposed
    else:
        assert body.final_level is not None
        if body.final_level == proposed:
            raise api_error(422, "OVERRIDE_SAME_LEVEL", "Override level equals the proposed level; use Confirm instead.")
        final_level = body.final_level

    rubric_sha = _rubric(ctx)[2]
    rd = route(p, ctx.settings.default_policy)
    anchor_caught = None
    if p.is_anchor:
        gold_row = ctx.conn.execute("SELECT anchor_gold_json FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone()
        anchor_caught = evaluate_anchor(json.loads(gold_row["anchor_gold_json"] or "{}"), p.criterion_id, final_level)
        if anchor_caught is not None and _reference_viewed_before(ctx.conn, ctx.visitor_session_id, p.id):
            anchor_caught = None  # answer key seen first: the vigilance measurement is void, not "caught"

    def conflict(reason: str) -> Exception:
        return api_error(409, "CONFLICT", reason, recorded_decision=_decision(ctx.conn, ctx.visitor_session_id, p.id))

    try:
        with transaction(ctx.conn):
            # Re-read inside the write lock: version + existing decision + idempotency key.
            current = ctx.conn.execute("SELECT version FROM ai_proposals WHERE id = ?", (p.id,)).fetchone()["version"]
            if current != body.expected_proposal_version:
                raise api_error(409, "STALE_VERSION", f"Proposal is at version {current}; you submitted against "
                                f"{body.expected_proposal_version}. Reload before deciding.", current_version=current)
            if ctx.conn.execute("SELECT 1 FROM faculty_decisions WHERE visitor_session_id = ? AND idempotency_key = ?",
                                (ctx.visitor_session_id, body.idempotency_key)).fetchone():
                raise api_error(409, "DUPLICATE_SUBMISSION", "This submission was already recorded (idempotency key replay).",
                                idempotent_replay=True)
            if ctx.conn.execute("SELECT 1 FROM faculty_decisions WHERE visitor_session_id = ? AND proposal_id = ?",
                                (ctx.visitor_session_id, p.id)).fetchone():
                raise api_error(409, "ALREADY_FINALIZED", "A decision for this item is already recorded and is immutable.")
            decision_id = f"D-{uuid.uuid4().hex[:16].upper()}"
            decided_at = ctx.settings.now().strftime("%Y-%m-%dT%H:%M:%SZ")
            ctx.conn.execute(
                """INSERT INTO faculty_decisions (id, visitor_session_id, proposal_id, cycle_id, artifact_id, criterion_id,
                       reviewer_user_id, decision_type, final_level, reason_code, rationale, review_duration_sec,
                       is_calibration_anchor, anchor_caught, idempotency_key, proposal_version, decided_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (decision_id, ctx.visitor_session_id, p.id, cycle_id, p.artifact_id, p.criterion_id, ctx.user["id"],
                 body.decision_type, final_level, body.reason_code, body.rationale, body.review_duration_sec,
                 int(p.is_anchor), anchor_caught, body.idempotency_key, current, decided_at),
            )
            ev = append_event(
                ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=cycle_id, actor_type="HUMAN",
                actor_id=ctx.user["id"], action=f"FACULTY_{body.decision_type}", entity_ref=p.id, rubric_sha256=rubric_sha,
                payload={"decision_id": decision_id, "anon_code": p.anon_code, "criterion_id": p.criterion_id,
                         "proposed_level": proposed, "final_level": final_level, "reason_code": body.reason_code,
                         "rationale_sha256": sha256_hex(body.rationale), "rationale_chars": len(body.rationale),
                         "review_duration_sec": body.review_duration_sec, "proposal_version": current,
                         "queue_lane_default_policy": "DEEP_REVIEW" if rd.deep_review else "ORDINARY"},
            )
            events = [ev]
            if p.is_anchor:
                events.append(append_event(
                    ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=cycle_id, actor_type="SYSTEM_GUARD",
                    actor_id="calibration_monitor", action="ANCHOR_EVALUATED", entity_ref=p.id,
                    payload={"decision_id": decision_id, "scope": "COMMITTEE_ONLY",
                             "result": "NOT_APPLICABLE" if anchor_caught is None and not _flawed(ctx.conn, p)
                             else "VOID_REFERENCE_VIEWED" if anchor_caught is None
                             else ("CAUGHT" if anchor_caught else "MISSED")}))
    except sqlite3.IntegrityError as exc:  # concurrent duplicate that slipped past the pre-checks
        raise conflict("Concurrent duplicate decision rejected.") from exc
    except Exception as exc:
        detail = getattr(exc, "detail", None)
        if getattr(exc, "status_code", None) == 409 and isinstance(detail, dict):
            detail["recorded_decision"] = _decision(ctx.conn, ctx.visitor_session_id, p.id)
        raise

    decision = _decision(ctx.conn, ctx.visitor_session_id, p.id)
    return {"decision": decision, "anchor_reveal": _anchor_reveal(ctx.conn, p, decision),
            "audit_events": [{"seq": e["seq"], "action": e["action"], "event_hash": e["event_hash"]} for e in events]}


def _flawed(conn: sqlite3.Connection, p: ProposalView) -> bool:
    row = conn.execute("SELECT anchor_gold_json FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone()
    return p.criterion_id in json.loads(row["anchor_gold_json"] or "{}").get("flawed_criteria", [])


@router.get("/proposal/{proposal_id}/reference")
def proposal_reference(proposal_id: str, ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    """Eval-mode drawer: the blind human reference. Viewing is logged to the ledger."""
    p = load_proposal(ctx.conn, proposal_id)
    if p is None or p.run_id != ctx.settings.active_run_id or not p.is_ai_scored:
        raise api_error(404, "NOT_FOUND", "No reference for this item.")
    cycle_id = ctx.conn.execute("SELECT cycle_id FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone()["cycle_id"]
    require_cycle_access(ctx, cycle_id, "READ_REFERENCE", p.id)
    decided = _decision(ctx.conn, ctx.visitor_session_id, p.id) is not None
    ref = ctx.conn.execute("SELECT * FROM human_references WHERE artifact_id = ? AND criterion_id = ?",
                           (p.artifact_id, p.criterion_id)).fetchone()
    if ref is not None:
        out = {"adjudicated_level": ref["adjudicated_level"], "rater_a_level": ref["rater_a_level"],
               "rater_b_level": ref["rater_b_level"], "rationale": ref["reference_rationale"],
               "provenance_label": ref["provenance_label"]}
    else:
        row = ctx.conn.execute("SELECT anchor_gold_json FROM artifacts WHERE id = ?", (p.artifact_id,)).fetchone()
        gold = json.loads(row["anchor_gold_json"] or "{}") if row else {}
        level = gold.get("gold_levels", {}).get(p.criterion_id)
        if level is None:
            raise api_error(404, "NOT_FOUND", "No reference for this item.")
        out = {"adjudicated_level": level, "rater_a_level": None, "rater_b_level": None,
               "rationale": gold.get("gold_rationale") if p.criterion_id in gold.get("flawed_criteria", [])
               else "Committee-set reference level.", "provenance_label": "COMMITTEE_GOLD_REFERENCE"}
    with transaction(ctx.conn):
        append_event(ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=cycle_id, actor_type="HUMAN",
                     actor_id=ctx.user["id"], action="REFERENCE_VIEWED", entity_ref=p.id,
                     payload={"before_decision": not decided, "criterion_id": p.criterion_id})
    return {"proposal_id": p.id, "available": True, **out}
