from __future__ import annotations

import json
import sys
import uuid
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import Settings  # noqa: E402
from app.db import DEFAULT_DATA_DIR, init_db  # noqa: E402
from app.llm_pipeline import ingest_run, load_run_file  # noqa: E402
from app.main import create_app  # noqa: E402

FROZEN = DEFAULT_DATA_DIR / "frozen_runs" / "run_v1_frozen.json"


@pytest.fixture(scope="session")
def frozen_run() -> dict:
    return load_run_file(FROZEN)


@pytest.fixture(scope="session")
def artifacts() -> dict[str, dict]:
    return {a["id"]: a for a in json.loads((DEFAULT_DATA_DIR / "artifacts.json").read_text())["artifacts"]}


@pytest.fixture(scope="session")
def rubric() -> dict:
    return json.loads((DEFAULT_DATA_DIR / "cycle_fixture.json").read_text())["rubric_version"]["rubric"]


@pytest.fixture()
def conn(frozen_run):
    c = init_db(":memory:")
    ingest_run(c, frozen_run)
    yield c
    c.close()


@pytest.fixture()
def settings(tmp_path) -> Settings:
    return Settings(db_path=tmp_path / "test.db", session_secret="test-secret", fake_now="2026-12-15T12:00:00Z",
                    allow_demo_tamper=True, enable_live_inference=False)


@pytest.fixture()
def app(settings):
    return create_app(settings)


@pytest.fixture()
def client(app):
    with TestClient(app) as c:
        c.get("/api/auth/me")
        yield c


def by_code(client, code: str, crit: str, policy: str = "B") -> dict:
    items = client.get(f"/api/review/queue?policy={policy}").json()["items"]
    return next(i for i in items if i["anon_code"] == code and i["criterion_id"] == crit)


def decide(client, proposal_id: str, decision_type: str = "CONFIRMED", final_level: str | None = None,
           rationale: str = "", reason: str = "EVIDENCE_CONFIRMED", version: int = 1, key: str | None = None):
    body = {"proposal_id": proposal_id, "decision_type": decision_type, "reason_code": reason, "rationale": rationale,
            "review_duration_sec": 30, "idempotency_key": key or uuid.uuid4().hex, "expected_proposal_version": version}
    if final_level:
        body["final_level"] = final_level
    return client.post("/api/review/decisions", json=body)
