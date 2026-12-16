# Security and Data Flow

*Pilot Review · Synthetic-Data Prototype · technical note for IT security, data-governance, and AoL committee reviewers. This is an engineering description, not legal advice.*

## 1. Data path

```
Browser ──HTTPS──► Next.js (static UI + /api rewrite) ──► FastAPI ──► SQLite (single file)
                                                            │
                                                            └─(live mode only, opt-in)──► LLM provider API
```

| Hop | What crosses it | Notes |
|---|---|---|
| Browser ↔ Next.js/FastAPI | UI JSON, the session cookie | The cookie is HTTP-only, `SameSite=Lax`, HMAC-SHA256 signed, and carries only a reviewer id and a visitor-sandbox id. `Secure` is set via `COOKIE_SECURE=true` behind TLS. |
| FastAPI ↔ SQLite | All records | WAL mode, foreign keys enforced. `audit_events` has `BEFORE UPDATE` / `BEFORE DELETE` triggers that abort any mutation. |
| FastAPI → LLM provider | Rendered prompt: AGENTS.md, rubric, numbered artifact text | **Off by default.** Only with `ENABLE_LIVE_INFERENCE=true` and a provider key. Inputs are server-side fixture IDs only (no uploads), calls are rate-limited, and models get **zero tools**. |

What is **not** stored or sent: raw student text and rendered prompt bodies never enter `audit_events`. Ledger payloads hold IDs, hashes, reason codes, and counts. Faculty rationales are stored in `faculty_decisions`; the ledger keeps only their SHA-256 and length. A guard (`ledger.assert_safe_payload`) rejects forbidden keys and long strings.

## 2. Why the prototype uses synthetic fixtures only

Every memo, rating, and the default model run are synthetic and labelled as such. The live endpoint accepts only fixture IDs, so no real student work can be submitted through the demo. Using real work would make the vendor relationship, retention, and provider terms questions of institutional policy (section 3). A prototype should not settle those questions by accident.

## 3. FERPA considerations for a real deployment

Student work and grades are education records. Disclosing them to a vendor or AI provider without consent usually relies on the **school official exception** (34 CFR §99.31(a)(1)(i)(B)). For an outside party, that generally requires the party to:

- perform an institutional service the institution would otherwise use employees for;
- meet the criteria in the institution's annual FERPA notification for being a school official with a legitimate educational interest;
- be under the institution's **direct control** with respect to use and maintenance of the records; and
- comply with the redisclosure limits of §99.33.

In practice this means a **data processing / protection agreement (DPA)** that specifies:

- the permitted purpose;
- no secondary use;
- deletion and retention schedules;
- breach notification;
- subprocessors; and
- the institution's audit rights.

**Distinguish model training from retention.** "We do not train on your data" is not the same as **zero data retention (ZDR)**. A provider may still log prompts for abuse monitoring for a set period. Confirm in writing, per endpoint, the training policy, retention period, and data residency, and whether ZDR applies to the specific API used. Consumer chat products are generally not appropriate for education records.

Pilot Review supports these controls (minimal ledger payloads, fixture-only live input, per-cycle scope), but software cannot create the contractual basis. The institution has to establish it.

## 4. Threat model highlights

| Threat | Mitigation in this prototype | Residual risk |
|---|---|---|
| **Prompt injection** in student text (for example ART-05 `[S19]` addressing the "AI grader") | Artifacts are wrapped in `<artifact>` tags with an explicit "data, not instructions" rule. Models get zero tools, and output is parsed against a strict schema, so nothing executes. A deterministic detector runs before routing; any hit forces faculty review under every policy. Sentence-ID citation prevents re-typed or altered quotes. | Regex screening misses novel phrasing. In the frozen run the Scorer *was* swayed even though it noticed the note, which is why routing does not trust model self-reports. |
| Fabricated or drifting evidence | Every cited sentence and section ID is validated against the segmented artifact. One bounded retry; then `VALIDATION_FAILED → NEEDS_HUMAN`. Nothing is coerced. | A real citation can still be misjudged (the ART-02 false clear). Human review stays necessary. |
| Ledger tampering | Per-session SHA-256 hash chain with on-demand verification, plus append-only triggers. | Root or filesystem access can drop the triggers and rewrite rows. That is **detected**, not prevented (the sandbox demo shows this). |
| Session forgery and cross-visitor access | HMAC-signed cookies; an invalid cookie gets a new sandbox, never access to an existing one. | The demo has no real authentication; the account switcher is a stand-in for SSO. |
| Out-of-scope access | Every review/governance read, write, and export checks cycle status, expiry at request time, and membership. A denial is committed as `ACCESS_DENIED` before the 403 is returned. | Scope is cycle-level; finer-grained (section- or program-level) roles are future work. |
| Anchor gaming | Anchors are indistinguishable from ordinary items until the reviewer submits. Viewing the reference first voids the measurement. | A single anchor gives a weak signal. |

## 5. Production hardening path

1. **External WORM audit sink.** Stream each event hash (or the full event) to append-only storage such as object-lock buckets or a managed ledger service. Periodically anchor the chain head externally so a database-level rewrite becomes provable.
2. **Restricted database roles.** Move to PostgreSQL with separate roles: the app writer can only `INSERT` into the audit table, and migrations and DBA access use separate credentials with their own logging.
3. **Institution-scoped identity.** OIDC/SAML SSO, roles mapped from the institution's directory (faculty reviewer, AoL chair, read-only auditor), and cycle memberships provisioned from the curriculum system.
4. **Secrets and transport.** Required `SESSION_SECRET` from a secret manager; TLS everywhere; `COOKIE_SECURE=true`; CSRF tokens if cross-site embedding is ever allowed.
5. **Provider controls.** A ZDR-eligible endpoint under a DPA, regional pinning where required, and key scoping and rotation. Set `ALLOW_DEMO_TAMPER=false`.
6. **Retention.** Defined schedules for artifacts, decisions, and ledger exports, aligned with the institution's records policy and accreditation cycle.
