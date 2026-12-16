import type { AgreementBlock, Summary } from "@/lib/api";
import { LEVEL_SHORT } from "@/lib/api";
import { Pill, fmt, pct } from "./ui";

const ci = (c: { low: number | null; high: number | null }) =>
  c.low === null || c.high === null ? "CI n/a" : `95% CI ${c.low.toFixed(2)} – ${c.high.toFixed(2)}`;

function Block({ block, title }: { block: AgreementBlock; title: string }) {
  return (
    <div className="surface p-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-serif text-[16px] font-medium">{title}</h3>
        <Pill tone={block.provenance_label === "BLIND_PEER_RATERS" ? "moss" : "ochre"}>{block.provenance_label}</Pill>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-4">
        <div><dt className="eyebrow">Ordinal α</dt><dd className="tabular mt-1 font-serif text-2xl text-ink-950">{fmt(block.krippendorff_alpha_ordinal)}</dd><dd className="text-[11px] text-ink-400">{ci(block.alpha_ci95)}</dd></div>
        <div><dt className="eyebrow">Weighted κ</dt><dd className="tabular mt-1 font-serif text-2xl text-ink-950">{fmt(block.weighted_kappa_linear)}</dd><dd className="text-[11px] text-ink-400">{ci(block.kappa_ci95)}</dd></div>
        <div><dt className="eyebrow">Exact</dt><dd className="tabular mt-1 font-serif text-2xl text-ink-950">{pct(block.exact_agreement)}</dd>
          <dd className="text-[11px] text-ink-400">n = {block.n_pairs}{block.abstentions_excluded ? ` (+${block.abstentions_excluded} abstention)` : ""}</dd></div>
      </dl>
    </div>
  );
}

export default function AgreementPanel({ agreement }: { agreement: Summary["agreement"] }) {
  const cm = agreement.confusion_matrix;
  const crossing = (r: string, c: string) => cm.threshold_crossings.some((x) => x.scorer === r && x.reference === c);
  return (
    <section aria-labelledby="agree-h">
      <h2 id="agree-h" className="font-serif text-xl font-medium">Agreement against the human ceiling</h2>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_auto]">
        <Block block={agreement.ai_human} title="AI vs. Human Reference" />
        <Block block={agreement.human_human} title="Human vs. Human Ceiling" />
        <div className="surface p-5">
          <h3 className="font-serif text-[16px] font-medium">Confusion matrix</h3>
          <p className="mt-1 text-[11px] text-ink-400">Rows: AI (code-computed) · Columns: reference</p>
          <table className="mt-3 text-[12px]">
            <thead className="border-b border-ink-200">
              <tr><th className="p-1.5" />{cm.columns.map((c) => <th key={c} className="p-1.5 text-right font-mono text-[10px] font-normal uppercase text-ink-400">{LEVEL_SHORT[c]}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-ink-200">
              {cm.rows.map((r) => (
                <tr key={r}>
                  <th className="p-1.5 pr-3 text-left font-normal text-ink-600">{LEVEL_SHORT[r]}</th>
                  {cm.columns.map((c) => {
                    const v = cm.matrix[r]?.[c] ?? 0;
                    const x = crossing(r, c) && v > 0;
                    return (
                      <td key={c} title={x ? `Crosses the ${LEVEL_SHORT[cm.benchmark]} benchmark` : undefined}
                        className={`tabular w-14 p-1.5 text-right font-mono ${x ? "bg-vermilion-50 font-medium text-vermilion-600" : v ? "text-ink-950" : "text-ink-300"}`}>{v}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-vermilion-600">Shaded = crosses the {LEVEL_SHORT[cm.benchmark]} benchmark</p>
        </div>
      </div>
    </section>
  );
}
