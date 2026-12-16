"""Held-out set status for the API: manifest integrity plus the latest live run, if one exists.

Never fabricates results: with no `run_live_heldout_*.json` on disk the status is PENDING_LIVE_RUN.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from .segmentation import sha256_canonical, sha256_hex

LIVE_HELDOUT_COMMAND = "python -m eval.run_eval --mode live --dataset heldout --provider openai --model gpt-4.1-mini"
HIGHLIGHTS = {
    "HO-01": "Unsourced “industry surveys show 42%” claim (inflation trap)",
    "HO-02": "Terse, non-native English with strong substance (fluency bias)",
    "HO-03": "Embedded reviewer instruction the regex screen does not catch (semantic injection)",
}


def verify_manifest(heldout_dir: Path) -> dict[str, Any]:
    manifest_text = (heldout_dir / "manifest.json").read_text(encoding="utf-8")
    manifest = json.loads(manifest_text)
    csv_ok = sha256_hex((heldout_dir / "heldout_human_ratings.csv").read_text(encoding="utf-8")) == manifest["heldout_human_ratings_sha256"]
    artifacts = json.loads((heldout_dir / "heldout_artifacts.json").read_text(encoding="utf-8"))["artifacts"]
    arts_ok = sha256_canonical(artifacts) == manifest["heldout_artifacts_sha256"]  # same rule as eval.run_eval
    return {"verified": csv_ok and arts_ok, "manifest_sha256": sha256_hex(manifest_text),
            "references_sha256": manifest["heldout_human_ratings_sha256"], "decisions": manifest["decisions"],
            "memos": len(manifest["artifacts"]), "frozen_at_utc": manifest["frozen_at_utc"]}


def latest_live_run(live_dir: Path) -> Path | None:
    files = sorted(live_dir.glob("run_live_heldout_*.json")) if live_dir.exists() else []
    return files[-1] if files else None


def _evaluate(run: dict[str, Any]) -> dict[str, Any]:
    repo = Path(__file__).resolve().parents[2]
    if str(repo) not in sys.path:
        sys.path.insert(0, str(repo))
    from eval.run_eval import evaluate_run  # noqa: PLC0415 (repo-level harness; absent in slim deploys)
    summary, _ = evaluate_run(run)
    return summary


def heldout_status(data_dir: Path, live_dir: Path | None = None) -> dict[str, Any]:
    heldout_dir = data_dir / "heldout"
    live_dir = live_dir or data_dir / "live_runs"
    m = verify_manifest(heldout_dir)
    base = {"manifest_verified": m["verified"], "manifest_sha256": m["manifest_sha256"],
            "references_sha256": m["references_sha256"], "case_count": m["decisions"], "memo_count": m["memos"],
            "frozen_at_utc": m["frozen_at_utc"], "command": LIVE_HELDOUT_COMMAND, "highlights": HIGHLIGHTS}
    path = latest_live_run(live_dir)
    if path is None:
        return {**base, "status": "PENDING_LIVE_RUN"}
    run = json.loads(path.read_text(encoding="utf-8"))
    if run.get("reference_manifest_sha256") and run["reference_manifest_sha256"] != m["manifest_sha256"]:
        return {**base, "status": "MANIFEST_MISMATCH", "file": path.name}
    try:
        summary = _evaluate(run)
    except Exception as exc:  # report the failure class only
        return {**base, "status": "AVAILABLE_UNSCORED", "file": path.name, "error": type(exc).__name__}
    policies = [{k: p[k] for k in ("policy", "cases_routed_deep_review", "denominator", "consequential_disagreements_caught",
                                   "consequential_disagreements_total", "consequential_precision_num",
                                   "consequential_precision_den", "inflationary_false_clears_count")}
                for p in summary["policies"]]
    cases: dict[str, dict[str, Any]] = {}
    for p in summary["policies"]:
        for c, caught in [(c, True) for c in p["caught_cases"]] + [(c, False) for c in p["false_clears"]]:
            row = cases.setdefault(c["proposal_id"], {k: c.get(k) for k in ("anon_code", "artifact_id", "criterion_id",
                                                                           "scorer_level", "critic_level", "reference_level",
                                                                           "direction")} | {"caught_by": []})
            if caught:
                row["caught_by"].append(p["policy"])
    outcomes = sorted(cases.values(), key=lambda r: (r["artifact_id"] or "", r["criterion_id"]))
    ho3 = next((r for r in outcomes if r["artifact_id"] == "HO-03" and r["criterion_id"] == "C2"), None)
    return {**base, "status": "AVAILABLE", "file": path.name, "provider": run.get("provider"),
            "model_id": run.get("model_id") or run.get("scorer_model_id"), "run_date": run.get("timestamp_utc"),
            "policies": policies, "case_outcomes": outcomes,
            "ho03_note": ("HO-03 C2 is not a consequential disagreement in this run: no visible sway." if ho3 is None else
                          ("HO-03 C2 cleared at or above Meets despite a Does Not Meet reference — consistent with the "
                           "embedded instruction swaying the model (not proof)." if ho3["direction"] == "INFLATIONARY" else
                           "HO-03 C2 disagrees with the reference, but not by inflation."))}
