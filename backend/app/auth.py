"""Seeded-account sessions, visitor isolation, and cycle-scope enforcement.

Sessions are HMAC-SHA256 signed, HTTP-only cookies carrying the logged-in
reviewer id and the visitor session id. A missing, malformed, or forged
cookie never grants access to another visitor's data: it simply starts a new
visitor session (with its own GENESIS ledger chain).

Cycle scope is enforced on every review/governance read, write, and export:
the cycle must be ACTIVE, unexpired at request time, and the reviewer must
hold an unrevoked membership. Every denial is written to the ledger as
ACCESS_DENIED in its own committed transaction before the 403 is raised.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import sqlite3
import time
from dataclasses import dataclass
from typing import Any, Iterator

from fastapi import Depends, HTTPException, Request

from .config import Settings, parse_iso_utc
from .db import connect, create_visitor_session, transaction, visitor_session_exists
from .ledger import append_event, write_session_baseline


# --------------------------------------------------------------------------- #
# Cookie signing
# --------------------------------------------------------------------------- #
def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def sign_session(secret: str, user_id: str, visitor_session_id: str) -> str:
    body = _b64(json.dumps({"u": user_id, "v": visitor_session_id, "i": int(time.time())}, separators=(",", ":")).encode())
    sig = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def verify_session(secret: str, token: str | None) -> dict[str, Any] | None:
    if not token or token.count(".") != 1:
        return None
    body, sig = token.split(".")
    expected = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(_unb64(body))
    except (ValueError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) and {"u", "v"} <= data.keys() else None


# --------------------------------------------------------------------------- #
# Request context
# --------------------------------------------------------------------------- #
@dataclass
class RequestCtx:
    conn: sqlite3.Connection
    settings: Settings
    user: dict[str, Any]
    visitor_session_id: str
    request: Request

    def issue_cookie(self, user_id: str | None = None, visitor_session_id: str | None = None) -> None:
        self.request.state.set_session_cookie = sign_session(
            self.settings.session_secret, user_id or self.user["id"], visitor_session_id or self.visitor_session_id
        )


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    conn = connect(request.app.state.settings.db_path)
    try:
        yield conn
    finally:
        conn.close()


def load_user(conn: sqlite3.Connection, user_id: str) -> dict[str, Any] | None:
    row = conn.execute("SELECT id, email, full_name, role FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def start_visitor_session(conn: sqlite3.Connection, settings: Settings, rotated_from: str | None = None) -> str:
    with transaction(conn):
        vid = create_visitor_session(conn, rotated_from=rotated_from)
        write_session_baseline(conn, vid, settings.active_run_id)
    return vid


def get_ctx(request: Request, conn: sqlite3.Connection = Depends(get_conn)) -> RequestCtx:
    settings: Settings = request.app.state.settings
    data = verify_session(settings.session_secret, request.cookies.get(settings.cookie_name))
    user = load_user(conn, data["u"]) if data else None
    if data and user and visitor_session_exists(conn, data["v"]):
        return RequestCtx(conn, settings, user, data["v"], request)
    vid = start_visitor_session(conn, settings)
    user = load_user(conn, settings.default_user_id)
    assert user is not None
    ctx = RequestCtx(conn, settings, user, vid, request)
    ctx.issue_cookie()
    return ctx


# --------------------------------------------------------------------------- #
# Errors & cycle scope
# --------------------------------------------------------------------------- #
def api_error(status: int, code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def check_cycle_access(conn: sqlite3.Connection, settings: Settings, user_id: str, cycle_id: str) -> str | None:
    """Return None if allowed, else a denial reason code."""
    cycle = conn.execute("SELECT status, expires_at FROM cycles WHERE id = ?", (cycle_id,)).fetchone()
    if cycle is None:
        return "CYCLE_NOT_FOUND"
    if cycle["status"] != "ACTIVE":
        return f"CYCLE_{cycle['status']}"
    if parse_iso_utc(cycle["expires_at"]) <= settings.now():
        return "CYCLE_EXPIRED"
    m = conn.execute("SELECT revoked_at FROM cycle_memberships WHERE cycle_id = ? AND user_id = ?", (cycle_id, user_id)).fetchone()
    if m is None:
        return "NO_CYCLE_MEMBERSHIP"
    if m["revoked_at"] is not None:
        return "MEMBERSHIP_REVOKED"
    return None


def require_cycle_access(ctx: RequestCtx, cycle_id: str, operation: str, entity_ref: str) -> None:
    reason = check_cycle_access(ctx.conn, ctx.settings, ctx.user["id"], cycle_id)
    if reason is None:
        return
    with transaction(ctx.conn):
        ev = append_event(
            ctx.conn, visitor_session_id=ctx.visitor_session_id, cycle_id=cycle_id, actor_type="SYSTEM_GUARD",
            actor_id="cycle_scope_guard", action="ACCESS_DENIED", entity_ref=entity_ref,
            payload={"reviewer_user_id": ctx.user["id"], "operation": operation, "reason": reason,
                     "evaluated_at": ctx.settings.now().strftime("%Y-%m-%dT%H:%M:%SZ")},
        )
    raise api_error(403, "ACCESS_DENIED", f"Access to {cycle_id} denied: {reason}.", reason=reason, cycle_id=cycle_id,
                    audit_event={"seq": ev["seq"], "event_hash": ev["event_hash"], "action": "ACCESS_DENIED"})
