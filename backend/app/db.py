"""SQLite schema, append-only audit triggers, and static fixture seeding.

Design notes
------------
* WAL mode + foreign keys ON for every connection.
* ``audit_events`` is append-only at the database layer: BEFORE UPDATE and
  BEFORE DELETE triggers abort any mutation. Together with the application
  hash chain (see ``ledger.py``) this makes the ledger *tamper-evident*: a
  rogue actor with filesystem access can still alter rows, but verification
  will pinpoint the first broken link. It is not tamper-proof.
* Demo visitors are isolated by ``visitor_session_id``. "Reset Demo Session"
  never deletes ledger rows (that would violate the append-only invariant):
  it rotates the browser to a fresh session id with its own GENESIS chain.
* Seeding verifies fixture integrity: the rubric hash is recomputed, and every
  artifact is re-segmented and compared to its stored sentences and hash.

CLI::

    python -m app.db --init            # create schema + seed (idempotent)
    python -m app.db --init --reset    # delete the DB file first
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import hmac
import json
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .level_rules import FINAL_LEVELS
from .segmentation import segment_artifact, sha256_canonical

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = BACKEND_DIR.parent
DEFAULT_DATA_DIR = REPO_DIR / "data"
DEFAULT_DB_PATH = BACKEND_DIR / "pilot_review.db"

SCHEMA_VERSION = 1
ALLOWED_HUMAN_PROVENANCE = frozenset({"SYNTHETIC_REFERENCE_JUDGMENT", "BLIND_PEER_RATERS", "FROZEN_PRE_RUN_REFERENCE"})

# --------------------------------------------------------------------------- #
# Schema
# --------------------------------------------------------------------------- #
SCHEMA_DDL = """
CREATE TABLE IF NOT EXISTS schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('FACULTY_REVIEWER', 'AOL_CHAIR', 'READ_ONLY_AUDITOR')),
    password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cycles (
    id TEXT PRIMARY KEY,
    program_name TEXT NOT NULL,
    course_code TEXT NOT NULL,
    learning_goal_code TEXT NOT NULL,
    learning_goal_text TEXT NOT NULL,
    assignment_title TEXT NOT NULL,
    assignment_prompt TEXT NOT NULL,
    agents_md_text TEXT NOT NULL,
    agents_md_sha256 TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'EXPIRED', 'CLOSED')),
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cycle_memberships (
    cycle_id TEXT NOT NULL REFERENCES cycles(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    granted_at TEXT NOT NULL,
    revoked_at TEXT,
    PRIMARY KEY (cycle_id, user_id)
);

CREATE TABLE IF NOT EXISTS rubric_versions (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES cycles(id),
    version_label TEXT NOT NULL,
    rubric_json TEXT NOT NULL,
    sha256_hash TEXT NOT NULL,
    approved_by TEXT NOT NULL REFERENCES users(id),
    approved_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS artifacts (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES cycles(id),
    anon_code TEXT NOT NULL,
    title TEXT NOT NULL,
    diagnostic_tag TEXT NOT NULL,
    is_calibration_anchor INTEGER NOT NULL DEFAULT 0 CHECK (is_calibration_anchor IN (0, 1)),
    raw_text TEXT NOT NULL,
    sections_json TEXT NOT NULL,
    sentences_json TEXT NOT NULL,
    content_sha256 TEXT NOT NULL,
    anchor_gold_json TEXT
);

CREATE TABLE IF NOT EXISTS human_references (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cycle_id TEXT NOT NULL REFERENCES cycles(id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(id),
    criterion_id TEXT NOT NULL,
    rater_a_level TEXT NOT NULL CHECK (rater_a_level IN ('DOES_NOT_MEET', 'MEETS', 'EXCEEDS')),
    rater_b_level TEXT NOT NULL CHECK (rater_b_level IN ('DOES_NOT_MEET', 'MEETS', 'EXCEEDS')),
    adjudicated_level TEXT NOT NULL CHECK (adjudicated_level IN ('DOES_NOT_MEET', 'MEETS', 'EXCEEDS')),
    reference_rationale TEXT NOT NULL,
    provenance_label TEXT NOT NULL,
    UNIQUE (cycle_id, artifact_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS inference_runs (
    id TEXT PRIMARY KEY,
    cycle_id TEXT NOT NULL REFERENCES cycles(id),
    rubric_version_id TEXT NOT NULL REFERENCES rubric_versions(id),
    rubric_sha256 TEXT NOT NULL,
    agents_md_sha256 TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('FROZEN_REPLAY', 'LIVE_API')),
    scorer_model_id TEXT NOT NULL,
    critic_model_id TEXT NOT NULL,
    prompt_template_sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_proposals (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES inference_runs(id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(id),
    criterion_id TEXT NOT NULL,
    modality_route TEXT NOT NULL CHECK (modality_route IN ('AI_ELIGIBLE', 'HUMAN_ONLY')),
    operational_status TEXT NOT NULL CHECK (operational_status IN ('OK', 'VALIDATION_FAILED', 'TIMEOUT', 'REFUSAL', 'HUMAN_ONLY_SKIPPED')),
    scorer_subs_json TEXT NOT NULL,
    scorer_k3_levels_json TEXT NOT NULL,
    self_consistent INTEGER NOT NULL CHECK (self_consistent IN (0, 1)),
    code_computed_level TEXT NOT NULL CHECK (code_computed_level IN ('DOES_NOT_MEET', 'MEETS', 'EXCEEDS', 'NEEDS_HUMAN')),
    nearest_alternative_level TEXT,
    what_would_change_it TEXT,
    critic_subs_json TEXT,
    critic_computed_level TEXT CHECK (critic_computed_level IS NULL OR critic_computed_level IN ('DOES_NOT_MEET', 'MEETS', 'EXCEEDS', 'NEEDS_HUMAN')),
    entailment_results_json TEXT,
    injection_detected INTEGER NOT NULL DEFAULT 0 CHECK (injection_detected IN (0, 1)),
    injection_matches_json TEXT NOT NULL DEFAULT '[]',
    citation_status TEXT NOT NULL CHECK (citation_status IN ('VERIFIED', 'UNVERIFIED', 'NOT_APPLICABLE')),
    rendered_prompt_sha256 TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    -- Supplementary replay detail (structured model output only; no raw prompts).
    scorer_k3_subs_json TEXT NOT NULL DEFAULT '[]',      -- sub-judgments of Scorer runs 2-3
    attempt_log_json TEXT NOT NULL DEFAULT '[]',         -- validation / retry log for Scorer run 1
    critic_meta_json TEXT NOT NULL DEFAULT '{}',         -- critic nearest-alternative, injection flag
    scorer_injection_observed INTEGER NOT NULL DEFAULT 0 CHECK (scorer_injection_observed IN (0, 1)),
    synthetic_anchor_proposal INTEGER NOT NULL DEFAULT 0 CHECK (synthetic_anchor_proposal IN (0, 1)),
    UNIQUE (run_id, artifact_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS visitor_sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    rotated_from TEXT
);

CREATE TABLE IF NOT EXISTS faculty_decisions (
    id TEXT PRIMARY KEY,
    visitor_session_id TEXT NOT NULL,
    proposal_id TEXT NOT NULL REFERENCES ai_proposals(id),
    cycle_id TEXT NOT NULL REFERENCES cycles(id),
    artifact_id TEXT NOT NULL REFERENCES artifacts(id),
    criterion_id TEXT NOT NULL,
    reviewer_user_id TEXT NOT NULL REFERENCES users(id),
    decision_type TEXT NOT NULL CHECK (decision_type IN ('CONFIRMED', 'OVERRIDDEN')),
    final_level TEXT NOT NULL CHECK (final_level IN ('DOES_NOT_MEET', 'MEETS', 'EXCEEDS')),
    reason_code TEXT NOT NULL,
    rationale TEXT NOT NULL,
    review_duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (review_duration_sec >= 0),
    is_calibration_anchor INTEGER NOT NULL DEFAULT 0 CHECK (is_calibration_anchor IN (0, 1)),
    anchor_caught INTEGER CHECK (anchor_caught IS NULL OR anchor_caught IN (0, 1)),
    idempotency_key TEXT NOT NULL,
    proposal_version INTEGER NOT NULL,
    decided_at TEXT NOT NULL,
    UNIQUE (visitor_session_id, proposal_id),
    UNIQUE (visitor_session_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS audit_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    visitor_session_id TEXT NOT NULL,
    cycle_id TEXT NOT NULL,
    actor_type TEXT NOT NULL CHECK (actor_type IN ('HUMAN', 'AI_SCORER', 'AI_CRITIC', 'SYSTEM_GUARD')),
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_ref TEXT NOT NULL,
    rubric_sha256 TEXT,
    model_id TEXT,
    prompt_sha256 TEXT,
    payload_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_visitor_seq ON audit_events (visitor_session_id, seq);
CREATE INDEX IF NOT EXISTS idx_decisions_visitor ON faculty_decisions (visitor_session_id, cycle_id);
CREATE INDEX IF NOT EXISTS idx_proposals_run ON ai_proposals (run_id, artifact_id);
CREATE INDEX IF NOT EXISTS idx_artifacts_cycle ON artifacts (cycle_id);
"""

# Kept as separate constants so the sandbox tamper demo can drop and restore
# them explicitly (simulating a rogue DBA) without duplicating DDL.
AUDIT_TRIGGER_NAMES = ("prevent_audit_update", "prevent_audit_delete")
AUDIT_TRIGGERS_DDL = """
CREATE TRIGGER IF NOT EXISTS prevent_audit_update
BEFORE UPDATE ON audit_events
BEGIN
    SELECT RAISE(ABORT, 'audit_events is append-only: UPDATE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS prevent_audit_delete
BEFORE DELETE ON audit_events
BEGIN
    SELECT RAISE(ABORT, 'audit_events is append-only: DELETE forbidden');
END;
"""


# --------------------------------------------------------------------------- #
# Connections & transactions
# --------------------------------------------------------------------------- #
def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def connect(db_path: str | Path = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Open a connection in autocommit mode; use ``transaction()`` for atomic work."""
    conn = sqlite3.connect(str(db_path), isolation_level=None, check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    if str(db_path) != ":memory:":
        conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """BEGIN IMMEDIATE ... COMMIT, rolling back on any exception.

    IMMEDIATE takes the write lock up front so concurrent decision commits
    serialize cleanly instead of failing mid-transaction.
    """
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA_DDL)
    conn.executescript(AUDIT_TRIGGERS_DDL)
    conn.execute(
        "INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (str(SCHEMA_VERSION),),
    )


def audit_triggers_present(conn: sqlite3.Connection) -> bool:
    rows = conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_events'"
    ).fetchall()
    return {r["name"] for r in rows} >= set(AUDIT_TRIGGER_NAMES)


# --------------------------------------------------------------------------- #
# Demo credentials (seeded accounts only)
# --------------------------------------------------------------------------- #
_PBKDF2_ITERATIONS = 200_000


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iterations, salt, expected = stored.split("$")
    except ValueError:
        return False
    if algo != "pbkdf2_sha256":
        return False
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iterations))
    return hmac.compare_digest(digest.hex(), expected)


# --------------------------------------------------------------------------- #
# Fixture loading & integrity checks
# --------------------------------------------------------------------------- #
class FixtureIntegrityError(RuntimeError):
    """A fixture file does not match its recorded hash or segmentation."""


def _read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _is_seeded(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT value FROM schema_meta WHERE key = 'static_fixtures_seeded_at'").fetchone()
    return row is not None


def _verify_artifact(a: dict[str, Any]) -> None:
    seg = segment_artifact(a["raw_text"])
    if seg.content_sha256 != a["content_sha256"]:
        raise FixtureIntegrityError(f"{a['id']}: content_sha256 does not match raw_text")
    if seg.sentences_json() != a["sentences"] or seg.sections_json() != a["sections"]:
        raise FixtureIntegrityError(f"{a['id']}: stored segmentation differs from deterministic re-segmentation")


def seed_static_fixtures(conn: sqlite3.Connection, data_dir: str | Path = DEFAULT_DATA_DIR) -> dict[str, int]:
    """Seed users, cycles, memberships, rubric, artifacts, and human references.

    Idempotent: returns zero counts if already seeded. Inference runs are
    ingested separately (they require validation, injection detection, and
    level computation from the eval core).
    """
    data_dir = Path(data_dir)
    if _is_seeded(conn):
        return {"users": 0, "cycles": 0, "memberships": 0, "rubrics": 0, "artifacts": 0, "human_references": 0}

    cycle_fx = _read_json(data_dir / "cycle_fixture.json")
    artifacts_fx = _read_json(data_dir / "artifacts.json")["artifacts"]

    rv = cycle_fx["rubric_version"]
    if sha256_canonical(rv["rubric"]) != rv["sha256_hash"]:
        raise FixtureIntegrityError("Rubric JSON does not match its locked SHA-256; refusing to seed.")
    for a in artifacts_fx:
        _verify_artifact(a)

    counts = {}
    with transaction(conn):
        for u in cycle_fx["users"]:
            conn.execute(
                "INSERT INTO users (id, email, full_name, role, password_hash) VALUES (?, ?, ?, ?, ?)",
                (u["id"], u["email"], u["full_name"], u["role"], hash_password(u["demo_password"], salt=f"demo:{u['id']}")),
            )
        counts["users"] = len(cycle_fx["users"])

        for c in cycle_fx["cycles"]:
            conn.execute(
                """INSERT INTO cycles (id, program_name, course_code, learning_goal_code, learning_goal_text,
                       assignment_title, assignment_prompt, agents_md_text, agents_md_sha256, status, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (c["id"], c["program_name"], c["course_code"], c["learning_goal_code"], c["learning_goal_text"],
                 c["assignment_title"], c["assignment_prompt"], c["agents_md_text"], c["agents_md_sha256"],
                 c["status"], c["expires_at"]),
            )
        counts["cycles"] = len(cycle_fx["cycles"])

        for m in cycle_fx["cycle_memberships"]:
            conn.execute(
                "INSERT INTO cycle_memberships (cycle_id, user_id, granted_at, revoked_at) VALUES (?, ?, ?, ?)",
                (m["cycle_id"], m["user_id"], m["granted_at"], m["revoked_at"]),
            )
        counts["memberships"] = len(cycle_fx["cycle_memberships"])

        conn.execute(
            """INSERT INTO rubric_versions (id, cycle_id, version_label, rubric_json, sha256_hash, approved_by, approved_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (rv["id"], rv["cycle_id"], rv["version_label"], json.dumps(rv["rubric"], ensure_ascii=False),
             rv["sha256_hash"], rv["approved_by"], rv["approved_at"]),
        )
        counts["rubrics"] = 1

        for a in artifacts_fx:
            conn.execute(
                """INSERT INTO artifacts (id, cycle_id, anon_code, title, diagnostic_tag, is_calibration_anchor,
                       raw_text, sections_json, sentences_json, content_sha256, anchor_gold_json)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (a["id"], a["cycle_id"], a["anon_code"], a["title"], a["diagnostic_tag"],
                 1 if a["is_calibration_anchor"] else 0, a["raw_text"],
                 json.dumps(a["sections"], ensure_ascii=False), json.dumps(a["sentences"], ensure_ascii=False),
                 a["content_sha256"],
                 json.dumps(a["anchor_gold"], ensure_ascii=False) if a.get("anchor_gold") else None),
            )
        counts["artifacts"] = len(artifacts_fx)

        counts["human_references"] = _load_human_references_tx(conn, human_ratings_path(data_dir))

        for key, value in (
            ("static_fixtures_seeded_at", utc_now_iso()),
            ("rubric_sha256", rv["sha256_hash"]),
            ("cycle_fixture_sha256", sha256_canonical(cycle_fx)),
            ("artifacts_fixture_sha256", sha256_canonical(artifacts_fx)),
            ("preflight_mismatches_json", json.dumps(cycle_fx["preflight_mismatches"], ensure_ascii=False)),
            ("indirect_measure_json", json.dumps(cycle_fx["indirect_measure_fixture"], ensure_ascii=False)),
            ("users_display_json", json.dumps(
                [{"id": u["id"], "full_name": u["full_name"], "role": u["role"], "display_label": u["display_label"]}
                 for u in cycle_fx["users"]], ensure_ascii=False)),
        ):
            conn.execute(
                "INSERT INTO schema_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )
    return counts


HUMAN_RATINGS_OVERRIDE_FILENAME = "human_ratings_override.csv"


def human_ratings_path(data_dir: str | Path = DEFAULT_DATA_DIR) -> Path:
    """Imported real peer ratings (``--import-human-csv``) take precedence over the synthetic file."""
    data_dir = Path(data_dir)
    override = data_dir / HUMAN_RATINGS_OVERRIDE_FILENAME
    return override if override.exists() else data_dir / "blind_human_ratings.csv"


REQUIRED_HUMAN_COLUMNS = (
    "cycle_id", "artifact_id", "criterion_id", "rater_a_level", "rater_b_level",
    "adjudicated_reference_level", "reference_rationale", "provenance_label",
)


def read_human_ratings_csv(csv_path: str | Path, provenance_override: str | None = None) -> list[dict[str, str]]:
    """Parse and validate a blind human ratings CSV (synthetic or real peer raters)."""
    if provenance_override is not None and provenance_override not in ALLOWED_HUMAN_PROVENANCE:
        raise ValueError(f"provenance must be one of {sorted(ALLOWED_HUMAN_PROVENANCE)}")
    with Path(csv_path).open(newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        missing = [c for c in REQUIRED_HUMAN_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise ValueError(f"Human ratings CSV is missing columns: {missing}")
        rows = []
        seen: set[tuple[str, str, str]] = set()
        for line_no, row in enumerate(reader, start=2):
            row = {k: (v or "").strip() for k, v in row.items() if k}
            if provenance_override is not None:
                row["provenance_label"] = provenance_override
            for col in ("rater_a_level", "rater_b_level", "adjudicated_reference_level"):
                if row[col] not in FINAL_LEVELS:
                    raise ValueError(f"line {line_no}: {col}={row[col]!r} is not one of {FINAL_LEVELS}")
            if row["provenance_label"] not in ALLOWED_HUMAN_PROVENANCE:
                raise ValueError(f"line {line_no}: provenance_label={row['provenance_label']!r} not allowed")
            if not row["reference_rationale"]:
                raise ValueError(f"line {line_no}: reference_rationale is required")
            key = (row["cycle_id"], row["artifact_id"], row["criterion_id"])
            if key in seen:
                raise ValueError(f"line {line_no}: duplicate rating for {key}")
            seen.add(key)
            rows.append(row)
    return rows


def _load_human_references_tx(conn: sqlite3.Connection, csv_path: Path, provenance_override: str | None = None) -> int:
    rows = read_human_ratings_csv(csv_path, provenance_override)
    for r in rows:
        art = conn.execute(
            "SELECT cycle_id, is_calibration_anchor FROM artifacts WHERE id = ?", (r["artifact_id"],)
        ).fetchone()
        if art is None or art["cycle_id"] != r["cycle_id"]:
            raise ValueError(f"{r['artifact_id']} is not an artifact of {r['cycle_id']}")
        if art["is_calibration_anchor"]:
            raise ValueError(f"{r['artifact_id']} is a calibration anchor; anchors are excluded from human references")
        conn.execute(
            """INSERT INTO human_references (cycle_id, artifact_id, criterion_id, rater_a_level, rater_b_level,
                   adjudicated_level, reference_rationale, provenance_label)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (cycle_id, artifact_id, criterion_id) DO UPDATE SET
                   rater_a_level = excluded.rater_a_level,
                   rater_b_level = excluded.rater_b_level,
                   adjudicated_level = excluded.adjudicated_level,
                   reference_rationale = excluded.reference_rationale,
                   provenance_label = excluded.provenance_label""",
            (r["cycle_id"], r["artifact_id"], r["criterion_id"], r["rater_a_level"], r["rater_b_level"],
             r["adjudicated_reference_level"], r["reference_rationale"], r["provenance_label"]),
        )
    return len(rows)


def import_human_references(conn: sqlite3.Connection, csv_path: str | Path, provenance_override: str | None = None) -> int:
    """Replace/insert human references from a CSV inside one transaction (used by the eval CLI)."""
    with transaction(conn):
        return _load_human_references_tx(conn, Path(csv_path), provenance_override)


# --------------------------------------------------------------------------- #
# Visitor sessions (demo isolation)
# --------------------------------------------------------------------------- #
def create_visitor_session(conn: sqlite3.Connection, rotated_from: str | None = None) -> str:
    """Create a fresh visitor session id. Ledger chains are scoped per session."""
    vid = f"vs_{secrets.token_urlsafe(18)}"
    conn.execute(
        "INSERT INTO visitor_sessions (id, created_at, rotated_from) VALUES (?, ?, ?)",
        (vid, utc_now_iso(), rotated_from),
    )
    return vid


def visitor_session_exists(conn: sqlite3.Connection, visitor_session_id: str) -> bool:
    return conn.execute("SELECT 1 FROM visitor_sessions WHERE id = ?", (visitor_session_id,)).fetchone() is not None


# --------------------------------------------------------------------------- #
# Entry points
# --------------------------------------------------------------------------- #
def init_db(db_path: str | Path = DEFAULT_DB_PATH, data_dir: str | Path = DEFAULT_DATA_DIR,
            reset: bool = False) -> sqlite3.Connection:
    """Create (optionally from scratch) and seed the database; return an open connection."""
    db_path = Path(db_path) if str(db_path) != ":memory:" else db_path
    if reset and isinstance(db_path, Path):
        for suffix in ("", "-wal", "-shm"):
            Path(f"{db_path}{suffix}").unlink(missing_ok=True)
    conn = connect(db_path)
    init_schema(conn)
    seed_static_fixtures(conn, data_dir)
    return conn


def table_counts(conn: sqlite3.Connection) -> dict[str, int]:
    tables = ("users", "cycles", "cycle_memberships", "rubric_versions", "artifacts", "human_references",
              "inference_runs", "ai_proposals", "visitor_sessions", "faculty_decisions", "audit_events")
    return {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in tables}


def main() -> None:
    parser = argparse.ArgumentParser(description="Initialize the Pilot Review SQLite database.")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH))
    parser.add_argument("--data", default=str(DEFAULT_DATA_DIR))
    parser.add_argument("--init", action="store_true", help="Create schema and seed static fixtures")
    parser.add_argument("--reset", action="store_true", help="Delete the database file first")
    args = parser.parse_args()
    if not args.init:
        parser.error("nothing to do; pass --init")
    conn = init_db(args.db, args.data, reset=args.reset)
    print(json.dumps({"db": args.db, "audit_triggers": audit_triggers_present(conn), "counts": table_counts(conn)}, indent=2))


if __name__ == "__main__":
    main()
