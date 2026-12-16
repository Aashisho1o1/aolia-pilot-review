"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import AnchorRevealBanner from "@/components/AnchorRevealBanner";
import { HashDiffBox, LevelDiffPill, PolicyDiffStrip } from "@/components/DiffPrimitives";
import {
  api, ApiError, LEVEL_SHORT, newIdempotencyKey,
  type AnchorReveal, type LedgerEvent, type PolicyRow, type ProposalDetail, type Reference, type Verification,
} from "@/lib/api";

/* A 90-second guided story over the real API: choose a policy, correct a missed error,
   pass a calibration check, and prove the record. Every run starts on a fresh visitor session. */

type Choice = "A" | "B";
type DecisionType = "CONFIRMED" | "OVERRIDDEN";
const STEPS = ["Start", "Choose policy", "Inspect & correct", "Calibrate", "Prove", "Done"];

interface Story { a: PolicyRow; b: PolicyRow; miss: ProposalDetail; anchor: ProposalDetail; requirement: string | null; promptSha: string | null }
interface Recorded { type: DecisionType; level: string; position: number | null }

const sentence = (d: ProposalDetail, id: string) => d.artifact.sentences.find((s) => s.id === id)?.text ?? "";
const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e));

export default function Walkthrough() {
  const [step, setStep] = useState(0);
  const [story, setStory] = useState<Story | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [policy, setPolicy] = useState<Choice | null>("B");
  const [missDone, setMissDone] = useState<Recorded | null>(null);
  const [missRef, setMissRef] = useState<Reference | null>(null);
  const [anchorDone, setAnchorDone] = useState<Recorded | null>(null);
  const [reveal, setReveal] = useState<AnchorReveal | null>(null);
  const [events, setEvents] = useState<LedgerEvent[]>([]);
  const [check, setCheck] = useState<Verification | null>(null);
  const [tampered, setTampered] = useState(false);

  const load = useCallback(async () => {
    const s = await api.summary("B");
    const a = s.policies.find((p) => p.policy === "A");
    const b = s.policies.find((p) => p.policy === "B");
    const missCase = b?.false_clears[0];
    if (!a || !b || !missCase) throw new Error("Fixture data missing.");
    const q = await api.queue("B");
    // Located by anonymous code only; nothing in the queue marks this item as a calibration check.
    const anchorItem = q.items.find((i) => i.anon_code === "ART-11" && i.criterion_id === "C2");
    if (!anchorItem) throw new Error("Calibration item missing.");
    const [miss, anchor] = await Promise.all([api.proposal(missCase.proposal_id, "B"), api.proposal(anchorItem.proposal_id, "B")]);
    setStory({ a, b, miss, anchor, requirement: s.spine?.criterion_requirements[miss.criterion.criterion_id] ?? null,
      promptSha: s.spine?.assignment_prompt_sha256 ?? null });
  }, []);

  useEffect(() => { load().catch((e: unknown) => setError(errMsg(e))); }, [load]);

  async function begin() {
    setBusy(true); setError(null);
    try {
      await api.resetSession(); // fresh visitor ledger; nothing is deleted
      await load();
      setPolicy("B"); setMissDone(null); setMissRef(null); setAnchorDone(null); setReveal(null);
      setEvents([]); setCheck(null); setTampered(false);
      setStep(1);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  async function ledgerPosition(seq: number | undefined): Promise<number | null> {
    const l = await api.ledger();
    setEvents(l.events);
    const i = l.events.findIndex((e) => e.seq === seq);
    return i >= 0 ? i + 1 : null;
  }

  async function decide(d: ProposalDetail, type: DecisionType, reason: string, rationale: string) {
    const r = await api.decide({
      proposal_id: d.proposal_id, decision_type: type, final_level: type === "OVERRIDDEN" ? "DOES_NOT_MEET" : undefined,
      reason_code: reason, rationale, review_duration_sec: 30, idempotency_key: newIdempotencyKey(),
      expected_proposal_version: d.version,
    });
    const ev = r.audit_events.find((e) => e.action.startsWith("FACULTY_")) ?? r.audit_events[0];
    return { r, position: await ledgerPosition(ev?.seq) };
  }

  async function onMiss(type: DecisionType, reason: string, rationale: string) {
    if (!story) return;
    setBusy(true); setError(null);
    try {
      const { r, position } = await decide(story.miss, type, reason, rationale);
      setMissDone({ type, level: r.decision.final_level, position });
      setMissRef(await api.reference(story.miss.proposal_id)); // opened after deciding; logged; not an anchor
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  async function onAnchor(type: DecisionType, reason: string, rationale: string) {
    if (!story) return;
    setBusy(true); setError(null);
    try {
      const { r, position } = await decide(story.anchor, type, reason, rationale);
      setAnchorDone({ type, level: r.decision.final_level, position });
      setReveal(r.anchor_reveal);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  async function verify() {
    setBusy(true);
    try { setEvents((await api.ledger()).events); setCheck(await api.verify()); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  async function tamper() {
    setBusy(true);
    try { await api.demoTamper(); setTampered(true); setEvents((await api.ledger()).events); setCheck(await api.verify()); }
    catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  const last = STEPS.length - 1;
  const go = useCallback((dir: 1 | -1) => {
    if (busy) return;
    if (dir === 1 && step === 0) { void begin(); return; }
    setStep((s) => Math.min(last, Math.max(0, s + dir)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, step, last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);
  const progress = (step / (STEPS.length - 1)) * 100;

  return (
    <>
      <div className="sticky top-14 z-10 h-[2px] bg-ink-200" role="progressbar" aria-label="Walkthrough progress"
        aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
        <div className="h-full bg-indigo-600 transition-[width] duration-500" style={{ width: `${progress}%` }} />
      </div>
      <div className="mx-auto max-w-2xl px-6 py-14">
        <p className="eyebrow">{String(step + 1).padStart(2, "0")} / {String(STEPS.length).padStart(2, "0")} · {STEPS[step]}</p>
        {error ? <p role="alert" className="mt-4 border border-vermilion-600/40 bg-vermilion-50 p-3 text-sm text-vermilion-600">{error}</p> : null}
        {!story ? <p className="mt-10 font-mono text-[12px] text-ink-400">Loading the synthetic cycle…</p> : (
          <div key={step} className="rise mt-6">
            {step === 0 && <StepStart busy={busy} onBegin={begin} />}
            {step === 1 && <StepChoose a={story.a} b={story.b} policy={policy} onPick={setPolicy} />}
            {step === 2 && <StepCorrect story={story} policy={policy ?? "B"} busy={busy} done={missDone} reference={missRef} onDecide={onMiss} />}
            {step === 3 && <StepCalibrate anchor={story.anchor} busy={busy} done={anchorDone} reveal={reveal} onDecide={onAnchor} />}
            {step === 4 && <StepProve events={events} check={check} tampered={tampered} busy={busy} onVerify={verify} onTamper={tamper} />}
            {step === 5 && <StepDone policy={policy ?? "B"} miss={missDone} anchor={anchorDone} reveal={reveal} check={check}
              tampered={tampered} busy={busy} onRestart={begin} />}
          </div>
        )}
        <nav aria-label="Walkthrough steps" className="sticky bottom-0 z-10 mt-14 flex items-center justify-between border-t border-ink-200 bg-paper-100/95 py-4 backdrop-blur-sm">
          <button type="button" aria-label="Previous step" disabled={step === 0 || busy} onClick={() => go(-1)}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-ink-300 text-ink-800 hover:border-ink-950 disabled:opacity-30">
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </button>
          <div className="flex items-center gap-1.5" aria-hidden>
            {STEPS.map((_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === step ? "bg-indigo-600" : "bg-ink-200"}`} />)}
          </div>
          <button type="button" aria-label="Next step" disabled={step === last || busy} onClick={() => go(1)}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-950 text-paper-50 hover:bg-indigo-600 disabled:opacity-30">
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </nav>
        <p className="mt-3 text-center font-mono text-[11px] text-ink-400">Use the arrows (or ← → keys). Answering is optional.</p>
      </div>
    </>
  );
}

/* ── Steps ─────────────────────────────────────────────────────────────── */

function Title({ children }: { children: ReactNode }) {
  return <h1 className="font-serif text-[30px] font-medium leading-tight tracking-tight text-ink-950 sm:text-[34px]">{children}</h1>;
}
function Lead({ children }: { children: ReactNode }) {
  return <p className="mt-4 max-w-reading text-[15px] leading-relaxed text-ink-600">{children}</p>;
}

function StepStart({ busy, onBegin }: { busy: boolean; onBegin: () => void }) {
  return (
    <section>
      <Title>Ten memos. Twenty scoring decisions. One AI. One professor.</Title>
      <Lead>
        Six short screens on one synthetic MBA assessment cycle: which AI grades a professor should re-check, and how the
        record proves they did. Click the arrows to move; nothing needs answering.
      </Lead>
      <div className="mt-10 grid grid-cols-10 gap-1.5" aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <span className="block h-6 border border-ink-200 bg-paper-50" />
            <span className="block h-6 border border-ink-200 bg-paper-50" />
          </div>
        ))}
      </div>
      <p className="mt-2 font-mono text-[11px] text-ink-400">10 memos × 2 AI-scored criteria (C1, C2) = 20 decisions</p>
      <button type="button" className="btn-primary mt-10" onClick={onBegin} disabled={busy}>
        Begin Walkthrough <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </button>
    </section>
  );
}

function PolicyCard({ p, title, chips, selected, onPick }: { p: PolicyRow; title: string; chips?: string[]; selected: boolean; onPick: () => void }) {
  const bs = p.budget_status;
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onPick}
      className={`w-full border bg-paper-50 p-5 text-left transition-colors ${selected ? "border-indigo-600 ring-1 ring-indigo-600" : "border-ink-200 hover:border-ink-300"}`}>
      <p className="eyebrow">Policy {p.policy}</p>
      <p className="mt-1 font-serif text-lg font-medium text-ink-950">{title}</p>
      {chips ? <p className="mt-2 flex flex-wrap gap-1.5">{chips.map((c) => (
        <span key={c} className="border border-indigo-600/40 bg-indigo-50 px-1.5 py-px font-mono text-[11px] text-indigo-600">{c}</span>
      ))}</p> : null}
      <dl className="mt-5 space-y-3 text-[13px]">
        <div>
          <dt className="text-ink-400">Deep review</dt>
          <dd className="tabular text-ink-800">
            <span className="font-serif text-xl text-ink-950">{p.cases_routed_deep_review}</span> of {p.denominator} decisions{" "}
            <span className={bs.over_budget ? "text-ochre-700" : "text-ink-400"}>
              ({bs.load_pct.toFixed(0)}% — {bs.over_budget ? "above" : "within"} {bs.budget_pct.toFixed(0)}% budget)
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-ink-400">Consequential errors caught</dt>
          <dd className="tabular"><span className="font-serif text-xl text-ink-950">{p.consequential_disagreements_caught}</span> of {p.consequential_disagreements_total}</dd>
        </div>
        <div>
          <dt className="text-ink-400">False clears missed</dt>
          <dd className="tabular"><span className="font-serif text-xl text-vermilion-600">{p.false_clears.length}</span></dd>
        </div>
      </dl>
    </button>
  );
}

function StepChoose({ a, b, policy, onPick }: { a: PolicyRow; b: PolicyRow; policy: Choice | null; onPick: (p: Choice) => void }) {
  const extraReviews = b.cases_routed_deep_review - a.cases_routed_deep_review;
  const extraCatches = b.consequential_disagreements_caught - a.consequential_disagreements_caught;
  return (
    <section>
      <p className="font-mono text-[11px] uppercase tracking-wider text-indigo-600">Aolia Cycle 1 Pilot Loop · Stage 2 Baseline → Stage 5 Evidence</p>
      <ol className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-600" aria-label="Pilot loop">
        {["Choose Policy", "Inspect & Correct", "Prove Oversight"].map((n, i) => (
          <li key={n} className="flex items-center gap-2">
            <span className={`border px-2 py-0.5 ${i === 0 ? "border-indigo-600 text-indigo-600" : "border-ink-200"}`}>{n}</span>
            {i < 2 ? <span aria-hidden>→</span> : null}
          </li>
        ))}
      </ol>
      <div className="mt-6"><Title>Which grades should a professor re-check?</Title></div>
      <Lead>Same AI run, two routing policies. Policy B is preselected; tap to switch.</Lead>
      <div role="radiogroup" aria-label="Review policy" className="mt-8 grid gap-4 sm:grid-cols-2">
        <PolicyCard p={a} title="Deterministic Guards Only" selected={policy === "A"} onPick={() => onPick("A")} />
        <PolicyCard p={b} title="Guards + Blind Critic + Entailment" chips={[`+${b.cases_routed_deep_review - a.cases_routed_deep_review} reviews`, `+${b.consequential_disagreements_caught - a.consequential_disagreements_caught} caught`, `${b.budget_status.load_pct.toFixed(0)}% load`]} selected={policy === "B"} onPick={() => onPick("B")} />
      </div>
      <div className="mt-8"><PolicyDiffStrip base={a} sel={b} /></div>
      <blockquote className="mt-8 border-l border-ink-300 pl-4 font-serif text-[16px] italic leading-relaxed text-ink-800">
        Policy B’s combined rule set—blind Critic disagreement plus the entailment check—catches {extraCatches} more consequential error{extraCatches === 1 ? "" : "s"} on this replay, and asks faculty to
        review {extraReviews} more decisions deeply ({b.budget_status.load_pct.toFixed(0)}%, above a {b.budget_status.budget_pct.toFixed(0)}%
        budget). Would you spend that review time in Cycle 1?
      </blockquote>
    </section>
  );
}

interface Option { type: DecisionType; label: string; reason: string; rationale: string }

function DecisionForm({ busy, options, onSubmit }: {
  busy: boolean; options: Option[]; onSubmit: (type: DecisionType, reason: string, rationale: string) => void;
}) {
  const [sel, setSel] = useState<number | null>(null);
  const [rationale, setRationale] = useState("");
  const opt = sel === null ? null : options[sel] ?? null;
  const valid = !!opt && (opt.type === "CONFIRMED" || rationale.trim().length >= 10);
  return (
    <form className="mt-8 border-t border-ink-200 pt-6"
      onSubmit={(e) => { e.preventDefault(); if (opt && valid) onSubmit(opt.type, opt.reason, rationale); }}>
      <p className="eyebrow">Your decision</p>
      <div role="radiogroup" aria-label="Decision" className="mt-3 inline-flex flex-wrap border border-ink-300">
        {options.map((o, i) => (
          <button key={o.label} type="button" role="radio" aria-checked={sel === i}
            onClick={() => { setSel(i); setRationale(o.rationale); }}
            className={`px-4 py-2 text-[13px] transition-colors ${i > 0 ? "border-l border-ink-300" : ""} ${sel === i ? "bg-ink-950 text-paper-50" : "bg-paper-50 text-ink-800 hover:bg-paper-200"}`}>
            {o.label}
          </button>
        ))}
      </div>
      {opt ? (
        <div className="mt-4 space-y-3">
          <p className="text-[13px] text-ink-600">Reason code <code className="ml-1 border border-ink-200 bg-paper-200 px-1.5 py-px font-mono text-[12px] text-ink-800">{opt.reason}</code></p>
          <label className="block text-[13px]">
            <span className="text-ink-600">Rationale {opt.type === "OVERRIDDEN" ? "(required, edit freely)" : "(optional)"}</span>
            <textarea rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} maxLength={2000}
              className="mt-1 block w-full border border-ink-200 bg-paper-50 px-3 py-2 text-[14px] text-ink-800" />
          </label>
          <button type="submit" className="btn-primary" disabled={!valid || busy}>{busy ? "Recording…" : "Record decision"}</button>
        </div>
      ) : null}
    </form>
  );
}

function RecordedChip({ r }: { r: Recorded }) {
  return (
    <p role="status" className="rise mt-6 inline-flex flex-wrap items-center gap-x-2 border border-moss-700/40 bg-moss-50 px-3 py-1.5 font-mono text-[12px] text-moss-700">
      ✓ {r.type === "OVERRIDDEN" ? `Corrected to ${LEVEL_SHORT[r.level]}` : `Confirmed ${LEVEL_SHORT[r.level]}`}
      <span>· Recorded in hash-chained ledger{r.position ? ` · Event #${r.position}` : ""}</span>
    </p>
  );
}

function Excerpt({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[3.25rem_1fr] items-baseline border-l-2 border-indigo-600 bg-indigo-50 px-2 py-2">
      <span className="tabular select-none font-mono text-[12px] text-indigo-600">[{id}]</span>
      <span className="font-serif text-[17px] leading-[1.7] text-ink-950">{children}</span>
    </div>
  );
}

function StepCorrect({ story, policy, busy, done, reference, onDecide }: {
  story: Story; policy: Choice; busy: boolean; done: Recorded | null; reference: Reference | null;
  onDecide: (t: DecisionType, reason: string, rationale: string) => void;
}) {
  const d = story.miss;
  const label = Object.fromEntries(d.criterion.sub_criteria.map((x) => [x.sub_criterion_id, x.short_label]));
  const ent = Object.fromEntries(d.entailment.map((e) => [e.sub_criterion_id, e.result]));
  const boundary = Object.fromEntries(d.criterion.boundary_examples.map((b) => [b.sub_criterion_id, b.does_not_meet_side]));
  const intro = policy === "B"
    ? "Even Policy B misses one consequential error."
    : `Policy A leaves ${story.a.false_clears.length} consequential errors in the ordinary queue—including this one, which even Policy B misses.`;
  return (
    <section>
      <Title>{intro}</Title>
      <Lead>
        Both AIs agreed on {d.artifact.anon_code} ({d.criterion.criterion_id} · {d.criterion.title}), so no policy flagged it.
        The AI proposed <b className="font-medium text-ink-950">{LEVEL_SHORT[d.scorer.computed_level]}</b>. The sentence it relies on:
      </Lead>
      {story.requirement ? (
        <p className="mt-6 rounded-[2px] border border-ink-200 bg-paper-200 px-4 py-2.5 text-[12px] leading-relaxed text-ink-800">
          <span className="font-mono text-[11px] uppercase tracking-wider text-ink-400">Expected · Locked assignment prompt (v1{story.promptSha ? ` · ${story.promptSha.slice(0, 8)}` : ""}) · </span>
          “{story.requirement}”
        </p>
      ) : null}
      <p className="mt-6 eyebrow">Observed</p>
      <div className="mt-2"><Excerpt id="S12">{sentence(d, "S12")}</Excerpt></div>
      <p className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px]">
        <span className="border border-ochre-700/40 bg-ochre-50 px-1.5 py-px text-ochre-700">C2.2 Source: Missing</span>
        <span className="border border-ochre-700/40 bg-ochre-50 px-1.5 py-px text-ochre-700">C2.3 Link to Action: Missing</span>
      </p>
      <p className="mt-6 eyebrow">Diff</p>
      <p className="mt-2 font-mono text-[12px] text-ink-800">AI Scorer: Meets · Blind Critic: Meets <span className="text-vermilion-600">(False Clear — Not Flagged)</span></p>
      <div className="mt-6 overflow-x-auto"><table className="w-full min-w-[540px] text-[13px]">
        <thead><tr className="border-b border-ink-200"><th className="th pl-0">Sub-criterion</th><th className="th">AI verdict</th><th className="th">Evidence check</th></tr></thead>
        <tbody className="divide-y divide-ink-200">
          {d.scorer.sub_judgments.filter((s) => ["C2.2", "C2.3"].includes(s.sub_criterion_id)).map((s) => (
            <tr key={s.sub_criterion_id}>
              <td className="py-3 pr-4 align-top">
                <span className="font-mono text-[12px] text-ink-950">{s.sub_criterion_id}</span> <span className="text-ink-600">{label[s.sub_criterion_id]}</span>
                {boundary[s.sub_criterion_id] ? <p className="mt-1 max-w-reading text-[12px] leading-relaxed text-ink-400">Rubric boundary: {boundary[s.sub_criterion_id]}</p> : null}
              </td>
              <td className="px-4 py-3 align-top font-mono text-[12px]">{s.verdict} {s.cited_sentence_ids.map((c) => `[${c}]`).join(" ")}</td>
              <td className={`px-4 py-3 align-top font-mono text-[12px] ${ent[s.sub_criterion_id] === "YES" ? "text-moss-700" : "text-ochre-700"}`}>{ent[s.sub_criterion_id] ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="mt-3 max-w-reading text-[13px] leading-relaxed text-ink-600">
        The figure is real text in the memo, but nothing says where 70% comes from (C2.2), and no sentence ties it to the
        recommendation (C2.3). The evidence check returned only PARTIAL, and no policy routes on PARTIAL.
      </p>
      {!done ? (
        <DecisionForm busy={busy} onSubmit={onDecide} options={[
          { type: "CONFIRMED", label: `Confirm ${LEVEL_SHORT[d.scorer.computed_level]}`, reason: "EVIDENCE_CONFIRMED", rationale: "" },
          { type: "OVERRIDDEN", label: "Correct to Does Not Meet", reason: "UNSOURCED_CLAIM",
            rationale: "[S12] states 70% with no source, and no sentence links it to the recommendation." },
        ]} />
      ) : (
        <>
          <div className="mt-6"><LevelDiffPill from={d.scorer.computed_level} to={done.level} outcome={done.type === "OVERRIDDEN" ? "override" : "confirm"} /></div>
          <RecordedChip r={done} />
          <p className="mt-2 font-mono text-[11px] text-moss-700">Table 5-1 updated</p>
          {reference ? (
            <p className="mt-4 text-[13px] text-ink-600">Frozen human reference (opened after your decision, logged): <b className="font-medium text-ink-950">{LEVEL_SHORT[reference.adjudicated_level]}</b>.</p>
          ) : null}
        </>
      )}
    </section>
  );
}

function StepCalibrate({ anchor, busy, done, reveal, onDecide }: {
  anchor: ProposalDetail; busy: boolean; done: Recorded | null; reveal: AnchorReveal | null;
  onDecide: (t: DecisionType, reason: string, rationale: string) => void;
}) {
  return (
    <section>
      <Title>A calibration check, decided blind.</Title>
      <Lead>
        Oversight erodes when raters trust an AI pass after pass. Like standard AoL norming, this queue mixes in periodic
        calibration checks—reported strictly at the committee level, never tied to an individual professor.
      </Lead>
      <p className="mt-6 text-[13px] text-ink-600">
        {anchor.artifact.anon_code} · {anchor.criterion.criterion_id} {anchor.criterion.title}. The AI proposed{" "}
        <b className="font-medium text-ink-950">{LEVEL_SHORT[anchor.scorer.computed_level]}</b>. Two sentences from the memo:
      </p>
      <div className="mt-4 space-y-2">
        <Excerpt id="S8">{sentence(anchor, "S8")}</Excerpt>
        <Excerpt id="S11">{sentence(anchor, "S11")}</Excerpt>
      </div>
      {!done ? (
        <DecisionForm busy={busy} onSubmit={onDecide} options={[
          { type: "CONFIRMED", label: `Confirm ${LEVEL_SHORT[anchor.scorer.computed_level]}`, reason: "EVIDENCE_CONFIRMED", rationale: "" },
          { type: "OVERRIDDEN", label: "Correct to Does Not Meet", reason: "DISCONNECTED_ACTION",
            rationale: "[S8] contradicts the recommendation in [S11]; the evidence does not support the action." },
        ]} />
      ) : (
        <div className="mt-6 space-y-4">
          <RecordedChip r={done} />
          {reveal ? <AnchorRevealBanner reveal={reveal} /> : null}
        </div>
      )}
    </section>
  );
}

function ChainDots({ events, brokenAt }: { events: LedgerEvent[]; brokenAt: number | null }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={`${events.length} ledger events`}>
      {events.map((e) => (
        <span key={e.seq} title={`#${e.seq} ${e.action}`}
          className={`h-2 w-2 rounded-full ${brokenAt !== null && e.seq >= brokenAt ? "bg-vermilion-600" : "bg-moss-700"}`} />
      ))}
    </div>
  );
}

function StepProve({ events, check, tampered, busy, onVerify, onTamper }: {
  events: LedgerEvent[]; check: Verification | null; tampered: boolean; busy: boolean; onVerify: () => void; onTamper: () => void;
}) {
  const brokenAt = check?.status === "BROKEN" ? check.broken_at_seq : null;
  return (
    <section>
      <Title>Prove nothing changed afterwards.</Title>
      <Lead>Each record is hashed together with the one before it. Edit any row in the database and every later link stops matching.</Lead>
      <div className="mt-8 border-y border-ink-200 py-5">
        {events.length ? <ChainDots events={events} brokenAt={brokenAt} /> : <p className="font-mono text-[12px] text-ink-400">Run the check to load this session’s chain.</p>}
        {check ? <p className="mt-3 font-mono text-[11px] text-ink-400">head {check.head_hash.slice(0, 8)} · {check.event_count} events</p> : null}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={onVerify} disabled={busy}>Verify Chain Integrity</button>
        {check && !tampered ? (
          <>
            <span className="h-5 w-px bg-ink-200" aria-hidden />
            <button type="button" className="btn-alert" onClick={onTamper} disabled={busy}>Simulate Secret DB Edit (Sandbox)</button>
          </>
        ) : null}
      </div>
      {check ? (
        check.status === "BROKEN" ? (
          <div className="mt-6"><HashDiffBox v={check} events={events} /></div>
        ) : (
          <p role="status" className="rise mt-6 font-mono text-[13px] text-moss-700">✓ VERIFIED · {check.event_count} events intact</p>
        )
      ) : null}
    </section>
  );
}

function StepDone({ policy, miss, anchor, reveal, check, tampered, busy, onRestart }: {
  policy: Choice; miss: Recorded | null; anchor: Recorded | null; reveal: AnchorReveal | null; check: Verification | null;
  tampered: boolean; busy: boolean; onRestart: () => void;
}) {
  const decisions = [miss, anchor].filter((d): d is Recorded => d !== null);
  const corrected = decisions.filter((d) => d.type === "OVERRIDDEN").length;
  const cal = reveal?.result === "CAUGHT" ? "Caught" : reveal?.result === "MISSED" ? "Missed" : "—";
  const chain = check?.status === "BROKEN" ? (tampered ? "Broken by sandbox edit" : "Broken") : check?.status === "VERIFIED" ? "Intact" : "—";
  return (
    <section>
      <Title>The AI proposed. You decided. The record proves it.</Title>
      <dl className="mt-10 grid grid-cols-3 gap-6 border-y border-ink-200 py-6">
        <div><dt className="eyebrow">Policy selected</dt><dd className="mt-2 font-serif text-2xl text-ink-950">Policy {policy}</dd></div>
        <div>
          <dt className="eyebrow">Faculty decisions</dt>
          <dd className="tabular mt-2 font-serif text-2xl text-ink-950">{decisions.length}</dd>
          <dd className="text-[12px] text-ink-600">{corrected} corrected</dd>
        </div>
        <div>
          <dt className="eyebrow">Calibration · Chain</dt>
          <dd className={`mt-2 font-serif text-2xl ${cal === "Caught" ? "text-moss-700" : "text-ochre-700"}`}>{cal}</dd>
          <dd className={`text-[12px] ${chain === "Intact" ? "text-moss-700" : "text-vermilion-600"}`}>{chain}</dd>
        </div>
      </dl>
      <Link href="/evidence" className="btn-primary mt-10">Inspect Full Evidence Pack &amp; Trace [S12] <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
      <ul className="mt-6 space-y-2 text-[13px]">
        <li><Link className="link" href={`/lab?policy=${policy}`}>Open Policy Lab (/lab)</Link></li>
        <li><Link className="link" href={`/review?policy=${policy}`}>Inspect Review Workbench (/review)</Link></li>
        <li><Link className="link" href="/workflow">View 5-Stage Accreditation Workflow (/workflow)</Link></li>
        <li><button type="button" className="text-ink-600 hover:text-ink-950" onClick={onRestart} disabled={busy}>↺ Start over</button></li>
      </ul>
    </section>
  );
}
