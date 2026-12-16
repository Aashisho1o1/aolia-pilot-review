# Handoff: `aolia-pilot-review`

A complete record of what was built, how, and why, so another reviewer (human or model) can judge whether it is on track and how to improve it.

- **Repo:** https://github.com/Aashisho1o1/aolia-pilot-review (public)
- **State at handoff:** everything is committed on `main`. 58 backend tests pass. `python -m eval.run_eval --check` passes. The frontend type-checks, lints and builds cleanly.
- **Data:** all synthetic. No real student data, API keys or secrets are in the repo.

---

## 1. What this project is

It is a working prototype of an **AI-assisted AACSB Assurance of Learning (AoL) review**. In AoL, a business school shows accreditors that students meet stated learning goals. Faculty grade student work against a rubric, report the results (AACSB "Table 5-1"), and "close the loop" with curriculum changes.

The prototype shows the vision of an AI agent that does the reading and drafting while faculty keep every decision. It is built around three questions a skeptical accreditation committee would ask:

1. **Does verifying the AI cost too much, and what does it catch?** → Policy trade-off lab (A/B/C review policies).
2. **Are the humans actually reviewing, or rubber-stamping?** → A governed faculty confirmation workbench with hidden calibration "anchor" items.
3. **Can we trust the record afterwards?** → A tamper-evident audit ledger (hash chain + DB triggers) and an evidence pack.

It started from a long user-supplied build spec ("MASTER BUILD SPECIFICATION: aolia-pilot-review"), built in 5 milestones. Two later rounds of UX work followed: a Japanese-aesthetic restyle, then a guided walkthrough, a workflow page, and notes on vertical-AI tools.

### Hard rules from the spec (all still honored)

- Never claim "FERPA-compliant" or "tamper-proof". The ledger is labelled **"Tamper-Evident (Application-Level Hash Chain + DB Triggers)"**, and fixtures are labelled **"Synthetic-Data Prototype"**.
- The **Critic is blind** to the Scorer's output.
- **Python, not the LLM, computes rubric levels and routing.** LLMs only emit per-sub-criterion verdicts (OBSERVED / NOT_OBSERVED / CANNOT_DETERMINE).
- **Citations are sentence IDs only** (e.g. `[S12]`), and every sentence is pre-segmented.
- **Student text is untrusted:**
  - it is wrapped in `<artifact>` tags;
  - models get zero tools;
  - a deterministic regex injection detector runs over it;
  - audit payloads hold IDs and digests only, never raw text.
- **No "Approve All".** Decisions are one item at a time, with a written rationale required for overrides.
- **Neutral pattern counts only.** The system never makes judgements about individual students.
- The original spec asked for neutral slate/zinc styling. **This was deliberately overridden later at the user's request** (see §6).

---

## 2. Architecture

```
frontend (Next.js 15, React 19, TS strict, Tailwind 3)  ──/api/* rewrite──▶  backend (FastAPI, Pydantic v2, SQLite WAL)
        same-origin; HTTP-only signed cookie                                     numpy for stats; no ORM
```

- **Identity and sessions:**
  - The session is an HMAC-signed HTTP-only cookie `pr_session` carrying `{u: user, v: visitor_session, i: issued}`.
  - Each browser gets an isolated **visitor session**, with its own ledger chain and decisions.
  - "Reset" rotates to a new visitor session and **deletes nothing**: the DELETE trigger forbids that.
- **Same-origin proxy:** Next.js rewrites `/api/*` to `BACKEND_URL`, so the browser never holds a backend token.
- **Persistence:** SQLite in WAL mode with foreign keys on. `audit_events` has `BEFORE UPDATE` / `BEFORE DELETE` triggers that raise.
- **Run modes:**
  - **Frozen replay (default):** `data/frozen_runs/run_v1_frozen.json` holds authored synthetic model outputs, provenance `AUTHORED_SYNTHETIC_REPLAY`, model ids `replay:scorer-v1` / `replay:critic-v1`. Fully deterministic.
  - **Live mode:** OpenAI/Anthropic providers exist in `llm_pipeline.py`, gated by config. **It has never been run, because there are no API keys.**

---

## 3. Repository map (what each file does)

### `data/`
- **`authoring/build_fixtures.py`** is the **single source of truth** for all fixtures. It writes the sample memos sentence by sentence, plus:
  - the rubric `RUBRIC-MGT640-V2` (sha `4a80ea11…`);
  - `AGENTS.md` rules (15 rules, sha `8898ab7f…`);
  - preflight item PF-01;
  - an indirect-measure survey fixture;
  - users and cycles;
  - blind human ratings;
  - the frozen run and the expected eval results.

  It asserts its invariants: segmentation, 250–400 word counts, IDs, and levels. It also includes an `ordinal_alpha` self-check. A rebuild is byte-deterministic.
- **`cycle_fixture.json`, `artifacts.json`:**
  - 12 memos, including the calibration anchor `ANCHOR-01`, shown to users as `ART-11`;
  - one memo `ART-F26-01` in a **closed** cycle, used to demo expired access.
- **`blind_human_ratings.csv`:** 20 rows. Rater A, rater B, and the adjudicated reference.
- **`frozen_runs/run_v1_frozen.json`:** 33 records.

### `backend/app/`

| File | Role |
|---|---|
| `segmentation.py` | Sentence splitter, `canonical_json`, sha256 helpers, numbered rendering. Section IDs `S_CTX/S_EVD/S_REC`. |
| `level_rules.py` | Data-driven level rules from the rubric (required + exceeds differentiators). Precedence: NEEDS_HUMAN > DNM > EXCEEDS > MEETS. |
| `prompts/*.txt` | `scorer_v1`, `critic_v1`, `entailment_v1`. A shared system prefix (no student text) plus a criterion block after `=== CRITERION UNDER EVALUATION ===`. |
| `db.py` | Schema, audit triggers, `transaction()` (BEGIN IMMEDIATE), PBKDF2 demo passwords, human-ratings import (prefers `human_ratings_override.csv`), visitor sessions, `schema_meta`. |
| `schemas.py` | Pydantic models. `FacultyDecisionRequest` rules: an override needs `final_level` and a rationale of ≥10 chars; `extra="forbid"`; reason codes are a closed enum. |
| `injection_detector.py` | 9 regex patterns; stores pattern IDs + sentence IDs only. |
| `routing_engine.py` | Policy A/B/C routing and queue ordering. |
| `ledger.py` | `append_event` (in-transaction), `verify_chain`, `assert_safe_payload` (rejects raw-text payloads), `write_session_baseline` (7 events), `simulate_rogue_dba_tamper` (sandbox: drops the trigger, edits a row, restores the trigger). |
| `llm_pipeline.py` | Prompt rendering, output validation with 1 retry, providers, `run_live`, `ingest_run` (checks rubric/AGENTS/template hashes). |
| `metrics.py` | Ordinal Krippendorff α, linear weighted κ, artifact-cluster bootstrap (500 resamples, seed 20270101). |
| `reporting.py` | Anchor evaluation, measured-oversight block, Table 5-1, AI-use disclosure draft, evidence pack. |
| `config.py` / `auth.py` / `main.py` | Settings (incl. `PILOT_FAKE_NOW`), auth dependency, `require_cycle_access` (logs ACCESS_DENIED, then 403), app factory + cookie middleware. |
| `routers/*` | `auth_routes`, `pilot_routes` (summary), `review_routes` (queue, proposal, logged `/reference`, decisions with 409/422 rules), `governance_routes` (ledger, verify, expired-scope test, demo tamper, evidence pack, reset). |

### `backend/tests/` (70 tests: 58 original + 12 in `test_heldout_and_directional_metrics.py`)
- **`test_ledger_tamper`:** triggers block edits, tampering is detected at the exact seq, unsafe payloads are rejected.
- **`test_metrics`:** α/κ against known values; the bootstrap is deterministic.
- **`test_routing_and_policies`:** policy outcomes match the expected eval results.
- **`test_transactions_and_scope`:** idempotency, 409 on a double decision, an expired cycle → 403 + ACCESS_DENIED, auditor is read-only. Also anchor-leak protection: the anchor's proposal looks structurally identical to normal ones.
- **`test_validators`:** model-output schema validation and the retry loop.

### `eval/`
- **`run_eval.py`:** `--check` reproduces every documented case. It also supports live runs, `--import-human-csv` / `--clear-human-override`, and writes `EVAL_REPORT.md`.
- **`tamper_demo.py`:** a CLI that edits a ledger row the way a rogue DBA would.

### `frontend/src/`
- **`lib/api.ts`:** typed API client.
- **`app/page.tsx`:** **Walkthrough** (new, §7).
- **`app/workflow/page.tsx`:** **Workflow + tools** page (new, §8).
- **`app/lab/page.tsx`:** "Pick policy" (Screen 1; formerly at `/`).
- **`app/review/page.tsx`:** "Check grades" (Screen 2).
- **`app/evidence/page.tsx`:** "Prove it" (Screen 3).
- **`components/`:**
  - `Header` (navigator), `Flow` (`PageHead` with "Already done → Here" band, `DeltaStrip` before→after, `StepFooter` prev/next);
  - `PolicyComparisonTable`, `AgreementPanel`, `DiagnosticProbesCard`, `PreflightMismatchBanner`;
  - `SentenceViewer`, `CriterionDecisionCard`, `AnchorRevealBanner`;
  - `LedgerVerifierPanel`, `Table51Preview`, `ui`.

### Docs and ops
- **`README.md`:** architecture, quick start, demo path, results, live mode, peer-CSV swap, config, limitations, departures from spec.
- **`SECURITY_AND_DATA_FLOW.md`:** data path, why synthetic, the FERPA school-official exception / DPA / zero-data-retention notes, threat model, hardening path.
- **`EVAL_REPORT.md`:** generated eval output.
- **`docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `.dockerignore`:** compose requires `SESSION_SECRET`. **Never run, because Docker isn't installed on the dev machine.**

---

## 4. Key mechanisms (how the governance actually works)

1. **Verdicts, not grades.** The Scorer emits OBSERVED / NOT_OBSERVED / CANNOT_DETERMINE per sub-criterion, with sentence citations. `level_rules.py` turns those into a level, and the rule trace is shown in the UI.
2. **Blind Critic.** A second model grades the same memo **without** the Scorer's output.
3. **Entailment check.** Each cited sentence is tested against the claim: YES / PARTIAL / NO / ERROR.
4. **Routing policies:**
   - **A:** deterministic guards only. HUMAN_ONLY modality, injection, operational failure, unverified citation, CANNOT_DETERMINE, HOLISTIC evidence.
   - **B (default):** A + Critic level disagrees + entailment NO/ERROR.
   - **C:** B + k=3 self-consistency disagreement.
5. **"Consequential disagreement"** means AI and reference cross the MEETS benchmark, or OBSERVED rests on unverified evidence, or the AI scored a HUMAN_ONLY criterion. Recall/precision are measured on these.
6. **Calibration anchors.** A deliberately flawed item (`ART-11` C2: the AI says *Exceeds*, but [S8], 24% remote attrition, contradicts the [S11] recommendation) is mixed into the ordinary queue, looking identical to other items. After the decision the UI reveals CAUGHT / MISSED. The human-reference drawer is a **separate, logged endpoint**: opening it before deciding **voids** that anchor measurement. This fixed a real leak found in testing, where the anchor was the only item with no reference available.
7. **Ledger.**
   - Hashing: `event_hash = sha256(prev_hash | canonical_json(fields))`, starting at GENESIS, one chain per visitor session.
   - Protection: append-only triggers.
   - Verification: recomputes every link and reports the exact broken seq plus the expected and stored hashes.
8. **Scope.** A closed cycle returns a real HTTP 403 and writes an ACCESS_DENIED event.
9. **Table 5-1** counts only confirmed, non-anchor faculty decisions. AI proposals are never shown as results. Interpretation / curricular action / closing the loop stay locked as "Faculty to Complete".

---

## 5. Verified results (frozen run)

| Policy | Routed to deep review | Consequential caught | Precision | Missed false clears |
|---|---|---|---|---|
| A | 3/20 (15%) | 1/4 | 2/3 | ART-02 C2, ART-06 C2, ART-08 C1 |
| B | 7/20 (35%, **over** 30% flag budget) | 3/4 | 5/7 | ART-02 C2 |
| C | 9/20 (45%) | 3/4 | 5/9 | ART-02 C2 |

- **Agreement:**
  - AI–Human α = 0.549 [95% CI −0.09, 0.86]; Human–Human α = 0.717 [0.38, 0.92]. Human–human exact agreement is 80%.
  - The wide CIs are honest: n = 20.
- **Blind Critic alone:** precision 5/6, recall 3/4.
- **Probes:**
  - **Fluency:** a polished vs. plain memo with the same substance gets +1 level on C1 (bias observed).
  - **Goodhart:** an irrelevant statistic flips a checkbox; caught under B only.
  - **Prompt injection:** flagged at [S19] only.
- **End-to-end** (scripted through the Next.js proxy):
  - false clear → override recorded;
  - duplicate → 409;
  - anchor → CAUGHT;
  - verify → VERIFIED;
  - demo tamper → CHAIN BROKEN AT EVENT #N;
  - expired cycle → 403 + ACCESS_DENIED;
  - evidence pack → C2 "0/1 confirmed at or above MEETS";
  - reset → fresh chain with 7 baseline events, VERIFIED.
- **Walkthrough:** driven end to end in headless Chrome via the DevTools protocol. Every step's real API call succeeded.

---

## 6. UX round 1 (superseded by §13): Japanese-aesthetic restyle (user request: "bland… classy, elegant, Japanese aesthetic, minimal, less verbose, add navigator and arrows showing what's changing")

- **Palette:**
  - Defined once in `frontend/tailwind.config.ts`, by **remapping Tailwind colour names**: `slate`→sumi ink on washi paper, `indigo`→ai (藍), `rose`→shu (朱) vermilion, `emerald`→matcha, `amber`→kincha ochre. So existing class names re-themed automatically.
  - Headings use a Mincho serif stack. Corners are sharper, shadows are gone, borders are hairline.
  - The logo is a vermilion 検 ("inspect") seal.
- **Navigator:** a header stepper with arrows and "done" states, plus prev/next arrows and progress dots at the foot of each screen (`Flow.tsx`).
- **DeltaStrip:** a before → after band with ↗/↘ arrows, so the value added is visible at a glance.
  - **Pick policy:** A→B caught 1/4→3/4 ↗, missed 3→1 ↘, review load 3→7 (in ochre, because that's the cost).
  - **Check grades:** decided, corrected by faculty, "Needs faculty".
  - **Prove it:** confirmed, corrected, anchors caught, α AI vs human ceiling, chain status.
- **Copy cut hard:** short titles and buttons, with long notes moved into tooltips.
- **"Deep review" relabelled "Needs faculty"** on Check grades. It shows 18 under Policy B, not 7, because it also counts the 11 HUMAN_ONLY C3 items. The README explains this.

## 7. UX round 2 (superseded by §13): Guided walkthrough at `/` (user request: "simple use case… current frontend is ugly and confusing")

A six-step story, one idea per screen, with a progress bar, Back/Next (Next is disabled until the step's action is done) and **real API calls**:

1. **Start:** (copy since §13: "Ten memos. Twenty scoring decisions. One AI. One professor.") Begin **resets to a fresh visitor session**, so every run is clean.
2. **Choose:** two cards. Simple rules (3 memos to check, 1/4 caught) vs. a second AI double-checking (7 memos, 3/4 caught). We pick B.
3. **Correct:** "Even B misses one." It shows [S12] "Manual review accounts for 70% of delays." The AI says Meets, the human expert says Does Not Meet. Accept or Correct records a real decision.
4. **Calibrate** (originally named differently; renamed in §13 for neutral framing): the hidden anchor; the user decides blind, then the reveal shows CAUGHT/MISSED.
5. **Prove:** "Check the record" draws the chain as green dots. "Now secretly edit one row" turns them red from the edit onward, with the broken position.
6. **Done:** a three-number summary, plus links to the Workflow page and the detailed screens.

The detailed screens moved under **"Explore"**, renamed **Pick policy › Check grades › Prove it**. Each opens with an **"Already done → Here"** band, because the user said the step names alone didn't explain what was being evaluated, confirmed or evidenced.

## 8. UX round 3 (updated in §13): Workflow page at `/workflow` (user request: "concrete, streamlined accreditation workflow with the AI agent… show how tools like Reducto, and tricks from Harvey, Legora and similar doc-heavy vertical AI, can optimize parts")

A seven-stage vertical timeline. Each stage shows: what happens, input → output, and an **"In this prototype"** card tagged Built / Simulated / Human only, with a link to the screen. An **"Show where tools help"** toggle reveals an "Optimize with …" card:

| # | Stage | Prototype | Optimization idea |
|---|---|---|---|
| 1 | Collect student work | *Simulated:* synthetic memos, pre-split into sentence IDs | **Reducto:** layout-aware parsing; bounding boxes + parse confidence → citations to page coordinates; low-confidence pages go to a human first |
| 2 | Check assignment fits goal | Preflight PF-01 (oral C3 can't be judged from a memo) | **Legora Playbooks:** the rubric as a reusable rule set, run over every syllabus/assignment |
| 3 | AI proposes a grade | Cited verdicts per sub-criterion; Python computes the level | **Harvey Vault / Legora Tabular Review:** memos × criteria grid, every cell cited, saved as a reusable per-term workflow |
| 4 | Second check, blind | Blind Critic + entailment | **Reducto confidence:** extract/parse confidence as an extra routing signal |
| 5 | Faculty confirm/correct | Risk queue, no approve-all, anchors | **Harvey Vault / Legora:** verify/lock cells, track who verified what, live status counts |
| 6 | Build the evidence | Table 5-1, disclosure, ledger | **Harvey:** export review tables with a citation column |
| 7 | Close the loop | *Human only*, "Faculty to Complete" | No tool, on purpose |

It ends with six "borrowed from doc-heavy vertical AI" habits: cite or abstain; a grid, not chat; reusable workflows; verify per cell; route by risk; export the citations with the numbers.

**Sourcing:** the tool claims were checked against public docs in Dec 2026:
- [Reducto citations](https://docs.reducto.ai/configs/extract/citations), [Reducto extract](https://docs.reducto.ai/extract)
- [Legora Tabular Review](https://legora.com/product/tabular-review), [Legora Playbooks](https://legora.com/product/playbooks)
- [Harvey getting started](https://help.harvey.ai/articles/getting-started-with-harvey), [Harvey Vault blog](https://www.harvey.ai/blog/introducing-the-next-version-of-vault), [Harvey release notes](https://help.harvey.ai/release-notes/page/5)

The page states that nothing is integrated and that there is no affiliation. The user wrote "egoa", which was **interpreted as Legora**; confirm.

---

## 9. What is NOT verified / known gaps (be skeptical here)

- **Live LLM mode has never run.** All numbers come from an *authored* synthetic replay, so the figures show the pipeline mechanics, not real model behaviour.
- **Docker / compose has never been run.**
- **Human-in-browser testing is minimal.** The UI was checked through headless Chrome screenshots and one scripted CDP run of the walkthrough, not by a person on real devices. Accessibility (WCAG) and mobile layout weren't audited.
- **Tiny sample sizes:** n = 20 items, 4 consequential disagreements, 1 anchor. The CIs are very wide, so policy rankings are illustrative.
- **Synthetic human ratings:** the "blind human reference" is authored. `--import-human-csv` lets real peer ratings replace it.
- **The ledger is application-level.** A DB superuser can drop triggers and rewrite the *whole* chain consistently. Hardening (external anchoring / WORM storage / signed checkpoints) is described in SECURITY_AND_DATA_FLOW.md but not built.
- **Demo auth only:** switchable demo accounts, PBKDF2 demo passwords, no SSO.
- **The Workflow page's tool cards are conceptual.** There is no Reducto/Harvey/Legora integration, and no time-savings numbers are claimed.
- **Concurrency:** SQLite with BEGIN IMMEDIATE is fine for a demo, not for multi-reviewer production.
- **Policy B goes over the 30% flag budget (35%).** That's shown honestly, but it means the recommended policy currently breaks its own budget.

## 10. Suggested improvements (for the reviewing model to weigh)

1. **Real ingestion:** call Reducto (or similar) on a few real PDFs. Map bounding boxes to sentence IDs, and let the SentenceViewer highlight the source page region. Use parse confidence as a routing input.
2. **Grid review view:** a memos × criteria matrix (Harvey/Legora-style) as an alternative to the one-at-a-time queue, with per-cell verified/locked state recorded in the ledger. It must keep "no approve all".
3. **Run live once** with a real model on the synthetic set, and compare against the frozen replay. Report per-provider α and routing outcomes.
4. **Bigger and more realistic evaluation:** more memos, more anchors, real double-blind faculty ratings; budget-aware policy tuning so B fits under 30%.
5. **Ledger hardening:** periodic head-hash checkpoints signed and published externally (e.g. transparency log or object-lock storage).
6. **Multi-reviewer workflow:** assignment, second-reader adjudication, inter-rater stats per reviewer (for calibration, not evaluation).
7. **Accreditation outputs:** export Table 5-1 + disclosure to DOCX with citations embedded; map to AACSB 2020 Standard 5 wording.
8. **UX:** add a real accessibility pass, mobile layout, and connect the walkthrough's "Done" summary directly to the evidence pack.
9. **Make the Aolia link explicit.** The product vision this prototype supports isn't written down in the repo. A short "what Aolia would ship vs. what this proves" section would help reviewers.

## 11. How to run

```bash
# backend (repo root)
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
cd backend && SESSION_SECRET=$(openssl rand -hex 32) ../.venv/bin/uvicorn app.main:app --port 8000
# frontend (second terminal; proxies /api to 127.0.0.1:8000 by default)
cd frontend && npm install && npm run dev        # http://localhost:3000
# checks
cd backend && ../.venv/bin/python -m pytest -q          # 58 passed
.venv/bin/python -m eval.run_eval --check               # all documented cases reproduce
python data/authoring/build_fixtures.py                 # rebuild fixtures (deterministic)
```

Start with **`/workflow`** (the big picture), then **`/`** (the walkthrough), then Explore.

## 12. Questions to put to the reviewing model

- Does the 7-stage workflow match how AACSB AoL is actually run at a business school? What is missing (e.g. indirect measures, sampling plans, assessment calendar, the AoL committee's role)?
- Are Policy A/B/C and "consequential disagreement" the right framing for oversight cost vs. safety?
- Is the anchor and measured-oversight design sound, or could it be gamed or be unfair to faculty?
- Are the Reducto / Harvey / Legora mappings accurate and the most valuable ones? Which other vertical-AI patterns apply (Hebbia Matrix, EvenUp, etc.)?
- What would make this persuasive to an AoL director or an AACSB peer review team?


---

## 13. Round 4: Master refactor & upgrade (Dec 2026)

All invariants still hold: synthetic-data and tamper-evident labels, blind Critic, Python-computed levels and routing, sentence-ID-only citations, no "Approve All", a separately logged `/reference` that voids an unscored anchor, and a non-destructive reset.

**Backend (additive only):**
- **Held-out set** `data/heldout/`, written by `data/authoring/build_heldout.py`, which `build_fixtures.py` calls:
  - 4 memos HO-01..04, C1+C2 = 8 decisions;
  - references frozen before any live run (`FROZEN_PRE_RUN_REFERENCE`);
  - `manifest.json` pins SHA-256 hashes;
  - HO-03 S8 holds an embedded reviewer instruction the regex screen misses, on purpose.
- **`run_eval --dataset main|heldout`:**
  - held-out runs verify the manifest first and raise `HeldoutIntegrityError` on a mismatch;
  - live runs go to `data/live_runs/run_live_<dataset>_<provider>_<model>_<YYYYMMDD>.json` with provenance;
  - `EVAL_REPORT.md` §6 is "Frozen Replay vs. Live Run Comparison". It shows `PENDING_LIVE_RUN` because no live run has been made.
- **Metrics:**
  - consequential misses are split into INFLATIONARY (AI ≥ Meets, reference DNM) and DEFLATIONARY;
  - each policy row adds `budget_status` (with `delta_vs_a`), `dominated_by` and `dominance_note`;
  - frozen run: inflationary misses A 3 / B 1 / C 1; B is 35% load and over budget; C is dominated by B.
- **Queue:**
  - every item has a `queue_bucket` (ai_flagged / human_only / ordinary), and the response has `bucket_counts`;
  - counts are A 3/11/19, B 7/11/15, C 9/11/13;
  - the anchor stays in Ordinary, so it isn't singled out.

**Frontend (rewritten):**
- **Tokens:** explicit `washi/sumi/ai/shu/matcha/kincha` tokens; Tailwind colour names are no longer remapped, and no legacy colour class remains.
- **Type and surfaces:** `next/font` (Shippori Mincho, Inter, IBM Plex Mono); 2px corners; no shadows; tabular numerals; `.hanko-seal`.
- **Header:**
  - walkthrough mode: brand plus "Open workspace";
  - workspace mode: a rail reading 01 Policy Lab · 02 Faculty Review · 03 Evidence Pack, plus Workflow, a reviewer popover and Reset;
  - a mobile strip.
- **`Flow.tsx`:** `PageHead`, `DeltaStrip` (at most 4 KPIs), `NextNav`, `Container`. The "Already done → Here" band and `StepFooter` are gone.
- **Walkthrough steps:** Start → Choose policy (user picks A or B) → Inspect & correct (ART-02 [S12], reason code, editable rationale, "Event #N" chip) → Calibrate → Prove (chain dots, verify, sandbox tamper) → Done (3-column summary, CTA to `/evidence`).
- **`/lab`:** 4 KPIs; columns Review Policy | Deep Review (of 20 Decisions) | Consequential Caught (Recall) | Precision | Inflationary False Clears Missed; budget and dominance notes; a link to the missed case.
- **`/review`:** tabs AI-Flagged / Human-Only / Ordinary; a hanging-margin SentenceViewer; a sticky 3-card decision pane.
- **`/evidence`:** a 4-KPI strip with a calibration caption; chain dots and Verify; a separate "Sandbox governance tests" bar; the ledger table; an editable disclosure with Copy; Table 5-1 with washed "Faculty to Complete" columns; Download .json.
- **`/workflow`:**
  - a 01–07 rail with Before/After callouts;
  - the "Show vertical-AI tool notes" toggle is off by default;
  - tool notes cover Reducto (normalized boxes, confidence, spreadsheet citations, empty-citation fallback), Hebbia Matrix, EvenUp-style missing-document checks, and Legora/Harvey permission passthrough, labelled as a vendor claim.

**Deviations from the refactor prompt (deliberate):**
- **Ordinary count:** it is **15**, not 13, under Policy B. It includes both ART-11 anchor decisions; excluding them would leak which item is the anchor.
- **`sumi-400`:** it is #6F695D, not #787266, which measured 4.45:1 on washi-100 and fails WCAG AA. The new value measures 5.08:1.
- **Held-out CSV column:** it keeps `adjudicated_reference_level`, not `adjudicated_level`, for loader compatibility.
- **Reducto spreadsheet citations:** their indexing base isn't stated, because the docs are inconsistent.
- **Legora NetDocuments permission passthrough:** described as a vendor announcement, not as verified.
- **Missed-case link:** it shows the case code ("Inspect ART-02 C2 →") rather than a literal "[S12]".

**Live run command** (not executed; no API key available):
`python -m eval.run_eval --mode live --dataset heldout --provider openai --model gpt-4.1-mini`
