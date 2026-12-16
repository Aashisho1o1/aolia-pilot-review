from fastapi.testclient import TestClient

from app.auth import sign_session
from app.config import Settings
from app.main import create_app
from conftest import by_code, decide


def _table_c2(client):
    rows = client.get("/api/governance/evidence-pack").json()["table_5_1"]["rows"]
    return next(r for r in rows if r["criterion_id"] == "C2")["direct_results"]


def test_override_and_ledger_event(client):
    item = by_code(client, "ART-02", "C2")
    assert item["lane"] == "ORDINARY" and item["proposed_level"] == "MEETS"
    r = decide(client, item["proposal_id"], "OVERRIDDEN", "DOES_NOT_MEET", "S12 cites no source; S20 is not linked.", "UNSOURCED_CLAIM")
    assert r.status_code == 200, r.text
    assert r.json()["decision"]["final_level"] == "DOES_NOT_MEET" and r.json()["anchor_reveal"] is None
    ev = client.get("/api/governance/ledger").json()["events"][-1]
    assert ev["action"] == "FACULTY_OVERRIDDEN" and "rationale" not in ev["payload"] and ev["payload"]["rationale_sha256"]
    assert client.get("/api/governance/ledger/verify").json()["status"] == "VERIFIED"


def test_duplicate_submission_409_with_recorded_decision(client):
    pid = by_code(client, "ART-10", "C1")["proposal_id"]
    assert decide(client, pid, key="same-key-123").status_code == 200
    replay = decide(client, pid, key="same-key-123")
    assert replay.status_code == 409 and replay.json()["detail"]["code"] == "DUPLICATE_SUBMISSION"
    again = decide(client, pid)
    assert again.status_code == 409 and again.json()["detail"]["code"] == "ALREADY_FINALIZED"
    assert again.json()["detail"]["recorded_decision"]["final_level"] == "MEETS"


def test_stale_version_409(client):
    pid = by_code(client, "ART-10", "C2")["proposal_id"]
    r = decide(client, pid, version=2)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "STALE_VERSION"


def test_override_without_rationale_422(client):
    pid = by_code(client, "ART-02", "C2")["proposal_id"]
    assert decide(client, pid, "OVERRIDDEN", "DOES_NOT_MEET", "").status_code == 422
    assert decide(client, pid, "OVERRIDDEN", None, "Long enough rationale text").status_code == 422


def test_confirm_rules(client):
    nh = by_code(client, "ART-09", "C2")["proposal_id"]
    assert decide(client, nh).json()["detail"]["code"] == "NOTHING_TO_CONFIRM"
    c3 = by_code(client, "ART-01", "C3")["proposal_id"]
    assert decide(client, c3, "OVERRIDDEN", "MEETS", "Trying to score oral defense").json()["detail"]["code"] == "NOT_ASSESSABLE"
    pid = by_code(client, "ART-10", "C1")["proposal_id"]
    assert decide(client, pid, "OVERRIDDEN", "MEETS", "Same level as proposal").json()["detail"]["code"] == "OVERRIDE_SAME_LEVEL"


def test_unconfirmed_proposals_never_reach_table_5_1(client):
    res = _table_c2(client)
    assert res["status"] == "PENDING_FACULTY_CONFIRMATION" and res["confirmed_n"] == 0 and res["level_counts"]["MEETS"] == 0
    decide(client, by_code(client, "ART-10", "C2")["proposal_id"])
    res = _table_c2(client)
    assert res["confirmed_n"] == 1 and res["cohort_n"] == 10 and res["pending_n"] == 9
    for r in client.get("/api/governance/evidence-pack").json()["table_5_1"]["rows"]:
        assert r["faculty_interpretation"]["placeholder"] == "Faculty to Complete" and r["faculty_interpretation"]["value"] is None


def test_anchor_hidden_then_revealed_and_excluded_from_totals(client):
    anchor = by_code(client, "ART-11", "C2")
    assert anchor["eval_tag"] is None and anchor["is_calibration_anchor"] is None and anchor["lane"] == "ORDINARY"
    detail = client.get(f"/api/review/proposal/{anchor['proposal_id']}").json()
    normal = client.get(f"/api/review/proposal/{by_code(client, 'ART-10', 'C2')['proposal_id']}").json()
    assert detail["anchor_reveal"] is None and detail.keys() == normal.keys()
    strip = lambda d: {k: v for k, v in d.items() if k != "endpoint"}  # noqa: E731
    assert strip(detail["reference_comparison"]) == strip(normal["reference_comparison"])
    # Same vocabulary as an ordinary item: nothing anchor-specific appears before submission.
    assert str(detail).upper().count("CALIBRATION") == str(normal).upper().count("CALIBRATION")
    assert "ANCHOR-01" not in str(detail) and "COMMITTEE_GOLD" not in str(detail)
    r = decide(client, anchor["proposal_id"], "OVERRIDDEN", "DOES_NOT_MEET",
               "S8 attrition contradicts the remote-work recommendation in S11.", "DISCONNECTED_ACTION")
    reveal = r.json()["anchor_reveal"]
    assert reveal["result"] == "CAUGHT" and reveal["gold_level"] == "DOES_NOT_MEET"
    assert _table_c2(client)["confirmed_n"] == 0  # anchor decision never counted
    pack = client.get("/api/governance/evidence-pack").json()
    assert pack["oversight"]["anchors_caught"] == 1 and pack["oversight"]["anchor_items_total"] == 1
    assert pack["oversight"]["confirmed_count"] == 0 and pack["oversight"]["overridden_count"] == 0
    assert by_code(client, "ART-11", "C2")["is_calibration_anchor"] is True


def test_expired_cycle_403_and_access_denied_logged(client):
    r = client.post("/api/governance/test-expired-scope")
    assert r.status_code == 403
    d = r.json()["detail"]
    assert d["code"] == "ACCESS_DENIED" and d["reason"] == "CYCLE_EXPIRED"
    ev = client.get("/api/governance/ledger").json()["events"][-1]
    assert ev["action"] == "ACCESS_DENIED" and ev["seq"] == d["audit_event"]["seq"]
    assert client.get("/api/governance/ledger/verify").json()["status"] == "VERIFIED"


def test_active_cycle_denied_after_expiry(tmp_path):
    s = Settings(db_path=tmp_path / "x.db", session_secret="s", fake_now="2027-07-01T00:00:00Z")
    with TestClient(create_app(s)) as c:
        c.get("/api/auth/me")
        r = c.get("/api/review/queue")
        assert r.status_code == 403 and r.json()["detail"]["reason"] == "CYCLE_EXPIRED"
        assert c.post("/api/review/decisions", json={
            "proposal_id": "P-X", "decision_type": "CONFIRMED", "reason_code": "EVIDENCE_CONFIRMED",
            "idempotency_key": "k" * 16, "expected_proposal_version": 1}).status_code in (403, 404)
        assert c.get("/api/governance/evidence-pack?download=true").status_code == 403


def test_visitor_isolation_and_forged_cookie(app, settings):
    with TestClient(app) as a, TestClient(app) as b:
        a.get("/api/auth/me"); b.get("/api/auth/me")
        decide(a, by_code(a, "ART-10", "C1")["proposal_id"])
        assert by_code(b, "ART-10", "C1")["decision"] is None
        before = len(b.get("/api/governance/ledger").json()["events"])
        b.cookies.set(settings.cookie_name, a.cookies.get(settings.cookie_name)[:-3] + "AAA")
        b.get("/api/auth/me")
        assert by_code(b, "ART-10", "C1")["decision"] is None  # forged cookie -> fresh sandbox, not A's
        assert len(b.get("/api/governance/ledger").json()["events"]) <= before


def test_switch_reviewer_is_session_backed(client):
    me = client.post("/api/auth/switch", json={"user_id": "fac_vance"}).json()
    assert me["user"]["id"] == "fac_vance" and client.get("/api/auth/me").json()["user"]["role"] == "AOL_CHAIR"
    assert client.post("/api/auth/switch", json={"user_id": "someone"}).status_code == 422
    decide(client, by_code(client, "ART-10", "C1")["proposal_id"])
    assert client.get("/api/governance/ledger").json()["events"][-1]["actor_id"] == "fac_vance"


def test_demo_tamper_then_reset(client):
    t = client.post("/api/governance/demo-tamper").json()
    v = client.get("/api/governance/ledger/verify").json()
    assert v["status"] == "BROKEN" and v["broken_at_seq"] == t["tampered_seq"]
    assert v["message"] == f"CHAIN BROKEN AT EVENT #{t['tampered_seq']}"
    r = client.post("/api/governance/reset-session").json()
    assert r["baseline_events"] == 7
    assert client.get("/api/governance/ledger/verify").json()["status"] == "VERIFIED"


def test_demo_tamper_disabled(tmp_path):
    s = Settings(db_path=tmp_path / "y.db", session_secret="s", fake_now="2026-12-15T00:00:00Z", allow_demo_tamper=False)
    with TestClient(create_app(s)) as c:
        c.get("/api/auth/me")
        assert c.post("/api/governance/demo-tamper").status_code == 403


def test_export_logs_event_and_summary_shape(client):
    r = client.get("/api/governance/evidence-pack?download=true")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    assert r.json()["ledger"]["events"][-1]["action"] == "EXPORT_GENERATED"
    s = client.get("/api/pilot/summary?policy=A").json()
    assert s["selected_policy"] == "A" and s["preflight_mismatches"][0]["mismatch_id"] == "PF-01"
    assert client.post("/api/pilot/run-live", json={"provider": "openai", "artifact_ids": ["ART-01"]}).status_code == 403


def test_signed_cookie_roundtrip():
    from app.auth import verify_session
    tok = sign_session("k", "fac_patel", "vs_1")
    assert verify_session("k", tok)["u"] == "fac_patel"
    assert verify_session("other", tok) is None and verify_session("k", tok + "x") is None


def test_reference_view_logged_and_voids_anchor(client):
    normal = by_code(client, "ART-02", "C2")["proposal_id"]
    ref = client.get(f"/api/review/proposal/{normal}/reference").json()
    assert ref["adjudicated_level"] == "DOES_NOT_MEET" and ref["provenance_label"] == "SYNTHETIC_REFERENCE_JUDGMENT"
    assert client.get("/api/governance/ledger").json()["events"][-1]["action"] == "REFERENCE_VIEWED"
    anchor = by_code(client, "ART-11", "C2")["proposal_id"]
    client.get(f"/api/review/proposal/{anchor}/reference")
    r = decide(client, anchor, "OVERRIDDEN", "DOES_NOT_MEET", "Saw the reference, overriding.", "DISCONNECTED_ACTION")
    assert r.json()["anchor_reveal"]["result"] == "NOT_SCORED_REFERENCE_VIEWED"
    o = client.get("/api/governance/evidence-pack").json()["oversight"]
    assert o["anchors_caught"] == 0 and o["anchors_evaluated"] == 0 and o["anchors_voided_reference_viewed"] == 1


def test_anchor_missed_when_flawed_proposal_confirmed(client):
    anchor = by_code(client, "ART-11", "C2")["proposal_id"]
    r = decide(client, anchor)
    assert r.json()["anchor_reveal"]["result"] == "MISSED"
    assert client.get("/api/governance/evidence-pack").json()["oversight"]["anchors_caught"] == 0
