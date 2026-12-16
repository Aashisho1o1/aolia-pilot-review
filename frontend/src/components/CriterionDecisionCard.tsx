"use client";

import { ChevronDown, ChevronRight, Eye, Lock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import {
  api, ApiError, LEVEL_SHORT, newIdempotencyKey,
  type Decision, type DecisionResponse, type Level, type ProposalDetail, type Reference, type SubJudgment,
} from "@/lib/api";
import { Hash, LevelBadge, Pill, StatusChip } from "./ui";

const VERDICT_TONE: Record<string, string> = {
  OBSERVED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  NOT_OBSERVED: "bg-slate-100 text-slate-700 ring-slate-300",
  CANNOT_DETERMINE: "bg-amber-50 text-amber-800 ring-amber-200",
};
const ENT_TONE: Record<string, string> = { YES: "text-emerald-700", PARTIAL: "text-amber-700", NO: "text-rose-700", ERROR: "text-rose-700" };
const LEVELS: Level[] = ["DOES_NOT_MEET", "MEETS", "EXCEEDS"];

interface Props {
  detail: ProposalDetail;
  selectedSub: string | null;
  onSelectSub: (sub: SubJudgment | null) => void;
  revealed: boolean;
  onReveal: () => void;
  activeSeconds: number;
  onSubmitted: (r: DecisionResponse) => void;
}

function SubRow({ sj, label, entail, active, onClick }: {
  sj: SubJudgment; label: string; entail?: { result: string; note: string }; active: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className={`w-full rounded-md border p-2.5 text-left transition ${active ? "border-indigo-400 bg-indigo-50/60" : "border-slate-200 hover:border-slate-300"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <code className="font-mono text-xs font-semibold">{sj.sub_criterion_id}</code>
        <span className="text-xs text-slate-600">{label}</span>
        <span className={`ml-auto rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${VERDICT_TONE[sj.verdict]}`}>{sj.verdict}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        {sj.cited_sentence_ids.map((s) => <code key={s} className="rounded bg-indigo-50 px-1 font-mono text-indigo-800 ring-1 ring-indigo-200">[{s}]</code>)}
        {sj.verdict === "NOT_OBSERVED" ? <span className="text-slate-500">examined {sj.sections_examined.join(", ")}</span> : null}
        {sj.evidence_type === "HOLISTIC" ? <Pill tone="amber">HOLISTIC → faculty</Pill> : null}
        {entail ? <span className={`font-medium ${ENT_TONE[entail.result]}`} title={entail.note}>Entailment: {entail.result}</span> : null}
      </div>
      <p className="mt-1 text-xs text-slate-600">{sj.rationale}</p>
    </button>
  );
}

export default function CriterionDecisionCard({ detail, selectedSub, onSelectSub, revealed, onReveal, activeSeconds, onSubmitted }: Props) {
  const { criterion, scorer, critic } = detail;
  const labels = Object.fromEntries(criterion.sub_criteria.map((s) => [s.sub_criterion_id, s.short_label]));
  const entail = Object.fromEntries(detail.entailment.map((e) => [e.sub_criterion_id, e]));
  const [showCritic, setShowCritic] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [reference, setReference] = useState<Reference | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const [mode, setMode] = useState<"CONFIRMED" | "OVERRIDDEN">(scorer.computed_level === "NEEDS_HUMAN" ? "OVERRIDDEN" : "CONFIRMED");
  const [level, setLevel] = useState<Level | "">("");
  const [reason, setReason] = useState<string>("");
  const [rationale, setRationale] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflictDecision, setConflictDecision] = useState<Decision | null>(null);
  const [idemKey] = useState(newIdempotencyKey);

  async function openReference() {
    setRefOpen((o) => !o);
    if (!reference && !refOpen) {
      try { setReference(await api.reference(detail.proposal_id)); } catch (e) { setRefError(e instanceof ApiError ? e.message : String(e)); }
    }
  }

  const canConfirm = scorer.computed_level !== "NEEDS_HUMAN";
  const overrideValid = level !== "" && level !== scorer.computed_level && rationale.trim().length >= 10;
  const valid = reason !== "" && (mode === "CONFIRMED" ? canConfirm : overrideValid);

  async function submit() {
    setSubmitting(true); setFormError(null);
    try {
      const r = await api.decide({
        proposal_id: detail.proposal_id, decision_type: mode, final_level: mode === "OVERRIDDEN" ? (level as Level) : undefined,
        reason_code: reason, rationale, review_duration_sec: activeSeconds, idempotency_key: idemKey,
        expected_proposal_version: detail.version,
      });
      onSubmitted(r);
    } catch (e) {
      if (e instanceof ApiError) {
        setFormError(`${e.status} ${e.detail.code ?? ""}: ${e.message}`);
        if (e.status === 409 && e.detail.recorded_decision) setConflictDecision(e.detail.recorded_decision);
      } else setFormError(String(e));
    } finally { setSubmitting(false); }
  }

  const recorded = detail.decision ?? conflictDecision;

  return (
    <div className="space-y-3">
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg">{criterion.criterion_id} · {criterion.title}</h2>
          <StatusChip status={detail.routing.deep_review ? detail.routing.queue_status : "ORDINARY"} />
          {detail.routing.reasons.map((r) => <code key={r} className="font-mono text-[10px] text-slate-500">{r}</code>)}
        </div>
        <dl className="mt-2 grid gap-1 text-xs text-slate-600 sm:grid-cols-3">
          {LEVELS.map((l) => (
            <div key={l} className="rounded border border-slate-100 bg-slate-50 p-2"><dt className="font-semibold text-slate-700">{LEVEL_SHORT[l]}</dt><dd>{criterion.level_descriptors[l]}</dd></div>
          ))}
        </dl>
        {criterion.instrument_provenance_note ? (
          <p className="mt-2 text-[11px] text-slate-500"><span className="font-medium">Provenance:</span> {criterion.instrument_provenance_note.text}</p>
        ) : null}
      </div>

      {detail.modality_route === "HUMAN_ONLY" ? (
        <div className="card p-4 text-sm">
          <Pill tone="slate">HUMAN_ONLY · no model call made</Pill>
          <p className="mt-2">{detail.preflight_note}</p>
        </div>
      ) : !revealed ? (
        <div className="card p-4">
          <p className="text-sm text-slate-700">Read the memo first. AI evidence stays hidden.</p>
          <ul className="mt-2 space-y-1 text-xs text-slate-600">
            {criterion.sub_criteria.map((s) => <li key={s.sub_criterion_id}><code className="font-mono font-semibold">{s.sub_criterion_id}</code> [{s.role === "REQUIRED" ? "required" : "exceeds"}] {s.text}</li>)}
          </ul>
          <button type="button" className="btn-primary mt-3" onClick={onReveal}><Eye className="h-4 w-4" aria-hidden /> Reveal AI Evidence Proposal</button>
        </div>
      ) : (
        <>
          <div className="card p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{showCritic ? "Blind Critic observations" : "Scorer observations"} <span className="font-normal text-slate-500">(click to locate evidence)</span></h3>
              <button type="button" className="text-xs text-indigo-700 hover:underline" onClick={() => setShowCritic((v) => !v)}>
                {showCritic ? "Show Scorer" : "Compare Blind Critic"}
              </button>
            </div>
            <div className="space-y-2">
              {(showCritic ? critic?.sub_judgments ?? [] : scorer.sub_judgments).map((sj) => (
                <SubRow key={sj.sub_criterion_id} sj={sj} label={labels[sj.sub_criterion_id] ?? ""} entail={showCritic ? undefined : entail[sj.sub_criterion_id]}
                  active={selectedSub === sj.sub_criterion_id} onClick={() => onSelectSub(selectedSub === sj.sub_criterion_id ? null : sj)} />
              ))}
            </div>
            {scorer.attempt_log.length > 1 ? (
              <p className="mt-2 text-[11px] text-slate-500">Output validation: {scorer.attempt_log.map((a) => `attempt ${a.attempt} ${a.result}${a.error ? ` (${a.error})` : ""}`).join(" → ")}</p>
            ) : null}
          </div>

          <div className="card grid gap-3 p-4 sm:grid-cols-3">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Proposed level</p>
              <LevelBadge level={scorer.computed_level} />
              <p className="mt-1 text-[11px] text-slate-500">Computed by {criterion.level_rule?.rule_id} · rubric <Hash value={detail.rubric.sha256} n={6} /></p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Blind Critic level</p>
              <LevelBadge level={critic?.computed_level} />
              {critic?.computed_level && critic.computed_level !== scorer.computed_level ? <p className="mt-1 text-[11px] font-medium text-indigo-700">Disagrees with Scorer</p> : null}
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">k=3 self-consistency</p>
              <p className={`font-mono text-sm ${scorer.self_consistent ? "" : "font-semibold text-amber-700"}`}>
                {scorer.k3_agreement} {scorer.self_consistent ? "agree" : "split"}
              </p>
              <p className="text-[11px] text-slate-500">{scorer.k3_levels.map((l) => LEVEL_SHORT[l]).join(" / ")}</p>
            </div>
            <p className="col-span-full font-mono text-[11px] text-slate-500">{scorer.rule_trace}</p>
          </div>

          {scorer.nearest_alternative_level ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-semibold">Why not {LEVEL_SHORT[scorer.nearest_alternative_level]}?</p>
              <p className="text-slate-700">{scorer.what_would_change_it}</p>
              {criterion.boundary_examples.map((b) => (
                <div key={b.sub_criterion_id} className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                  <p className="rounded border border-rose-100 bg-white p-2"><span className="font-semibold text-rose-700">{b.sub_criterion_id} not met:</span> {b.does_not_meet_side}</p>
                  <p className="rounded border border-emerald-100 bg-white p-2"><span className="font-semibold text-emerald-700">{b.sub_criterion_id} met:</span> {b.meets_side}</p>
                </div>
              ))}
            </div>
          ) : null}

          <div className="card">
            <button type="button" className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-sm font-semibold" onClick={openReference} aria-expanded={refOpen}>
              {refOpen ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
              Reference comparison (eval mode)
              <span className="ml-auto text-[11px] font-normal text-slate-500">Opening is logged to the ledger</span>
            </button>
            {refOpen ? (
              <div className="border-t border-slate-100 px-4 py-3 text-sm">
                {refError ? <p className="text-rose-700">{refError}</p> : !reference ? <p className="text-slate-500">Loading…</p> : (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <span>Blind human reference <LevelBadge level={reference.adjudicated_level} /></span>
                      {reference.rater_a_level ? <span className="text-xs text-slate-500">Rater A {LEVEL_SHORT[reference.rater_a_level]} · Rater B {LEVEL_SHORT[reference.rater_b_level ?? ""]}</span> : null}
                      <Pill tone="amber">{reference.provenance_label}</Pill>
                    </div>
                    <p className="mt-2 text-slate-700">{reference.rationale}</p>
                  </>
                )}
                <p className="mt-2 text-[11px] text-slate-500">{detail.reference_comparison.note}</p>
              </div>
            ) : null}
          </div>

          {recorded ? (
            <div className="rounded-lg border border-slate-300 bg-white p-4">
              <p className="flex items-center gap-1.5 text-sm font-semibold"><Lock className="h-4 w-4" aria-hidden /> Recorded</p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                <span>{recorded.decision_type}</span><LevelBadge level={recorded.final_level} />
                <code className="font-mono text-xs">{recorded.reason_code}</code>
                <span className="text-xs text-slate-500">by {recorded.reviewer_user_id} · {recorded.decided_at} · {recorded.review_duration_sec}s active</span>
              </div>
              {recorded.rationale ? <p className="mt-1 text-sm text-slate-700">{recorded.rationale}</p> : null}
              {formError ? <p className="mt-2 text-xs text-rose-700">{formError}</p> : null}
            </div>
          ) : (
            <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); if (valid) void submit(); }}>
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-indigo-700" aria-hidden /> Faculty decision</h3>
                <span className="font-mono text-[11px] text-slate-500" title="Transparency metadata only; never used to evaluate reviewers">active review {activeSeconds}s</span>
              </div>
              <fieldset className="flex flex-wrap gap-4 text-sm">
                <legend className="sr-only">Action</legend>
                <label className={`flex items-center gap-1.5 ${canConfirm ? "" : "opacity-50"}`}>
                  <input type="radio" name="mode" className="accent-indigo-700" disabled={!canConfirm} checked={mode === "CONFIRMED"} onChange={() => setMode("CONFIRMED")} />
                  Confirm proposal ({LEVEL_SHORT[scorer.computed_level]})
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" name="mode" className="accent-indigo-700" checked={mode === "OVERRIDDEN"} onChange={() => setMode("OVERRIDDEN")} />
                  Override level
                </label>
                {mode === "OVERRIDDEN" ? (
                  <select aria-label="Override level" className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={level} onChange={(e) => setLevel(e.target.value as Level)}>
                    <option value="">Select level…</option>
                    {LEVELS.filter((l) => l !== scorer.computed_level).map((l) => <option key={l} value={l}>{LEVEL_SHORT[l]}</option>)}
                  </select>
                ) : null}
              </fieldset>
              <label className="block text-sm">
                <span className="text-xs font-medium text-slate-700">Reason code (required)</span>
                <select className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} required>
                  <option value="">Select…</option>
                  {detail.reason_codes.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-xs font-medium text-slate-700">Written rationale {mode === "OVERRIDDEN" ? "(required, ≥ 10 characters)" : "(optional, encouraged)"}</span>
                <textarea className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" rows={3} value={rationale}
                  onChange={(e) => setRationale(e.target.value)} placeholder="Cite sentence IDs, e.g. [S12] gives no source basis…" maxLength={2000} />
              </label>
              {formError ? <p className="text-xs text-rose-700">{formError}</p> : null}
              <div className="flex items-center justify-between">
                <p className="text-[11px] text-slate-500">One item at a time.</p>
                <button type="submit" className="btn-primary" disabled={!valid || submitting}>{submitting ? "Recording…" : "Record decision"}</button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
