"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import AnchorRevealBanner from "@/components/AnchorRevealBanner";
import CriterionDecisionCard from "@/components/CriterionDecisionCard";
import SentenceViewer from "@/components/SentenceViewer";
import { DeltaStrip, PageHead } from "@/components/Flow";
import { ErrorBox, LevelBadge, Loading, StatusChip } from "@/components/ui";
import { api, ApiError, type AnchorReveal, type Policy, type ProposalDetail, type Queue, type SubJudgment } from "@/lib/api";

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
  const fromFalseClear = params.get("from") === "false-clear";
  const [queue, setQueue] = useState<Queue | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("proposal"));
  const [detail, setDetail] = useState<ProposalDetail | null>(null);
  const [sub, setSub] = useState<SubJudgment | null>(null);
  const [revealed, setRevealed] = useState(fromFalseClear);
  const [reveal, setReveal] = useState<AnchorReveal | null>(null);
  const [filter, setFilter] = useState<"ALL" | "DEEP_REVIEW" | "ORDINARY" | "UNDECIDED">("ALL");
  const [error, setError] = useState<string | null>(null);
  const activeSeconds = useActiveSeconds(selectedId);

  const loadQueue = useCallback(() => {
    api.queue(policy).then((q) => {
      setQueue(q);
      setSelectedId((cur) => cur ?? q.items.find((i) => i.decidable)?.proposal_id ?? null);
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
        const firstWeak = d.entailment.find((e) => e.result !== "YES");
        const sj = d.scorer.sub_judgments.find((s) => s.sub_criterion_id === firstWeak?.sub_criterion_id);
        if (sj) setSub(sj);
      }
    }).catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [selectedId, policy, fromFalseClear, params]);

  function select(id: string) {
    setSelectedId(id);
    setRevealed(false);
    setReveal(null);
    router.replace(`/review?proposal=${encodeURIComponent(id)}&policy=${policy}`, { scroll: false });
  }

  const items = useMemo(() => (queue?.items ?? []).filter((i) =>
    filter === "ALL" ? true : filter === "UNDECIDED" ? !i.decision && i.decidable : i.lane === filter), [queue, filter]);

  if (error) return <ErrorBox error={error} />;
  if (!queue) return <Loading label="Loading review queue…" />;

  const injectionIds = detail?.injection.matches.map((m) => m.sentence_id) ?? [];
  const highlight = revealed && sub ? sub.cited_sentence_ids : [];
  const examined = revealed && sub && sub.verdict === "NOT_OBSERVED" ? sub.sections_examined : null;
  const isLinkedFalseClear = fromFalseClear && selectedId === params.get("proposal");

  const decided = queue.items.filter((i) => i.decision);
  const overrides = decided.filter((i) => i.decision?.decision_type === "OVERRIDDEN").length;
  const decidable = queue.items.filter((i) => i.decidable).length;

  return (
    <div className="space-y-6">
      <PageHead title="Check the AI grades" sub="Open a memo, read the cited sentences, then accept or correct the grade."
        done="A policy chose which memos need a closer look."
        now="The professor accepts or corrects each grade, with a reason." />
      <DeltaStrip caption="This session" items={[
        { label: "Decided", to: `${decided.length}/${decidable}`, dir: decided.length ? "up" : "flat", tone: "good" },
        { label: "Corrected by faculty", to: String(overrides), dir: overrides ? "up" : "flat", tone: "good" },
        { label: "Needs faculty", to: String(queue.counts.deep_review), tone: "neutral" },
      ]} />
      <div className="card">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2.5">
          <span className="eyebrow" title={queue.notice}>Queue · Policy {policy}</span>
          <div className="ml-auto flex gap-1 text-xs">
            {(["ALL", "DEEP_REVIEW", "ORDINARY", "UNDECIDED"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)}
                className={`rounded-sm px-2 py-1 ${filter === f ? "bg-indigo-800 text-slate-50" : "text-slate-500 hover:text-slate-900"}`}>{f.replace("_", " ").toLowerCase()}</button>
            ))}
            <select aria-label="Policy" className="ml-2 rounded border border-slate-300 px-1.5 text-xs" value={policy}
              onChange={(e) => router.replace(`/review?policy=${e.target.value}${selectedId ? `&proposal=${selectedId}` : ""}`)}>
              {(["A", "B", "C"] as const).map((p) => <option key={p} value={p}>Policy {p}</option>)}
            </select>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto px-4 py-3">
          {items.map((i) => (
            <button key={i.proposal_id} type="button" onClick={() => select(i.proposal_id)}
              className={`min-w-[140px] shrink-0 rounded-sm border px-2.5 py-2 text-left ${i.proposal_id === selectedId ? "border-indigo-700 bg-indigo-50" : "border-slate-200 hover:border-slate-300"} ${i.lane === "DEEP_REVIEW" ? "bg-white" : "bg-slate-50"}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-xs font-semibold">{i.anon_code} · {i.criterion_id}</span>
                {i.decision ? <span className="text-[10px] font-semibold text-emerald-700">✓ {i.decision.decision_type === "OVERRIDDEN" ? "OVR" : "CNF"}</span> : null}
              </div>
              <div className="mt-1"><StatusChip status={i.lane === "DEEP_REVIEW" ? i.queue_status : "ORDINARY"} /></div>
              {i.is_calibration_anchor ? <div className="mt-1 text-[10px] text-amber-700">calibration anchor</div> : null}
            </button>
          ))}
        </div>
      </div>

      {isLinkedFalseClear ? (
        <div className="rounded-sm border-l-2 border-rose-500 bg-rose-50/60 px-4 py-2.5 text-sm text-rose-900">
          <span className="font-medium">False clear.</span> Both AI models agreed, so Policy {policy} did not flag it — but the human reference disagrees. Check the cited sentences.
        </div>
      ) : null}
      {reveal ? <AnchorRevealBanner reveal={reveal} /> : null}

      {!detail ? <Loading label="Loading proposal…" /> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <SentenceViewer artifact={detail.artifact} highlightIds={highlight} injectionIds={injectionIds} examinedSections={examined} />
          <CriterionDecisionCard key={detail.proposal_id} detail={detail} selectedSub={sub?.sub_criterion_id ?? null} onSelectSub={setSub}
            revealed={revealed} onReveal={() => setRevealed(true)} activeSeconds={activeSeconds}
            onSubmitted={(r) => {
              setReveal(r.anchor_reveal);
              setDetail({ ...detail, decision: r.decision, anchor_reveal: r.anchor_reveal });
              loadQueue();
            }} />
        </div>
      )}
      {detail && detail.eval_tag ? <p className="text-[11px] text-slate-400">Eval fixture tag: {detail.eval_tag} · proposed <LevelBadge level={detail.scorer.computed_level} /></p> : null}
    </div>
  );
}

export default function ReviewPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ReviewWorkbench />
    </Suspense>
  );
}
