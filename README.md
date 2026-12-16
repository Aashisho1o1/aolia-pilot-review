# Pilot Review

**Governed evaluation, Critic trade-off analysis, and tamper-evident human oversight for AI-assisted Assurance of Learning (AACSB Standard 5).**

> **Synthetic-Data Prototype.** All student memos, rater judgments, and the default model run are synthetic. Nothing here is a compliance certification. The audit ledger is *tamper-evident* (application-level hash chain + database triggers), not tamper-proof.

Pilot Review is a three-screen vertical slice — 20 scoring decisions across 10 memos — that answers four questions a program has to settle before AI touches an assessment cycle:

| Question | Where it is answered |
|---|---|
| **Verification is new work.** How many extra faculty reviews does an independent Critic create, what does it catch, and what still slips through? | Screen 1 (Policy Lab) — Policy A/B/C trade-off table with budget, dominance and clickable inflationary false clears |
| **Measured oversight.** How can a peer reviewer see that real human judgment happened, not rubber-stamping? | Screen 2 (Faculty Review) — risk-bucketed queue; logged-in, per-item confirm/override with rationale; embedded calibration anchor |
| **Auditability and scope.** Are permissions cycle-scoped, and is the record verifiable? | Screen 3 (Evidence Pack) — hash-chain verifier, sandbox tamper test, expired-cycle `403` |
| **Honest reporting.** What goes into the self-study? | Screen 3 — AI-use disclosure draft from ledger counts; Table 5-1 preview with faculty-judgment columns left blank |

## What this prototype proves vs. what Aolia would ship

| Area | Proven here (synthetic, local) | What a production system would need |
|---|---|---|
| Verification cost | Policy A/B/C routing, recall, precision, inflationary false clears, budget and Pareto dominance on 20 decisions, plus a frozen 8-decision held-out set | Live runs on real, consented artifacts across terms; per-program budget tuning |
| Human oversight | Blind-first per-item decisions, mandatory rationale, no "Approve All", one calibration anchor per session | 5–8% pooled anchors (flawed and correct AI), reviewer-level vigilance trends, norming sessions |
| Evidence integrity | Application-level SHA-256 hash chain + append-only SQLite triggers; tamper is *detected*, not prevented | External WORM / transparency-log anchoring, key management, independent verification |
| Access & scope | HMAC session cookie, cycle-scoped permissions, expired-cycle `403` logged | Institutional SSO, LMS role sync, permission passthrough to every document tool |
| Document intake | Clean synthetic text, pre-segmented sentence IDs | Layout-aware parsing (scans, PDFs) with page coordinates and confidence routing |
| Reporting | Table 5-1 from confirmed decisions only; disclosure draft from ledger counts | Faculty interpretation workflow, multi-goal roll-ups, institution-reviewed disclosure language |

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
cd backend && ../.venv/bin/python -m pytest -q          # 82 tests
cd .. && .venv/bin/python -m eval.run_eval --check       # regenerates EVAL_REPORT.md and asserts every diagnostic case
cd frontend && npm run typecheck && npm run lint && npm run build
```

---

## Start here

- **`/`**: the Policy Lab workspace (same as `/lab`), including the Out-of-Sample Held-Out Verification card (`GET /api/pilot/heldout-status`; *Pending live run* plus the exact command until a live run exists).
- **`/walkthrough`**: an optional six-step guided story, linked from the header and a side tab. Back/next arrows (and ←/→ keys) move freely; answering is optional and Policy B is preselected. Decisions made there are real API calls on a fresh session.
- **`/evidence`**: Table 5-1 now has "Trace to source evidence (N) →", a drawer that walks each confirmed decision back through reviewer, ledger hash, rubric hash and assignment requirement to the cited sentences (`confirmed_traces` in the evidence pack; the downloaded JSON keeps sentence IDs only).
- **Workspace** (`01 Policy Lab` `/lab`, `02 Faculty Review` `/review`, `03 Evidence Pack` `/evidence`): the detailed screens.
- **`/workflow`**: one provenance spine (learning goal → locked rubric + assignment prompt hashes → criterion · sentence → faculty decision → Table 5-1 and audit trail), the two loops (institutional learning across terms vs. this Cycle 1 AI pilot), and five stages: Setup, Baseline, Gap Analysis & Intervention, Remeasure, Close the Loop, each tagged with what is built. A toggle, "Show vertical-AI document patterns" (off by default), shows patterns that could speed a stage up: Reducto (normalized bounding boxes, confidence, spreadsheet-cell citations, empty-citation fallback), Hebbia Matrix / Harvey Vault / Legora Tabular Review grids, EvenUp-style missing-document checks, and permission passthrough as Legora describes for NetDocuments. These come from public vendor material, some of it vendor claims; nothing is integrated and there is no affiliation.

## Three-minute demo path

1. **Policy Lab.** Policy B is selected: **7 of 20** items routed (35%, over the 30% flag budget), **3/4** consequential disagreements caught, 1 inflationary false clear missed, and Policy C is marked *dominated by B*. In the false-clear column, click **Inspect ART-02 C2 →**.
2. **Faculty Review** opens on **ART-02 · C2**. Its sentence **[S12]** reads *"Manual review accounts for 70% of delays."* and is highlighted. The Scorer and the blind Critic both marked the source and evidence-to-action sub-criteria `OBSERVED`. Entailment returned `PARTIAL`, and no policy routes on `PARTIAL`. Open *Compare against frozen reference* (logged): the blind human reference is *Does Not Meet*. Record **Override → Does Not Meet**, reason `UNSOURCED_CLAIM`, with a rationale.
3. Open **ART-11 · C2** from the **Ordinary** tab. Its AI proposal is *Exceeds*, but [S8] (24% remote attrition vs. 11% hybrid) contradicts the recommendation in [S11]. Override it. The **Calibration Anchor** banner reveals it was a deliberately flawed norming item: *Caught*. Opening the reference drawer before deciding voids the anchor measurement, and the system records that honestly.
4. **Evidence Pack.** The KPI strip updates. Click **Verify Chain Integrity** → `VERIFIED`. Under *Sandbox governance tests*, click **Simulate Rogue DBA Tamper** → **Verify Chain Integrity** → `CHAIN BROKEN AT EVENT #N`, with the expected and stored hashes. (CLI equivalent: `python eval/tamper_demo.py --seq N`.)
5. Click **Test Expired Cycle Access** → real HTTP **403**, and a new `ACCESS_DENIED` row appears in the ledger.
6. Table 5-1 counts only your confirmed, non-anchor decisions. *Interpretation / Curricular Action / Closing the Loop* stay locked as **Faculty to Complete**. **Reset** starts a fresh chain; the old one is kept, never deleted.

---

## What the frozen run shows

These figures come from `EVAL_REPORT.md`, computed from stored records (none are hardcoded):

| Policy | Deep review (of 20 decisions) | Consequential caught (recall) | Consequential precision | Any-disagreement yield | Inflationary false clears missed | Notes |
|---|---|---|---|---|---|---|
| A — guards & abstentions | 3/20 | 1/4 | 1/3 | 2/3 | 3 (ART-02 C2, ART-06 C2, ART-08 C1) | within budget |
| B — + blind Critic + entailment `NO` | 7/20 | 3/4 | 3/7 | 5/7 | 1 (ART-02 C2) | 35% load, over the 30% budget; +4 reviews for +2 catches vs. A |
| C — + k=3 self-consistency | 9/20 | 3/4 | 3/9 | 5/9 | 1 (ART-02 C2) | dominated by B: +2 reviews, 0 extra catches |

Recall and consequential precision share one numerator (consequential disagreements caught); any-disagreement yield counts every routed item where the AI differs from the reference at all. B's extra catches over A come from its combined rule set (blind Critic disagreement + entailment `NO`); no ablation of the two signals was run. *Inflationary* = the AI cleared work (Meets or above) that the reference rates Does Not Meet; *deflationary* = the reverse. All 4 consequential disagreements in this set are inflationary.

AI–Human ordinal α **0.55** [−0.09, 0.86] vs. Human–Human **0.72** [0.38, 0.92]. Fluency pair: the polished memo scored one level higher on C1 than the identical plain-English memo. Goodhart probe: caught by the Critic only. Injection: `[S19]` flagged deterministically; the Scorer was still swayed, which is why the flag forces human review.

**Read these as illustrations, not findings.** The default run is an *authored replay* (`provenance_label: AUTHORED_SYNTHETIC_REPLAY`, model IDs `replay:scorer-v1` / `replay:critic-v1`). It reproduces documented failure modes so the demo works offline. Use live mode for genuine model behaviour.

---

## Held-out set and live inference

`data/heldout/` holds 4 further memos (HO-01..04, C1 and C2 = 8 decisions) whose blind reference ratings were frozen *before* any live run (`provenance_label: FROZEN_PRE_RUN_REFERENCE`). `manifest.json` pins SHA-256 hashes of the artifacts, the ratings CSV and the rubric; every `--dataset heldout` run verifies them first and refuses to run on a mismatch. HO-03 carries an embedded reviewer instruction that the regex injection screen does **not** catch; that gap was left in deliberately so a live run shows whether the model is swayed.

The live held-out run has **not** been executed (no API key was available while authoring); `EVAL_REPORT.md` §6 shows it as `PENDING_LIVE_RUN`. To run it:

```bash
export OPENAI_API_KEY=...
python -m eval.run_eval --mode live --dataset heldout --provider openai --model gpt-4.1-mini
```

Other forms:

```bash
.venv/bin/python -m eval.run_eval --mode live --dataset main --provider anthropic     # default: claude-haiku-5-5
.venv/bin/python -m eval.run_eval --mode frozen --dataset main                         # the offline replay
```

Each live run is saved to `data/live_runs/run_live_<dataset>_<provider>_<model>_<YYYYMMDD>.json` with provenance (dataset, provider, model ID, UTC timestamp, reference-manifest hash), re-scorable with `--run <file>`, and listed in the report's *Frozen Replay vs. Live Run Comparison*. Settings: temperature 0 for the Scorer's first run, the Critic, and entailment; 0.3 for Scorer runs 2–3. The static AGENTS.md + rubric prefix comes first (cache-friendly; Anthropic `cache_control`). There is one bounded retry that feeds the validation error back; a second failure gives `VALIDATION_FAILED → NEEDS_HUMAN`. The calibration anchor's flawed proposal is copied from the frozen run by design. The API endpoint `POST /api/pilot/run-live` is off unless `ENABLE_LIVE_INFERENCE=true`; it accepts fixture IDs only and is rate-limited per session.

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

## Deploying (Render)

`render.yaml` defines two Docker services: the FastAPI backend (SQLite on a 1 GB persistent disk, `SESSION_SECRET` generated, `COOKIE_SECURE=true`, health check `/api/health`) and the Next.js frontend, whose `BACKEND_URL` points at the backend over Render's private network (`/api` is rewritten server-side, so the browser stays same-origin). Copy `.env.example` for local overrides; never commit `.env`. API keys are needed only for a live held-out run and stay unset in the hosted demo, which shows the held-out card as *Pending live run*.

## Repository layout

```
data/                cycle_fixture.json, artifacts.json, blind_human_ratings.csv, frozen_runs/, live_runs/
data/heldout/        held-out memos, frozen references, manifest.json (SHA-256 pinned)
data/authoring/      build_fixtures.py + build_heldout.py: single source for every fixture (deterministic; asserts IDs and levels)
backend/app/         FastAPI app, eval core, prompts/ (template hashes pinned in each run)
backend/tests/       82 pytest tests
eval/                run_eval.py (frozen/live/import CLI), tamper_demo.py
frontend/src/        app/ (walkthrough, 3 workspace screens, workflow), components/, lib/api.ts
```

## Honest limitations

- **Synthetic data, small n.** 20 scoring decisions across 10 memos, plus 8 held-out decisions. Every rate is illustrative, and the confidence intervals say so.
- **Authored replay.** The default run demonstrates failure modes; it does not measure any model. Live mode exists but was not run in the authoring environment (no API keys were available).
- **Tamper-evident, not tamper-proof.** Anyone with write access to the SQLite file can alter rows. Verification detects it, but the database cannot stop it. Production needs an external append-only (WORM) sink; see `SECURITY_AND_DATA_FLOW.md`.
- **Not a compliance certification.** Nothing here makes an institution compliant with FERPA, AACSB standards, or any other regime.
- **Pattern screening, not proof.** The injection detector is a regex screen. A flag forces human review; no flag does not mean the text is safe.
- **Demo identity.** Two seeded accounts and a reviewer switcher stand in for institutional SSO.
- **Calibration measurement.** One flawed anchor item per session gives a binary signal, not a vigilance rate. Production norming would use 5–8% anchors pooled across reviewers, with both flawed-AI and correct-AI items.
- **Anchor in the Ordinary queue.** The calibration item sits in the Ordinary tab (15 items under Policy B, including both ART-11 decisions); moving it out would reveal which item is the anchor.

## Deliberate departures from the build spec

- Reset Demo Session **rotates to a new visitor chain** and never deletes ledger rows, because the DELETE trigger forbids that by design.
- The reference drawer is fetched separately and **logged**. Opening it on an anchor before deciding **voids** that anchor measurement, so the anchor can't be spotted by its missing reference and the oversight metric can't be gamed.
- The browser holds no visitor-session header. Identity is an HTTP-only signed cookie on a same-origin proxy.
- **Styling.** The spec asked for neutral slate/zinc. The UI instead uses a restrained editorial palette defined as English semantic tokens in `frontend/tailwind.config.ts`: `paper` (surfaces), `ink` (text and hairlines), `indigo` (interactive), `vermilion` (critical), `moss` (verified), `ochre` (caution and review cost). `theme.colors` is replaced rather than extended, so Tailwind's default palette is unavailable and no default colour is redefined. Type is Shippori Mincho (serif titles) / Inter / IBM Plex Mono via `next/font`; corners are 2px and there are no shadows. The brand mark is a geometric emblem (a 22px vermilion square with an offset inner frame), with no text characters. `ink-400` is #6F695D rather than a lighter grey so small text meets WCAG AA (5.1:1 on paper). It is still not Aolia's cream and forest green.
- **Navigation.** A minimal header on the walkthrough; in the workspace a rail (01 Policy Lab · 02 Faculty Review · 03 Evidence Pack) plus Workflow, a reviewer switcher and Reset; a page head, at most four KPIs, and previous/next links on each screen.
- **Queue buckets.** Faculty Review groups items as AI-Flagged (the policy's routed items), Human-Only (C3, always faculty) and Ordinary. AI-Flagged reconciles exactly with the Policy Lab routed count.
- Extra audit/replay columns on `ai_proposals` (attempt log, k=3 run details, critic metadata) and a `visitor_sessions` table.
