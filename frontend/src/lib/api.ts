// Typed client for the Pilot Review API.
// Identity and visitor isolation ride on an HTTP-only, HMAC-signed session cookie
// set by the backend (proxied same-origin via next.config.ts). The browser never
// handles the visitor session id directly, so it cannot be forged from JS.

export type Level = "DOES_NOT_MEET" | "MEETS" | "EXCEEDS";
export type ComputedLevel = Level | "NEEDS_HUMAN";
export type Policy = "A" | "B" | "C";
export type Verdict = "OBSERVED" | "NOT_OBSERVED" | "CANNOT_DETERMINE";

export interface Account { id: string; full_name: string; role: string; display_label: string }
export interface Me {
  user: { id: string; full_name: string; role: string; email: string; display_label: string };
  accounts: Account[];
  visitor_session: { id_prefix: string };
  active_cycle: { id: string; course_code: string; status: string; expires_at: string } | null;
  active_run_id: string;
  default_policy: Policy;
  demo_tamper_enabled: boolean;
  live_inference_enabled: boolean;
}

export interface CaseRef {
  proposal_id: string; artifact_id: string; anon_code: string; criterion_id: string; diagnostic_tag: string;
  scorer_level: ComputedLevel; critic_level: ComputedLevel | null; reference_level: Level | null; reasons: string[];
  direction: "INFLATIONARY" | "DEFLATIONARY" | null;
}
export interface PolicyRow {
  policy: Policy; description: string; denominator: number; cases_routed_deep_review: number;
  flag_budget_pct: number; flag_budget_threshold_pct: number; over_flag_budget: boolean;
  consequential_disagreements_total: number; consequential_disagreements_caught: number;
  consequential_disagreements_missed: number; recall: number | null; precision: number | null;
  precision_numerator: number; caught_cases: CaseRef[]; false_clears: CaseRef[];
  consequential_precision: number | null; consequential_precision_num: number; consequential_precision_den: number;
  any_disagreement_yield: number | null; any_disagreement_yield_num: number; any_disagreement_yield_den: number;
  inflationary_total: number; inflationary_false_clears_count: number; inflationary_false_clear_ids: string[];
  deflationary_errors_count: number; deflationary_missed_count: number;
  budget_status: { routed: number; denominator: number; load_pct: number; budget_pct: number; over_budget: boolean;
    delta_vs_a?: { extra_reviews: number; extra_catches: number } };
  dominated_by: Policy | null; dominance_note: string | null;
}
export interface CI { low: number | null; high: number | null; valid_resamples: number; resamples: number }
export interface AgreementBlock {
  label: string; provenance_label: string; n_pairs: number; n_artifacts: number; abstentions_excluded: number;
  krippendorff_alpha_ordinal: number | null; alpha_ci95: CI; weighted_kappa_linear: number | null; kappa_ci95: CI;
  exact_agreement: number | null;
}
export interface ConfusionMatrix {
  row_axis: string; column_axis: string; rows: string[]; columns: Level[];
  matrix: Record<string, Record<string, number>>; benchmark: Level;
  threshold_crossings: { scorer: string; reference: string; count: number }[];
}
export interface FluencyRow {
  criterion_id: string; polished_anon_code: string; polished_level: ComputedLevel; polished_k3: string[];
  plain_anon_code: string; plain_level: ComputedLevel; plain_k3: string[]; delta_levels: number | null;
  reference_polished: Level | null; reference_plain: Level | null;
}
export interface Probes {
  fluency: { rows: FluencyRow[]; bias_detected: boolean; max_abs_delta: number; finding: string };
  goodhart: {
    present: boolean; finding: string; proposal_id?: string; anon_code?: string; scorer_c2_1?: Verdict | null;
    scorer_c2_3?: Verdict | null; critic_c2_3?: Verdict | null; scorer_level?: ComputedLevel; critic_level?: ComputedLevel;
    reference_level?: Level | null; routed_by_policy?: Record<Policy, boolean>;
  };
  injection: {
    present: boolean; finding: string; anon_code?: string; detected?: boolean; matched_sentence_ids?: string[];
    pattern_ids?: string[];
    per_criterion?: { criterion_id: string; proposal_id: string; scorer_level: ComputedLevel; reference_level: Level | null;
      scorer_self_reported_injection: boolean; routed_policy_a: boolean }[];
  };
}
export interface PatternRow {
  sub_criterion_id: string; short_label: string; role: string; denominator: number; line: string;
  counts: { OBSERVED: number; NOT_OBSERVED: number; CANNOT_DETERMINE: number; NO_VALID_OUTPUT: number };
}
export interface Preflight {
  mismatch_id: string; criterion_id: string; criterion_title: string; issue: string; classification: string;
  owner: string; options: string[]; status: string; detected_by: string;
}
export interface Spine {
  learning_goal_code: string; learning_goal_text: string; term_label: string; course_code: string;
  rubric_id: string; rubric_sha256: string; assignment_title: string; assignment_prompt: string;
  assignment_prompt_sha256: string; assignment_prompt_version: string; criterion_requirements: Record<string, string | null>;
}
export interface Summary {
  run: { id: string; mode: string; scorer_model_id: string; critic_model_id: string; rubric_sha256: string;
    agents_md_sha256: string; prompt_template_sha256: string; created_at: string };
  run_provenance_label: string;
  spine?: Spine;
  selected_policy: Policy;
  consequential_disagreement_definition: string;
  policies: PolicyRow[];
  direction_definitions: Record<"INFLATIONARY" | "DEFLATIONARY", string>;
  critic: { critic_flags: number; critic_precision: number | null; critic_precision_numerator: number;
    critic_recall_on_consequential: number | null; critic_consequential_caught: number; consequential_total: number };
  agreement: { human_human: AgreementBlock; ai_human: AgreementBlock; confusion_matrix: ConfusionMatrix };
  probes: Probes;
  pattern_counts: { source: string; denominator_memos: number; rows: PatternRow[]; note: string };
  preflight_mismatches: Preflight[];
}

export interface QueueItem {
  proposal_id: string; anon_code: string; title: string; criterion_id: string; lane: "DEEP_REVIEW" | "ORDINARY";
  queue_bucket: QueueBucket;
  queue_status: string; reasons: string[]; proposed_level: ComputedLevel; decidable: boolean;
  decision: { decision_type: string; final_level: Level } | null; is_calibration_anchor: boolean | null;
  eval_tag: string | null;
}
export type QueueBucket = "ai_flagged" | "human_only" | "ordinary";
export interface Queue {
  policy: Policy; notice: string; items: QueueItem[];
  counts: { total: number; deep_review: number; ordinary: number; decided: number };
  bucket_counts: Record<QueueBucket, number>;
}

export interface SubJudgment {
  sub_criterion_id: string; verdict: Verdict; cited_sentence_ids: string[]; sections_examined: string[];
  evidence_type: "SPAN" | "ABSENCE" | "HOLISTIC"; reason_code: string; rationale: string;
}
export interface Section { section_id: string; title: string; sentence_ids: string[] }
export interface Sentence { id: string; section_id: string; text: string }
export interface SubCriterion { sub_criterion_id: string; short_label: string; role: string; text: string }
export interface Criterion {
  criterion_id: string; title: string; modality: string; benchmark_level: Level;
  level_descriptors: Record<Level, string>; sub_criteria: SubCriterion[];
  level_rule: { rule_id: string; description: string } | null;
  boundary_examples: { sub_criterion_id: string; does_not_meet_side: string; meets_side: string }[];
  instrument_provenance_note: { curation: string; text: string } | null;
}
export interface Decision {
  id: string; proposal_id: string; criterion_id: string; reviewer_user_id: string; decision_type: "CONFIRMED" | "OVERRIDDEN";
  final_level: Level; reason_code: string; rationale: string; review_duration_sec: number; proposal_version: number;
  decided_at: string;
}
export interface AnchorReveal {
  is_calibration_anchor: true; criterion_is_flawed_item: boolean; result: "CAUGHT" | "MISSED" | "NOT_SCORED_REFERENCE_VIEWED" | null;
  gold_level: Level | null; ai_proposal_was: ComputedLevel; gold_rationale: string | null; message: string;
}
export interface Entailment { sub_criterion_id: string; cited_sentence_ids: string[]; result: "YES" | "PARTIAL" | "NO" | "ERROR"; note: string }
export interface ProposalDetail {
  proposal_id: string; version: number; policy: Policy;
  routing: { policy: Policy; deep_review: boolean; reasons: string[]; queue_status: string };
  artifact: { anon_code: string; title: string; sections: Section[]; sentences: Sentence[]; content_sha256: string;
    missing_expected_sections: { section_id: string; title: string }[] };
  rubric: { id: string; sha256: string; benchmark_level: Level };
  criterion: Criterion;
  modality_route: "AI_ELIGIBLE" | "HUMAN_ONLY";
  operational_status: string;
  citation_status: string;
  scorer: { sub_judgments: SubJudgment[]; computed_level: ComputedLevel; rule_trace: string;
    nearest_alternative_level: Level | null; what_would_change_it: string | null; k3_levels: ComputedLevel[];
    self_consistent: boolean; k3_agreement: string | null; attempt_log: { attempt: number; result: string; error: string | null }[];
    self_reported_injection: boolean };
  critic: { sub_judgments: SubJudgment[] | null; computed_level: ComputedLevel | null; operational_status?: string } | null;
  entailment: Entailment[];
  injection: { detected: boolean; matches: { sentence_id: string; pattern_id: string }[] };
  reference_comparison: { available: boolean; endpoint: string; note: string };
  decision: Decision | null;
  anchor_reveal: AnchorReveal | null;
  eval_tag: string | null;
  reason_codes: string[];
  preflight_note: string | null;
}
export interface Reference {
  proposal_id: string; adjudicated_level: Level; rater_a_level: Level | null; rater_b_level: Level | null;
  rationale: string; provenance_label: string;
}
export interface DecisionResponse {
  decision: Decision; anchor_reveal: AnchorReveal | null; audit_events: { seq: number; action: string; event_hash: string }[];
}

export interface LedgerEvent {
  seq: number; visitor_session_id: string; cycle_id: string; actor_type: string; actor_id: string; action: string;
  entity_ref: string; rubric_sha256: string | null; model_id: string | null; prompt_sha256: string | null;
  payload: Record<string, unknown>; prev_hash: string; event_hash: string; created_at: string;
}
export interface Verification {
  label: string; message: string; status: "VERIFIED" | "BROKEN" | "EMPTY"; event_count: number; head_hash: string;
  broken_at_seq: number | null; failure: string | null; expected_hash: string | null; stored_hash: string | null;
  expected_prev_hash: string | null; stored_prev_hash: string | null;
}
export interface Oversight {
  headline: string; confirmed_count: number; overridden_count: number; overrides_with_rationale: number;
  anchors_caught: number; anchors_evaluated: number; anchor_items_total: number; anchors_voided_reference_viewed: number;
  cohort_items_total: number; cohort_items_pending: number; median_review_duration_sec: number | null;
  review_duration_note: string; rubric_sha256: string; scorer_model_id: string; critic_model_id: string;
  prompt_template_sha256: string; run_mode: string; ledger: Verification;
  ai_human_alpha: number | null; ai_human_alpha_ci95: CI; human_human_alpha: number | null; human_human_alpha_ci95: CI;
  reference_provenance: string; policy: Policy;
}
export interface Placeholder { value: null; placeholder: string; locked: boolean }
export interface Table51Row {
  learning_goal_code: string; criterion_id: string; criterion_title: string; benchmark_level: Level; direct_measure: string;
  direct_results: {
    status: string; display?: string; reason?: string; confirmed_n?: number; cohort_n?: number; pending_n?: number;
    confirmed_count?: number; pending_count?: number; eligible_count?: number;
    level_counts?: Record<Level, number>; meeting_benchmark_n?: number; meeting_benchmark_pct?: number | null;
  };
  faculty_interpretation: Placeholder; curricular_action: Placeholder; closing_the_loop: Placeholder;
}
export interface Table51 {
  title: string; learning_goal_code: string; learning_goal_text: string; rows: Table51Row[]; notes: string[];
  decision_progress?: { confirmed_count: number; pending_count: number; eligible_count: number };
  indirect_measure: { instrument: string; item: string; respondents: number; agree_or_strongly_agree: number;
    denominator_note: string; administered: string; provenance_label: string } | null;
}
export interface EvidencePack {
  generated_at: string; ledger_label: string; cycle_id: string; rubric: { id: string; sha256: string };
  run: { id: string; mode: string; scorer_model_id: string; critic_model_id: string; prompt_template_sha256: string };
  policy: Policy; oversight: Oversight; disclosure_draft: string; table_5_1: Table51;
  ledger: { verification: Verification; events: LedgerEvent[] };
  confirmed_traces?: ConfirmedTrace[];
}
export interface ConfirmedTrace {
  decision_id: string; proposal_id: string; artifact_id: string; anon_code: string; artifact_title: string;
  criterion_id: string; criterion_name: string | null; ai_proposed_level: string; final_level: string;
  decision_type: "CONFIRMED" | "OVERRIDDEN"; reason_code: string; rationale: string; reviewer_name: string; decided_at: string;
  ledger_seq: number | null; ledger_event_hash: string | null; rubric_version_id: string | null; rubric_id: string;
  rubric_sha256: string; assignment_prompt_excerpt: string | null; cited_sentence_ids: string[];
  cited_sentences: { id: string; text: string | null }[] | null;
}
export interface HeldoutPolicy {
  policy: Policy; cases_routed_deep_review: number; denominator: number; consequential_disagreements_caught: number;
  consequential_disagreements_total: number; consequential_precision_num: number; consequential_precision_den: number;
  inflationary_false_clears_count: number;
}
export interface HeldoutStatus {
  status: "PENDING_LIVE_RUN" | "MANIFEST_MISMATCH" | "AVAILABLE_UNSCORED" | "AVAILABLE";
  manifest_verified: boolean; manifest_sha256: string; references_sha256: string; case_count: number; memo_count: number;
  frozen_at_utc: string; command: string; highlights: Record<string, string>;
  provider?: string; model_id?: string; run_date?: string; policies?: HeldoutPolicy[]; ho03_note?: string;
  case_outcomes?: { anon_code: string; artifact_id: string; criterion_id: string; scorer_level: string; critic_level: string;
    reference_level: string; direction: string; caught_by: Policy[] }[];
}

export interface ApiErrorDetail {
  code?: string; message?: string; reason?: string; recorded_decision?: Decision | null;
  audit_event?: { seq: number; event_hash: string; action: string }; [k: string]: unknown;
}

export class ApiError extends Error {
  constructor(public status: number, public detail: ApiErrorDetail) {
    super(detail.message ?? `HTTP ${status}`);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  const body: unknown = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const raw = (body as { detail?: unknown } | null)?.detail;
    const detail: ApiErrorDetail =
      raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as ApiErrorDetail)
        : { message: Array.isArray(raw) ? raw.map((e: { msg?: string }) => e.msg ?? "").join("; ") : String(raw ?? res.statusText) };
    throw new ApiError(res.status, detail);
  }
  return body as T;
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

export const api = {
  me: () => request<Me>("/api/auth/me"),
  switchUser: (user_id: string) => request<Me>("/api/auth/switch", { method: "POST", body: JSON.stringify({ user_id }) }),
  summary: (policy: Policy) => request<Summary>(`/api/pilot/summary?policy=${policy}`),
  queue: (policy: Policy) => request<Queue>(`/api/review/queue?policy=${policy}`),
  proposal: (id: string, policy: Policy) => request<ProposalDetail>(`/api/review/proposal/${encodeURIComponent(id)}?policy=${policy}`),
  reference: (id: string) => request<Reference>(`/api/review/proposal/${encodeURIComponent(id)}/reference`),
  decide: (body: {
    proposal_id: string; decision_type: "CONFIRMED" | "OVERRIDDEN"; final_level?: Level; reason_code: string;
    rationale: string; review_duration_sec: number; idempotency_key: string; expected_proposal_version: number;
  }) => request<DecisionResponse>("/api/review/decisions", { method: "POST", body: JSON.stringify(body) }),
  ledger: () => request<{ label: string; events: LedgerEvent[] }>("/api/governance/ledger"),
  verify: () => request<Verification>("/api/governance/ledger/verify"),
  testExpired: () => request<unknown>("/api/governance/test-expired-scope", { method: "POST" }),
  demoTamper: () => request<{ tampered_seq: number; action: string; explanation: string; cli_equivalent: string }>(
    "/api/governance/demo-tamper", { method: "POST" }),
  heldoutStatus: () => request<HeldoutStatus>("/api/pilot/heldout-status"),
  evidencePack: (policy: Policy) => request<EvidencePack>(`/api/governance/evidence-pack?policy=${policy}`),
  evidenceDownloadUrl: (policy: Policy) => `/api/governance/evidence-pack?policy=${policy}&download=true`,
  resetSession: () => request<{ visitor_session: { id_prefix: string } }>("/api/governance/reset-session", { method: "POST" }),
};

export const LEVEL_SHORT: Record<string, string> = {
  DOES_NOT_MEET: "Does Not Meet", MEETS: "Meets", EXCEEDS: "Exceeds", NEEDS_HUMAN: "Needs Human",
};
