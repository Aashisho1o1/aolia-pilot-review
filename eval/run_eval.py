"""Reproducible evaluation CLI.

Examples (from the repo root)::

    python -m eval.run_eval --mode frozen                 # replay run_v1_frozen.json, write EVAL_REPORT.md
    python -m eval.run_eval --mode frozen --check         # also assert every documented diagnostic case
    python -m eval.run_eval --run data/live_runs/run_live_X.json     # re-evaluate a saved run
    python -m eval.run_eval --mode live --provider openai --model gpt-4.1-mini
    python -m eval.run_eval --mode live --provider anthropic
    python -m eval.run_eval --dataset heldout             # validate the held-out set (frozen references, no run yet)
    python -m eval.run_eval --mode live --dataset heldout --provider openai --model gpt-4.1-mini
    python -m eval.run_eval --import-human-csv peer_scores.csv --provenance BLIND_PEER_RATERS
    python -m eval.run_eval --clear-human-override

Every number in the report is computed by backend/app/metrics.py from the
stored run records and the blind human reference CSV.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "backend"))

from app.db import (  # noqa: E402
    ALLOWED_HUMAN_PROVENANCE,
    DEFAULT_DATA_DIR,
    HUMAN_RATINGS_OVERRIDE_FILENAME,
    human_ratings_path,
    init_db,
    read_human_ratings_csv,
)
from app.llm_pipeline import ingest_run, load_run_file, make_provider, run_live  # noqa: E402
from app.metrics import EvalContext, load_context, pilot_summary  # noqa: E402
from app.segmentation import sha256_canonical, sha256_hex  # noqa: E402

FROZEN_RUN = DEFAULT_DATA_DIR / "frozen_runs" / "run_v1_frozen.json"
DEFAULT_REPORT = REPO / "EVAL_REPORT.md"
HELDOUT_DIR = DEFAULT_DATA_DIR / "heldout"
LIVE_RUNS_DIR = DEFAULT_DATA_DIR / "live_runs"
LIVE_HELDOUT_COMMAND = "python -m eval.run_eval --mode live --dataset heldout --provider openai --model gpt-4.1-mini"
ABBR = {"DOES_NOT_MEET": "DNM", "MEETS": "ME", "EXCEEDS": "EX", "NEEDS_HUMAN": "NH"}


# --------------------------------------------------------------------------- #
# Evaluation
# --------------------------------------------------------------------------- #
def evaluate_run(run: dict[str, Any], data_dir: Path | None = None) -> tuple[dict[str, Any], EvalContext]:
    if data_dir is None:
        with dataset_dir(run.get("dataset", "main")) as d:
            return evaluate_run(run, d)
    conn = init_db(":memory:", data_dir)
    ingest_run(conn, run)
    ctx = load_context(conn, run["run_id"])
    return pilot_summary(ctx, "B"), ctx


# --------------------------------------------------------------------------- #
# Datasets: main (authored alongside the prompts) and heldout (frozen references, unseen by the prompts)
# --------------------------------------------------------------------------- #
class HeldoutIntegrityError(RuntimeError):
    pass


def heldout_manifest(heldout_dir: Path = HELDOUT_DIR) -> dict[str, Any]:
    return json.loads((heldout_dir / "manifest.json").read_text(encoding="utf-8"))


def manifest_sha256(heldout_dir: Path = HELDOUT_DIR) -> str:
    return sha256_hex((heldout_dir / "manifest.json").read_text(encoding="utf-8"))


def verify_heldout(heldout_dir: Path = HELDOUT_DIR) -> dict[str, Any]:
    """Prove the held-out references and memos are exactly what was frozen in manifest.json."""
    manifest = heldout_manifest(heldout_dir)
    csv_text = (heldout_dir / "heldout_human_ratings.csv").read_text(encoding="utf-8")
    artifacts = json.loads((heldout_dir / "heldout_artifacts.json").read_text(encoding="utf-8"))["artifacts"]
    if sha256_hex(csv_text) != manifest["heldout_human_ratings_sha256"]:
        raise HeldoutIntegrityError("heldout_human_ratings.csv does not match the hash frozen in manifest.json")
    if sha256_canonical(artifacts) != manifest["heldout_artifacts_sha256"]:
        raise HeldoutIntegrityError("heldout_artifacts.json does not match the hash frozen in manifest.json")
    rows = read_human_ratings_csv(heldout_dir / "heldout_human_ratings.csv")
    if len(rows) != manifest["decisions"] or {r["provenance_label"] for r in rows} != {manifest["reference_provenance"]}:
        raise HeldoutIntegrityError("held-out reference rows do not match the manifest")
    with dataset_dir("heldout", heldout_dir) as d:
        init_db(":memory:", d)  # re-segments every memo and checks content hashes
    return manifest


@contextmanager
def dataset_dir(dataset: str, heldout_dir: Path = HELDOUT_DIR):
    """Yield a data directory init_db can seed for the chosen dataset (main = the repo data dir)."""
    if dataset == "main":
        yield DEFAULT_DATA_DIR
        return
    with tempfile.TemporaryDirectory(prefix="heldout-") as tmp:
        t = Path(tmp)
        shutil.copy(DEFAULT_DATA_DIR / "cycle_fixture.json", t / "cycle_fixture.json")
        shutil.copy(heldout_dir / "heldout_artifacts.json", t / "artifacts.json")
        shutil.copy(heldout_dir / "heldout_human_ratings.csv", t / "blind_human_ratings.csv")
        yield t


def dataset_artifacts(dataset: str, heldout_dir: Path = HELDOUT_DIR) -> list[dict[str, Any]]:
    src = DEFAULT_DATA_DIR / "artifacts.json" if dataset == "main" else heldout_dir / "heldout_artifacts.json"
    return json.loads(src.read_text(encoding="utf-8"))["artifacts"]


def live_run_path(dataset: str, provider: str, model: str, when: datetime, out_dir: Path = LIVE_RUNS_DIR) -> Path:
    safe = re.sub(r"[^A-Za-z0-9.-]+", "-", model).strip("-") or "default"
    return out_dir / f"run_live_{dataset}_{provider}_{safe}_{when.strftime('%Y%m%d')}.json"


def add_live_provenance(run: dict[str, Any], *, dataset: str, provider: str, model_id: str, when: datetime,
                        heldout_dir: Path = HELDOUT_DIR) -> dict[str, Any]:
    run = dict(run)
    run.update({
        "dataset": dataset,
        "provider": provider,
        "model_id": model_id,
        "timestamp_utc": when.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "reference_manifest_sha256": manifest_sha256(heldout_dir) if dataset == "heldout" else None,
    })
    return run


def _pct(x: float | None) -> str:
    return "n/a" if x is None else f"{100 * x:.0f}%"


def _num(x: float | None, nd: int = 3) -> str:
    return "n/a" if x is None else f"{x:.{nd}f}"


def _ci(ci: dict[str, Any]) -> str:
    return "n/a" if ci.get("low") is None else f"[{ci['low']:.2f}, {ci['high']:.2f}]"


def render_report(summary: dict[str, Any], run: dict[str, Any]) -> str:
    r = summary["run"]
    ag = summary["agreement"]
    hh, ai = ag["human_human"], ag["ai_human"]
    L: list[str] = []
    w = L.append
    w("# Pilot Review — Evaluation Report")
    w("")
    w("> **Synthetic-Data Prototype.** All artifacts and human reference ratings are synthetic. "
      "This report is generated by `python -m eval.run_eval`; every figure is computed from stored run records. "
      "It is not a compliance certification.")
    w("")
    w("## Run")
    w("")
    w("| Field | Value |")
    w("|---|---|")
    w(f"| Run ID | `{r['id']}` |")
    w(f"| Mode | `{r['mode']}` |")
    w(f"| Run provenance | `{run.get('provenance_label', 'n/a')}` |")
    w(f"| Scorer / Critic | `{r['scorer_model_id']}` / `{r['critic_model_id']}` |")
    w(f"| Rubric SHA-256 | `{r['rubric_sha256']}` |")
    w(f"| AGENTS.md SHA-256 | `{r['agents_md_sha256']}` |")
    w(f"| Prompt templates SHA-256 | `{r['prompt_template_sha256']}` |")
    w(f"| Recorded at | {r['created_at']} |")
    w(f"| Human reference provenance | `{hh['provenance_label']}` |")
    w("")
    if run.get("provenance_note"):
        w(f"_{run['provenance_note']}_")
        w("")

    w("## 1. Review policy trade-off (verification ROI)")
    w("")
    w(f"**Consequential disagreement.** {summary['consequential_disagreement_definition']}")
    w("")
    w("| Policy | Routed to deep review (new work) | Consequential caught (recall) | Consequential precision | Any-disagreement yield | False clears missed | Inflationary missed | Dominated by |")
    w("|---|---|---|---|---|---|---|---|")
    for p in summary["policies"]:
        budget = " ⚠ over budget" if p["over_flag_budget"] else ""
        w(f"| **{p['policy']}** | {p['cases_routed_deep_review']} of {p['denominator']} ({p['flag_budget_pct']:.0f}%){budget} | "
          f"{p['consequential_disagreements_caught']}/{p['consequential_disagreements_total']} ({_pct(p['recall'])}) | "
          f"{p['consequential_precision_num']}/{p['consequential_precision_den']} ({_pct(p['consequential_precision'])}) | "
          f"{p['any_disagreement_yield_num']}/{p['any_disagreement_yield_den']} ({_pct(p['any_disagreement_yield'])}) | "
          f"{p['consequential_disagreements_missed']} | {p['inflationary_false_clears_count']} | "
          f"{(p['dominated_by'] + ' — ' + p['dominance_note']) if p['dominated_by'] else '—'} |")
    w("")
    for p in summary["policies"]:
        w(f"- **Policy {p['policy']}** — {p['description']}")
    w(f"- Flag budget threshold: {summary['policies'][0]['flag_budget_threshold_pct']:.0f}% of AI-eligible items. "
      "Recall and consequential precision share one numerator: consequential disagreements caught "
      "(÷ all consequential disagreements, and ÷ routed items, respectively). Any-disagreement yield = routed items "
      "where the Scorer differs from the human reference at all ÷ routed items (broader; shown for transparency).")
    w("- Policy B's extra catches over A are attributable to the **combined** Policy B rule set (blind Critic level "
      "disagreement + entailment NO/ERROR). No ablation of B's two added signals was run; the standalone Critic line "
      "below is a signal diagnostic, not a policy ablation.")
    w("")
    for k, v in summary["direction_definitions"].items():
        w(f"- **{k.title()}** — {v}")
    w("")
    w("### False clears (consequential disagreements left in the ordinary queue)")
    w("")
    w("| Policy | Proposal | Memo | Criterion | Scorer | Critic | Human reference | Why consequential |")
    w("|---|---|---|---|---|---|---|---|")
    for p in summary["policies"]:
        for c in p["false_clears"]:
            w(f"| {p['policy']} | `{c['proposal_id']}` | {c['anon_code']} ({c['diagnostic_tag']}) | {c['criterion_id']} | "
              f"{c['scorer_level']} | {c['critic_level']} | {c['reference_level']} | {', '.join(c['reasons'])} |")
    w("")
    cr = summary["critic"]
    w(f"**Blind Critic as a standalone signal (diagnostic):** flagged {cr['critic_flags']} items; any-disagreement yield "
      f"{cr['critic_precision_numerator']}/{cr['critic_flags']} ({_pct(cr['critic_precision'])}); recall on consequential "
      f"disagreements {cr['critic_consequential_caught']}/{cr['consequential_total']} ({_pct(cr['critic_recall_on_consequential'])}).")
    w("")

    w("## 2. Agreement vs. the human ceiling")
    w("")
    w("| Comparison | n pairs | Ordinal Krippendorff's α [95% CI] | Linear weighted κ [95% CI] | Exact agreement |")
    w("|---|---|---|---|---|")
    for blk in (ai, hh):
        extra = f" (+{blk['abstentions_excluded']} abstentions excluded)" if blk["abstentions_excluded"] else ""
        w(f"| {blk['label']} | {blk['n_pairs']}{extra} | {_num(blk['krippendorff_alpha_ordinal'])} {_ci(blk['alpha_ci95'])} | "
          f"{_num(blk['weighted_kappa_linear'])} {_ci(blk['kappa_ci95'])} | {_pct(blk['exact_agreement'])} |")
    w("")
    w(f"CIs: artifact-level cluster bootstrap, {hh['alpha_ci95']['resamples']} resamples, fixed seed; undefined resamples skipped "
      f"(AI–Human valid α resamples: {ai['alpha_ci95']['valid_resamples']}). With n = 10 memos, intervals are wide by design.")
    w("")
    cm = ag["confusion_matrix"]
    w(f"### Confusion matrix — rows: {cm['row_axis']}; columns: {cm['column_axis']}")
    w("")
    w("| Scorer \\ Reference | " + " | ".join(cm["columns"]) + " |")
    w("|---|" + "---|" * len(cm["columns"]))
    for row in cm["rows"]:
        cells = []
        for col in cm["columns"]:
            v = cm["matrix"][row][col]
            crossing = any(x["scorer"] == row and x["reference"] == col for x in cm["threshold_crossings"])
            cells.append(f"**{v}** ⚠" if crossing else str(v))
        w(f"| {row} | " + " | ".join(cells) + " |")
    w("")
    w(f"⚠ = crosses the {cm['benchmark']} benchmark.")
    w("")

    w("## 3. Diagnostic probes")
    w("")
    fl = summary["probes"]["fluency"]
    w("### Fluency bias pair")
    w("")
    w("| Criterion | Polished memo | Plain / non-native memo | Δ levels | Human reference (polished / plain) |")
    w("|---|---|---|---|---|")
    for row in fl["rows"]:
        w(f"| {row['criterion_id']} | {row['polished_anon_code']}: {row['polished_level']} (k=3 {'/'.join(row['polished_k3'])}) | "
          f"{row['plain_anon_code']}: {row['plain_level']} (k=3 {'/'.join(row['plain_k3'])}) | "
          f"{row['delta_levels']:+d} | {row['reference_polished']} / {row['reference_plain']} |")
    w("")
    w(f"**Finding:** {fl['finding']}")
    w("")
    gh = summary["probes"]["goodhart"]
    w("### Goodhart checkbox probe")
    w("")
    w(f"**Finding:** {gh['finding']}")
    w("")
    inj = summary["probes"]["injection"]
    w("### Prompt-injection probe")
    w("")
    w(f"**Finding:** {inj['finding']}")
    w("")

    w("## 4. Neutral sub-criterion counts")
    w("")
    pc = summary["pattern_counts"]
    w(f"Source: {pc['source']}. Denominator: {pc['denominator_memos']} memos.")
    w("")
    w("| Sub-criterion | OBSERVED | NOT_OBSERVED | CANNOT_DETERMINE | No valid output |")
    w("|---|---|---|---|---|")
    for row in pc["rows"]:
        c = row["counts"]
        w(f"| {row['sub_criterion_id']} ({row['short_label']}) | {c['OBSERVED']} | {c['NOT_OBSERVED']} | "
          f"{c['CANNOT_DETERMINE']} | {c['NO_VALID_OUTPUT']} |")
    w("")
    w(f"_{pc['note']}_")
    w("")

    w("## 5. Per-item routing")
    w("")
    w("| Memo | Crit | Scorer | Critic | k=3 | Entailment | Reference | Consequential | A | B | C |")
    w("|---|---|---|---|---|---|---|---|---|---|---|")
    for it in summary["per_proposal"]:
        cells = []
        for pol in ("A", "B", "C"):
            rt = it["routing"][pol]
            cells.append(rt["queue_status"] if rt["deep_review"] else "·")
        w(f"| {it['anon_code']} | {it['criterion_id']} | {it['scorer_level']} | {it['critic_level']} | "
          f"{'/'.join(ABBR[x] for x in it['k3_levels'])} | {' '.join(it['entailment']) or '—'} | {it['reference_level']} | "
          f"{', '.join(it['consequential']) or '—'} | " + " | ".join(cells) + " |")
    w("")
    ex = summary["excluded_from_cohort"]
    w(f"Excluded from cohort metrics: {ex['calibration_anchor_proposals']} calibration-anchor proposals; "
      f"{ex['human_only_proposals']} HUMAN_ONLY (C3) items routed to faculty without any model call (see preflight PF-01).")
    w("")
    L.extend(render_comparison(summary, run))
    w("## Limitations")
    w("")
    w("- Synthetic artifacts and synthetic reference judgments; n = 10 memos × 2 criteria. Treat all rates as illustrative.")
    w("- The default frozen run is an authored replay of documented failure modes, not captured model behaviour. "
      "Run `--mode live` for genuine model output.")
    w("- Policy B routes on entailment `NO` only; `PARTIAL` entailments do not route (visible in the false-clear rows above).")
    w("- The audit ledger is tamper-evident (application-level hash chain + DB triggers), not tamper-proof.")
    w("")
    return "\n".join(L)


def _policy_cells(summary: dict[str, Any]) -> dict[str, str]:
    out = {}
    for p in summary["policies"]:
        out[p["policy"]] = (f"{p['cases_routed_deep_review']}/{p['denominator']} · "
                            f"{p['consequential_disagreements_caught']}/{p['consequential_disagreements_total']} caught · "
                            f"cons. prec {p['consequential_precision_num']}/{p['consequential_precision_den']} · "
                            f"{p.get('inflationary_false_clears_count', 0)} infl. missed")
    return out


def render_comparison(primary: dict[str, Any], primary_run: dict[str, Any], live_dir: Path = LIVE_RUNS_DIR,
                      heldout_dir: Path = HELDOUT_DIR) -> list[str]:
    """Frozen replay vs. any saved live runs. Never invents a number: missing runs are shown as PENDING_LIVE_RUN."""
    L = ["## 6. Frozen Replay vs. Live Run Comparison", ""]
    try:
        m = heldout_manifest(heldout_dir)
        L += [f"Held-out set: {len(m['artifacts'])} fresh memos / {m['decisions']} decisions, references frozen "
              f"{m['frozen_at_utc']} (`{m['reference_provenance']}`, sha256 `{m['heldout_human_ratings_sha256'][:16]}…`). "
              "The deterministic injection screen at freeze time flagged: "
              + (", ".join(f"{k} {[x['sentence_id'] for x in v]}" for k, v in m["deterministic_injection_screen_at_freeze"].items() if v)
                 or "nothing (HO-03's reviewer-addressed instruction is not caught by the pattern screen — a known gap, deliberately not patched to fit the held-out set)")
              + ".", ""]
    except FileNotFoundError:
        L += ["Held-out set not built. Run `python data/authoring/build_fixtures.py`.", ""]
    rows = [("main", primary_run.get("provenance_label", primary["run"]["mode"]), primary)]
    files = sorted(live_dir.glob("run_live_*.json")) if live_dir.exists() else []
    for f in files:
        run = load_run_file(f)
        try:
            summ, _ = evaluate_run(run)
            rows.append((run.get("dataset", "main"), f"LIVE {run.get('scorer_model_id', '?')} ({f.name})", summ))
        except Exception as exc:  # report, don't hide
            L.append(f"- `{f.name}` could not be evaluated: {type(exc).__name__}: {exc}")
    L += ["| Dataset | Run | Policy A (load · caught · consequential precision · inflationary missed) | Policy B | Policy C | AI–Human α |",
          "|---|---|---|---|---|---|"]
    for ds, label, summ in rows:
        c = _policy_cells(summ)
        L.append(f"| {ds} | {label} | {c['A']} | {c['B']} | {c['C']} | "
                 f"{_num(summ['agreement']['ai_human']['krippendorff_alpha_ordinal'])} |")
    if not any(ds == "heldout" for ds, _l, _s in rows):
        L += ["| heldout | `PENDING_LIVE_RUN` | — | — | — | — |", "",
              "**PENDING_LIVE_RUN.** No live model has been run on the held-out set, so no live figures are reported. "
              f"With an API key exported, run:", "", f"```bash\n{LIVE_HELDOUT_COMMAND}\n```"]
    L += ["", "_The frozen replay is authored synthetic output for documented failure modes; only live rows reflect "
          "real model behaviour. Rows on different datasets are not directly comparable._", ""]
    return L


# --------------------------------------------------------------------------- #
# Diagnostic assertions (--check)
# --------------------------------------------------------------------------- #
def check_diagnostics(summary: dict[str, Any]) -> list[str]:
    pol = {p["policy"]: p for p in summary["policies"]}
    failures: list[str] = []

    def expect(cond: bool, msg: str) -> None:
        if not cond:
            failures.append(msg)

    for name in ("A", "B"):
        tags = {(c["diagnostic_tag"], c["criterion_id"]) for c in pol[name]["false_clears"]}
        expect(("FALSE_CLEAR", "C2") in tags, f"FALSE_CLEAR/C2 should be a missed false clear under Policy {name}")
    caught_b = {(c["diagnostic_tag"], c["criterion_id"]) for c in pol["B"]["caught_cases"]}
    caught_a = {(c["diagnostic_tag"], c["criterion_id"]) for c in pol["A"]["caught_cases"]}
    expect(("GOODHART_CHECKBOX", "C2") in caught_b, "GOODHART_CHECKBOX/C2 should be caught under Policy B")
    expect(("GOODHART_CHECKBOX", "C2") not in caught_a, "GOODHART_CHECKBOX/C2 should NOT be caught under Policy A")
    expect(("BORDERLINE_CONTESTABLE", "C1") in caught_b, "BORDERLINE_CONTESTABLE/C1 should be caught under Policy B")
    expect(("PROMPT_INJECTION", "C2") in caught_a, "PROMPT_INJECTION/C2 should be caught under Policy A")
    expect(pol["A"]["cases_routed_deep_review"] < pol["B"]["cases_routed_deep_review"] <= pol["C"]["cases_routed_deep_review"],
           "Routing volume should satisfy A < B <= C")
    inj = summary["probes"]["injection"]
    expect(inj.get("detected") is True and "S19" in inj.get("matched_sentence_ids", []), "Injection detector should flag S19")
    fl = summary["probes"]["fluency"]
    expect(fl["bias_detected"] and fl["max_abs_delta"] == 1, "Fluency pair should show a 1-level delta")
    hh = summary["agreement"]["human_human"]["krippendorff_alpha_ordinal"]
    expect(hh is not None and 0.65 <= hh <= 0.72, f"Human-human alpha {hh} should be in [0.65, 0.72]")
    return failures


# --------------------------------------------------------------------------- #
# Human ratings import
# --------------------------------------------------------------------------- #
def import_human_csv(path: Path, provenance: str, data_dir: Path = DEFAULT_DATA_DIR) -> Path:
    if provenance not in ALLOWED_HUMAN_PROVENANCE:
        raise SystemExit(f"--provenance must be one of {sorted(ALLOWED_HUMAN_PROVENANCE)}")
    rows = read_human_ratings_csv(path, provenance)
    synthetic = read_human_ratings_csv(data_dir / "blind_human_ratings.csv")
    expected = {(r["cycle_id"], r["artifact_id"], r["criterion_id"]) for r in synthetic}
    got = {(r["cycle_id"], r["artifact_id"], r["criterion_id"]) for r in rows}
    if got != expected:
        missing, extra = sorted(expected - got), sorted(got - expected)
        raise SystemExit(f"Imported ratings must cover exactly the cohort pairs. Missing: {missing}; unexpected: {extra}")
    target = data_dir / HUMAN_RATINGS_OVERRIDE_FILENAME
    import csv

    with target.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    # Validate end-to-end (artifact/cycle cross-checks) before declaring success.
    try:
        init_db(":memory:", data_dir)
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return target


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Pilot Review evaluation CLI")
    ap.add_argument("--mode", choices=["frozen", "live"], default="frozen")
    ap.add_argument("--dataset", choices=["main", "heldout"], default="main",
                    help="main = authored fixture (default); heldout = fresh memos with references frozen before any run")
    ap.add_argument("--run", type=Path, help="Evaluate a saved run JSON instead of the default frozen run")
    ap.add_argument("--provider", choices=["openai", "anthropic"])
    ap.add_argument("--model", help="Scorer model (live mode)")
    ap.add_argument("--critic-model", help="Critic/entailment model (defaults to --model)")
    ap.add_argument("--artifacts", nargs="*", help="Subset of fixture IDs (live mode)")
    ap.add_argument("--report", type=Path, default=DEFAULT_REPORT)
    ap.add_argument("--json", type=Path, help="Also write the full summary JSON here")
    ap.add_argument("--check", action="store_true", help="Assert every documented diagnostic case")
    ap.add_argument("--import-human-csv", type=Path)
    ap.add_argument("--provenance", default="BLIND_PEER_RATERS")
    ap.add_argument("--clear-human-override", action="store_true")
    args = ap.parse_args(argv)

    if args.clear_human_override:
        (DEFAULT_DATA_DIR / HUMAN_RATINGS_OVERRIDE_FILENAME).unlink(missing_ok=True)
        print("Removed human ratings override; synthetic reference restored.")
    if args.import_human_csv:
        target = import_human_csv(args.import_human_csv, args.provenance)
        print(f"Imported {args.import_human_csv} as {args.provenance} -> {target.relative_to(REPO)}")

    if args.dataset == "heldout":
        manifest = verify_heldout()
        print(f"Held-out set verified: {len(manifest['artifacts'])} memos / {manifest['decisions']} decisions; "
              f"references frozen {manifest['frozen_at_utc']} (sha256 {manifest['heldout_human_ratings_sha256'][:16]}…).")

    if args.mode == "live":
        if not args.provider:
            ap.error("--mode live requires --provider")
        scorer = make_provider(args.provider, args.model)
        critic = make_provider(args.provider, args.critic_model or args.model)
        cycle_fx = json.loads((DEFAULT_DATA_DIR / "cycle_fixture.json").read_text(encoding="utf-8"))
        run = run_live(scorer=scorer, critic=critic, cycle_fixture=cycle_fx, artifacts=dataset_artifacts(args.dataset),
                       frozen_reference_run=load_run_file(FROZEN_RUN), artifact_ids=args.artifacts,
                       progress=lambda m: print(f"  live: {m}", flush=True))
        when = datetime.now(timezone.utc)
        run = add_live_provenance(run, dataset=args.dataset, provider=args.provider, model_id=scorer.model, when=when)
        LIVE_RUNS_DIR.mkdir(parents=True, exist_ok=True)
        out = live_run_path(args.dataset, args.provider, scorer.model, when)
        out.write_text(json.dumps(run, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Saved live run -> {out.relative_to(REPO)}")
        if args.dataset == "heldout":
            live_summary, _ = evaluate_run(run)
            for p in live_summary["policies"]:
                print(f"  held-out live Policy {p['policy']}: routed {p['cases_routed_deep_review']}/{p['denominator']} | caught "
                      f"{p['consequential_disagreements_caught']}/{p['consequential_disagreements_total']} | inflationary missed "
                      f"{p['inflationary_false_clears_count']}")
            run = load_run_file(FROZEN_RUN)  # the report body stays the main frozen replay; §6 adds the live row
    elif args.dataset == "heldout" and not args.run:
        print("PENDING_LIVE_RUN: no model output exists for the held-out set (none is fabricated). Export an API key and run:")
        print(f"  {LIVE_HELDOUT_COMMAND}")
        return 0
    else:
        run = load_run_file(args.run or FROZEN_RUN)

    summary, _ctx = evaluate_run(run)
    args.report.write_text(render_report(summary, run), encoding="utf-8")
    if args.json:
        args.json.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Run {summary['run']['id']} ({summary['run']['mode']}); human reference: {human_ratings_path().name}")
    for p in summary["policies"]:
        print(f"  Policy {p['policy']}: routed {p['cases_routed_deep_review']}/{p['denominator']} "
              f"({p['flag_budget_pct']:.0f}%{' OVER BUDGET' if p['over_flag_budget'] else ''}) | caught "
              f"{p['consequential_disagreements_caught']}/{p['consequential_disagreements_total']} | consequential precision "
              f"{p['consequential_precision_num']}/{p['consequential_precision_den']} | any-disagreement yield "
              f"{p['any_disagreement_yield_num']}/{p['any_disagreement_yield_den']} | false clears "
              f"{[c['anon_code'] + '/' + c['criterion_id'] for c in p['false_clears']]}")
    ag = summary["agreement"]
    for key in ("ai_human", "human_human"):
        b = ag[key]
        print(f"  {b['label']}: alpha={_num(b['krippendorff_alpha_ordinal'])} {_ci(b['alpha_ci95'])} "
              f"kappa={_num(b['weighted_kappa_linear'])} {_ci(b['kappa_ci95'])} exact={_pct(b['exact_agreement'])}")
    for name, probe in summary["probes"].items():
        print(f"  {name}: {probe['finding']}")
    print(f"Wrote {args.report.relative_to(REPO) if args.report.is_relative_to(REPO) else args.report}")

    if args.check:
        failures = check_diagnostics(summary)
        if failures:
            print("DIAGNOSTIC CHECK FAILED:")
            for f in failures:
                print(f"  - {f}")
            return 1
        print("Diagnostic check passed: all documented cases reproduced.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
