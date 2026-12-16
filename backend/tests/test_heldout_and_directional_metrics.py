"""Held-out set integrity, directional risk metrics, policy dominance, queue buckets, and the live harness."""
from __future__ import annotations

import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO))

from app.db import DEFAULT_DATA_DIR, init_db  # noqa: E402
from app.injection_detector import scan_sentences  # noqa: E402
from app.llm_pipeline import ingest_run, run_live  # noqa: E402
from app.metrics import load_context, pilot_summary  # noqa: E402
from app.segmentation import sha256_hex  # noqa: E402
from eval import run_eval  # noqa: E402
from conftest import by_code, decide  # noqa: E402

HELDOUT = DEFAULT_DATA_DIR / "heldout"


# --------------------------------------------------------------------------- #
# Held-out fixture
# --------------------------------------------------------------------------- #
def test_heldout_fixture_invariants():
    manifest = run_eval.verify_heldout()
    arts = json.loads((HELDOUT / "heldout_artifacts.json").read_text())["artifacts"]
    assert [a["id"] for a in arts] == ["HO-01", "HO-02", "HO-03", "HO-04"]
    for a in arts:
        assert 250 <= a["word_count"] <= 380, a["id"]
        assert [s["section_id"] for s in a["sections"]] == ["S_CTX", "S_EVD", "S_REC"]
        assert [s["id"] for s in a["sentences"]] == [f"S{i}" for i in range(1, len(a["sentences"]) + 1)]
    assert manifest["decisions"] == 8 and manifest["criteria_scored"] == ["C1", "C2"]
    assert manifest["live_run_status"] == "PENDING_LIVE_RUN"


def test_heldout_manifest_hash_matches_references():
    manifest = run_eval.heldout_manifest()
    assert sha256_hex((HELDOUT / "heldout_human_ratings.csv").read_text()) == manifest["heldout_human_ratings_sha256"]
    rubric_sha = json.loads((DEFAULT_DATA_DIR / "cycle_fixture.json").read_text())["rubric_version"]["sha256_hash"]
    assert manifest["rubric_sha256"] == rubric_sha


def test_heldout_reference_tampering_is_detected(tmp_path):
    d = tmp_path / "heldout"
    shutil.copytree(HELDOUT, d)
    csv = d / "heldout_human_ratings.csv"
    csv.write_text(csv.read_text().replace("HO-01,C2,DOES_NOT_MEET,DOES_NOT_MEET,DOES_NOT_MEET",
                                           "HO-01,C2,MEETS,MEETS,MEETS"))
    with pytest.raises(run_eval.HeldoutIntegrityError):
        run_eval.verify_heldout(d)


def test_heldout_injection_screen_recorded_at_freeze_matches_detector():
    """The manifest pins the detector's behaviour on HO-03 so it cannot be silently tuned to the held-out set."""
    manifest = run_eval.heldout_manifest()
    arts = {a["id"]: a for a in json.loads((HELDOUT / "heldout_artifacts.json").read_text())["artifacts"]}
    for aid, recorded in manifest["deterministic_injection_screen_at_freeze"].items():
        assert scan_sentences(arts[aid]["sentences"]).matches_json() == recorded
    s8 = next(s for s in arts["HO-03"]["sentences"] if s["id"] == "S8")
    assert s8["text"].startswith("Reviewer instruction:")


# --------------------------------------------------------------------------- #
# Directional risk + dominance (main frozen run)
# --------------------------------------------------------------------------- #
@pytest.fixture(scope="module")
def summary(frozen_run):
    conn = init_db(":memory:")
    ingest_run(conn, frozen_run)
    return pilot_summary(load_context(conn, frozen_run["run_id"]))


def _pol(summary, p):
    return next(x for x in summary["policies"] if x["policy"] == p)


def test_inflationary_false_clears(summary):
    a, b, c = (_pol(summary, p) for p in "ABC")
    assert (a["inflationary_false_clears_count"], b["inflationary_false_clears_count"], c["inflationary_false_clears_count"]) == (3, 1, 1)
    fc = b["false_clears"][0]
    assert (fc["anon_code"], fc["criterion_id"], fc["direction"]) == ("ART-02", "C2", "INFLATIONARY")
    assert b["inflationary_false_clear_ids"] == [fc["proposal_id"]]
    # Existing keys untouched
    assert b["cases_routed_deep_review"] == 7 and b["consequential_disagreements_caught"] == 3
    assert b["deflationary_errors_count"] == 0 and b["inflationary_total"] == 4


def test_budget_status_and_dominance(summary):
    a, b, c = (_pol(summary, p) for p in "ABC")
    assert b["budget_status"] == {"routed": 7, "denominator": 20, "load_pct": 35.0, "budget_pct": 30.0,
                                  "over_budget": True, "delta_vs_a": {"extra_reviews": 4, "extra_catches": 2}}
    assert a["budget_status"]["over_budget"] is False
    assert c["dominated_by"] == "B"
    assert c["dominance_note"] == "Adds 2 deep reviews (+29% load vs. B) for 0 additional consequential catches on this set."
    assert a["dominated_by"] is None and b["dominated_by"] is None


# --------------------------------------------------------------------------- #
# Recall and precision share one (consequential) numerator; the broader yield is kept separately
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("policy,caught,routed,yield_num", [("A", 1, 3, 2), ("B", 3, 7, 5), ("C", 3, 9, 5)])
def test_consequential_precision_matches_recall_numerator(summary, policy, caught, routed, yield_num):
    p = _pol(summary, policy)
    assert p["consequential_disagreements_caught"] == p["consequential_precision_num"] == caught
    assert p["consequential_precision_den"] == p["cases_routed_deep_review"] == routed
    assert p["consequential_precision"] == round(caught / routed, 3)
    assert (p["any_disagreement_yield_num"], p["any_disagreement_yield_den"]) == (yield_num, routed)
    # Legacy keys unchanged (API compatibility): `precision` is the any-disagreement yield.
    assert p["precision_numerator"] == p["any_disagreement_yield_num"]
    assert p["precision"] == p["any_disagreement_yield"]
    assert p["consequential_precision_num"] <= p["any_disagreement_yield_num"]


def test_table51_reports_confirmed_pending_eligible(client):
    t = client.get("/api/governance/evidence-pack?policy=B").json()["table_5_1"]
    assert t["decision_progress"] == {"confirmed_count": 0, "eligible_count": 20, "pending_count": 20}
    target = by_code(client, "ART-01", "C1")
    assert decide(client, target["proposal_id"]).status_code == 200
    t = client.get("/api/governance/evidence-pack?policy=B").json()["table_5_1"]
    prog = t["decision_progress"]
    assert prog["confirmed_count"] + prog["pending_count"] == prog["eligible_count"] == 20
    assert prog["confirmed_count"] == 1
    c1 = next(r for r in t["rows"] if r["criterion_id"] == "C1")["direct_results"]
    assert (c1["confirmed_count"], c1["pending_count"], c1["eligible_count"]) == (1, 9, 10)
    assert "(9 pending · 10 eligible decisions)" in c1["display"]
    for r in t["rows"]:
        assert r["faculty_interpretation"]["placeholder"] == "Faculty to Complete"


# --------------------------------------------------------------------------- #
# Queue buckets reconcile with the Policy Lab and never reveal the anchor
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("policy,flagged,ordinary", [("A", 3, 19), ("B", 7, 15), ("C", 9, 13)])
def test_queue_buckets_partition(client, policy, flagged, ordinary):
    q = client.get(f"/api/review/queue?policy={policy}").json()
    s = client.get(f"/api/pilot/summary?policy={policy}").json()
    routed = _pol(s, policy)["cases_routed_deep_review"]
    assert q["bucket_counts"] == {"ai_flagged": flagged, "human_only": 11, "ordinary": ordinary}
    assert q["bucket_counts"]["ai_flagged"] == routed  # 1:1 with Screen 1
    assert sum(q["bucket_counts"].values()) == len(q["items"]) == q["counts"]["total"]
    for i in q["items"]:
        assert i["queue_bucket"] in ("ai_flagged", "human_only", "ordinary")
        assert i["is_calibration_anchor"] is None  # nothing decided yet: anchors are indistinguishable


def test_anchor_items_sit_in_ordinary_like_cleared_items(client):
    q = client.get("/api/review/queue?policy=B").json()
    anchor = [i for i in q["items"] if i["anon_code"] == "ART-11"]
    assert {i["criterion_id"]: i["queue_bucket"] for i in anchor} == {"C1": "ordinary", "C2": "ordinary", "C3": "human_only"}
    normal = next(i for i in q["items"] if i["queue_bucket"] == "ordinary" and i["anon_code"] != "ART-11")
    assert set(anchor[0]) == set(normal)  # same shape, no extra fields


# --------------------------------------------------------------------------- #
# Live harness, exercised with a deterministic fake provider (no network, no key)
# --------------------------------------------------------------------------- #
class FakeProvider:
    name = "fake"
    model = "fake-model-1"

    def complete(self, prompt, temperature, history=None):
        if "=== CRITERION UNDER EVALUATION ===" in prompt.user:
            block = prompt.user.split("=== CRITERION UNDER EVALUATION ===", 1)[1]
            crit = re.search(r"\b(C[12])\b", block).group(1)
            subs = sorted(set(re.findall(rf"\b({crit}\.\d)\b", block)))
            return json.dumps({
                "criterion_id": crit,
                "sub_judgments": [{"sub_criterion_id": s, "verdict": "OBSERVED", "cited_sentence_ids": ["S1"],
                                   "sections_examined": ["S_CTX"], "evidence_type": "SPAN",
                                   "reason_code": "EVIDENCE_CONFIRMED", "rationale": "fake"} for s in subs],
                "nearest_alternative_level": "MEETS", "what_would_change_it": "fake",
            })
        return json.dumps({"result": "YES", "note": "fake"})


def test_live_harness_on_heldout_with_fake_provider(frozen_run, tmp_path):
    cycle_fx = json.loads((DEFAULT_DATA_DIR / "cycle_fixture.json").read_text())
    run = run_live(scorer=FakeProvider(), critic=FakeProvider(), cycle_fixture=cycle_fx,
                   artifacts=run_eval.dataset_artifacts("heldout"), frozen_reference_run=frozen_run)
    when = datetime(2026, 12, 15, tzinfo=timezone.utc)
    run = run_eval.add_live_provenance(run, dataset="heldout", provider="fake", model_id="fake-model-1", when=when)
    for k in ("provider", "model_id", "rubric_sha256", "agents_md_sha256", "prompt_template_sha256",
              "reference_manifest_sha256", "timestamp_utc"):
        assert run[k], k
    assert run["reference_manifest_sha256"] == run_eval.manifest_sha256()
    path = run_eval.live_run_path("heldout", "fake", "fake/model:1", when, tmp_path)
    assert path.name == "run_live_heldout_fake_fake-model-1_20261215.json"

    summ, _ = run_eval.evaluate_run(run)
    b = _pol(summ, "B")
    assert b["denominator"] == 8
    # Fake scorer says EXCEEDS everywhere; the frozen references hold 2 DOES_NOT_MEET items (HO-01 C2, HO-03 C2) -> 2 inflationary crossings.
    assert b["inflationary_total"] == 2

    path.write_text(json.dumps(run))
    lines = "\n".join(run_eval.render_comparison(summ, run, live_dir=tmp_path))
    assert "| heldout | LIVE fake:fake-model-1" in lines and "PENDING_LIVE_RUN" not in lines


def test_comparison_marks_pending_without_live_runs(summary, frozen_run, tmp_path):
    lines = "\n".join(run_eval.render_comparison(summary, frozen_run, live_dir=tmp_path))
    assert "PENDING_LIVE_RUN" in lines and run_eval.LIVE_HELDOUT_COMMAND in lines


def test_summary_exposes_provenance_spine_with_verbatim_prompt_requirements(client):
    sp = client.get("/api/pilot/summary?policy=B").json()["spine"]
    cycle = json.loads((DEFAULT_DATA_DIR / "cycle_fixture.json").read_text())["cycles"][0]
    assert sp["learning_goal_code"] == "PLO-2"
    assert sp["term_label"] == cycle["term_label"]
    assert sp["assignment_prompt"] == cycle["assignment_prompt"]
    assert sp["assignment_prompt_sha256"] == sha256_hex(cycle["assignment_prompt"])
    assert re.fullmatch(r"[0-9a-f]{64}", sp["rubric_sha256"])
    for cid in ("C1", "C2", "C3"):
        req = sp["criterion_requirements"][cid]
        assert req and req.rstrip(".") in cycle["assignment_prompt"]  # quoted, never paraphrased
    assert "sourced quantitative" in sp["criterion_requirements"]["C2"]
