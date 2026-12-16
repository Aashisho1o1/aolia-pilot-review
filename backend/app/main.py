"""FastAPI application factory.

Run locally:  uvicorn app.main:app --reload --port 8000   (from backend/)
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from .config import Settings
from .db import init_db
from .llm_pipeline import ingest_run, load_run_file
from .routers import auth_routes, governance_routes, pilot_routes, review_routes


def bootstrap_database(settings: Settings) -> None:
    conn = init_db(settings.db_path, settings.data_dir)
    try:
        ingest_run(conn, load_run_file(settings.data_dir / settings.frozen_run_file))
    finally:
        conn.close()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):  # noqa: ANN202
        bootstrap_database(settings)
        yield

    app = FastAPI(title="Pilot Review API", version="1.0.0",
                  description="Synthetic-Data Prototype · governed AoL evaluation and tamper-evident oversight",
                  lifespan=lifespan)
    app.state.settings = settings
    app.state.summary_cache: dict[Any, Any] = {}
    app.state.live_rate_limit: dict[str, float] = {}

    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type", "Idempotency-Key"])

    @app.middleware("http")
    async def session_cookie_middleware(request: Request, call_next):  # noqa: ANN202
        # Applies a (re)issued session cookie to ANY response, including 4xx errors,
        # so a visitor session created during a denied request is not orphaned.
        response = await call_next(request)
        token = getattr(request.state, "set_session_cookie", None)
        if token:
            response.set_cookie(settings.cookie_name, token, max_age=settings.cookie_max_age, httponly=True,
                                samesite="lax", secure=settings.cookie_secure, path="/")
        return response

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "label": "Synthetic-Data Prototype"}

    app.include_router(auth_routes.router)
    app.include_router(pilot_routes.router)
    app.include_router(review_routes.router)
    app.include_router(governance_routes.router)
    return app


app = create_app()
