"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  api, ApiError, newIdempotencyKey, LEVEL_SHORT,
  type AnchorReveal, type LedgerEvent, type PolicyRow, type ProposalDetail, type Reference, type Verification,
} from "@/lib/api";

/* ── One simple story, told in six steps, backed by the real API. ── */

interface Story {
  a: PolicyRow; b: PolicyRow;
  miss: ProposalDetail; missRef: Reference;
  trap: ProposalDetail;
}

const STEPS = ["Start", "Choose", "Correct", "Trap", "Prove", "Done"];

function sentence(d: ProposalDetail, id: string): string {
  return d.artifact.sentences.find((s) => s.id === id)?.text ?? "";
}

export default function Walkthrough() {
  const [step, setStep] = useState(0);
  const [story, setStory] = useState<Story | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // results of what the user does
  const [missChoice, setMissChoice] = useState<"agree" | "correct" | null>(null);
  const [trapChoice, setTrapChoice] = useState<"agree" | "correct" | null>(null);
  const [trapReveal, setTrapReveal] = useState<AnchorReveal | null>(null);
  const [events, setEvents] = useState<LedgerEvent[]>([]);
  const [check, setCheck] = useState<Verification | null>(null);
  const [tampered, setTampered] = useState(false);

  const load = useCallback(async () => {
    const s = await api.summary("B");
    const a = s.policies.find((p) => p.policy === "A");
    const b = s.policies.find((p) => p.policy === "B");
    const missRefCase = b?.false_clears[0];
    if (!a || !b || !missRefCase) throw new Error("Fixture data missing.");
    const q = await api.queue("B");
    const trapItem = q.items.find((i) => i.anon_code === "ART-11" && i.criterion_id === "C2");
    if (!trapItem) throw new Error("Anchor item missing.");
    const [miss, missRef, trap] = await Promise.all([
      api.proposal(missRefCase.proposal_id, "B"), api.reference(missRefCase.proposal_id), api.proposal(trapItem.proposal_id, "B"),
    ]);
    setStory({ a, b, miss, missRef, trap });
  }, []);

  useEffect(() => { load().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))); }, [load]);

  async function begin() {
    // Every walkthrough starts on a fresh, isolated session (nothing is deleted).
    setBusy(true);
    try {
      await api.resetSession();
      await load();
      setMissChoice(null); setTrapChoice(null); setTrapReveal(null); setCheck(null); setTampered(false); setEvents([]);
      setStep(1);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  async function decide(d: ProposalDetail, choice: "agree" | "correct", why: string, code: string) {
    const agree = choice === "agree";
    return api.decide({
      proposal_id: d.proposal_id,
      decision_type: agree ? "CONFIRMED" : "OVERRIDDEN",
      final_level: agree ? undefined : "DOES_NOT_MEET",
      reason_code: agree ? "EVIDENCE_CONFIRMED" : code,
      rationale: agree ? "Agree with the proposed level." : why,
      review_duration_sec: 30, idempotency_key: newIdempotencyKey(), expected_proposal_version: d.version,
    });
  }

  async function onMiss(choice: "agree" | "correct") {
    if (!story) return;
    setBusy(true);
    try {
      await decide(story.miss, choice, "[S12] cites a figure with no source.", "UNSOURCED_CLAIM");
      setMissChoice(choice);
    } catch (e) { setError(e instanceof ApiError ? e.message : String(e)); } finally { setBusy(false); }
  }

  async function onTrap(choice: "agree" | "correct") {
    if (!story) return;
    setBusy(true);
    try {
      const r = await decide(story.trap, choice, "[S8] contradicts the recommendation in [S11].", "DISCONNECTED_ACTION");
      setTrapChoice(choice); setTrapReveal(r.anchor_reveal);
    } catch (e) { setError(e instanceof ApiError ? e.message : String(e)); } finally { setBusy(false); }
  }

  async function verify() {
    setBusy(true);
    try { setEvents((await api.ledger()).events); setCheck(await api.verify()); } finally { setBusy(false); }
  }

  async function tamper() {
    setBusy(true);
    try { await api.demoTamper(); setTampered(true); setEvents((await api.ledger()).events); setCheck(await api.verify()); }
    catch (e) { setError(e instanceof ApiError ? e.message : String(e)); } finally { setBusy(false); }
  }

  const canNext = step === 0 ? false : step === 2 ? !!missChoice : step === 3 ? !!trapChoice : step === 4 ? !!check : step < STEPS.length - 1;

  if (error) return <Shell step={step}><p className="text-rose-700">{error}</p></Shell>;
  if (!story) return <Shell step={step}><p className="text-slate-400">…</p></Shell>;
  const { a, b, miss, missRef, trap } = story;

  return (
    <Shell step={step}>
      <div key={step} className="rise">
        {step === 0 && (
          <Scene title="Twenty memos. One AI. One professor."
            line="An AI has drafted grades for 20 student memos. Prof. Patel has to sign off on them — without checking every one, and without trusting the AI blindly.">
            <div className="mt-10 grid grid-cols-10 gap-2" aria-hidden>
              {Array.from({ length: 20 }, (_, i) => <span key={i} className="h-8 rounded-sm border border-slate-200 bg-white" />)}
            </div>
            <button type="button" className="btn-primary mt-10 px-5 py-2" onClick={begin} disabled={busy}>
              Begin <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </Scene>
        )}

        {step === 1 && (
          <Scene title="Which grades should a human check?"
            line={`${a.consequential_disagreements_total} of the AI's grades are wrong in a way that matters. Two ways to find them:`}>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <Option name="Simple rules" tag="Policy A" checks={a.cases_routed_deep_review} caught={a.consequential_disagreements_caught}
                total={a.consequential_disagreements_total} />
              <Option name="A second AI double-checks" tag="Policy B" checks={b.cases_routed_deep_review} caught={b.consequential_disagreements_caught}
                total={b.consequential_disagreements_total} chosen />
            </div>
            <Note>Checking {b.cases_routed_deep_review - a.cases_routed_deep_review} more memos catches {b.consequential_disagreements_caught - a.consequential_disagreements_caught} more errors. We pick B.</Note>
          </Scene>
        )}

        {step === 2 && (
          <Scene title="Even B misses one."
            line={`Both AIs agreed on ${miss.artifact.anon_code}, so nobody flagged it. Read the key sentence:`}>
            <Quote id="S12">{sentence(miss, "S12")}</Quote>
            <Verdicts ai={LEVEL_SHORT[miss.scorer.computed_level] ?? ""} human={LEVEL_SHORT[missRef.adjudicated_level] ?? ""} />
            {!missChoice ? (
              <Choice busy={busy} prompt="The claim has no source. Your call:"
                onAgree={() => onMiss("agree")} onCorrect={() => onMiss("correct")} />
            ) : (
              <Outcome good={missChoice === "correct"}>
                {missChoice === "correct" ? "Corrected to Does Not Meet. Your reason is on the record." : "Accepted the AI grade. The human expert disagrees."}
              </Outcome>
            )}
          </Scene>
        )}

        {step === 3 && (
          <Scene title="One memo is a planted test."
            line="Some items are known-bad on purpose, to check reviewers aren’t just clicking yes. You don’t know which. Read these two sentences:">
            <Quote id="S8">{sentence(trap, "S8")}</Quote>
            <Quote id="S11">{sentence(trap, "S11")}</Quote>
            <Verdicts ai={LEVEL_SHORT[trap.scorer.computed_level] ?? ""} />
            {!trapChoice ? (
              <Choice busy={busy} prompt="Does the recommendation follow from the evidence?"
                onAgree={() => onTrap("agree")} onCorrect={() => onTrap("correct")} />
            ) : (
              <Outcome good={trapReveal?.result === "CAUGHT"}>
                {trapReveal?.result === "CAUGHT" ? "It was the planted test — and you caught it." : "It was the planted test. It slipped through — that gets measured too."}
              </Outcome>
            )}
          </Scene>
        )}

        {step === 4 && (
          <Scene title="Prove nothing was changed afterwards."
            line="Every action is chained to the one before it. Edit any record and the chain breaks.">
            <Chain events={events} brokenAt={check?.status === "BROKEN" ? check.broken_at_seq : null} />
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" className="btn-primary" onClick={verify} disabled={busy}>Check the record</button>
              {check && !tampered ? <button type="button" className="btn-danger" onClick={tamper} disabled={busy}>Now secretly edit one row</button> : null}
            </div>
            {check ? (
              <Outcome good={check.status === "VERIFIED"}>
                {check.status === "VERIFIED" ? `Intact · ${check.event_count} records` : `Broken at record ${events.findIndex((e) => e.seq === check.broken_at_seq) + 1} — the edit is caught.`}
              </Outcome>
            ) : null}
          </Scene>
        )}

        {step === 5 && (
          <Scene title="That’s the whole loop." line="The AI proposes. A human decides. The record proves it.">
            <dl className="mt-8 grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200">
              <Stat k="Errors found by the safety net" v={`${b.consequential_disagreements_caught}/${b.consequential_disagreements_total}`} />
              <Stat k="Your corrections" v={String([missChoice, trapChoice].filter((c) => c === "correct").length)} />
              <Stat k="Planted test" v={trapReveal?.result === "CAUGHT" ? "caught" : "missed"} />
            </dl>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link href="/workflow" className="btn-primary">See the full workflow <ArrowRight className="h-4 w-4" aria-hidden /></Link>
              <Link href="/lab" className="btn-ghost">Explore the details</Link>
              <button type="button" className="btn-ghost" onClick={begin} disabled={busy}><RotateCcw className="h-3.5 w-3.5" aria-hidden /> Start over</button>
            </div>
          </Scene>
        )}
      </div>

      {step > 0 ? (
        <div className="mt-14 flex items-center justify-between text-sm">
          <button type="button" className="flex items-center gap-2 text-slate-500 hover:text-slate-900" onClick={() => setStep(step - 1)}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" disabled={!canNext} onClick={() => setStep(step + 1)}
              className="flex items-center gap-2 text-slate-900 transition disabled:text-slate-300">
              Next <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : <span />}
        </div>
      ) : null}
    </Shell>
  );
}

/* ── small pieces ── */

function Shell({ step, children }: { step: number; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl py-6">
      <ol className="mb-14 flex items-center gap-2" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 flex-col gap-2">
            <span className={`h-0.5 rounded-full transition-colors duration-500 ${i <= step ? "bg-rose-500" : "bg-slate-200"}`} />
            <span className={`text-[11px] tracking-wide ${i === step ? "text-slate-900" : "text-slate-400"}`}>{s}</span>
          </li>
        ))}
      </ol>
      {children}
    </div>
  );
}

function Scene({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  return (
    <section>
      <h1 className="text-3xl leading-snug">{title}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-slate-600">{line}</p>
      {children}
    </section>
  );
}

function Option({ name, tag, checks, caught, total, chosen }: { name: string; tag: string; checks: number; caught: number; total: number; chosen?: boolean }) {
  return (
    <div className={`rounded-sm border p-5 ${chosen ? "border-indigo-700 bg-white" : "border-slate-200"}`}>
      <div className="eyebrow">{tag}</div>
      <div className="mt-1 font-serif text-lg">{name}</div>
      <div className="mt-4 flex gap-8">
        <div><div className="font-mono text-2xl">{checks}</div><div className="text-[11px] text-slate-500">memos to check</div></div>
        <div><div className={`font-mono text-2xl ${chosen ? "text-emerald-700" : ""}`}>{caught}/{total}</div><div className="text-[11px] text-slate-500">errors caught</div></div>
      </div>
      <div className="mt-4 flex gap-1" aria-hidden>
        {Array.from({ length: total }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < caught ? "bg-emerald-600" : "bg-rose-300"}`} />)}
      </div>
    </div>
  );
}

function Quote({ id, children }: { id: string; children: ReactNode }) {
  return (
    <blockquote className="mt-6 border-l-2 border-rose-400 pl-4 font-serif text-lg leading-relaxed text-slate-800">
      <span className="mr-2 font-mono text-[11px] text-slate-400">{id}</span>{children}
    </blockquote>
  );
}

function Verdicts({ ai, human }: { ai: string; human?: string }) {
  return (
    <div className="mt-6 flex gap-10 text-sm">
      <div><div className="eyebrow">AI grade</div><div className="mt-1 font-serif text-lg">{ai}</div></div>
      {human ? <div><div className="eyebrow">Human expert</div><div className="mt-1 font-serif text-lg text-rose-700">{human}</div></div> : null}
    </div>
  );
}

function Choice({ prompt, busy, onAgree, onCorrect }: { prompt: string; busy: boolean; onAgree: () => void; onCorrect: () => void }) {
  return (
    <div className="mt-8">
      <p className="text-sm text-slate-500">{prompt}</p>
      <div className="mt-3 flex gap-3">
        <button type="button" className="btn-ghost" onClick={onAgree} disabled={busy}><Check className="h-3.5 w-3.5" aria-hidden /> Accept AI grade</button>
        <button type="button" className="btn-primary" onClick={onCorrect} disabled={busy}><X className="h-3.5 w-3.5" aria-hidden /> Correct to Does Not Meet</button>
      </div>
    </div>
  );
}

function Outcome({ good, children }: { good: boolean; children: ReactNode }) {
  return (
    <p role="status" className={`rise mt-8 flex items-center gap-2 text-[15px] ${good ? "text-emerald-700" : "text-rose-700"}`}>
      {good ? <Check className="h-4 w-4" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}{children}
    </p>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-6 text-sm text-slate-500">{children}</p>;
}

function Chain({ events, brokenAt }: { events: LedgerEvent[]; brokenAt: number | null }) {
  if (!events.length) return <div className="mt-8 h-6" />;
  return (
    <div className="mt-8 flex flex-wrap items-center gap-y-3" aria-label="Record chain">
      {events.map((e, i) => {
        const bad = brokenAt !== null && e.seq >= brokenAt;
        return (
          <div key={e.seq} className="flex items-center" title={e.action}>
            {i > 0 ? <span className={`h-px w-5 ${bad ? "bg-rose-400" : "bg-slate-300"}`} /> : null}
            <span className={`grid h-6 w-6 place-items-center rounded-full border text-[9px] font-mono transition-colors ${
              e.seq === brokenAt ? "border-rose-600 bg-rose-600 text-slate-50" : bad ? "border-rose-300 text-rose-400" : "border-emerald-600 text-emerald-700"}`}>
              {i + 1}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="px-5 py-4 first:pl-0">
      <dt className="text-[11px] text-slate-500">{k}</dt>
      <dd className="mt-1 font-mono text-2xl">{v}</dd>
    </div>
  );
}
