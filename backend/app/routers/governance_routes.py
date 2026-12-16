"""Screen 3: ledger, live chain verification, scope enforcement demo, tamper sandbox, evidence pack, reset."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from ..auth import RequestCtx, api_error, get_ctx, require_cycle_access, start_visitor_session
from ..db import transaction
from ..ledger import append_event, list_events, simulate_rogue_dba_tamper, verify_chain
from ..metrics import load_context
from ..reporting import evidence_pack

router = APIRouter(prefix="/api/governance", tags=["governance"])

LEDGER_LABEL = "Tamper-Evident (Application-Level Hash Chain + DB Triggers)"


@router.get("/ledger")
def ledger(ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    require_cycle_access(ctx, ctx.settings.active_cycle_id, "READ_LEDGER", "ledger")
    return {"label": LEDGER_LABEL, "events": list_events(ctx.conn, ctx.visitor_session_id)}


@router.get("/ledger/verify")
def verify(ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    require_cycle_access(ctx, ctx.settings.active_cycle_id, "VERIFY_LEDGER", "ledger")
    v = verify_chain(ctx.conn, ctx.visitor_session_id)
    msg = (f"VERIFIED ({v.event_count} events intact · Head: {v.head_hash[:8]}…)" if v.status == "VERIFIED"
           else f"CHAIN BROKEN AT EVENT #{v.broken_at_seq}" if v.status == "BROKEN" else "EMPTY")
    return {"label": LEDGER_LABEL, "message": msg, **v.to_dict()}


@router.post("/test-expired-scope")
def test_expired_scope(ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    """Attempt a real artifact read in the expired Fall 2026 cycle through the same guard as every route."""
    s = ctx.settings
    art = ctx.conn.execute("SELECT id, cycle_id FROM artifacts WHERE id = ?", (s.expired_demo_artifact_id,)).fetchone()
    if art is None:
        raise api_error(404, "NOT_FOUND", "Expired-cycle demo artifact missing.")
    require_cycle_access(ctx, art["cycle_id"], "READ_ARTIFACT", art["id"])
    # Unreachable while the cycle is expired; returned only if the fixture is misconfigured.
    return {"status": "ALLOWED", "warning": "Expected ACCESS_DENIED; check cycle fixture expiry."}


@router.post("/demo-tamper")
def demo_tamper(seq: int | None = Query(None), ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    if not ctx.settings.allow_demo_tamper:
        raise api_error(403, "DEMO_TAMPER_DISABLED", "Sandbox tamper demonstration is disabled (ALLOW_DEMO_TAMPER=false).",
                        cli_hint="python eval/tamper_demo.py --seq <N>")
    try:
        result = simulate_rogue_dba_tamper(ctx.conn, ctx.visitor_session_id, seq)
    except ValueError as exc:
        raise api_error(404, "NOT_FOUND", str(exc)) from exc
    return {"sandbox": True, **result,
            "explanation": "Simulated a rogue DBA: dropped the append-only triggers, altered one stored payload, restored "
                           "the triggers. Click Verify Chain Integrity to locate the break; Reset Demo Session to start clean.",
            "cli_equivalent": f"python eval/tamper_demo.py --seq {result['tampered_seq']}"}


@router.get("/evidence-pack")
def get_evidence_pack(policy: str = Query("B", pattern="^[ABC]$"), download: bool = False,
                      ctx: RequestCtx = Depends(get_ctx)) -> Any:
    require_cycle_access(ctx, ctx.settings.active_cycle_id, "EXPORT_EVIDENCE" if download else "READ_EVIDENCE", "evidence-pack")
    if download:
        with transaction(ctx.conn):
            append_event(ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=ctx.settings.active_cycle_id,
                         actor_type="HUMAN", actor_id=ctx.user["id"], action="EXPORT_GENERATED", entity_ref="evidence-pack",
                         payload={"format": "json", "policy": policy})
    # Exported snapshots keep sentence IDs only; the on-screen trace shows the cited text.
    pack = evidence_pack(ctx.conn, load_context(ctx.conn, ctx.settings.active_run_id), ctx.visitor_session_id, policy,
                         include_trace_text=not download)
    if download:
        return JSONResponse(pack, headers={"Content-Disposition": 'attachment; filename="pilot-review-evidence-snapshot.json"'})
    return pack


@router.post("/reset-session")
def reset_session(ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    """Rotate to a fresh visitor session. Nothing is deleted: the old chain stays append-only."""
    old = ctx.visitor_session_id
    with transaction(ctx.conn):
        append_event(ctx.conn, visitor_session_id=old, cycle_id=ctx.settings.active_cycle_id, actor_type="HUMAN",
                     actor_id=ctx.user["id"], action="SESSION_RESET", entity_ref=old[:10], payload={"rotated": True})
    new = start_visitor_session(ctx.conn, ctx.settings, rotated_from=old)
    ctx.issue_cookie(visitor_session_id=new)
    return {"visitor_session": {"id_prefix": new[:10]}, "previous_session_prefix": old[:10],
            "note": "Previous session's ledger is retained unchanged (append-only); this session starts from GENESIS.",
            "baseline_events": len(list_events(ctx.conn, new))}
