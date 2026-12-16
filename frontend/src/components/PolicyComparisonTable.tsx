"use client";

import { Info } from "lucide-react";
import type { CaseRef, Policy, PolicyRow } from "@/lib/api";
import { pct } from "./ui";

interface Props {
  policies: PolicyRow[];
  selected: Policy;
  definition: string;
  onSelect: (p: Policy) => void;
  onInspect: (c: CaseRef, policy: Policy) => void;
}

const NAMES: Record<Policy, string> = { A: "Deterministic guards only", B: "Guards + blind Critic + entailment", C: "B + self-consistency" };

export default function PolicyComparisonTable({ policies, selected, definition, onSelect, onInspect }: Props) {
  return (
    <section aria-labelledby="policy-h">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="policy-h" className="font-serif text-xl font-medium">Review policies</h2>
        <span className="flex items-center gap-1 text-[12px] text-sumi-400" title={definition}>
          <Info className="h-3.5 w-3.5" aria-hidden /> What counts as consequential
        </span>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[820px] border-y border-sumi-200">
          <thead className="border-b border-sumi-200">
            <tr>
              <th className="th">Review policy</th>
              <th className="th text-right">Deep review (of 20 decisions)</th>
              <th className="th text-right">Consequential caught (recall)</th>
              <th className="th text-right" title="Consequential disagreements caught ÷ routed items (same numerator as recall)">Consequential precision</th>
              <th className="th text-right">Inflationary false clears missed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sumi-200">
            {policies.map((p) => {
              const isSel = p.policy === selected;
              const first = p.false_clears[0];
              return (
                <tr key={p.policy} className={isSel ? "bg-washi-50" : ""}>
                  <td className="td w-[34%]">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input type="radio" name="policy" className="mt-1 accent-ai-600" checked={isSel} onChange={() => onSelect(p.policy)} />
                      <span>
                        <span className={`font-medium ${isSel ? "text-sumi-950" : "text-sumi-800"}`}>Policy {p.policy}</span>
                        <span className="text-sumi-600"> · {NAMES[p.policy]}</span>
                        <span className="mt-1 block text-[12px] leading-relaxed text-sumi-400">{p.description}</span>
                      </span>
                    </label>
                  </td>
                  <td className="td text-right">
                    <div className="tabular font-serif text-lg text-sumi-950">{p.cases_routed_deep_review}<span className="text-sumi-400">/{p.denominator}</span></div>
                    <div className={`text-[12px] ${p.budget_status.over_budget ? "text-kincha-700" : "text-sumi-400"}`}>
                      {p.budget_status.load_pct.toFixed(0)}% · {p.budget_status.over_budget ? `over ${p.budget_status.budget_pct.toFixed(0)}% budget` : `within ${p.budget_status.budget_pct.toFixed(0)}% budget`}
                    </div>
                    {p.dominance_note ? <div className="ml-auto mt-1 max-w-[220px] text-[12px] text-kincha-700">Dominated by {p.dominated_by}: {p.dominance_note}</div> : null}
                  </td>
                  <td className="td text-right">
                    <div className="tabular font-serif text-lg text-sumi-950">{p.consequential_disagreements_caught}<span className="text-sumi-400">/{p.consequential_disagreements_total}</span></div>
                    <div className="text-[12px] text-sumi-400">{pct(p.recall)}</div>
                  </td>
                  <td className="td text-right">
                    <div className="tabular font-serif text-lg text-sumi-950">{p.consequential_precision_num}<span className="text-sumi-400">/{p.consequential_precision_den}</span></div>
                    <div className="text-[12px] text-sumi-400">{pct(p.consequential_precision)}</div>
                    <div className="tabular text-[11px] text-sumi-400" title="Routed items where the AI differs from the reference at all ÷ routed items">
                      {p.any_disagreement_yield_num}/{p.any_disagreement_yield_den} any disagreement
                    </div>
                  </td>
                  <td className="td text-right">
                    {p.inflationary_false_clears_count === 0 || !first ? (
                      <span className="text-[13px] text-matcha-700">None</span>
                    ) : (
                      <button type="button" onClick={() => onInspect(first, p.policy)}
                        className="text-[13px] font-medium text-shu-600 underline decoration-shu-600/40 underline-offset-4 hover:decoration-shu-600">
                        {p.inflationary_false_clears_count} missed — Inspect {first.anon_code} <span className="whitespace-nowrap">{first.criterion_id} →</span>
                      </button>
                    )}
                    {p.false_clears.length > 1 ? (
                      <div className="mt-1 font-mono text-[11px] text-sumi-400">{p.false_clears.slice(1).map((c) => `${c.anon_code} ${c.criterion_id}`).join(" · ")}</div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
