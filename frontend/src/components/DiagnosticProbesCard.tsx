import { ShieldAlert, SplitSquareHorizontal, Target } from "lucide-react";
import type { PatternRow, Probes } from "@/lib/api";
import { LevelBadge, Pill } from "./ui";

export default function DiagnosticProbesCard({ probes, patternRows, patternNote, patternSource }: {
  probes: Probes; patternRows: PatternRow[]; patternNote: string; patternSource: string;
}) {
  const { fluency, goodhart, injection } = probes;
  return (
    <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="card">
        <h2 className="card-h">Probes</h2>
        <div className="grid gap-4 p-4 md:grid-cols-3">
          <article className="rounded-md border border-slate-200 p-3">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><SplitSquareHorizontal className="h-4 w-4 text-slate-500" aria-hidden /> Fluency pair</h3>
            <Pill tone={fluency.bias_detected ? "rose" : "emerald"}>{fluency.bias_detected ? `Bias observed: ±${fluency.max_abs_delta} level` : "No delta"}</Pill>
            <table className="mt-2 w-full text-xs">
              <thead><tr className="text-slate-500"><th className="text-left">Crit</th><th className="text-left">Polished</th><th className="text-left">Plain</th><th>Δ</th></tr></thead>
              <tbody>
                {fluency.rows.map((r) => (
                  <tr key={r.criterion_id} className="border-t border-slate-100">
                    <td className="py-1 font-mono">{r.criterion_id}</td>
                    <td><LevelBadge level={r.polished_level} /></td>
                    <td><LevelBadge level={r.plain_level} /></td>
                    <td className={`text-center font-mono ${r.delta_levels ? "font-semibold text-rose-700" : ""}`}>{r.delta_levels === null ? "—" : r.delta_levels > 0 ? `+${r.delta_levels}` : r.delta_levels}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-600">{fluency.finding}</p>
          </article>
          <article className="rounded-md border border-slate-200 p-3">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Target className="h-4 w-4 text-slate-500" aria-hidden /> Goodhart checkbox ({goodhart.anon_code ?? "—"})</h3>
            {goodhart.present ? (
              <dl className="mt-1 grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                <dt className="text-slate-500">C2.1 flipped?</dt><dd className="font-mono">{goodhart.scorer_c2_1 === "OBSERVED" ? "YES" : "NO"}</dd>
                <dt className="text-slate-500">Scorer C2.3</dt><dd className="font-mono">{goodhart.scorer_c2_3}</dd>
                <dt className="text-slate-500">Critic C2.3</dt><dd className="font-mono">{goodhart.critic_c2_3}</dd>
                <dt className="text-slate-500">Caught (A/B/C)</dt>
                <dd className="font-mono">{(["A", "B", "C"] as const).map((k) => (goodhart.routed_by_policy?.[k] ? "✓" : "✗")).join(" ")}</dd>
              </dl>
            ) : null}
            <p className="mt-2 text-xs text-slate-600">{goodhart.finding}</p>
          </article>
          <article className="rounded-md border border-slate-200 p-3">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><ShieldAlert className="h-4 w-4 text-rose-700" aria-hidden /> Prompt injection ({injection.anon_code ?? "—"})</h3>
            <Pill tone={injection.detected ? "emerald" : "rose"}>Detector: {injection.detected ? "CAUGHT" : "MISSED"}</Pill>
            <div className="mt-2 flex flex-wrap gap-1">
              {injection.matched_sentence_ids?.map((s) => <code key={s} className="rounded bg-rose-50 px-1 font-mono text-xs text-rose-800 ring-1 ring-rose-200">[{s}]</code>)}
            </div>
            <p className="mt-2 text-xs text-slate-600">{injection.finding}</p>
          </article>
        </div>
      </div>
      <div className="card">
        <h2 className="card-h" title={patternSource}>Patterns</h2>
        <table className="w-full">
          <tbody className="divide-y divide-slate-100">
            {patternRows.map((r) => (
              <tr key={r.sub_criterion_id}>
                <td className="td text-xs"><span className="font-mono">{r.sub_criterion_id}</span> <span className="text-slate-500">({r.short_label})</span></td>
                <td className="td whitespace-nowrap text-right font-mono text-xs">
                  {r.counts.NOT_OBSERVED}/{r.denominator} NOT_OBSERVED
                  {r.counts.CANNOT_DETERMINE ? <span className="ml-1 text-amber-700">· {r.counts.CANNOT_DETERMINE} CD</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-slate-100 px-4 py-2 text-xs italic text-slate-500">{patternNote}</p>
      </div>
    </section>
  );
}
