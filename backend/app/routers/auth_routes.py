"""Session identity: who is reviewing, in which visitor sandbox."""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends

from ..auth import RequestCtx, api_error, get_ctx, load_user
from ..db import transaction
from ..ledger import append_event
from ..schemas import SwitchUserRequest

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _accounts(ctx: RequestCtx) -> list[dict[str, Any]]:
    row = ctx.conn.execute("SELECT value FROM schema_meta WHERE key = 'users_display_json'").fetchone()
    return json.loads(row["value"]) if row else []


def _me(ctx: RequestCtx) -> dict[str, Any]:
    cycle = ctx.conn.execute("SELECT id, course_code, status, expires_at FROM cycles WHERE id = ?",
                             (ctx.settings.active_cycle_id,)).fetchone()
    label = next((a["display_label"] for a in _accounts(ctx) if a["id"] == ctx.user["id"]), ctx.user["full_name"])
    return {
        "user": {**ctx.user, "display_label": label},
        "accounts": _accounts(ctx),
        "visitor_session": {"id_prefix": ctx.visitor_session_id[:10]},
        "active_cycle": dict(cycle) if cycle else None,
        "active_run_id": ctx.settings.active_run_id,
        "default_policy": ctx.settings.default_policy,
        "demo_tamper_enabled": ctx.settings.allow_demo_tamper,
        "live_inference_enabled": ctx.settings.enable_live_inference,
        "provenance_label": "SYNTHETIC_DATA_PROTOTYPE",
    }


@router.get("/me")
def me(ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    return _me(ctx)


@router.post("/switch")
def switch_user(body: SwitchUserRequest, ctx: RequestCtx = Depends(get_ctx)) -> dict[str, Any]:
    user = load_user(ctx.conn, body.user_id)
    if user is None:
        raise api_error(404, "UNKNOWN_USER", "Unknown seeded account.")
    if user["id"] != ctx.user["id"]:
        with transaction(ctx.conn):
            append_event(ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=ctx.settings.active_cycle_id,
                         actor_type="HUMAN", actor_id=user["id"], action="REVIEWER_SESSION_STARTED",
                         entity_ref=user["id"], payload={"previous_reviewer": ctx.user["id"], "role": user["role"]})
    ctx.user = user
    ctx.issue_cookie(user_id=user["id"])
    return _me(ctx)
