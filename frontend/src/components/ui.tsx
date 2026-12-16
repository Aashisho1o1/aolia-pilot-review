import type { ReactNode } from "react";
import { LEVEL_SHORT } from "@/lib/api";

const LEVEL_TONE: Record<string, string> = {
  DOES_NOT_MEET: "bg-rose-50 text-rose-800 ring-rose-200",
  MEETS: "bg-slate-100 text-slate-800 ring-slate-300",
  EXCEEDS: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  NEEDS_HUMAN: "bg-amber-50 text-amber-800 ring-amber-200",
};

export function LevelBadge({ level, prefix }: { level: string | null | undefined; prefix?: string }) {
  if (!level) return <span className="text-xs text-slate-400">—</span>;
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${LEVEL_TONE[level] ?? LEVEL_TONE.MEETS}`}>
      {prefix ? <span className="mr-1 font-normal opacity-70">{prefix}</span> : null}
      {LEVEL_SHORT[level] ?? level}
    </span>
  );
}

const STATUS_TONE: Record<string, string> = {
  INJECTION_SUSPECTED: "bg-rose-700 text-white",
  VALIDATION_FAILED: "bg-rose-100 text-rose-800",
  CANNOT_DETERMINE: "bg-amber-100 text-amber-900",
  CONTESTABLE: "bg-indigo-100 text-indigo-900",
  HUMAN_ONLY: "bg-slate-200 text-slate-800",
  ORDINARY: "bg-white text-slate-600 ring-1 ring-inset ring-slate-200",
};

export function StatusChip({ status }: { status: string }) {
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ${STATUS_TONE[status] ?? STATUS_TONE.ORDINARY}`}>{status.replaceAll("_", " ")}</span>;
}

export function Pill({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "emerald" | "amber" | "rose" | "indigo" }) {
  const tones = {
    slate: "bg-slate-100 text-slate-700 ring-slate-200",
    emerald: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    amber: "bg-amber-50 text-amber-800 ring-amber-200",
    rose: "bg-rose-50 text-rose-800 ring-rose-200",
    indigo: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}>{children}</span>;
}

export function Hash({ value, n = 8 }: { value: string | null | undefined; n?: number }) {
  if (!value) return <span className="text-slate-400">—</span>;
  return <code className="rounded bg-slate-100 px-1 font-mono text-[11px] text-slate-700" title={value}>{value.slice(0, n)}…</code>;
}

export function fmt(x: number | null | undefined, digits = 2): string {
  return x === null || x === undefined ? "n/a" : x.toFixed(digits);
}

export function pct(x: number | null | undefined): string {
  return x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="p-8 text-sm text-slate-500">{label}</div>;
}

export function ErrorBox({ error }: { error: string }) {
  return <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>;
}
