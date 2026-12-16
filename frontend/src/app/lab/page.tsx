"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import HeldoutCard from "@/components/HeldoutCard";
import AgreementPanel from "@/components/AgreementPanel";
import DiagnosticProbesCard from "@/components/DiagnosticProbesCard";
import { Container, DeltaStrip, NextNav, PageHead } from "@/components/Flow";
import { PolicyDiffStrip } from "@/components/DiffPrimitives";
import PolicyComparisonTable from "@/components/PolicyComparisonTable";
import PreflightMismatchBanner from "@/components/PreflightMismatchBanner";
import { ErrorBox, Hash, Loading, fmt } from "@/components/ui";
import { api, ApiError, type CaseRef, type Policy, type Summary } from "@/lib/api";

function PolicyLab() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const initial = (["A", "B", "C"].includes(params.get("policy") ?? "") ? params.get("policy") : "B") as Policy;
  const [policy, setPolicy] = useState<Policy>(initial);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.summary(policy).then(setData).catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [policy]);

  function select(p: Policy) {
    setPolicy(p);
    router.replace(`${pathname}?policy=${p}`, { scroll: false });
  }
  function inspect(c: CaseRef, p: Policy) {
    router.push(`/review?proposal=${encodeURIComponent(c.proposal_id)}&policy=${p}&from=false_clear`);
  }

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading label="Computing policy trade-offs from the stored run…" />;
  const sel = data.policies.find((p) => p.policy === policy) ?? data.policies[0];
  const base = data.policies.find((p) => p.policy === "A");
  if (!sel) return <ErrorBox error="No policy data." />;
  const delta = sel.budget_status.delta_vs_a;
  const ai = data.agreement.ai_human;
  const hh = data.agreement.human_human;

  return (
    <Container>
      <PageHead eyebrow="01 · Policy Lab / Cycle 1 AI Pilot Loop" title="Which AI grades need a professor’s second look?"
        sub="Ten synthetic memos, twenty AI-scored decisions, one stored run. Switch policies to replay the same run."
        action={<p className="font-mono text-[11px] text-ink-400">{data.run_provenance_label} · rubric <Hash value={data.run.rubric_sha256} /></p>} />
      <DeltaStrip items={[
        { label: "Deep review load", value: `${sel.cases_routed_deep_review}/${sel.denominator}`,
          note: `${sel.budget_status.load_pct.toFixed(0)}% · ${sel.budget_status.over_budget ? "over" : "within"} ${sel.budget_status.budget_pct.toFixed(0)}% budget`,
          tone: sel.budget_status.over_budget ? "cost" : "neutral" },
        { label: "Consequential caught", value: `${sel.consequential_disagreements_caught}/${sel.consequential_disagreements_total}`,
          note: delta && policy !== "A" ? `+${delta.extra_catches} vs. Policy A for +${delta.extra_reviews} reviews` : "Baseline policy", tone: "gain" },
        { label: "Inflationary false clears", value: String(sel.inflationary_false_clears_count),
          note: base && policy !== "A" ? `Policy A misses ${base.inflationary_false_clears_count}` : "AI cleared it; reference says Does Not Meet",
          tone: sel.inflationary_false_clears_count ? "risk" : "gain" },
        { label: "AI vs. human α", value: fmt(ai.krippendorff_alpha_ordinal), note: `Human ceiling ${fmt(hh.krippendorff_alpha_ordinal)}`, tone: "neutral" },
      ]} />
      {base && sel.policy !== "A" ? <PolicyDiffStrip base={base} sel={sel} /> : (
        <p className="border-y border-ink-200 py-3 text-[13px] text-ink-600">Policy A is the baseline. Select B or C to see the trade-off against it.</p>
      )}
      <PolicyComparisonTable policies={data.policies} selected={policy} definition={data.consequential_disagreement_definition}
        onSelect={select} onInspect={inspect} />
      <p className="-mt-6 max-w-3xl text-[12px] leading-relaxed text-ink-400">
        Recall and consequential precision share one numerator (consequential disagreements caught). Policy B’s extra catches
        come from its combined rule set—blind Critic disagreement plus entailment NO—not from the Critic alone; no ablation was run.
        Signal diagnostic: the Critic’s own flags ({data.critic.critic_flags}) overlap {data.critic.critic_consequential_caught}/{data.critic.consequential_total} consequential disagreements.
      </p>
      <HeldoutCard authored={sel} />
      <AgreementPanel agreement={data.agreement} />
      <DiagnosticProbesCard probes={data.probes} patternRows={data.pattern_counts.rows} patternNote={data.pattern_counts.note}
        patternSource={data.pattern_counts.source} />
      <PreflightMismatchBanner items={data.preflight_mismatches} />
      <NextNav prev={{ href: "/walkthrough", label: "Guided walkthrough" }} next={{ href: `/review?policy=${policy}`, label: "Inspect the missed case in Faculty Review" }} />
    </Container>
  );
}

export default function LabPage() {
  return <Suspense fallback={<Loading />}><PolicyLab /></Suspense>;
}
