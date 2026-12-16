"""Peer-reviewer reporting: measured oversight, AI-use disclosure, Table 5-1 projection.

Invariants
----------
* Table 5-1 is populated ONLY from human-confirmed (CONFIRMED or OVERRIDDEN)
  faculty decisions. Unconfirmed AI proposals never appear as results.
* Calibration anchors are excluded from every program/cohort figure and are
  reported only as committee-level oversight health.
* Human-judgment columns (interpretation, curricular action, closing the
  loop) are always emitted blank, locked, and labelled "Faculty to Complete".
"""
from __future__ import annotations

import json
import sqlite3
import statistics
from typing import Any

from .db import utc_now_iso
from .ledger import list_events, verify_chain
from .level_rules import FINAL_LEVELS, meets_benchmark
from .metrics import EvalContext, agreement_panel
from .routing_engine import route

LEVEL_LABEL = {"DOES_NOT_MEET": "Does Not Meet", "MEETS": "Meets", "EXCEEDS": "Exceeds"}

FACULTY_TO_COMPLETE = {"value": None, "placeholder": "Faculty to Complete", "locked": True}


# --------------------------------------------------------------------------- #
# Calibration anchors
# --------------------------------------------------------------------------- #
def evaluate_anchor(anchor_gold: dict[str, Any] | None, criterion_id: str, final_level: str,
                    benchmark: str = "MEETS") -> int | None:
    """1 if the reviewer caught the deliberately flawed proposal, 0 if missed,
    None if this criterion is not a flawed anchor item.

    Catch rule: the reviewer's final level lands on the same side of the
    program benchmark as the committee's gold level.
    """
    if not anchor_gold or criterion_id not in anchor_gold.get("flawed_criteria", []):
        return None
    gold = anchor_gold["gold_levels"][criterion_id]
    return int(meets_benchmark(final_level, benchmark) == meets_benchmark(gold, benchmark))


# --------------------------------------------------------------------------- #
# Decision loading
# --------------------------------------------------------------------------- #
def load_decisions(conn: sqlite3.Connection, visitor_session_id: str, cycle_id: str, run_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """SELECT d.*, p.code_computed_level, p.modality_route, a.anon_code
           FROM faculty_decisions d
           JOIN ai_proposals p ON p.id = d.proposal_id
           JOIN artifacts a ON a.id = d.artifact_id
           WHERE d.visitor_session_id = ? AND d.cycle_id = ? AND p.run_id = ?
           ORDER BY d.decided_at, d.id""",
        (visitor_session_id, cycle_id, run_id),
    ).fetchall()
    return [dict(r) for r in rows]


def _meta(conn: sqlite3.Connection, key: str, default: Any) -> Any:
    row = conn.execute("SELECT value FROM schema_meta WHERE key = ?", (key,)).fetchone()
    return json.loads(row["value"]) if row else default


# --------------------------------------------------------------------------- #
# Measured oversight
# --------------------------------------------------------------------------- #
def measured_oversight(conn: sqlite3.Connection, ctx: EvalContext, visitor_session_id: str,
                       policy: str = "B", agreement: dict[str, Any] | None = None) -> dict[str, Any]:
    cycle_id = ctx.run["cycle_id"]
    decisions = load_decisions(conn, visitor_session_id, cycle_id, ctx.run["id"])
    cohort_ids = {p.id for p in ctx.cohort()}
    official = [d for d in decisions if not d["is_calibration_anchor"]]
    anchors = [d for d in decisions if d["is_calibration_anchor"] and d["anchor_caught"] is not None]
    anchors_voided = sum(1 for d in decisions if d["is_calibration_anchor"] and d["anchor_caught"] is None
                         and d["criterion_id"] in (_anchor_gold(conn, d["artifact_id"]) or {}).get("flawed_criteria", []))
    anchor_items_total = sum(
        1 for p in ctx.proposals if p.is_anchor and p.synthetic_anchor_proposal
        and p.criterion_id in (_anchor_gold(conn, p.artifact_id) or {}).get("flawed_criteria", [])
    )
    by_id = {p.id: p for p in ctx.proposals}
    deep = sum(1 for d in official if d["proposal_id"] in by_id and route(by_id[d["proposal_id"]], policy).deep_review)
    durations = [d["review_duration_sec"] for d in decisions if d["review_duration_sec"] > 0]
    agreement = agreement or agreement_panel(ctx)
    ver = verify_chain(conn, visitor_session_id)
    confirmed = sum(1 for d in official if d["decision_type"] == "CONFIRMED")
    overridden = [d for d in official if d["decision_type"] == "OVERRIDDEN"]
    decided_cohort = len({d["proposal_id"] for d in official} & cohort_ids)
    ai_a, hh_a = agreement["ai_human"], agreement["human_human"]

    def fmt_alpha(block: dict[str, Any]) -> str:
        a, ci = block["krippendorff_alpha_ordinal"], block["alpha_ci95"]
        if a is None:
            return "n/a"
        return f"{a:.2f} [{ci['low']:.2f}, {ci['high']:.2f}]" if ci["low"] is not None else f"{a:.2f}"

    headline = (
        f"{confirmed} AI proposals confirmed · {len(overridden)} overrides with rationale · "
        f"{sum(d['anchor_caught'] for d in anchors)}/{anchor_items_total} embedded anchors caught · "
        f"AI–Human α {fmt_alpha(ai_a)} vs. Human–Human α {fmt_alpha(hh_a)} · "
        f"Rubric SHA-256 {ctx.run['rubric_sha256'][:8]} · Model {ctx.run['scorer_model_id']} · "
        f"Prompt {ctx.run['prompt_template_sha256'][:8]} · Ledger Head {ver.head_hash[:8]} ({ver.status})"
    )
    return {
        "headline": headline,
        "confirmed_count": confirmed,
        "overridden_count": len(overridden),
        "overrides_with_rationale": sum(1 for d in overridden if d["rationale"].strip()),
        "override_reason_codes": _count([d["reason_code"] for d in overridden]),
        "decisions_on_deep_review_items": deep,
        "decisions_on_ordinary_items": len(official) - deep,
        "cohort_items_total": len(cohort_ids),
        "cohort_items_decided": decided_cohort,
        "cohort_items_pending": len(cohort_ids) - decided_cohort,
        "anchors_evaluated": len(anchors),
        "anchors_caught": sum(d["anchor_caught"] for d in anchors),
        "anchors_voided_reference_viewed": anchors_voided,
        "anchor_items_total": anchor_items_total,
        "median_review_duration_sec": statistics.median(durations) if durations else None,
        "review_duration_note": "Active review time is transparency metadata only; it is never used to evaluate reviewers.",
        "reviewers": sorted({d["reviewer_user_id"] for d in decisions}),
        "policy": policy,
        "rubric_sha256": ctx.run["rubric_sha256"],
        "agents_md_sha256": ctx.run["agents_md_sha256"],
        "scorer_model_id": ctx.run["scorer_model_id"],
        "critic_model_id": ctx.run["critic_model_id"],
        "prompt_template_sha256": ctx.run["prompt_template_sha256"],
        "run_mode": ctx.run["mode"],
        "ledger": ver.to_dict(),
        "ai_human_alpha": ai_a["krippendorff_alpha_ordinal"],
        "ai_human_alpha_ci95": ai_a["alpha_ci95"],
        "human_human_alpha": hh_a["krippendorff_alpha_ordinal"],
        "human_human_alpha_ci95": hh_a["alpha_ci95"],
        "reference_provenance": hh_a["provenance_label"],
    }


def _anchor_gold(conn: sqlite3.Connection, artifact_id: str) -> dict[str, Any] | None:
    row = conn.execute("SELECT anchor_gold_json FROM artifacts WHERE id = ?", (artifact_id,)).fetchone()
    return json.loads(row["anchor_gold_json"]) if row and row["anchor_gold_json"] else None


def _count(values: list[str]) -> dict[str, int]:
    out: dict[str, int] = {}
    for v in values:
        out[v] = out.get(v, 0) + 1
    return dict(sorted(out.items()))


# --------------------------------------------------------------------------- #
# Table 5-1 projection
# --------------------------------------------------------------------------- #
def table_5_1(conn: sqlite3.Connection, ctx: EvalContext, visitor_session_id: str) -> dict[str, Any]:
    cycle = dict(conn.execute("SELECT * FROM cycles WHERE id = ?", (ctx.run["cycle_id"],)).fetchone())
    decisions = [d for d in load_decisions(conn, visitor_session_id, cycle["id"], ctx.run["id"])
                 if not d["is_calibration_anchor"]]
    indirect = _meta(conn, "indirect_measure_json", None)
    preflight = _meta(conn, "preflight_mismatches_json", [])
    cohort_by_crit: dict[str, int] = {}
    for p in ctx.cohort():
        cohort_by_crit[p.criterion_id] = cohort_by_crit.get(p.criterion_id, 0) + 1

    rows = []
    for crit in ctx.rubric["criteria"]:
        cid = crit["criterion_id"]
        base = {
            "learning_goal_code": cycle["learning_goal_code"],
            "criterion_id": cid,
            "criterion_title": crit["title"],
            "benchmark_level": crit["benchmark_level"],
            "faculty_interpretation": dict(FACULTY_TO_COMPLETE),
            "curricular_action": dict(FACULTY_TO_COMPLETE),
            "closing_the_loop": dict(FACULTY_TO_COMPLETE),
        }
        if crit["modality"] != "TEXT_ASSESSABLE":
            mismatch = next((m for m in preflight if m["criterion_id"] == cid), None)
            rows.append({**base,
                         "direct_measure": "Not assessable from the selected written artifact.",
                         "direct_results": {"status": "NOT_ASSESSED", "reason": f"See preflight {mismatch['mismatch_id']} ({mismatch['status']})" if mismatch else "HUMAN_ONLY criterion"}})
            continue
        ds = [d for d in decisions if d["criterion_id"] == cid]
        counts = {lvl: sum(1 for d in ds if d["final_level"] == lvl) for lvl in FINAL_LEVELS}
        n_conf = len(ds)
        n_total = cohort_by_crit.get(cid, 0)
        meeting = sum(v for k, v in counts.items() if meets_benchmark(k, crit["benchmark_level"]))
        rows.append({**base,
                     "direct_measure": f"{cycle['course_code']} {cycle['assignment_title']} scored with {ctx.rubric['rubric_id']} (faculty-confirmed results only)",
                     "direct_results": {
                         "status": "PENDING_FACULTY_CONFIRMATION" if n_conf == 0 else ("PARTIAL" if n_conf < n_total else "COMPLETE"),
                         "display": ("Pending Faculty Confirmation" if n_conf == 0 else
                                     f"{meeting} of {n_conf} confirmed at or above {LEVEL_LABEL.get(crit['benchmark_level'], crit['benchmark_level'])} "
                                     f"({n_total - n_conf} pending · {n_total} eligible decisions)"),
                         "confirmed_count": n_conf,
                         "pending_count": n_total - n_conf,
                         "eligible_count": n_total,
                         "confirmed_n": n_conf,
                         "cohort_n": n_total,
                         "pending_n": n_total - n_conf,
                         "level_counts": counts,
                         "meeting_benchmark_n": meeting,
                         "meeting_benchmark_pct": round(100.0 * meeting / n_conf, 1) if n_conf else None,
                     }})
    return {
        "title": "AACSB Table 5-1 Preview (Read-Only Deterministic Projection)",
        "learning_goal_code": cycle["learning_goal_code"],
        "learning_goal_text": cycle["learning_goal_text"],
        "rows": rows,
        # Cohort-wide progress across all AI-scored criteria (additive): confirmed + pending == eligible.
        "decision_progress": {
            "confirmed_count": len([d for d in decisions if d["criterion_id"] in cohort_by_crit]),
            "eligible_count": sum(cohort_by_crit.values()),
            "pending_count": sum(cohort_by_crit.values()) - len([d for d in decisions if d["criterion_id"] in cohort_by_crit]),
        },
        "indirect_measure": indirect,
        "notes": [
            "Direct results count human-confirmed faculty decisions only; AI proposals awaiting confirmation are never shown as results.",
            "Embedded calibration anchors are excluded from all program results.",
            "Interpretation, curricular action, and closing-the-loop columns are faculty judgment and are intentionally blank.",
            "Indirect measure uses a separate denominator (alumni respondents) and is a synthetic fixture.",
        ],
        "provenance_label": "SYNTHETIC_DATA_PROTOTYPE",
    }


# --------------------------------------------------------------------------- #
# AI-use disclosure draft
# --------------------------------------------------------------------------- #
def ai_use_disclosure(conn: sqlite3.Connection, ctx: EvalContext, oversight: dict[str, Any],
                      tradeoff: dict[str, Any]) -> str:
    cycle = dict(conn.execute("SELECT * FROM cycles WHERE id = ?", (ctx.run["cycle_id"],)).fetchone())
    o = oversight

    def a(v: float | None) -> str:
        return "n/a" if v is None else f"{v:.2f}"

    ai_ci, hh_ci = o["ai_human_alpha_ci95"], o["human_human_alpha_ci95"]
    ci = lambda c: f" (95% CI {c['low']:.2f}–{c['high']:.2f})" if c.get("low") is not None else ""  # noqa: E731
    mode_line = ("an authored synthetic replay of model outputs (no live model was called)"
                 if ctx.run["mode"] == "FROZEN_REPLAY" else "live model calls on synthetic fixtures")
    return f"""DRAFT — AI-Use Disclosure for Assurance of Learning ({cycle['course_code']}, {cycle['learning_goal_code']}, cycle {cycle['id']})
[Faculty: edit before inclusion in the self-study. Figures below are generated from the pilot ledger.]

Scope. During this cycle, an AI-assisted review process was piloted for direct-measure scoring of {cycle['learning_goal_code']} ("{cycle['learning_goal_text']}") using the {cycle['assignment_title']}. This pilot used synthetic student artifacts only. The run evaluated here is {mode_line}.

Method. AI models were limited to reporting per-sub-criterion observations (OBSERVED / NOT_OBSERVED / CANNOT_DETERMINE) with citations to pre-numbered sentence IDs. Rubric levels were computed by deterministic, faculty-approved rules (rubric {ctx.rubric['rubric_id']}, SHA-256 {ctx.run['rubric_sha256'][:16]}…). Scorer model: {ctx.run['scorer_model_id']}; independent blind Critic: {ctx.run['critic_model_id']}; prompt templates SHA-256 {ctx.run['prompt_template_sha256'][:16]}…. Criterion C3 (oral defense) was not scored by AI and was flagged as not assessable from a written artifact (preflight item PF-01, open for committee).

Routing. Review Policy {tradeoff['policy']} routed {tradeoff['cases_routed_deep_review']} of {tradeoff['denominator']} AI-eligible items to deep faculty review. Against a blind human reference, it caught {tradeoff['consequential_disagreements_caught']} of {tradeoff['consequential_disagreements_total']} consequential disagreements; {tradeoff['consequential_disagreements_missed']} left the deep-review queue and depended on ordinary faculty confirmation to be corrected.

Human oversight. Every reported result was confirmed or overridden by a logged-in faculty reviewer. In this session: {o['confirmed_count']} proposals confirmed, {o['overridden_count']} overridden with a written rationale, {o['cohort_items_pending']} of {o['cohort_items_total']} items pending. Embedded calibration anchors caught: {o['anchors_caught']}/{o['anchor_items_total']} (committee-level metric; anchors excluded from program results).

Agreement. AI–human ordinal Krippendorff's alpha {a(o['ai_human_alpha'])}{ci(ai_ci)} versus a human–human ceiling of {a(o['human_human_alpha'])}{ci(hh_ci)} (reference provenance: {o['reference_provenance']}; n is small and intervals are wide).

Integrity. All proposals, decisions, guard events, and access denials are recorded in an application-level SHA-256 hash-chained ledger protected by append-only database triggers (tamper-evident, not tamper-proof). Ledger head {o['ledger']['head_hash'][:16]}… ({o['ledger']['status']}, {o['ledger']['event_count']} events).

Limitations. Synthetic data; small n; the frozen run reproduces documented failure modes rather than measured model behaviour; this disclosure is not a compliance certification. Interpretation of results and any curricular action remain faculty responsibilities.
"""


# --------------------------------------------------------------------------- #
# Evidence pack
# --------------------------------------------------------------------------- #
# Which sentence of the locked assignment prompt states each criterion's expectation (quoted verbatim, never paraphrased).
PROMPT_REQUIREMENT_KEYS = {"C1": "technology-related strategic problem", "C2": "Support your analysis",
                           "C3": "no oral presentation"}


def prompt_requirements(prompt: str) -> dict[str, str | None]:
    sentences = [x.strip() + ("" if x.strip().endswith(".") else ".") for x in prompt.split(". ") if x.strip()]
    return {cid: next((x for x in sentences if key in x), None) for cid, key in PROMPT_REQUIREMENT_KEYS.items()}


def confirmed_traces(conn: sqlite3.Connection, ctx: EvalContext, visitor_session_id: str,
                     include_text: bool = True) -> list[dict[str, Any]]:
    """Provenance for every faculty-recorded, non-anchor cohort decision in this visitor session.

    Built at read time from the decision, proposal, artifact, rubric and ledger rows. Sentence text is returned only
    in the authenticated response (never written to audit_events); `include_text=False` keeps IDs only (exports).
    """
    cycle = conn.execute("SELECT * FROM cycles WHERE id = ?", (ctx.run["cycle_id"],)).fetchone()
    reqs = prompt_requirements(cycle["assignment_prompt"])
    crit_names = {c["criterion_id"]: c["title"] for c in ctx.rubric["criteria"]}
    rv = conn.execute("SELECT id FROM rubric_versions WHERE cycle_id = ?", (ctx.run["cycle_id"],)).fetchone()
    cohort_ids = {p.id for p in ctx.cohort()}
    out: list[dict[str, Any]] = []
    for d in load_decisions(conn, visitor_session_id, ctx.run["cycle_id"], ctx.run["id"]):
        if d["is_calibration_anchor"] or d["proposal_id"] not in cohort_ids:
            continue
        prop = conn.execute("SELECT scorer_subs_json FROM ai_proposals WHERE id = ?", (d["proposal_id"],)).fetchone()
        art = conn.execute("SELECT title, sentences_json FROM artifacts WHERE id = ?", (d["artifact_id"],)).fetchone()
        cited: list[str] = []
        for sub in json.loads(prop["scorer_subs_json"]):
            for sid in sub.get("cited_sentence_ids", []):
                if sid not in cited:
                    cited.append(sid)
        by_id = {s["id"]: s["text"] for s in json.loads(art["sentences_json"])}
        ev = conn.execute(
            "SELECT seq, event_hash FROM audit_events WHERE visitor_session_id = ? AND entity_ref = ? "
            "AND action IN ('FACULTY_CONFIRMED', 'FACULTY_OVERRIDDEN') ORDER BY seq LIMIT 1",
            (visitor_session_id, d["proposal_id"])).fetchone()
        reviewer = conn.execute("SELECT full_name FROM users WHERE id = ?", (d["reviewer_user_id"],)).fetchone()
        out.append({
            "decision_id": d["id"], "proposal_id": d["proposal_id"], "artifact_id": d["artifact_id"],
            "anon_code": d["anon_code"], "artifact_title": art["title"],
            "criterion_id": d["criterion_id"], "criterion_name": crit_names.get(d["criterion_id"]),
            "ai_proposed_level": d["code_computed_level"], "final_level": d["final_level"],
            "decision_type": d["decision_type"], "reason_code": d["reason_code"], "rationale": d["rationale"],
            "reviewer_name": reviewer["full_name"] if reviewer else d["reviewer_user_id"], "decided_at": d["decided_at"],
            "ledger_seq": ev["seq"] if ev else None, "ledger_event_hash": ev["event_hash"] if ev else None,
            "rubric_version_id": rv["id"] if rv else None, "rubric_id": ctx.rubric["rubric_id"],
            "rubric_sha256": ctx.run["rubric_sha256"],
            "assignment_prompt_excerpt": reqs.get(d["criterion_id"]),
            "cited_sentence_ids": cited,
            "cited_sentences": [{"id": sid, "text": by_id.get(sid)} for sid in cited] if include_text else None,
        })
    return out


def evidence_pack(conn: sqlite3.Connection, ctx: EvalContext, visitor_session_id: str, policy: str = "B",
                  include_trace_text: bool = True) -> dict[str, Any]:
    from .metrics import policy_tradeoff

    agreement = agreement_panel(ctx)
    oversight = measured_oversight(conn, ctx, visitor_session_id, policy, agreement)
    tradeoff = policy_tradeoff(ctx, policy)
    disclosure = ai_use_disclosure(conn, ctx, oversight, tradeoff)
    table = table_5_1(conn, ctx, visitor_session_id)
    events = list_events(conn, visitor_session_id)
    return {
        "generated_at": utc_now_iso(),
        "provenance_label": "SYNTHETIC_DATA_PROTOTYPE",
        "ledger_label": "Tamper-Evident (Application-Level Hash Chain + DB Triggers)",
        "visitor_session_id": visitor_session_id,
        "cycle_id": ctx.run["cycle_id"],
        "rubric": {"id": ctx.rubric["rubric_id"], "sha256": ctx.run["rubric_sha256"]},
        "run": {k: ctx.run[k] for k in ("id", "mode", "scorer_model_id", "critic_model_id",
                                        "prompt_template_sha256", "agents_md_sha256", "created_at")},
        "policy": policy,
        "oversight": oversight,
        "disclosure_draft": disclosure,
        "table_5_1": table,
        "confirmed_traces": confirmed_traces(conn, ctx, visitor_session_id, include_text=include_trace_text),
        "ledger": {"verification": oversight["ledger"], "events": events},
    }
