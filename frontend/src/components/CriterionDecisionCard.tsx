"use client";

import { Lock } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  api, ApiError, LEVEL_SHORT, newIdempotencyKey,
  type AnchorReveal, type Decision, type DecisionResponse, type Level, type ProposalDetail, type Reference, type SubJudgment,
} from "@/lib/api";
import AnchorRevealBanner from "./AnchorRevealBanner";
import { LevelDiffPill } from "./DiffPrimitives";
import { Hash, LevelBadge, Pill, StatusChip } from "./ui";

const VERDICT_TONE: Record<string, "moss" | "vermilion" | "ochre"> = { OBSERVED: "moss", NOT_OBSERVED: "vermilion", CANNOT_DETERMINE: "ochre" };
const ENT_CLS: Record<string, string> = {
  YES: "text-moss-700", PARTIAL: "text-ochre-700",
  NO: "border border-vermilion-600/50 bg-vermilion-50 px-1.5 text-vermilion-600", ERROR: "border border-vermilion-600/50 bg-vermilion-50 px-1.5 text-vermilion-600",
};
const LEVELS: Level[] = ["DOES_NOT_MEET", "MEETS", "EXCEEDS"];

interface Props {
  detail: ProposalDetail;
  selectedSub: string | null;
  onSelectSub: (sub: SubJudgment | null) => void;
  revealed: boolean;
  setRevealed: (v: boolean) => void;
  activeSeconds: number;
  reveal: AnchorReveal | null;
  onSubmitted: (r: DecisionResponse) => void;
}

function Card({ eyebrow, children, right }: { eyebrow: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="surface p-5">
      <div className="flex items-center justify-between gap-3"><p className="eyebrow">{eyebrow}</p>{right}</div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export default function CriterionDecisionCard({ detail, selectedSub, onSelectSub, revealed, setRevealed, activeSeconds, reveal, onSubmitted }: Props) {
  const { criterion, scorer, critic } = detail;
  const labels = Object.fromEntries(criterion.sub_criteria.map((s) => [s.sub_criterion_id, s.short_label]));
  const entail = Object.fromEntries(detail.entailment.map((e) => [e.sub_criterion_id, e]));
  const [reference, setReference] = useState<Reference | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const canConfirm = scorer.computed_level !== "NEEDS_HUMAN";
  const [mode, setMode] = useState<"CONFIRMED" | "OVERRIDDEN">(canConfirm ? "CONFIRMED" : "OVERRIDDEN");
  const [level, setLevel] = useState<Level | "">("");
  const [reason, setReason] = useState("");
  const [rationale, setRationale] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Decision | null>(null);
  const [eventRef, setEventRef] = useState<{ seq: number; hash: string } | null>(null);
  const [idemKey] = useState(newIdempotencyKey);

  async function loadReference() {
    if (reference) return;
    try { setReference(await api.reference(detail.proposal_id)); } catch (e) { setRefError(e instanceof ApiError ? e.message : String(e)); }
  }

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
      const ev = r.audit_events.find((e) => e.action.startsWith("FACULTY_")) ?? r.audit_events[0];
      if (ev) setEventRef({ seq: ev.seq, hash: ev.event_hash });
      onSubmitted(r);
    } catch (e) {
      if (e instanceof ApiError) {
        setFormError(`${e.status} ${e.detail.code ?? ""}: ${e.message}`);
        if (e.status === 409 && e.detail.recorded_decision) setConflict(e.detail.recorded_decision);
      } else setFormError(String(e));
    } finally { setSubmitting(false); }
  }

  const recorded = detail.decision ?? conflict;
  const humanOnly = detail.modality_route === "HUMAN_ONLY";

  const blindToggle = humanOnly ? null : (
    <button type="button" role="switch" aria-checked={!revealed} onClick={() => setRevealed(!revealed)}
      className="flex items-center gap-2 text-[12px] text-ink-600">
      Blind-first
      <span className={`relative h-4 w-7 rounded-full transition-colors ${!revealed ? "bg-indigo-600" : "bg-ink-300"}`}>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-paper-50 transition-all ${!revealed ? "left-[14px]" : "left-0.5"}`} />
      </span>
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Card 1 — evidence & code-computed level */}
      <Card eyebrow={`${criterion.criterion_id} · Evidence & code-computed level`} right={blindToggle}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-lg font-medium">{criterion.title}</h2>
          <StatusChip status={detail.routing.deep_review ? detail.routing.queue_status : "ORDINARY"} />
        </div>
        {humanOnly ? (
          <div className="mt-3 text-[13px] text-ink-600"><Pill>HUMAN_ONLY · no model call made</Pill><p className="mt-2">{detail.preflight_note}</p></div>
        ) : !revealed ? (
          <div className="mt-3">
            <p className="text-[13px] text-ink-600">Blind-first: read the memo against these sub-criteria before seeing the AI’s evidence.</p>
            <ul className="mt-3 divide-y divide-ink-200 border-y border-ink-200 text-[13px]">
              {criterion.sub_criteria.map((s) => (
                <li key={s.sub_criterion_id} className="py-2">
                  <span className="font-mono text-[12px] text-ink-950">{s.sub_criterion_id}</span>
                  <span className="ml-2 font-mono text-[10px] uppercase text-ink-400">{s.role === "REQUIRED" ? "required" : "exceeds"}</span>
                  <p className="mt-0.5 text-ink-600">{s.text}</p>
                </li>
              ))}
            </ul>
            <button type="button" className="btn-quiet mt-4" onClick={() => setRevealed(true)}>Reveal AI evidence</button>
          </div>
        ) : (
          <>
            <dl className="mt-4 grid grid-cols-3 gap-4 border-y border-ink-200 py-3">
              <div><dt className="eyebrow">Proposed</dt><dd className="mt-1"><LevelBadge level={scorer.computed_level} /></dd>
                <dd className="mt-1 font-mono text-[10px] text-ink-400">{criterion.level_rule?.rule_id} · <Hash value={detail.rubric.sha256} n={6} /></dd></div>
              <div><dt className="eyebrow">Blind Critic</dt><dd className="mt-1"><LevelBadge level={critic?.computed_level} /></dd>
                {critic?.computed_level && critic.computed_level !== scorer.computed_level ? <dd className="mt-1 text-[11px] text-indigo-600">Disagrees</dd> : null}</div>
              <div><dt className="eyebrow">k = 3</dt>
                <dd className={`mt-1 font-mono text-[12px] ${scorer.self_consistent ? "text-moss-700" : "text-ochre-700"}`}>{scorer.k3_agreement} {scorer.self_consistent ? "consistent" : "split"}</dd></div>
            </dl>
            <details className="mt-2 text-[12px]">
              <summary className="cursor-pointer text-ink-400 hover:text-ink-800">Rule trace (computed in Python)</summary>
              <p className="mt-1 font-mono text-[11px] leading-relaxed text-ink-600">{scorer.rule_trace}</p>
            </details>
            <ul className="mt-3 border-t border-ink-200">
              {scorer.sub_judgments.map((sj) => {
                const active = selectedSub === sj.sub_criterion_id;
                const e = entail[sj.sub_criterion_id];
                const explain = e?.note || sj.rationale;
                return (
                  <li key={sj.sub_criterion_id} className="border-b border-ink-200">
                    <button type="button" onClick={() => onSelectSub(active ? null : sj)} aria-pressed={active}
                      className={`grid w-full grid-cols-1 gap-1.5 px-2 py-2.5 text-left transition-colors sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] ${active ? "bg-indigo-50" : "hover:bg-paper-200"}`}>
                      <span className="text-[13px]">
                        <span className="font-mono text-[12px] text-ink-950">{sj.sub_criterion_id}</span>
                        <span className="text-ink-600"> · {labels[sj.sub_criterion_id]}</span>
                      </span>
                      <span className="space-y-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Pill tone={VERDICT_TONE[sj.verdict] ?? "ink"}>{sj.verdict}</Pill>
                          {sj.cited_sentence_ids.map((sid) => <span key={sid} className="chip border-indigo-600/40 bg-indigo-50 text-indigo-700">[{sid}]</span>)}
                          {sj.verdict === "NOT_OBSERVED" ? <span className="font-mono text-[11px] text-ink-400">examined {sj.sections_examined.join(", ")}</span> : null}
                          {sj.evidence_type === "HOLISTIC" ? <Pill tone="ochre">HOLISTIC → faculty</Pill> : null}
                          {e ? <span className={`rounded-[2px] font-mono text-[11px] ${ENT_CLS[e.result] ?? ""}`}>Entailment: {e.result}</span> : null}
                        </span>
                        {explain ? <span className="block truncate text-[12px] text-ink-600" title={explain}>{explain}</span> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      {/* Card 2 — boundary question & optional logged reference */}
      {!humanOnly && revealed ? (
        <Card eyebrow="Boundary question">
          {scorer.nearest_alternative_level ? (
            <>
              <p className="font-serif text-[15px] text-ink-950">Why not {LEVEL_SHORT[scorer.nearest_alternative_level]}?</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-600">{scorer.what_would_change_it}</p>
            </>
          ) : <p className="text-[13px] text-ink-400">No boundary note for this proposal.</p>}
          <details className="mt-4 border-t border-ink-200 pt-3 text-[13px]" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) void loadReference(); }}>
            <summary className="cursor-pointer text-indigo-600 hover:text-indigo-700">Compare against frozen reference (logs disclosure)</summary>
            <div className="mt-3">
              {refError ? <p className="text-vermilion-600">{refError}</p> : !reference ? <p className="font-mono text-[12px] text-ink-400">Loading…</p> : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <LevelDiffPill from={scorer.computed_level} to={reference.adjudicated_level} outcome="reference" />
                    {reference.rater_a_level ? <span className="font-mono text-[11px] text-ink-400">A {LEVEL_SHORT[reference.rater_a_level]} · B {LEVEL_SHORT[reference.rater_b_level ?? ""]}</span> : null}
                    <Pill tone="ochre">{reference.provenance_label}</Pill>
                  </div>
                  <p className="mt-2 leading-relaxed text-ink-800">{reference.rationale}</p>
                </>
              )}
              <p className="mt-2 text-[11px] text-ink-400">{detail.reference_comparison.note}</p>
            </div>
          </details>
        </Card>
      ) : null}

      {reveal ? <AnchorRevealBanner reveal={reveal} /> : null}

      {/* Card 3 — faculty decision (one item at a time; no bulk approval exists) */}
      {humanOnly ? null : recorded ? (
        <Card eyebrow="Recorded decision · immutable" right={<Lock className="h-3.5 w-3.5 text-ink-400" aria-hidden />}>
          <LevelDiffPill from={scorer.computed_level} to={recorded.final_level} outcome={recorded.decision_type === "OVERRIDDEN" ? "override" : "confirm"} />
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-mono text-[12px] text-ink-950">{recorded.decision_type}</span>
            <span className="chip border-ink-300 text-ink-600">{recorded.reason_code}</span>
          </div>
          {recorded.rationale ? <p className="mt-2 text-[13px] leading-relaxed text-ink-800">{recorded.rationale}</p> : null}
          <p className="mt-2 font-mono text-[11px] text-ink-400">
            {recorded.reviewer_user_id} · {recorded.decided_at} · {recorded.review_duration_sec}s active
            {eventRef ? ` · ledger seq ${eventRef.seq} · ${eventRef.hash.slice(0, 8)}` : ""}
          </p>
          {formError ? <p className="mt-2 text-[12px] text-vermilion-600">{formError}</p> : null}
        </Card>
      ) : (
        <Card eyebrow="Faculty decision" right={<span className="font-mono text-[11px] text-ink-400" title="Transparency metadata only; never used to evaluate reviewers">{activeSeconds}s active</span>}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (valid) void submit(); }}>
            <div role="radiogroup" aria-label="Action" className="inline-flex border border-ink-300">
              {([["CONFIRMED", "Confirm proposal"], ["OVERRIDDEN", "Override level"]] as const).map(([v, l], i) => (
                <button key={v} type="button" role="radio" aria-checked={mode === v} disabled={v === "CONFIRMED" && !canConfirm} onClick={() => setMode(v)}
                  className={`px-3.5 py-1.5 text-[13px] transition-colors disabled:opacity-40 ${i ? "border-l border-ink-300" : ""} ${mode === v ? "bg-ink-950 text-paper-50" : "bg-paper-50 text-ink-800 hover:bg-paper-200"}`}>{l}</button>
              ))}
            </div>
            {mode === "OVERRIDDEN" ? (
              <select aria-label="Override level" className="block w-full border border-ink-300 bg-paper-50 px-2 py-1.5 text-[13px]" value={level} onChange={(e) => setLevel(e.target.value as Level)}>
                <option value="">Select level…</option>
                {LEVELS.filter((l) => l !== scorer.computed_level).map((l) => <option key={l} value={l}>{LEVEL_SHORT[l]}</option>)}
              </select>
            ) : null}
            <select aria-label="Reason code" className="block w-full border border-ink-300 bg-paper-50 px-2 py-1.5 font-mono text-[12px]" value={reason} onChange={(e) => setReason(e.target.value)} required>
              <option value="">Reason code…</option>
              {detail.reason_codes.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <textarea aria-label="Rationale" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} maxLength={2000}
              placeholder={mode === "OVERRIDDEN" ? "Rationale (required, ≥ 10 characters). Cite sentence IDs, e.g. [S12]…" : "Rationale (optional)"}
              className="block w-full border border-ink-300 bg-paper-50 px-2 py-1.5 text-[13px]" />
            {mode === "CONFIRMED" ? <LevelDiffPill from={scorer.computed_level} to={scorer.computed_level} outcome="confirm" />
              : level ? <LevelDiffPill from={scorer.computed_level} to={level} outcome="override" /> : null}
            {formError ? <p className="text-[12px] text-vermilion-600">{formError}</p> : null}
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-ink-400">One item at a time.</p>
              <button type="submit" className="btn-primary" disabled={!valid || submitting}>{submitting ? "Recording…" : "Record Decision"}</button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
