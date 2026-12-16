"""Table 5-1 provenance traces, response hygiene (no-store, no input echo), health, and held-out status."""
from __future__ import annotations

import json

from conftest import by_code, decide

from app.heldout import heldout_status
from app.llm_pipeline import validate_model_output


def test_no_store_headers_on_review_and_governance(client):
    pid = by_code(client, "ART-02", "C2")["proposal_id"]
    for path in (f"/api/review/proposal/{pid}?policy=B", "/api/governance/evidence-pack?policy=B", "/api/review/queue?policy=B"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert r.headers["cache-control"] == "no-store, private", path


def test_confirmed_traces_exact_provenance_excludes_pending_and_anchors(client):
    assert client.get("/api/governance/evidence-pack?policy=B").json()["confirmed_traces"] == []
    miss = by_code(client, "ART-02", "C2")
    anchor = by_code(client, "ART-11", "C2")
    assert decide(client, miss["proposal_id"], "OVERRIDDEN", "DOES_NOT_MEET",
                  "[S12] is unsourced and not linked to the recommendation.", "UNSOURCED_CLAIM").status_code == 200
    assert decide(client, anchor["proposal_id"], "OVERRIDDEN", "DOES_NOT_MEET",
                  "[S8] contradicts the recommendation in [S11].", "RUBRIC_BOUNDARY").status_code == 200
    pack = client.get("/api/governance/evidence-pack?policy=B").json()
    traces = pack["confirmed_traces"]
    assert [t["anon_code"] for t in traces] == ["ART-02"]  # anchor and undecided proposals excluded
    t = traces[0]
    assert (t["criterion_id"], t["ai_proposed_level"], t["final_level"], t["decision_type"]) == ("C2", "MEETS", "DOES_NOT_MEET", "OVERRIDDEN")
    assert t["reason_code"] == "UNSOURCED_CLAIM" and t["reviewer_name"]
    assert t["rubric_sha256"] == pack["rubric"]["sha256"]
    assert "sourced quantitative" in t["assignment_prompt_excerpt"]
    assert "S12" in t["cited_sentence_ids"]
    s12 = next(s for s in t["cited_sentences"] if s["id"] == "S12")
    assert s12["text"] == "Manual review accounts for 70% of delays."
    ev = next(e for e in pack["ledger"]["events"] if e["seq"] == t["ledger_seq"])
    assert ev["event_hash"] == t["ledger_event_hash"] and ev["action"] == "FACULTY_OVERRIDDEN"
    # Sentence text never enters the audit ledger.
    assert all("Manual review accounts" not in json.dumps(e["payload"]) for e in pack["ledger"]["events"])
    # Exported snapshots keep IDs only.
    dl = client.get("/api/governance/evidence-pack?policy=B&download=true").json()
    assert dl["confirmed_traces"][0]["cited_sentences"] is None and "S12" in dl["confirmed_traces"][0]["cited_sentence_ids"]


def test_422_does_not_echo_submitted_input(client):
    secret = "Manual review accounts for 70% of delays."
    r = client.post("/api/review/decisions", json={"proposal_id": 123, "rationale": secret})
    assert r.status_code == 422
    assert secret not in r.text and r.json()["detail"]["code"] == "VALIDATION_ERROR"


def test_model_validation_errors_never_echo_output_text():
    leaked = "STUDENT SENTENCE THAT MUST NOT LEAK"
    res = validate_model_output({"criterion_id": leaked, "sub_judgments": leaked}, {"sentences": []},
                                {"criterion_id": "C2", "sub_criteria": []})
    assert not res.ok and leaked not in " ".join(res.errors)


def test_health_reports_mode_cycle_and_live_availability(client):
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["mode"] == "FROZEN_REPLAY" and h["active_cycle"]
    assert h["live_heldout_available"] is False


def test_heldout_status_pending_without_live_runs(client):
    s = client.get("/api/pilot/heldout-status").json()
    assert s["status"] == "PENDING_LIVE_RUN" and s["manifest_verified"] is True
    assert s["case_count"] == 8 and s["memo_count"] == 4
    assert s["command"].startswith("python -m eval.run_eval --mode live --dataset heldout")
    assert "policies" not in s  # nothing fabricated


def test_heldout_status_scores_a_live_run_when_present(tmp_path, frozen_run):
    from test_heldout_and_directional_metrics import FakeProvider  # noqa: PLC0415
    from eval import run_eval  # noqa: PLC0415
    from app.llm_pipeline import run_live  # noqa: PLC0415
    from app.db import DEFAULT_DATA_DIR  # noqa: PLC0415

    cycle_fx = json.loads((DEFAULT_DATA_DIR / "cycle_fixture.json").read_text())
    run = run_live(scorer=FakeProvider(), critic=FakeProvider(), cycle_fixture=cycle_fx,
                   artifacts=run_eval.dataset_artifacts("heldout"), frozen_reference_run=frozen_run)
    from datetime import datetime, timezone  # noqa: PLC0415
    run = run_eval.add_live_provenance(run, dataset="heldout", provider="fake", model_id="fake-model-1",
                                       when=datetime(2026, 12, 15, tzinfo=timezone.utc))
    live = tmp_path / "live_runs"
    live.mkdir()
    (live / "run_live_heldout_fake_fake-model-1_20261215.json").write_text(json.dumps(run))
    s = heldout_status(DEFAULT_DATA_DIR, live)
    assert s["status"] == "AVAILABLE", s
    assert {p["policy"] for p in s["policies"]} == {"A", "B", "C"}
    assert all(p["denominator"] == 8 for p in s["policies"])
    assert s["ho03_note"]
