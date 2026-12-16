"""Screen 1: policy trade-offs, agreement ceiling, probes, preflight."""
from __future__ import annotations

import json
import os
import time
from typing import Any

from fastapi import APIRouter, Depends, Query, Request

from ..auth import RequestCtx, api_error, get_ctx, require_cycle_access
from ..db import transaction
from ..ledger import append_event
from ..llm_pipeline import ingest_run, load_run_file, make_provider, run_live
from ..metrics import load_context, pilot_summary
from ..schemas import LiveRunRequest
from ..segmentation import sha256_canonical, sha256_hex

router = APIRouter(prefix="/api/pilot", tags=["pilot"])


def cached_summary(request: Request, ctx: RequestCtx, run_id: str, policy: str) -> dict[str, Any]:
    """Metrics are visitor-independent; cache per (run, human-reference digest)."""
    refs = [dict(r) for r in ctx.conn.execute(
        "SELECT artifact_id, criterion_id, rater_a_level, rater_b_level, adjudicated_level, provenance_label "
        "FROM human_references ORDER BY artifact_id, criterion_id").fetchall()]
    key = (run_id, sha256_canonical(refs))
    cache = request.app.state.summary_cache
    if key not in cache:
        cache[key] = pilot_summary(load_context(ctx.conn, run_id), "B")
    return {**cache[key], "selected_policy": policy}


def preflight(ctx: RequestCtx) -> list[dict[str, Any]]:
    row = ctx.conn.execute("SELECT value FROM schema_meta WHERE key = 'preflight_mismatches_json'").fetchone()
    return json.loads(row["value"]) if row else []


# Which sentence of the locked assignment prompt states each criterion's expectation (quoted verbatim, never paraphrased).
PROMPT_REQUIREMENT_KEYS = {"C1": "technology-related strategic problem", "C2": "Support your analysis",
                           "C3": "no oral presentation"}


def provenance_spine(ctx: RequestCtx) -> dict[str, Any]:
    """Additive: the single provenance thread (learning goal → locked rubric + prompt → criterion → decision)."""
    cycle = ctx.conn.execute("SELECT * FROM cycles WHERE id = ?", (ctx.settings.active_cycle_id,)).fetchone()
    rv = ctx.conn.execute("SELECT id, sha256_hash, rubric_json FROM rubric_versions WHERE cycle_id = ?",
                          (ctx.settings.active_cycle_id,)).fetchone()
    fx = json.loads((ctx.settings.data_dir / "cycle_fixture.json").read_text(encoding="utf-8"))
    term = next((c.get("term_label") for c in fx["cycles"] if c["id"] == cycle["id"]), None)
    prompt = cycle["assignment_prompt"]
    sentences = [x.strip() + ("" if x.strip().endswith(".") else ".") for x in prompt.split(". ") if x.strip()]
    reqs = {cid: next((x for x in sentences if key in x), None) for cid, key in PROMPT_REQUIREMENT_KEYS.items()}
    return {
        "learning_goal_code": cycle["learning_goal_code"], "learning_goal_text": cycle["learning_goal_text"],
        "term_label": term, "course_code": cycle["course_code"],
        "rubric_id": json.loads(rv["rubric_json"])["rubric_id"], "rubric_sha256": rv["sha256_hash"],
        "assignment_title": cycle["assignment_title"], "assignment_prompt": prompt,
        "assignment_prompt_sha256": sha256_hex(prompt), "assignment_prompt_version": "v1",
        "criterion_requirements": reqs,
    }


@router.get("/summary")
def summary(request: Request, policy: str = Query("B", pattern="^[ABC]$"), ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    require_cycle_access(ctx, ctx.settings.active_cycle_id, "READ_PILOT_SUMMARY", ctx.settings.active_run_id)
    data = cached_summary(request, ctx, ctx.settings.active_run_id, policy)
    run_row = ctx.conn.execute("SELECT * FROM inference_runs WHERE id = ?", (ctx.settings.active_run_id,)).fetchone()
    return {**data, "preflight_mismatches": preflight(ctx), "spine": provenance_spine(ctx),
            "run_provenance_label": "AUTHORED_SYNTHETIC_REPLAY" if run_row["mode"] == "FROZEN_REPLAY" else "LIVE_MODEL_OUTPUT",
            "provenance_label": "SYNTHETIC_DATA_PROTOTYPE"}


@router.post("/run-live")
def run_live_endpoint(body: LiveRunRequest, ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    """Gated live inference on server-side fixture IDs only (no uploads)."""
    s = ctx.settings
    if not s.enable_live_inference:
        raise api_error(403, "LIVE_DISABLED", "Live inference is disabled on this deployment (ENABLE_LIVE_INFERENCE=false).")
    key_var = "OPENAI_API_KEY" if body.provider == "openai" else "ANTHROPIC_API_KEY"
    if not os.environ.get(key_var):
        raise api_error(503, "PROVIDER_NOT_CONFIGURED", f"{key_var} is not configured.")
    require_cycle_access(ctx, s.active_cycle_id, "RUN_LIVE_INFERENCE", "run-live")
    known = {r["id"] for r in ctx.conn.execute("SELECT id FROM artifacts WHERE cycle_id = ?", (s.active_cycle_id,))}
    unknown = sorted(set(body.artifact_ids) - known)
    if unknown:
        raise api_error(422, "UNKNOWN_FIXTURE", "Only server-side fixture IDs may be evaluated.", unknown=unknown)
    limiter = ctx.request.app.state.live_rate_limit
    last = limiter.get(ctx.visitor_session_id, 0.0)
    if time.time() - last < s.live_rate_limit_seconds:
        raise api_error(429, "RATE_LIMITED", f"One live run per {s.live_rate_limit_seconds}s per session.",
                        retry_after_sec=int(s.live_rate_limit_seconds - (time.time() - last)))
    limiter[ctx.visitor_session_id] = time.time()

    cycle_fx = json.loads((s.data_dir / "cycle_fixture.json").read_text(encoding="utf-8"))
    artifacts = json.loads((s.data_dir / "artifacts.json").read_text(encoding="utf-8"))["artifacts"]
    provider = make_provider(body.provider)
    run = run_live(scorer=provider, critic=provider, cycle_fixture=cycle_fx, artifacts=artifacts,
                   frozen_reference_run=load_run_file(s.data_dir / s.frozen_run_file), artifact_ids=body.artifact_ids)
    out = s.data_dir / "frozen_runs" / f"{run['run_id'].lower()}.json"
    out.write_text(json.dumps(run, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    stats = ingest_run(ctx.conn, run)
    with transaction(ctx.conn):
        append_event(ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=s.active_cycle_id,
                     actor_type="HUMAN", actor_id=ctx.user["id"], action="LIVE_RUN_CREATED", entity_ref=run["run_id"],
                     model_id=run["scorer_model_id"], prompt_sha256=run["prompt_template_sha256"],
                     rubric_sha256=run["rubric_sha256"], payload={"artifact_ids": body.artifact_ids, **{k: v for k, v in stats.items() if k != "run_id"}})
    return {"run_id": run["run_id"], "ingest": stats,
            "note": "Live run saved and ingested. Evaluate with: python -m eval.run_eval --run " + str(out.name)}
