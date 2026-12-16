"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AgreementPanel from "@/components/AgreementPanel";
import DiagnosticProbesCard from "@/components/DiagnosticProbesCard";
import { DeltaStrip, PageHead, type Delta } from "@/components/Flow";
import PolicyComparisonTable from "@/components/PolicyComparisonTable";
import PreflightMismatchBanner from "@/components/PreflightMismatchBanner";
import { ErrorBox, Hash, Loading } from "@/components/ui";
import { api, ApiError, type CaseRef, type Policy, type Summary } from "@/lib/api";

export default function PilotLabPage() {
  const router = useRouter();
  const [policy, setPolicy] = useState<Policy>("B");
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.summary(policy).then(setData).catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [policy]);

  function inspect(c: CaseRef, p: Policy) {
    router.push(`/review?proposal=${encodeURIComponent(c.proposal_id)}&policy=${p}&from=false-clear`);
  }

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  const base = data.policies.find((p) => p.policy === "A");
  const sel = data.policies.find((p) => p.policy === policy);
  const deltas: Delta[] = base && sel ? [
    { label: "Caught", from: `${base.consequential_disagreements_caught}/${base.consequential_disagreements_total}`, to: `${sel.consequential_disagreements_caught}/${sel.consequential_disagreements_total}`,
      dir: sel.consequential_disagreements_caught > base.consequential_disagreements_caught ? "up" : "flat", tone: "good" },
    { label: "Missed", from: String(base.false_clears.length), to: String(sel.false_clears.length),
      dir: sel.false_clears.length < base.false_clears.length ? "down" : "flat", tone: "good" },
    { label: "Review load", from: String(base.cases_routed_deep_review), to: String(sel.cases_routed_deep_review),
      dir: sel.cases_routed_deep_review > base.cases_routed_deep_review ? "up" : "flat", tone: "cost" },
  ] : [];

  return (
    <div className="space-y-8">
      <PageHead title="Pick a review policy" sub="An AI drafted grades for 20 student memos. Which of them should a professor re-check?"
        done="AI graded 20 memos; a second AI checked them blind; two human experts graded them too."
        now="Compare policies by errors caught vs. memos to re-check."
        right={<div className="flex gap-4 text-[11px] text-slate-400"><span>{data.run_provenance_label}</span><span>rubric <Hash value={data.run.rubric_sha256} /></span></div>} />
      {policy !== "A" ? <DeltaStrip caption={`A → ${policy}`} items={deltas} /> : <DeltaStrip caption="Baseline" items={deltas.map(({ from: _f, dir: _d, ...d }) => d)} />}
      <PolicyComparisonTable policies={data.policies} selected={policy} definition={data.consequential_disagreement_definition}
        onSelect={setPolicy} onInspect={inspect} />
      <AgreementPanel agreement={data.agreement} />
      <DiagnosticProbesCard probes={data.probes} patternRows={data.pattern_counts.rows} patternNote={data.pattern_counts.note}
        patternSource={data.pattern_counts.source} />
      <PreflightMismatchBanner items={data.preflight_mismatches} />
    </div>
  );
}
