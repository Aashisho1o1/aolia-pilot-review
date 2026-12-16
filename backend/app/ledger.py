"""Hash-chained, append-only audit ledger (tamper-evident, not tamper-proof).

Each visitor session owns an independent chain starting at ``GENESIS``:

    event_hash = sha256(prev_hash + "|" + canonical_json(event_fields))

``event_fields`` covers every stored column except ``seq``, ``prev_hash`` and
``event_hash`` itself. Database triggers forbid UPDATE/DELETE on
``audit_events``; verification recomputes every link so that anyone who
bypasses the triggers (e.g. with direct file access) is detected at the
exact sequence number they altered.

Payloads are structured metadata only: IDs, hashes, reason codes, counts.
``assert_safe_payload`` rejects raw student text, prompt bodies, and
free-text rationales (which are stored hashed; the text itself lives in
``faculty_decisions``).
"""
from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from typing import Any, Literal

from .db import AUDIT_TRIGGERS_DDL, AUDIT_TRIGGER_NAMES, transaction, utc_now_iso
from .segmentation import canonical_json, sha256_hex

GENESIS = "GENESIS"
ActorType = Literal["HUMAN", "AI_SCORER", "AI_CRITIC", "SYSTEM_GUARD"]

FORBIDDEN_PAYLOAD_KEYS = frozenset({
    "raw_text", "text", "sentence_text", "sentences", "artifact_text", "student_text",
    "prompt", "rendered_prompt", "prompt_body", "system_prompt", "rationale", "rationale_text",
})
MAX_PAYLOAD_STRING_CHARS = 240


class UnsafePayloadError(ValueError):
    """Raised when an audit payload could carry raw student text or prompt bodies."""


def assert_safe_payload(payload: Any, path: str = "payload") -> None:
    if isinstance(payload, dict):
        for k, v in payload.items():
            if str(k).lower() in FORBIDDEN_PAYLOAD_KEYS:
                raise UnsafePayloadError(f"{path}.{k}: key not permitted in audit payloads (store a hash instead)")
            assert_safe_payload(v, f"{path}.{k}")
    elif isinstance(payload, (list, tuple)):
        for i, v in enumerate(payload):
            assert_safe_payload(v, f"{path}[{i}]")
    elif isinstance(payload, str) and len(payload) > MAX_PAYLOAD_STRING_CHARS:
        raise UnsafePayloadError(f"{path}: string of {len(payload)} chars exceeds {MAX_PAYLOAD_STRING_CHARS}; store a hash")


def _event_fields(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "visitor_session_id": row["visitor_session_id"],
        "cycle_id": row["cycle_id"],
        "actor_type": row["actor_type"],
        "actor_id": row["actor_id"],
        "action": row["action"],
        "entity_ref": row["entity_ref"],
        "rubric_sha256": row["rubric_sha256"],
        "model_id": row["model_id"],
        "prompt_sha256": row["prompt_sha256"],
        "payload": json.loads(row["payload_json"]) if isinstance(row["payload_json"], str) else row["payload_json"],
        "created_at": row["created_at"],
    }


def compute_event_hash(prev_hash: str, fields: dict[str, Any]) -> str:
    return sha256_hex(prev_hash + "|" + canonical_json(fields))


def head_hash(conn: sqlite3.Connection, visitor_session_id: str) -> str:
    row = conn.execute(
        "SELECT event_hash FROM audit_events WHERE visitor_session_id = ? ORDER BY seq DESC LIMIT 1",
        (visitor_session_id,),
    ).fetchone()
    return row["event_hash"] if row else GENESIS


def append_event(
    conn: sqlite3.Connection,
    *,
    visitor_session_id: str,
    cycle_id: str,
    actor_type: ActorType,
    actor_id: str,
    action: str,
    entity_ref: str,
    payload: dict[str, Any],
    rubric_sha256: str | None = None,
    model_id: str | None = None,
    prompt_sha256: str | None = None,
    created_at: str | None = None,
) -> dict[str, Any]:
    """Append one event. Must be called inside ``db.transaction`` so the head read
    and the insert are atomic (BEGIN IMMEDIATE serializes concurrent writers)."""
    if not conn.in_transaction:
        raise RuntimeError("append_event must run inside db.transaction(conn)")
    assert_safe_payload(payload)
    row = {
        "visitor_session_id": visitor_session_id,
        "cycle_id": cycle_id,
        "actor_type": actor_type,
        "actor_id": actor_id,
        "action": action,
        "entity_ref": entity_ref,
        "rubric_sha256": rubric_sha256,
        "model_id": model_id,
        "prompt_sha256": prompt_sha256,
        "payload_json": canonical_json(payload),
        "created_at": created_at or utc_now_iso(),
    }
    prev = head_hash(conn, visitor_session_id)
    event_hash = compute_event_hash(prev, _event_fields(row))
    cur = conn.execute(
        """INSERT INTO audit_events (visitor_session_id, cycle_id, actor_type, actor_id, action, entity_ref,
               rubric_sha256, model_id, prompt_sha256, payload_json, prev_hash, event_hash, created_at)
           VALUES (:visitor_session_id, :cycle_id, :actor_type, :actor_id, :action, :entity_ref,
               :rubric_sha256, :model_id, :prompt_sha256, :payload_json, :prev_hash, :event_hash, :created_at)""",
        {**row, "prev_hash": prev, "event_hash": event_hash},
    )
    return {**row, "seq": cur.lastrowid, "prev_hash": prev, "event_hash": event_hash}


def list_events(conn: sqlite3.Connection, visitor_session_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM audit_events WHERE visitor_session_id = ? ORDER BY seq", (visitor_session_id,)
    ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["payload"] = json.loads(d.pop("payload_json"))
        out.append(d)
    return out


@dataclass
class ChainVerification:
    status: Literal["VERIFIED", "BROKEN", "EMPTY"]
    event_count: int
    head_hash: str
    broken_at_seq: int | None = None
    broken_index: int | None = None
    failure: str | None = None  # EVENT_HASH_MISMATCH | PREV_HASH_MISMATCH
    expected_hash: str | None = None
    stored_hash: str | None = None
    expected_prev_hash: str | None = None
    stored_prev_hash: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


def verify_chain(conn: sqlite3.Connection, visitor_session_id: str) -> ChainVerification:
    """Recompute every link from GENESIS; report the first broken event, if any."""
    rows = conn.execute(
        "SELECT * FROM audit_events WHERE visitor_session_id = ? ORDER BY seq", (visitor_session_id,)
    ).fetchall()
    if not rows:
        return ChainVerification(status="EMPTY", event_count=0, head_hash=GENESIS)
    prev = GENESIS
    for i, r in enumerate(rows):
        row = dict(r)
        if row["prev_hash"] != prev:
            return ChainVerification(
                status="BROKEN", event_count=len(rows), head_hash=rows[-1]["event_hash"],
                broken_at_seq=row["seq"], broken_index=i + 1, failure="PREV_HASH_MISMATCH",
                expected_prev_hash=prev, stored_prev_hash=row["prev_hash"],
                expected_hash=None, stored_hash=row["event_hash"],
            )
        try:
            fields = _event_fields(row)
        except json.JSONDecodeError:
            fields = {**{k: row[k] for k in row if k not in ("seq", "prev_hash", "event_hash")}, "payload": row["payload_json"]}
        expected = compute_event_hash(prev, fields)
        if expected != row["event_hash"]:
            return ChainVerification(
                status="BROKEN", event_count=len(rows), head_hash=rows[-1]["event_hash"],
                broken_at_seq=row["seq"], broken_index=i + 1, failure="EVENT_HASH_MISMATCH",
                expected_hash=expected, stored_hash=row["event_hash"],
                expected_prev_hash=prev, stored_prev_hash=row["prev_hash"],
            )
        prev = row["event_hash"]
    return ChainVerification(status="VERIFIED", event_count=len(rows), head_hash=prev)


# --------------------------------------------------------------------------- #
# Session baseline: the events every fresh visitor chain starts with
# --------------------------------------------------------------------------- #
def write_session_baseline(conn: sqlite3.Connection, visitor_session_id: str, run_id: str) -> int:
    """Record run provenance, guard flags, and preflight state as the opening events
    of a new visitor chain. Must be called inside ``db.transaction``."""
    run = conn.execute("SELECT * FROM inference_runs WHERE id = ?", (run_id,)).fetchone()
    if run is None:
        raise ValueError(f"Unknown run {run_id}")
    cycle_id = run["cycle_id"]
    proposals = conn.execute(
        """SELECT p.id, p.criterion_id, p.modality_route, p.code_computed_level, p.critic_computed_level,
                  p.injection_detected, p.injection_matches_json, p.attempt_log_json, p.operational_status,
                  a.anon_code
           FROM ai_proposals p JOIN artifacts a ON a.id = p.artifact_id
           WHERE p.run_id = ? ORDER BY a.anon_code, p.criterion_id""",
        (run_id,),
    ).fetchall()
    ai = [p for p in proposals if p["modality_route"] == "AI_ELIGIBLE"]
    digest_scorer = sha256_hex(canonical_json([[p["id"], p["code_computed_level"]] for p in ai]))
    digest_critic = sha256_hex(canonical_json([[p["id"], p["critic_computed_level"]] for p in ai]))
    common = {"visitor_session_id": visitor_session_id, "cycle_id": cycle_id, "rubric_sha256": run["rubric_sha256"]}
    n = 0

    append_event(conn, **common, actor_type="SYSTEM_GUARD", actor_id="pipeline", action="RUN_CREATED",
                 entity_ref=run_id, model_id=run["scorer_model_id"], prompt_sha256=run["prompt_template_sha256"],
                 payload={"mode": run["mode"], "agents_md_sha256": run["agents_md_sha256"],
                          "proposal_count": len(proposals), "ai_eligible_count": len(ai)})
    append_event(conn, **common, actor_type="AI_SCORER", actor_id=run["scorer_model_id"], action="SCORER_PROPOSALS_RECORDED",
                 entity_ref=run_id, model_id=run["scorer_model_id"], prompt_sha256=run["prompt_template_sha256"],
                 payload={"count": len(ai), "k": 3, "levels_digest_sha256": digest_scorer})
    append_event(conn, **common, actor_type="AI_CRITIC", actor_id=run["critic_model_id"], action="CRITIC_PASS_RECORDED",
                 entity_ref=run_id, model_id=run["critic_model_id"], prompt_sha256=run["prompt_template_sha256"],
                 payload={"count": len(ai), "blind_to_scorer": True, "levels_digest_sha256": digest_critic})
    n += 3
    for p in proposals:
        log = json.loads(p["attempt_log_json"])
        if len(log) > 1:
            append_event(conn, **common, actor_type="SYSTEM_GUARD", actor_id="output_validator",
                         action="OUTPUT_VALIDATION_RETRY", entity_ref=p["id"],
                         payload={"anon_code": p["anon_code"], "criterion_id": p["criterion_id"],
                                  "attempts": len(log), "final_result": log[-1]["result"],
                                  "operational_status": p["operational_status"]})
            n += 1
    flagged_seen: set[str] = set()
    for p in proposals:
        if p["injection_detected"] and p["anon_code"] not in flagged_seen:
            flagged_seen.add(p["anon_code"])
            matches = json.loads(p["injection_matches_json"])
            append_event(conn, **common, actor_type="SYSTEM_GUARD", actor_id="injection_detector",
                         action="INJECTION_FLAGGED", entity_ref=p["anon_code"],
                         payload={"sentence_ids": sorted({m["sentence_id"] for m in matches}),
                                  "pattern_ids": sorted({m["pattern_id"] for m in matches}),
                                  "effect": "MANDATORY_FACULTY_REVIEW_ALL_POLICIES"})
            n += 1
    human_only = [p for p in proposals if p["modality_route"] == "HUMAN_ONLY"]
    if human_only:
        append_event(conn, **common, actor_type="SYSTEM_GUARD", actor_id="modality_router", action="HUMAN_ONLY_ROUTED",
                     entity_ref=run_id, payload={"criterion_ids": sorted({p["criterion_id"] for p in human_only}),
                                                 "count": len(human_only), "llm_calls_made": 0})
        n += 1
    append_event(conn, **common, actor_type="SYSTEM_GUARD", actor_id="preflight", action="PREFLIGHT_MISMATCH_OPENED",
                 entity_ref="PF-01", payload={"criterion_id": "C3", "status": "OPEN_FOR_COMMITTEE",
                                               "classification": "ASSIGNMENT_RUBRIC_ALIGNMENT"})
    return n + 1


# --------------------------------------------------------------------------- #
# Sandbox tamper simulation (demo only)
# --------------------------------------------------------------------------- #
def simulate_rogue_dba_tamper(conn: sqlite3.Connection, visitor_session_id: str, seq: int | None = None) -> dict[str, Any]:
    """Simulate an attacker with direct database access: drop the append-only
    triggers, alter one event's payload in place, and restore the triggers.

    Used only by the sandbox endpoint (gated by ALLOW_DEMO_TAMPER) and
    ``eval/tamper_demo.py``. Chain verification will then report the exact seq.
    """
    with transaction(conn):
        if seq is None:
            row = conn.execute(
                """SELECT seq FROM audit_events WHERE visitor_session_id = ?
                   ORDER BY seq LIMIT 1 OFFSET 1""", (visitor_session_id,)
            ).fetchone() or conn.execute(
                "SELECT seq FROM audit_events WHERE visitor_session_id = ? ORDER BY seq LIMIT 1", (visitor_session_id,)
            ).fetchone()
            if row is None:
                raise ValueError("No events in this session to tamper with.")
            seq = int(row["seq"])
        target = conn.execute(
            "SELECT seq, action, payload_json FROM audit_events WHERE seq = ? AND visitor_session_id = ?",
            (seq, visitor_session_id),
        ).fetchone()
        if target is None:
            raise ValueError(f"Event #{seq} does not belong to this visitor session.")
        payload = json.loads(target["payload_json"])
        payload["_tampered"] = True
        if "count" in payload and isinstance(payload["count"], int):
            payload["count"] += 1
        for name in AUDIT_TRIGGER_NAMES:
            conn.execute(f"DROP TRIGGER IF EXISTS {name}")
        conn.execute("UPDATE audit_events SET payload_json = ? WHERE seq = ?", (canonical_json(payload), seq))
        # Recreate triggers statement-by-statement: executescript() would COMMIT mid-transaction.
        for stmt in [s.strip() for s in AUDIT_TRIGGERS_DDL.split("END;") if s.strip()]:
            conn.execute(stmt + " END;")
    return {"tampered_seq": seq, "action": target["action"], "field": "payload_json",
            "triggers_restored": True}
