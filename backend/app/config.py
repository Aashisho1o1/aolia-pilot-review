"""Runtime settings (environment-driven) and the injectable clock."""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from .db import DEFAULT_DATA_DIR, DEFAULT_DB_PATH


def _bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    return default if raw is None else raw.strip().lower() in ("1", "true", "yes", "on")


def parse_iso_utc(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


@dataclass
class Settings:
    db_path: Path = field(default_factory=lambda: Path(os.environ.get("PILOT_DB_PATH", str(DEFAULT_DB_PATH))))
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("PILOT_DATA_DIR", str(DEFAULT_DATA_DIR))))
    session_secret: str = field(default_factory=lambda: os.environ.get("SESSION_SECRET", ""))
    active_cycle_id: str = field(default_factory=lambda: os.environ.get("ACTIVE_CYCLE_ID", "CYCLE-2027-SPRING-PILOT"))
    active_run_id: str = field(default_factory=lambda: os.environ.get("ACTIVE_RUN_ID", "RUN-FROZEN-V1"))
    frozen_run_file: str = field(default_factory=lambda: os.environ.get("FROZEN_RUN_FILE", "frozen_runs/run_v1_frozen.json"))
    expired_demo_cycle_id: str = "CYCLE-2026-FALL-CLOSED"
    expired_demo_artifact_id: str = "ART-F26-01"
    default_user_id: str = "fac_patel"
    default_policy: str = "B"
    allow_demo_tamper: bool = field(default_factory=lambda: _bool("ALLOW_DEMO_TAMPER", True))
    enable_live_inference: bool = field(default_factory=lambda: _bool("ENABLE_LIVE_INFERENCE", False))
    live_rate_limit_seconds: int = field(default_factory=lambda: int(os.environ.get("LIVE_RATE_LIMIT_SECONDS", "600")))
    cookie_secure: bool = field(default_factory=lambda: _bool("COOKIE_SECURE", False))
    cookie_name: str = "pr_session"
    cookie_max_age: int = 7 * 24 * 3600
    cors_origins: list[str] = field(default_factory=lambda: [
        o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()
    ])
    fake_now: str | None = field(default_factory=lambda: os.environ.get("PILOT_FAKE_NOW"))

    def __post_init__(self) -> None:
        if not self.session_secret:
            # Ephemeral per-process secret: sessions do not survive restarts. Set SESSION_SECRET in deployment.
            self.session_secret = secrets.token_hex(32)

    def now(self) -> datetime:
        return parse_iso_utc(self.fake_now) if self.fake_now else datetime.now(timezone.utc)
