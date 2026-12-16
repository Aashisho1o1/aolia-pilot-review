"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { STEPS, activeStep } from "./Header";

/** Page title with a one-line purpose. */
export function PageHead({ title, sub, done, now, right }: { title: string; sub: string; done: string; now: string; right?: ReactNode }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-sm bg-slate-100/70 px-4 py-2.5 text-[13px]">
        <span className="flex items-center gap-1.5 text-slate-500"><span className="eyebrow">Already done</span> {done}</span>
        <ArrowRight className="h-3.5 w-3.5 text-rose-500" aria-hidden />
        <span className="flex items-center gap-1.5 text-slate-800"><span className="eyebrow text-rose-600">Here</span> {now}</span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{sub}</p>
        </div>
        {right}
      </div>
    </div>
  );
}

export interface Delta {
  label: string;
  from?: string;
  to: string;
  /** good = the change adds value; cost = a price paid; neutral = context */
  tone?: "good" | "cost" | "bad" | "neutral";
  dir?: "up" | "down" | "flat";
}

const TONE = { good: "text-emerald-700", cost: "text-amber-700", bad: "text-rose-600", neutral: "text-slate-500" } as const;

/** A thin strip of before → after values, so the value added is visible at a glance. */
export function DeltaStrip({ caption, items }: { caption: string; items: Delta[] }) {
  return (
    <section aria-label={caption} className="flex flex-wrap items-stretch divide-x divide-slate-200 border-y border-slate-200">
      <div className="flex items-center pr-6">
        <span className="eyebrow">{caption}</span>
      </div>
      {items.map((d) => {
        const Icon = d.dir === "up" ? ArrowUpRight : d.dir === "down" ? ArrowDownRight : Minus;
        const tone = TONE[d.tone ?? "neutral"];
        return (
          <div key={d.label} className="px-6 py-3">
            <div className="text-[11px] text-slate-500">{d.label}</div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-[15px]">
              {d.from !== undefined ? (
                <>
                  <span className="text-slate-400">{d.from}</span>
                  <ArrowRight className="h-3 w-3 text-slate-300" aria-label="to" />
                </>
              ) : null}
              <span className="text-slate-900">{d.to}</span>
              {d.dir && d.dir !== "flat" ? <Icon className={`h-3.5 w-3.5 ${tone}`} aria-hidden /> : null}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** Previous / next step arrows at the foot of each screen. */
export function StepFooter() {
  const cur = activeStep(usePathname());
  if (cur < 0) return null;
  const prev = STEPS[cur - 1];
  const next = STEPS[cur + 1];
  return (
    <nav aria-label="Step navigation" className="mt-10 flex items-center justify-between border-t border-slate-200 pt-4 text-sm">
      {prev ? (
        <Link href={prev.href} className="group flex items-center gap-2 text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5 transition group-hover:-translate-x-0.5" aria-hidden />
          <span className="font-serif">{prev.n}</span> {prev.label}
        </Link>
      ) : <span />}
      <div className="flex gap-1.5" aria-hidden>
        {STEPS.map((s, i) => <span key={s.href} className={`h-1 rounded-full transition-all ${i === cur ? "w-6 bg-rose-500" : "w-1.5 bg-slate-300"}`} />)}
      </div>
      {next ? (
        <Link href={next.href} className="group flex items-center gap-2 text-slate-700 hover:text-slate-900">
          <span className="font-serif">{next.n}</span> {next.label}
          <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" aria-hidden />
        </Link>
      ) : <span />}
    </nav>
  );
}
