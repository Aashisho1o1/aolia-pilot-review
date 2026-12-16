import type { LedgerEvent, PolicyRow, Verification } from "@/lib/api";
import { LEVEL_SHORT } from "@/lib/api";

/* Reusable before → after primitives. Every change on screen is shown as a visible transition, never as prose alone. */

type Outcome = "override" | "confirm" | "reference";

/** AI level → human level. Overrides strike the AI level through; confirmations stay in moss. */
export function LevelDiffPill({ from, to, outcome, toLabel }: { from: string | null | undefined; to: string | null | undefined; outcome: Outcome; toLabel?: string }) {
  const changed = !!from && !!to && from !== to;
  const label = toLabel ?? (outcome === "confirm" ? "Confirmed" : outcome === "reference" ? "Reference" : "Faculty");
  const toCls = changed
    ? "border-vermilion-600 bg-vermilion-50 text-vermilion-600 font-medium"
    : "border-moss-700 bg-moss-50 text-moss-700 font-medium";
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-[12px]" aria-label={`AI ${LEVEL_SHORT[from ?? ""] ?? "—"} to ${label} ${LEVEL_SHORT[to ?? ""] ?? "—"}`}>
      <span className={`rounded-[2px] border border-ink-300 bg-paper-50 px-2 py-0.5 text-ink-600 ${changed ? "line-through decoration-ink-400" : ""}`}>
        AI: {LEVEL_SHORT[from ?? ""] ?? "—"}
      </span>
      <span className="font-mono text-ink-400" aria-hidden>→</span>
      <span className={`rounded-[2px] border px-2 py-0.5 ${toCls}`}>{label}: {LEVEL_SHORT[to ?? ""] ?? "—"}</span>
    </span>
  );
}

function Signed({ n, unit, good }: { n: number; unit: string; good: boolean }) {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "±";
  return <span className={`font-mono text-[12px] font-medium ${n === 0 ? "text-ink-400" : good ? "text-moss-700" : "text-ochre-700"}`}>{sign}{Math.abs(n)} {unit}</span>;
}

/** Baseline (Policy A) → selected policy, with signed deltas: cost in ochre, gains in moss. */
export function PolicyDiffStrip({ base, sel }: { base: PolicyRow; sel: PolicyRow }) {
  const reviews = sel.cases_routed_deep_review - base.cases_routed_deep_review;
  const catches = sel.consequential_disagreements_caught - base.consequential_disagreements_caught;
  const clears = sel.inflationary_false_clears_count - base.inflationary_false_clears_count;
  const bs = sel.budget_status;
  const rows: { label: string; from: string; to: string; delta: React.ReactNode }[] = [
    { label: "Deep review load", from: `${base.cases_routed_deep_review}`, to: `${sel.cases_routed_deep_review} decisions`,
      delta: <><Signed n={reviews} unit={`review${Math.abs(reviews) === 1 ? "" : "s"}`} good={reviews <= 0} />
        <span className={`ml-2 font-mono text-[11px] ${bs.over_budget ? "text-ochre-700" : "text-ink-400"}`}>({bs.load_pct.toFixed(0)}% vs {bs.budget_pct.toFixed(0)}% budget)</span></> },
    { label: "Consequential caught", from: `${base.consequential_disagreements_caught}/${base.consequential_disagreements_total}`,
      to: `${sel.consequential_disagreements_caught}/${sel.consequential_disagreements_total}`,
      delta: <Signed n={catches} unit={`error${Math.abs(catches) === 1 ? "" : "s"} caught`} good={catches >= 0} /> },
    { label: "Inflationary false clears", from: `${base.inflationary_false_clears_count}`, to: `${sel.inflationary_false_clears_count} missed`,
      delta: <Signed n={clears} unit={`false clear${Math.abs(clears) === 1 ? "" : "s"}`} good={clears <= 0} /> },
  ];
  return (
    <div className="border-y border-ink-200" aria-label={`Policy ${base.policy} to Policy ${sel.policy} trade-off`}>
      <p className="eyebrow pt-3">Policy {base.policy} → Policy {sel.policy}</p>
      <dl className="divide-y divide-ink-200">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-baseline sm:gap-4">
            <dt className="text-[13px] text-ink-600">{r.label}</dt>
            <dd className="tabular font-mono text-[13px] text-ink-950">{r.from} <span className="text-ink-400">→</span> {r.to}</dd>
            <dd>{r.delta}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Stored vs. expected hash at the first broken link. */
export function HashDiffBox({ v, events }: { v: Verification; events: LedgerEvent[] }) {
  if (v.status !== "BROKEN" || v.broken_at_seq === null) return null;
  const idx = events.findIndex((e) => e.seq === v.broken_at_seq);
  const ev = idx >= 0 ? events[idx] : undefined;
  const stored = v.stored_hash ?? v.stored_prev_hash;
  const expected = v.expected_hash ?? v.expected_prev_hash;
  return (
    <div role="alert" className="rise rounded-[2px] border border-vermilion-600 bg-vermilion-50 p-4 font-mono text-[12px]">
      <p className="font-medium text-vermilion-600">
        Broken at Event #{idx >= 0 ? idx + 1 : "?"} <span className="font-normal text-ink-600">(Ledger Seq #{v.broken_at_seq}{ev ? ` · Action: ${ev.action}` : ""})</span>
      </p>
      <dl className="mt-3 grid grid-cols-[8.5rem_minmax(0,1fr)] gap-y-1 break-all">
        <dt className="text-ink-600">Stored Hash:</dt><dd className="text-vermilion-600">{stored}</dd>
        <dt className="text-ink-600">Expected Hash:</dt><dd className="text-moss-700">{expected}</dd>
      </dl>
      {v.failure ? <p className="mt-2 text-[11px] text-ink-400">{v.failure}</p> : null}
    </div>
  );
}
