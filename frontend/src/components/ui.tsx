import type { ReactNode } from "react";
import { LEVEL_SHORT } from "@/lib/api";

const LEVEL_TONE: Record<string, string> = {
  DOES_NOT_MEET: "border-vermilion-600/40 bg-vermilion-50 text-vermilion-600",
  MEETS: "border-ink-300 bg-paper-50 text-ink-800",
  EXCEEDS: "border-moss-700/40 bg-moss-50 text-moss-700",
  NEEDS_HUMAN: "border-ochre-700/40 bg-ochre-50 text-ochre-700",
};

export function LevelBadge({ level, prefix }: { level: string | null | undefined; prefix?: string }) {
  if (!level) return <span className="text-xs text-ink-400">—</span>;
  return (
    <span className={`chip ${LEVEL_TONE[level] ?? LEVEL_TONE.MEETS}`}>
      {prefix ? <span className="mr-1 opacity-70">{prefix}</span> : null}
      {LEVEL_SHORT[level] ?? level}
    </span>
  );
}

const STATUS_TONE: Record<string, string> = {
  INJECTION_SUSPECTED: "border-vermilion-600 bg-vermilion-600 text-white",
  VALIDATION_FAILED: "border-vermilion-600/40 bg-vermilion-50 text-vermilion-600",
  CANNOT_DETERMINE: "border-ochre-700/40 bg-ochre-50 text-ochre-700",
  CONTESTABLE: "border-indigo-600/40 bg-indigo-50 text-indigo-700",
  HUMAN_ONLY: "border-ink-300 bg-paper-200 text-ink-800",
  ORDINARY: "border-ink-200 bg-paper-50 text-ink-600",
};

export function StatusChip({ status }: { status: string }) {
  return <span className={`chip uppercase tracking-wide ${STATUS_TONE[status] ?? STATUS_TONE.ORDINARY}`}>{status.replaceAll("_", " ")}</span>;
}

type Tone = "ink" | "moss" | "ochre" | "vermilion" | "indigo";
const TONES: Record<Tone, string> = {
  ink: "border-ink-300 bg-paper-50 text-ink-600",
  moss: "border-moss-700/40 bg-moss-50 text-moss-700",
  ochre: "border-ochre-700/40 bg-ochre-50 text-ochre-700",
  vermilion: "border-vermilion-600/40 bg-vermilion-50 text-vermilion-600",
  indigo: "border-indigo-600/40 bg-indigo-50 text-indigo-700",
};

export function Pill({ children, tone = "ink" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`chip gap-1 ${TONES[tone]}`}>{children}</span>;
}

export function Hash({ value, n = 8 }: { value: string | null | undefined; n?: number }) {
  if (!value) return <span className="text-ink-400">—</span>;
  return <code className="font-mono text-[11px] text-ink-600" title={value}>{value.slice(0, n)}</code>;
}

export function fmt(x: number | null | undefined, digits = 2): string {
  return x === null || x === undefined ? "n/a" : x.toFixed(digits);
}

export function pct(x: number | null | undefined): string {
  return x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="px-6 py-16 text-center font-mono text-[12px] text-ink-400">{label}</div>;
}

export function ErrorBox({ error }: { error: string }) {
  return <div role="alert" className="mx-auto my-10 max-w-2xl border border-vermilion-600/40 bg-vermilion-50 p-4 text-sm text-vermilion-600">{error}</div>;
}
