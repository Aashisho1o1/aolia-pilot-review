"use client";

import { AlertTriangle, ArrowRight, Info } from "lucide-react";
import type { CaseRef, Policy, PolicyRow } from "@/lib/api";
import { pct } from "./ui";

interface Props {
  policies: PolicyRow[];
  selected: Policy;
  definition: string;
  onSelect: (p: Policy) => void;
  onInspect: (c: CaseRef, policy: Policy) => void;
}

export default function PolicyComparisonTable({ policies, selected, definition, onSelect, onInspect }: Props) {
  return (
    <section className="card" aria-labelledby="policy-h">
      <div className="card-h flex items-center justify-between">
        <h2 id="policy-h">Policies</h2>
        <span className="flex items-center gap-1 text-xs font-normal text-slate-500" title={definition}>
          <Info className="h-3.5 w-3.5" aria-hidden /> definition
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Policy</th>
              <th className="th">Review load</th>
              <th className="th" title={definition}>Caught</th>
              <th className="th">Precision</th>
              <th className="th">Missed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {policies.map((p) => {
              const isSel = p.policy === selected;
              return (
                <tr key={p.policy} className={isSel ? "bg-indigo-50/60" : "hover:bg-slate-50"}>
                  <td className="td w-[34%]">
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="radio" name="policy" className="mt-1 accent-indigo-700" checked={isSel} onChange={() => onSelect(p.policy)} />
                      <span>
                        <span className="font-semibold">Policy {p.policy}</span>
                        {p.policy === "B" ? <span className="ml-1 text-xs text-slate-500">(default)</span> : null}
                        <span className="block text-xs text-slate-500">{p.description}</span>
                      </span>
                    </label>
                  </td>
                  <td className="td">
                    <div className="font-mono text-sm">{p.cases_routed_deep_review} of {p.denominator}</div>
                    <div className="mt-1 h-1 w-32 rounded-full bg-slate-100" aria-hidden>
                      <div className={`h-1 rounded-full ${p.over_flag_budget ? "bg-amber-600" : "bg-indigo-700"}`} style={{ width: `${Math.min(100, p.flag_budget_pct)}%` }} />
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {p.flag_budget_pct.toFixed(0)}% of items
                      {p.over_flag_budget ? (
                        <span className="ml-1 inline-flex items-center gap-0.5 font-medium text-amber-700">
                          <AlertTriangle className="h-3 w-3" aria-hidden /> over {p.flag_budget_threshold_pct}% budget
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="td font-mono">
                    {p.consequential_disagreements_caught}/{p.consequential_disagreements_total}
                    <span className="ml-1 text-slate-500">({pct(p.recall)})</span>
                  </td>
                  <td className="td font-mono">
                    {p.precision_numerator}/{p.cases_routed_deep_review}
                    <span className="ml-1 text-slate-500">({pct(p.precision)})</span>
                  </td>
                  <td className="td">
                    {p.false_clears.length === 0 ? (
                      <span className="text-sm text-emerald-700">none</span>
                    ) : (
                      <div className="flex flex-col items-start gap-1">
                        {p.false_clears.map((c, i) => (
                          <button key={c.proposal_id} type="button" onClick={() => onInspect(c, p.policy)}
                            className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-xs ${i === 0 ? "bg-rose-700 text-white hover:bg-rose-800" : "bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200 hover:bg-rose-100"}`}>
                            {i === 0 ? `Inspect` : `${c.anon_code} ${c.criterion_id}`}
                            {i === 0 ? <span className="font-normal opacity-80">{c.anon_code} {c.criterion_id}</span> : null}
                            <ArrowRight className="h-3 w-3" aria-hidden />
                          </button>
                        ))}
                      </div>
                    )}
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
