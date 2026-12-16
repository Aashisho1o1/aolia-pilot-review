import { Lock } from "lucide-react";
import type { Placeholder, Table51 } from "@/lib/api";
import { LEVEL_SHORT } from "@/lib/api";

function Locked({ p }: { p: Placeholder }) {
  return (
    <div className="flex min-h-[64px] items-center justify-center gap-1 rounded border border-dashed border-slate-300 bg-slate-50 text-xs font-medium text-slate-500">
      <Lock className="h-3 w-3" aria-hidden /> {p.placeholder}
    </div>
  );
}

export default function Table51Preview({ table }: { table: Table51 }) {
  const ind = table.indirect_measure;
  return (
    <section className="card" aria-labelledby="t51-h">
      <div className="card-h">
        <h2 id="t51-h">{table.title}</h2>
        <p className="mt-0.5 text-xs font-normal text-slate-500">{table.learning_goal_code}: {table.learning_goal_text}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px]">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Criterion</th>
              <th className="th">Direct measure results (confirmed only)</th>
              <th className="th">Indirect measure fixture (separate denominator)</th>
              <th className="th">Faculty interpretation</th>
              <th className="th">Curricular action / intervention</th>
              <th className="th">Second measurement / closing the loop</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {table.rows.map((r, idx) => {
              const d = r.direct_results;
              return (
                <tr key={r.criterion_id}>
                  <td className="td w-[16%]"><div className="font-medium">{r.criterion_id} · {r.criterion_title}</div><div className="text-xs text-slate-500">Benchmark: {LEVEL_SHORT[r.benchmark_level]}</div></td>
                  <td className="td w-[24%]">
                    {d.status === "NOT_ASSESSED" ? (
                      <p className="text-xs text-slate-600">Not assessed — {d.reason}</p>
                    ) : d.status === "PENDING_FACULTY_CONFIRMATION" ? (
                      <div><p className="text-sm font-medium text-amber-700">Pending Faculty Confirmation</p><p className="text-xs text-slate-500">0 of {d.cohort_n} confirmed · AI proposals are not shown as results</p></div>
                    ) : (
                      <div>
                        <p className="text-sm font-semibold">{d.display}{d.meeting_benchmark_pct !== null && d.meeting_benchmark_pct !== undefined ? ` (${d.meeting_benchmark_pct}%)` : ""}</p>
                        <p className="font-mono text-xs text-slate-600">
                          {(["DOES_NOT_MEET", "MEETS", "EXCEEDS"] as const).map((l) => `${LEVEL_SHORT[l]} ${d.level_counts?.[l] ?? 0}`).join(" · ")}
                        </p>
                        <p className="text-xs text-slate-500">{d.confirmed_n} of {d.cohort_n} confirmed · {d.pending_n} pending</p>
                      </div>
                    )}
                    <p className="mt-1 text-[11px] text-slate-400">{r.direct_measure}</p>
                  </td>
                  <td className="td w-[18%] text-xs">
                    {ind && idx === 0 ? (
                      <div>
                        <p className="font-medium">{ind.instrument}</p>
                        <p className="font-mono">{ind.agree_or_strongly_agree}/{ind.respondents} agree ({Math.round((100 * ind.agree_or_strongly_agree) / ind.respondents)}%)</p>
                        <p className="text-slate-500">{ind.denominator_note}</p>
                      </div>
                    ) : <span className="text-slate-400">(goal-level; see first row)</span>}
                  </td>
                  <td className="td"><Locked p={r.faculty_interpretation} /></td>
                  <td className="td"><Locked p={r.curricular_action} /></td>
                  <td className="td"><Locked p={r.closing_the_loop} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="list-inside list-disc border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
        {table.notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </section>
  );
}
