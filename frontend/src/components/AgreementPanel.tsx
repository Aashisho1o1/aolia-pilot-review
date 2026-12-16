import type { AgreementBlock, Summary } from "@/lib/api";
import { LEVEL_SHORT } from "@/lib/api";
import { Pill, fmt, pct } from "./ui";

function ci(c: { low: number | null; high: number | null }) {
  return c.low === null || c.high === null ? "CI n/a" : `95% CI [${c.low.toFixed(2)}, ${c.high.toFixed(2)}]`;
}

function MetricCard({ block, emphasis }: { block: AgreementBlock; emphasis: "ai" | "human" }) {
  return (
    <div className={`rounded-lg border p-4 ${emphasis === "ai" ? "border-indigo-200 bg-indigo-50/40" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">{emphasis === "ai" ? "AI vs. Human Reference" : "Human vs. Human Ceiling"}</h3>
        <Pill tone={block.provenance_label === "BLIND_PEER_RATERS" ? "emerald" : "amber"}>{block.provenance_label}</Pill>
      </div>
      <p className="mt-0.5 text-xs text-slate-500">{block.label}</p>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">Ordinal α</dt>
          <dd className="font-mono text-2xl font-semibold">{fmt(block.krippendorff_alpha_ordinal)}</dd>
          <dd className="text-[11px] text-slate-500">{ci(block.alpha_ci95)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">Linear weighted κ</dt>
          <dd className="font-mono text-2xl font-semibold">{fmt(block.weighted_kappa_linear)}</dd>
          <dd className="text-[11px] text-slate-500">{ci(block.kappa_ci95)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">Exact agreement</dt>
          <dd className="font-mono text-2xl font-semibold">{pct(block.exact_agreement)}</dd>
          <dd className="text-[11px] text-slate-500">
            n = {block.n_pairs} pairs{block.abstentions_excluded ? ` (+${block.abstentions_excluded} abstention excluded)` : ""}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export default function AgreementPanel({ agreement }: { agreement: Summary["agreement"] }) {
  const cm = agreement.confusion_matrix;
  const isCrossing = (r: string, c: string) => cm.threshold_crossings.some((x) => x.scorer === r && x.reference === c);
  return (
    <section className="card" aria-labelledby="agree-h">
      <h2 id="agree-h" className="card-h">Agreement</h2>
      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_1fr_auto]">
        <MetricCard block={agreement.ai_human} emphasis="ai" />
        <MetricCard block={agreement.human_human} emphasis="human" />
        <div>
          <h3 className="mb-1 text-xs font-semibold text-slate-700">Confusion matrix</h3>
          <p className="mb-2 text-[11px] text-slate-500">Rows: Scorer · Columns: adjudicated reference</p>
          <table className="border-collapse text-xs">
            <thead>
              <tr>
                <th className="p-1" />
                {cm.columns.map((c) => <th key={c} className="p-1 text-center font-medium text-slate-500">{LEVEL_SHORT[c]}</th>)}
              </tr>
            </thead>
            <tbody>
              {cm.rows.map((r) => (
                <tr key={r}>
                  <th className="p-1 pr-2 text-right font-medium text-slate-500">{LEVEL_SHORT[r]}</th>
                  {cm.columns.map((c) => {
                    const v = cm.matrix[r]?.[c] ?? 0;
                    const diag = r === c;
                    const cross = isCrossing(r, c);
                    return (
                      <td key={c} className={`h-9 w-14 border border-slate-200 text-center font-mono text-sm ${cross && v ? "bg-rose-100 font-semibold text-rose-800" : diag && v ? "bg-emerald-50 text-emerald-900" : v ? "bg-slate-50" : "text-slate-300"}`}
                        title={cross ? `Crosses the ${cm.benchmark} benchmark` : undefined}>
                        {v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-rose-700">Shaded rose = crosses the {LEVEL_SHORT[cm.benchmark]} benchmark</p>
        </div>
      </div>
    </section>
  );
}
