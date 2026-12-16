# Pilot Review

**Governed evaluation, Critic trade-off analysis, and tamper-evident human oversight for AI-assisted Assurance of Learning (AACSB Standard 5).**

> **Synthetic-Data Prototype.** All student memos, rater judgments, and the default model run are synthetic. Nothing here is a compliance certification. The audit ledger is *tamper-evident* (application-level hash chain + database triggers), not tamper-proof.

Pilot Review is a three-screen vertical slice that answers four questions a program has to settle before AI touches an assessment cycle:

| Question | Where it is answered |
|---|---|
| **Verification is new work.** How many extra faculty reviews does an independent Critic create, what does it catch, and what still slips through? | Screen 1 — Policy A/B/C trade-off table with clickable false clears |
| **Measured oversight.** How can a peer reviewer see that real human judgment happened, not rubber-stamping? | Screen 2 — logged-in, per-item confirm/override with rationale; embedded calibration anchor |
| **Auditability and scope.** Are permissions cycle-scoped, and is the record verifiable? | Screen 3 — hash-chain verifier, sandbox tamper test, expired-cycle `403` |
| **Honest reporting.** What goes into the self-study? | Screen 3 — AI-use disclosure draft from ledger counts; Table 5-1 preview with faculty-judgment columns left blank |

---

## Architecture

```
 Browser (Next.js 15, React 19, Tailwind)
   │  same-origin /api/*  ── HTTP-only HMAC-signed session cookie (reviewer + visitor sandbox)
   ▼
 Next.js rewrite ──► FastAPI (Python 3.11+)
                       │  auth.py            seeded accounts, visitor isolation, cycle-scope guard (+ ACCESS_DENIED events)
                       │  routing_engine.py  Policy A / B / C, pure Python
                       │  metrics.py         consequential disagreements, α / κ, bootstrap CIs, probes
                       │  reporting.py       measured oversight, disclosure draft, Table 5-1 projection
                       │  ledger.py          per-session SHA-256 hash chain, verifier, sandbox tamper
                       ▼
                     SQLite (WAL, FKs on, BEFORE UPDATE/DELETE triggers on audit_events)
                       ▲
 data/  fixtures ──► llm_pipeline.ingest_run   (re-validates every stored output; recomputes levels)
                       ▲
 eval/run_eval.py ─── frozen replay (default)  |  --mode live: OpenAI / Anthropic, zero tools, server-side fixtures only
```

**Evidence-first pipeline.** The model never assigns a rubric level. Per criterion (C1 and C2 in separate calls), the Scorer (k=3) and an independent Critic report only `OBSERVED | NOT_OBSERVED | CANNOT_DETERMINE` per sub-criterion. They cite pre-segmented sentence IDs (`[S12]`) and never quote student text. Faculty-authored rules in `level_rules.py` compute the level. A narrow entailment check sees only the sub-criterion and the cited sentences. The Critic never sees the Scorer's output. Python, not a model, decides what is `CONTESTABLE`.

---

## Quick start

### Local (no Docker)

```bash
# Backend (from repo root)
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
cd backend && SESSION_SECRET=$(openssl rand -hex 32) ../.venv/bin/uvicorn app.main:app --port 8000

# Frontend (second terminal)
cd frontend && npm install && npm run dev        # http://localhost:3000
```

On first start the backend creates `backend/pilot_review.db`, seeds the fixtures, and ingests the frozen run. No API keys are needed.

### Docker (one command)

```bash
SESSION_SECRET=$(openssl rand -hex 32) docker compose up --build    # http://localhost:3000
```

*(The compose file has not been exercised in the authoring environment, which had no Docker. The local path above is the verified one.)*

### Tests and evaluation

```bash
cd backend && ../.venv/bin/python -m pytest -q          # 58 tests
cd .. && .venv/bin/python -m eval.run_eval --check       # regenerates EVAL_REPORT.md and asserts every diagnostic case
cd frontend && npm run typecheck && npm run lint && npm run build
```

---

## Start here

- **`/workflow`**: the full Assurance of Learning cycle in seven stages. Each stage shows what this prototype does: built, simulated, or left to humans. A toggle shows where document-AI tools could speed that stage up: Reducto for parsing with bounding-box citations and confidence scores, Harvey Vault and Legora Tabular Review for document × question grids with cited cells and cell-level verification, and Legora Playbooks for encoding the rubric as rules. These descriptions come from public product docs. None of these tools is integrated here, and there is no affiliation.
- **`/`**: a six-step guided walkthrough of one story. It makes real API calls on a fresh session.
- **Explore** (`/lab`, `/review`, `/evidence`): the detailed screens.

## Three-minute demo path

1. **Screen 1.** Policy B is selected: **7 of 20** items routed (35%, over the 30% flag budget), **3/4** consequential disagreements caught. Under **Missed**, click **Inspect ART-02 C2**.
2. **Screen 2** opens on **ART-02 · C2**. Its sentence **[S12]** reads *"Manual review accounts for 70% of delays."* and is highlighted. The Scorer and the blind Critic both marked the source and evidence-to-action sub-criteria `OBSERVED`. Entailment returned `PARTIAL`, and no policy routes on `PARTIAL`. Open the reference drawer (logged): the blind human reference is *Does Not Meet*. Record **Override → Does Not Meet**, reason `UNSOURCED_CLAIM`, with a rationale.
3. Open **ART-11 · C2** from the ordinary queue. Its AI proposal is *Exceeds*, but [S8] (24% remote attrition vs. 11% hybrid) contradicts the recommendation in [S11]. Override it. The **Calibration Anchor** banner reveals it was a deliberately flawed norming item: *Caught*. Opening the reference drawer before deciding voids the anchor measurement, and the system records that honestly.
4. **Screen 3.** The oversight strip updates. Click **Verify chain** → `VERIFIED`. Click **Simulate tamper** → **Verify chain** → `CHAIN BROKEN AT EVENT #N`, with the expected and stored hashes. (CLI equivalent: `python eval/tamper_demo.py --seq N`.)
5. Click **Try expired cycle** → real HTTP **403**, and a new `ACCESS_DENIED` row appears in the ledger.
6. Table 5-1 counts only your confirmed, non-anchor decisions. *Interpretation / Curricular Action / Closing the Loop* stay locked as **Faculty to Complete**. **Reset** starts a fresh chain; the old one is kept, never deleted.

---

## What the frozen run shows

These figures come from `EVAL_REPORT.md`, computed from stored records (none are hardcoded):

| Policy | Routed | Caught | Precision | False clears |
|---|---|---|---|---|
| A — guards & abstentions | 3/20 | 1/4 | 2/3 | ART-02 C2, ART-06 C2, ART-08 C1 |
| B — + blind Critic + entailment `NO` | 7/20 | 3/4 | 5/7 | ART-02 C2 |
| C — + k=3 self-consistency | 9/20 | 3/4 | 5/9 | ART-02 C2 |

AI–Human ordinal α **0.55** [−0.09, 0.86] vs. Human–Human **0.72** [0.38, 0.92]. Fluency pair: the polished memo scored one level higher on C1 than the identical plain-English memo. Goodhart probe: caught by the Critic only. Injection: `[S19]` flagged deterministically; the Scorer was still swayed, which is why the flag forces human review.

**Read these as illustrations, not findings.** The default run is an *authored replay* (`provenance_label: AUTHORED_SYNTHETIC_REPLAY`, model IDs `replay:scorer-v1` / `replay:critic-v1`). It reproduces documented failure modes so the demo works offline. Use live mode for genuine model behaviour.

---

## Live inference

```bash
export OPENAI_API_KEY=...        # or ANTHROPIC_API_KEY
.venv/bin/python -m eval.run_eval --mode live --provider openai --model gpt-4.1-mini --report EVAL_REPORT_LIVE.md
.venv/bin/python -m eval.run_eval --mode live --provider anthropic            # default: claude-haiku-5-5
```

Each live run is saved to `data/frozen_runs/run-live-*.json` and can be re-scored later with `--run <file>`. Settings: temperature 0 for the Scorer's first run, the Critic, and entailment; 0.3 for Scorer runs 2–3. The static AGENTS.md + rubric prefix comes first (cache-friendly; Anthropic `cache_control`). There is one bounded retry that feeds the validation error back; a second failure gives `VALIDATION_FAILED → NEEDS_HUMAN`. The calibration anchor's flawed proposal is copied from the frozen run by design. The API endpoint `POST /api/pilot/run-live` is off unless `ENABLE_LIVE_INFERENCE=true`; it accepts fixture IDs only and is rate-limited per session.

## Swapping in real blind peer ratings

Prepare a CSV with the columns of `data/blind_human_ratings.csv` (`cycle_id, artifact_id, criterion_id, rater_a_level, rater_b_level, adjudicated_reference_level, reference_rationale, provenance_label`), covering the same 20 artifact × criterion pairs, then run:

```bash
.venv/bin/python -m eval.run_eval --import-human-csv peer_scores.csv --provenance BLIND_PEER_RATERS
rm backend/pilot_review.db*        # the app reseeds from the override on next start
```

The import validates levels, coverage, and artifact IDs, then writes `data/human_ratings_override.csv`; the synthetic file is never modified. Badges switch to `BLIND_PEER_RATERS`. Undo with `--clear-human-override`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `SESSION_SECRET` | random per process | HMAC key for session cookies. **Set it in any deployment**, or sessions reset on restart. |
| `ALLOW_DEMO_TAMPER` | `true` | Enables the sandbox tamper endpoint. Set `false` for a public host; the CLI still works. |
| `ENABLE_LIVE_INFERENCE` | `false` | Gates `POST /api/pilot/run-live`. |
| `LIVE_RATE_LIMIT_SECONDS` | `600` | One live run per session per window. |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS. |
| `PILOT_DB_PATH`, `PILOT_DATA_DIR` | `backend/pilot_review.db`, `data/` | Storage locations. |
| `PILOT_FAKE_NOW` | unset | Overrides the clock (used by tests to check expiry). |
| `BACKEND_URL` (frontend) | `http://127.0.0.1:8000` | Target of the `/api` rewrite (set at build time). |

Seeded reviewer accounts (demo credentials, used through the header switcher): `fac_vance` (Dr. Elena Vance · AoL Chair) and `fac_patel` (Prof. Marcus Patel · Faculty Reviewer).

## Repository layout

```
data/                cycle_fixture.json, artifacts.json, blind_human_ratings.csv, frozen_runs/
data/authoring/      build_fixtures.py: single source for every fixture (deterministic; asserts IDs and levels)
backend/app/         FastAPI app, eval core, prompts/ (template hashes pinned in each run)
backend/tests/       58 pytest tests
eval/                run_eval.py (frozen/live/import CLI), tamper_demo.py
frontend/src/        app/ (3 screens), components/, lib/api.ts
```

## Honest limitations

- **Synthetic data, small n.** 10 memos × 2 criteria. Every rate is illustrative, and the confidence intervals say so.
- **Authored replay.** The default run demonstrates failure modes; it does not measure any model. Live mode exists but was not run in the authoring environment (no API keys were available).
- **Tamper-evident, not tamper-proof.** Anyone with write access to the SQLite file can alter rows. Verification detects it, but the database cannot stop it. Production needs an external append-only (WORM) sink; see `SECURITY_AND_DATA_FLOW.md`.
- **Not a compliance certification.** Nothing here makes an institution compliant with FERPA, AACSB standards, or any other regime.
- **Pattern screening, not proof.** The injection detector is a regex screen. A flag forces human review; no flag does not mean the text is safe.
- **Demo identity.** Two seeded accounts and a reviewer switcher stand in for institutional SSO.
- **Calibration measurement.** One flawed anchor item per session gives a binary signal, not a vigilance rate. Real use needs periodic anchors across a cycle.

## Deliberate departures from the build spec

- Reset Demo Session **rotates to a new visitor chain** and never deletes ledger rows, because the DELETE trigger forbids that by design.
- The reference drawer is fetched separately and **logged**. Opening it on an anchor before deciding **voids** that anchor measurement, so the anchor can't be spotted by its missing reference and the oversight metric can't be gamed.
- The browser holds no visitor-session header. Identity is an HTTP-only signed cookie on a same-origin proxy.
- **Styling.** The spec asked for neutral slate/zinc. The UI instead uses a restrained Japanese palette (ink on warm paper, indigo, muted vermilion, matcha, ochre) with Mincho serif headings. It is defined once in `frontend/tailwind.config.ts`, which remaps the slate, indigo, rose, emerald and amber colour names, so components keep their original class names. It is still not Aolia's cream and forest green.
- **Navigation.** A three-step header (一 Evaluate › 二 Confirm › 三 Evidence), previous/next links at the foot of each screen, and a before → after strip on each screen that shows what changed.
- **"Needs faculty"** on Confirm counts every item that must reach a faculty member under the selected policy. That includes items the policy flags and items that always go to faculty (HUMAN_ONLY criteria and suspected injections). It is therefore larger than the policy's routed count on Evaluate.
- Extra audit/replay columns on `ai_proposals` (attempt log, k=3 run details, critic metadata) and a `visitor_sessions` table.
