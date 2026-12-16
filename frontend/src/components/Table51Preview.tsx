"use client";

import { useState } from "react";
import type { ConfirmedTrace, Placeholder, Table51 } from "@/lib/api";
import ProvenanceDrawer from "@/components/ProvenanceDrawer";
import { LEVEL_SHORT } from "@/lib/api";

function Human({ p }: { p: Placeholder }) {
  return <span className="font-serif text-[14px] italic text-ink-400">{p.placeholder}</span>;
}

export default function Table51Preview({ table, action, term, traces }: { table: Table51; action?: React.ReactNode; term?: string | null; traces?: ConfirmedTrace[] }) {
  const ind = table.indirect_measure;
  const [open, setOpen] = useState(false);
  const n = traces?.length ?? 0;
  return (
    <section aria-labelledby="t51-h">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="t51-h" className="font-serif text-xl font-medium">{table.title}</h2>
          <p className="mt-1 text-[13px] text-ink-600">{table.learning_goal_code}: {table.learning_goal_text}</p>
          {table.decision_progress ? (
            <p className="tabular mt-1 font-mono text-[11px] text-ink-400">
              {table.decision_progress.confirmed_count} confirmed · {table.decision_progress.pending_count} pending · {table.decision_progress.eligible_count} eligible decisions
            </p>
          ) : null}
          {traces ? (n > 0
            ? <button type="button" className="link mt-2 text-[13px]" onClick={() => setOpen(true)}>Trace to source evidence ({n}) →</button>
            : <p className="mt-2 text-[12px] text-ink-400">No confirmed decisions yet. Record one in <a className="link" href="/review">Faculty Review</a> to trace it back to the student’s sentences.</p>) : null}
        </div>
        {action}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[1240px] border-y border-ink-200">
          <thead className="border-b border-ink-200">
            <tr>
              <th className="th">Criterion</th>
              <th className="th">Measure 1 · {term ?? "Current cycle"} baseline<span className="block normal-case tracking-normal text-ink-400">confirmed decisions only</span></th>
              <th className="th bg-paper-200">Measure 2 · Next cohort remeasurement</th>
              <th className="th bg-paper-200">Faculty Interpretation</th>
              <th className="th bg-paper-200">Curricular Action</th>
              <th className="th bg-paper-200">Closing the Loop / 2nd Measure</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200">
            {table.rows.map((r) => {
              const d = r.direct_results;
              return (
                <tr key={r.criterion_id}>
                  <td className="td w-[18%]"><div className="text-ink-950">{r.criterion_id} · {r.criterion_title}</div><div className="text-[12px] text-ink-400">Benchmark: {LEVEL_SHORT[r.benchmark_level]}</div></td>
                  <td className="td w-[28%]">
                    {d.status === "NOT_ASSESSED" ? (
                      <p className="text-[13px] text-ink-600">Not assessed — {d.reason}</p>
                    ) : d.status === "PENDING_FACULTY_CONFIRMATION" ? (
                      <div><p className="text-[13px] font-medium text-ochre-700">Pending faculty confirmation</p><p className="tabular text-[12px] text-ink-400">0 confirmed ({d.pending_count ?? d.cohort_n} pending · {d.eligible_count ?? d.cohort_n} eligible decisions) · AI proposals are never shown as results</p></div>
                    ) : (
                      <div>
                        <p className="tabular font-serif text-[16px] text-ink-950">
                          {d.meeting_benchmark_n} of {d.confirmed_count ?? d.confirmed_n} confirmed at or above {LEVEL_SHORT[r.benchmark_level]}
                        </p>
                        <p className="tabular text-[12px] text-ochre-700">({d.pending_count ?? d.pending_n} pending · {d.eligible_count ?? d.cohort_n} eligible decisions){d.status === "PARTIAL" ? " · not a program result until complete" : ""}</p>
                        <p className="tabular font-mono text-[11px] text-ink-600">{(["DOES_NOT_MEET", "MEETS", "EXCEEDS"] as const).map((l) => `${LEVEL_SHORT[l]} ${d.level_counts?.[l] ?? 0}`).join(" · ")}</p>
                      </div>
                    )}
                    <p className="mt-1 text-[11px] text-ink-400">{r.direct_measure}</p>
                  </td>
                  <td className="td bg-paper-200">
                    <span className="font-serif text-[14px] italic text-ink-400">Awaiting intervention &amp; second run</span>
                    <span className="mt-1 block font-mono text-[10px] text-ink-400">same rubric · same sampling · comparability judged by faculty</span>
                  </td>
                  <td className="td bg-paper-200"><Human p={r.faculty_interpretation} /></td>
                  <td className="td bg-paper-200"><Human p={r.curricular_action} /></td>
                  <td className="td bg-paper-200"><Human p={{ ...r.closing_the_loop, placeholder: "Awaiting Second Measurement" }} /></td>
                </tr>
              );
            })}
            {ind ? (
              <tr>
                <td className="td"><div className="text-ink-950">Indirect measure</div><div className="text-[12px] text-ink-400">Separate denominator</div></td>
                <td className="td">
                  <p className="text-[13px] text-ink-950">{ind.instrument}</p>
                  <p className="tabular font-mono text-[12px] text-ink-800">{ind.agree_or_strongly_agree}/{ind.respondents} agree ({Math.round((100 * ind.agree_or_strongly_agree) / ind.respondents)}%)</p>
                  <p className="text-[12px] text-ink-400">{ind.denominator_note}</p>
                </td>
                <td className="td bg-paper-200" colSpan={4}><span className="font-serif text-[14px] italic text-ink-400">Faculty to Complete</span></td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-1 text-[11px] text-ink-400">{table.notes.map((n) => <li key={n}>— {n}</li>)}</ul>
      {traces ? <ProvenanceDrawer traces={traces} open={open} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}
