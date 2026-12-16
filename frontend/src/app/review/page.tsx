"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import CriterionDecisionCard from "@/components/CriterionDecisionCard";
import { Container, NextNav, PageHead } from "@/components/Flow";
import SentenceViewer from "@/components/SentenceViewer";
import { ErrorBox, Loading } from "@/components/ui";
import { api, ApiError, type AnchorReveal, type Policy, type ProposalDetail, type Queue, type QueueBucket, type Spine, type SubJudgment } from "@/lib/api";

const ORDINARY_NOTE = "Includes periodic calibration items excluded from cohort Table 5-1 counts.";
const TABS: { key: QueueBucket; label: string }[] = [
  { key: "ai_flagged", label: "AI-Flagged Deep Review" },
  { key: "human_only", label: "Human-Only Modality (C3)" },
  { key: "ordinary", label: "Ordinary Queue" },
];

function useActiveSeconds(key: string | null): number {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    setSecs(0);
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible" && document.hasFocus()) setSecs((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(t);
  }, [key]);
  return secs;
}

function ReviewWorkbench() {
  const router = useRouter();
  const params = useSearchParams();
  const policy = (["A", "B", "C"].includes(params.get("policy") ?? "") ? params.get("policy") : "B") as Policy;
  const from = params.get("from");
  const fromFalseClear = from === "false_clear" || from === "false-clear";
  const [queue, setQueue] = useState<Queue | null>(null);
  const [tab, setTab] = useState<QueueBucket>("ai_flagged");
  const [selectedId, setSelectedId] = useState<string | null>(params.get("proposal"));
  const [detail, setDetail] = useState<ProposalDetail | null>(null);
  const [sub, setSub] = useState<SubJudgment | null>(null);
  const [revealed, setRevealed] = useState(fromFalseClear);
  const [reveal, setReveal] = useState<AnchorReveal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spine, setSpine] = useState<Spine | null>(null);
  useEffect(() => { api.summary(policy).then((s) => setSpine(s.spine ?? null)).catch(() => setSpine(null)); }, [policy]);
  const activeSeconds = useActiveSeconds(selectedId);

  const loadQueue = useCallback(() => {
    api.queue(policy).then((q) => {
      setQueue(q);
      setSelectedId((cur) => {
        const id = cur ?? q.items.find((i) => i.queue_bucket === "ai_flagged")?.proposal_id ?? q.items[0]?.proposal_id ?? null;
        const b = q.items.find((i) => i.proposal_id === id)?.queue_bucket;
        if (b) setTab(b);
        return id;
      });
    }).catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [policy]);

  useEffect(loadQueue, [loadQueue]);

  useEffect(() => {
    if (!selectedId) return;
    setDetail(null); setSub(null);
    api.proposal(selectedId, policy).then((d) => {
      setDetail(d);
      setReveal(d.anchor_reveal);
      if (d.decision) setRevealed(true);
      if (fromFalseClear && selectedId === params.get("proposal")) {
        const weak = d.entailment.find((e) => e.result !== "YES");
        const sj = d.scorer.sub_judgments.find((s) => s.sub_criterion_id === weak?.sub_criterion_id);
        if (sj) setSub(sj);
      }
    }).catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [selectedId, policy, fromFalseClear, params]);

  function select(id: string) {
    setSelectedId(id); setRevealed(false); setReveal(null);
    router.replace(`/review?proposal=${encodeURIComponent(id)}&policy=${policy}`, { scroll: false });
  }

  const items = useMemo(() => (queue?.items ?? []).filter((i) => i.queue_bucket === tab), [queue, tab]);

  if (error) return <ErrorBox error={error} />;
  if (!queue) return <Loading label="Loading review queue…" />;

  const injectionIds = detail?.injection.matches.map((m) => m.sentence_id) ?? [];
  const highlight = revealed && sub ? sub.cited_sentence_ids : [];
  const examined = revealed && sub && sub.verdict === "NOT_OBSERVED" ? sub.sections_examined : null;
  const linkedFalseClear = fromFalseClear && selectedId === params.get("proposal");

  return (
    <Container>
      <PageHead eyebrow="02 · Faculty Review / Stage 2 Baseline · Faculty Gate 2" title="Confirm or correct, one decision at a time"
        sub="The AI proposes; faculty decide. Open an item, read the cited sentences, and record a reasoned decision."
        action={
          <label className="flex items-center gap-2 text-[13px] text-ink-600">Policy
            <select aria-label="Policy" className="border border-ink-300 bg-paper-50 px-2 py-1 text-[13px]" value={policy}
              onChange={(e) => router.replace(`/review?policy=${e.target.value}${selectedId ? `&proposal=${selectedId}` : ""}`)}>
              {(["A", "B", "C"] as const).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        } />

      <div>
        <div role="tablist" aria-label="Queue buckets" className="flex gap-6 overflow-x-auto border-b border-ink-200">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              title={t.key === "ordinary" ? ORDINARY_NOTE : undefined}
              className={`relative whitespace-nowrap pb-3 text-[13px] transition-colors ${tab === t.key ? "font-medium text-ink-950" : "text-ink-600 hover:text-ink-950"}`}>
              {t.label} <span className="tabular font-mono text-[12px] text-ink-400">({queue.bucket_counts[t.key]})</span>
              {tab === t.key ? <span className="absolute -bottom-px left-0 right-0 h-[2px] bg-ink-950" aria-hidden /> : null}
            </button>
          ))}
        </div>
        <div className="flex gap-2 overflow-x-auto py-4">
          {items.map((i) => {
            const d = i.decision;
            const dot = d ? (d.decision_type === "OVERRIDDEN" ? "bg-ochre-700" : "bg-moss-700") : "border border-ink-400";
            return (
              <button key={i.proposal_id} type="button" onClick={() => select(i.proposal_id)} aria-current={i.proposal_id === selectedId}
                className={`flex shrink-0 items-center gap-2 border px-3 py-2 font-mono text-[12px] transition-colors ${i.proposal_id === selectedId ? "border-ink-950 bg-paper-50 text-ink-950" : "border-ink-200 text-ink-800 hover:border-ink-300"}`}>
                <span className={`h-2 w-2 rounded-full ${dot}`} aria-label={d ? d.decision_type.toLowerCase() : "pending"} />
                {i.anon_code} · {i.criterion_id}
              </button>
            );
          })}
        </div>
        {tab === "ordinary" ? <p className="text-[12px] text-ink-400">{ORDINARY_NOTE}</p> : null}
      </div>

      {linkedFalseClear ? (
        <p className="border-l-2 border-vermilion-600 bg-vermilion-50 px-4 py-3 text-[13px] text-ink-800">
          <b className="font-medium text-vermilion-600">Inflationary false clear.</b> Both AIs agreed, so Policy {policy} did not flag it — the frozen human reference disagrees across the benchmark. The weakest cited sentence is highlighted.
        </p>
      ) : null}

      {!detail ? <Loading label="Loading proposal…" /> : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
          <SentenceViewer artifact={detail.artifact} highlightIds={highlight} injectionIds={injectionIds} examinedSections={examined} />
          <div className="space-y-3 lg:sticky lg:top-20 lg:self-start">
            {linkedFalseClear ? (
              <p role="note" className="border border-indigo-600/40 bg-indigo-50 px-3 py-1.5 text-[12px] leading-snug text-indigo-700">
                <span className="font-mono font-medium uppercase tracking-wider">Explained Walkthrough Mode</span>
                <span className="text-ink-600"> · Reference disagreement pre-identified for inspection (production blind review records faculty judgment prior to disclosure)</span>
              </p>
            ) : null}
            {spine && spine.criterion_requirements[detail.criterion.criterion_id] ? (
              <p className="rounded-[2px] border border-ink-200 bg-paper-200 px-4 py-2.5 text-[12px] leading-relaxed text-ink-800">
                <span className="font-mono text-[11px] uppercase tracking-wider text-ink-400" title={`sha256 ${spine.assignment_prompt_sha256}`}>
                  Locked assignment prompt ({spine.assignment_prompt_version} · {spine.assignment_prompt_sha256.slice(0, 8)}) ·{" "}
                </span>
                “{spine.criterion_requirements[detail.criterion.criterion_id]}”
              </p>
            ) : null}
            <CriterionDecisionCard key={detail.proposal_id} detail={detail} selectedSub={sub?.sub_criterion_id ?? null} onSelectSub={setSub}
              revealed={revealed} setRevealed={setRevealed} activeSeconds={activeSeconds} reveal={reveal}
              onSubmitted={(r) => {
                setReveal(r.anchor_reveal);
                setDetail({ ...detail, decision: r.decision, anchor_reveal: r.anchor_reveal });
                loadQueue();
              }} />
          </div>
        </div>
      )}
      <NextNav prev={{ href: `/lab?policy=${policy}`, label: "Policy Lab" }} next={{ href: "/evidence", label: "Evidence Pack" }} />
    </Container>
  );
}

export default function ReviewPage() {
  return <Suspense fallback={<Loading />}><ReviewWorkbench /></Suspense>;
}
