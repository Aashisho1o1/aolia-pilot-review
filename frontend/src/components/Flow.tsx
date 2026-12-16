import Link from "next/link";
import type { ReactNode } from "react";

/** Calm editorial page header: mono eyebrow, serif title, one line, optional action. */
export function PageHead({ eyebrow, title, sub, action }: { eyebrow: string; title: string; sub: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-2 font-serif text-2xl font-medium tracking-tight text-ink-950 sm:text-[28px]">{title}</h1>
        <p className="mt-2 max-w-2xl text-[14px] text-ink-600">{sub}</p>
      </div>
      {action}
    </div>
  );
}

export interface Kpi {
  label: string;
  value: string;
  note?: string;
  /** gain = value added, cost = review time spent, risk = missed error / break */
  tone?: "gain" | "cost" | "risk" | "neutral";
}

const KPI_TONE = { gain: "text-moss-700", cost: "text-ochre-700", risk: "text-vermilion-600", neutral: "text-ink-400" } as const;

/** One horizontal band of at most four KPIs. */
export function DeltaStrip({ items, caption }: { items: Kpi[]; caption?: string }) {
  return (
    <section aria-label="Key figures" className="border-y border-ink-200 py-5">
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        {items.slice(0, 4).map((k) => (
          <div key={k.label}>
            <div className="eyebrow">{k.label}</div>
            <div className="tabular mt-1.5 font-serif text-2xl font-medium text-ink-950">{k.value}</div>
            {k.note ? <div className={`mt-1 text-[12px] ${KPI_TONE[k.tone ?? "neutral"]}`}>{k.note}</div> : null}
          </div>
        ))}
      </div>
      {caption ? <p className="mt-4 text-[12px] text-ink-400">{caption}</p> : null}
    </section>
  );
}

/** Understated bottom navigation row. */
export function NextNav({ prev, next }: { prev?: { href: string; label: string }; next?: { href: string; label: string } }) {
  return (
    <nav aria-label="Page navigation" className="mt-12 flex items-center justify-between border-t border-ink-200 pt-6 text-[13px]">
      {prev ? <Link href={prev.href} className="text-ink-600 hover:text-ink-950">← {prev.label}</Link> : <span />}
      {next ? <Link href={next.href} className="font-medium text-indigo-600 hover:text-indigo-700">Next: {next.label} →</Link> : <span />}
    </nav>
  );
}

export function Container({ children, narrow = false }: { children: ReactNode; narrow?: boolean }) {
  return <div className={`mx-auto px-6 py-10 ${narrow ? "max-w-4xl" : "max-w-[1240px]"} space-y-10`}>{children}</div>;
}
