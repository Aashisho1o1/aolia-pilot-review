import sqlite3

import pytest

from app.db import audit_triggers_present, create_visitor_session, transaction
from app.ledger import (GENESIS, UnsafePayloadError, append_event, list_events, simulate_rogue_dba_tamper,
                        verify_chain, write_session_baseline)


@pytest.fixture()
def session(conn):
    with transaction(conn):
        vid = create_visitor_session(conn)
        write_session_baseline(conn, vid, "RUN-FROZEN-V1")
    return vid


def test_triggers_reject_update_and_delete(conn, session):
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        conn.execute("UPDATE audit_events SET action = 'X'")
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        conn.execute("DELETE FROM audit_events")


def test_intact_chain_verifies_from_genesis(conn, session):
    events = list_events(conn, session)
    assert events[0]["prev_hash"] == GENESIS
    assert all(b["prev_hash"] == a["event_hash"] for a, b in zip(events, events[1:]))
    v = verify_chain(conn, session)
    assert v.status == "VERIFIED" and v.event_count == len(events) and v.head_hash == events[-1]["event_hash"]


def test_tamper_detected_at_exact_seq_and_triggers_restored(conn, session):
    target = list_events(conn, session)[3]["seq"]
    simulate_rogue_dba_tamper(conn, session, target)
    assert audit_triggers_present(conn)
    v = verify_chain(conn, session)
    assert v.status == "BROKEN" and v.broken_at_seq == target and v.failure == "EVENT_HASH_MISMATCH"
    assert v.expected_hash != v.stored_hash


def test_deleted_row_detected_as_prev_hash_break(conn, session):
    events = list_events(conn, session)
    for name in ("prevent_audit_update", "prevent_audit_delete"):
        conn.execute(f"DROP TRIGGER {name}")
    conn.execute("DELETE FROM audit_events WHERE seq = ?", (events[2]["seq"],))
    v = verify_chain(conn, session)
    assert v.status == "BROKEN" and v.broken_at_seq == events[3]["seq"] and v.failure == "PREV_HASH_MISMATCH"


def test_chains_are_isolated_per_visitor(conn, session):
    with transaction(conn):
        other = create_visitor_session(conn)
        write_session_baseline(conn, other, "RUN-FROZEN-V1")
    simulate_rogue_dba_tamper(conn, other)
    assert verify_chain(conn, other).status == "BROKEN"
    assert verify_chain(conn, session).status == "VERIFIED"


def test_payload_guard_blocks_raw_text(conn, session):
    for payload in ({"rationale": "x"}, {"nested": {"raw_text": "x"}}, {"note": "y" * 500}):
        with pytest.raises(UnsafePayloadError):
            with transaction(conn):
                append_event(conn, visitor_session_id=session, cycle_id="CYCLE-2027-SPRING-PILOT", actor_type="HUMAN",
                             actor_id="fac_patel", action="T", entity_ref="t", payload=payload)
    assert verify_chain(conn, session).status == "VERIFIED"


def test_append_requires_transaction(conn, session):
    with pytest.raises(RuntimeError):
        append_event(conn, visitor_session_id=session, cycle_id="C", actor_type="HUMAN", actor_id="a",
                     action="T", entity_ref="t", payload={})
