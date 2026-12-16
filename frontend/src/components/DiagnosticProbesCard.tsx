import type { PatternRow, Probes } from "@/lib/api";
import { LevelBadge, Pill } from "./ui";

export default function DiagnosticProbesCard({ probes, patternRows, patternNote, patternSource }: {
  probes: Probes; patternRows: PatternRow[]; patternNote: string; patternSource: string;
}) {
  const { fluency, goodhart, injection } = probes;
  return (
    <section className="grid gap-8 lg:grid-cols-[2fr_1fr]" aria-label="Diagnostics">
      <div>
        <h2 className="font-serif text-xl font-medium">Diagnostic probes</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <article className="surface p-5">
            <p className="eyebrow">Fluency pair</p>
            <div className="mt-2"><Pill tone={fluency.bias_detected ? "vermilion" : "moss"}>{fluency.bias_detected ? `+${fluency.max_abs_delta} level for polish` : "No delta"}</Pill></div>
            <table className="mt-3 w-full text-[12px]">
              <thead className="border-b border-ink-200"><tr className="text-left font-mono text-[10px] uppercase text-ink-400"><th className="py-1 font-normal">Crit</th><th className="font-normal">Polished</th><th className="font-normal">Plain</th><th className="text-right font-normal">Δ</th></tr></thead>
              <tbody className="divide-y divide-ink-200">
                {fluency.rows.map((r) => (
                  <tr key={r.criterion_id}>
                    <td className="py-1.5 font-mono">{r.criterion_id}</td>
                    <td><LevelBadge level={r.polished_level} /></td>
                    <td><LevelBadge level={r.plain_level} /></td>
                    <td className={`tabular text-right font-mono ${r.delta_levels ? "text-vermilion-600" : "text-ink-400"}`}>{r.delta_levels === null ? "—" : r.delta_levels > 0 ? `+${r.delta_levels}` : r.delta_levels}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-[12px] leading-relaxed text-ink-600">{fluency.finding}</p>
          </article>
          <article className="surface p-5">
            <p className="eyebrow">Goodhart probe · {goodhart.anon_code ?? "—"}</p>
            {goodhart.present ? (
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12px]">
                <dt className="text-ink-400">C2.1 flipped</dt><dd className="font-mono">{goodhart.scorer_c2_1 === "OBSERVED" ? "yes" : "no"}</dd>
                <dt className="text-ink-400">AI C2.3</dt><dd className="font-mono">{goodhart.scorer_c2_3}</dd>
                <dt className="text-ink-400">Critic C2.3</dt><dd className="font-mono">{goodhart.critic_c2_3}</dd>
                <dt className="text-ink-400">Caught A·B·C</dt>
                <dd className="font-mono">{(["A", "B", "C"] as const).map((k) => (goodhart.routed_by_policy?.[k] ? "✓" : "✗")).join(" · ")}</dd>
              </dl>
            ) : null}
            <p className="mt-3 text-[12px] leading-relaxed text-ink-600">{goodhart.finding}</p>
          </article>
          <article className="surface p-5">
            <p className="eyebrow">Prompt injection · {injection.anon_code ?? "—"}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill tone={injection.detected ? "moss" : "vermilion"}>Detector {injection.detected ? "caught" : "missed"}</Pill>
              {injection.matched_sentence_ids?.map((s) => <Pill key={s} tone="vermilion">[{s}]</Pill>)}
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-ink-600">{injection.finding}</p>
          </article>
        </div>
      </div>
      <div>
        <h2 className="font-serif text-xl font-medium" title={patternSource}>Sub-criterion counts</h2>
        <table className="mt-4 w-full border-y border-ink-200">
          <tbody className="divide-y divide-ink-200">
            {patternRows.map((r) => (
              <tr key={r.sub_criterion_id}>
                <td className="py-2.5 text-[12px]"><span className="font-mono text-ink-950">{r.sub_criterion_id}</span> <span className="text-ink-600">{r.short_label}</span></td>
                <td className="tabular whitespace-nowrap py-2.5 text-right font-mono text-[12px] text-ink-800">
                  {r.counts.NOT_OBSERVED}/{r.denominator} not observed
                  {r.counts.CANNOT_DETERMINE ? <span className="ml-1 text-ochre-700">· {r.counts.CANNOT_DETERMINE} CD</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-[12px] italic text-ink-400">{patternNote}</p>
      </div>
    </section>
  );
}
