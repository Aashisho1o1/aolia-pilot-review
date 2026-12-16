import type { ReactNode } from "react";
import { LEVEL_SHORT } from "@/lib/api";

const LEVEL_TONE: Record<string, string> = {
  DOES_NOT_MEET: "border-shu-600/40 bg-shu-50 text-shu-600",
  MEETS: "border-sumi-300 bg-washi-50 text-sumi-800",
  EXCEEDS: "border-matcha-700/40 bg-matcha-50 text-matcha-700",
  NEEDS_HUMAN: "border-kincha-700/40 bg-kincha-50 text-kincha-700",
};

export function LevelBadge({ level, prefix }: { level: string | null | undefined; prefix?: string }) {
  if (!level) return <span className="text-xs text-sumi-400">—</span>;
  return (
    <span className={`chip ${LEVEL_TONE[level] ?? LEVEL_TONE.MEETS}`}>
      {prefix ? <span className="mr-1 opacity-70">{prefix}</span> : null}
      {LEVEL_SHORT[level] ?? level}
    </span>
  );
}

const STATUS_TONE: Record<string, string> = {
  INJECTION_SUSPECTED: "border-shu-600 bg-shu-600 text-white",
  VALIDATION_FAILED: "border-shu-600/40 bg-shu-50 text-shu-600",
  CANNOT_DETERMINE: "border-kincha-700/40 bg-kincha-50 text-kincha-700",
  CONTESTABLE: "border-ai-600/40 bg-ai-50 text-ai-700",
  HUMAN_ONLY: "border-sumi-300 bg-washi-200 text-sumi-800",
  ORDINARY: "border-sumi-200 bg-washi-50 text-sumi-600",
};

export function StatusChip({ status }: { status: string }) {
  return <span className={`chip uppercase tracking-wide ${STATUS_TONE[status] ?? STATUS_TONE.ORDINARY}`}>{status.replaceAll("_", " ")}</span>;
}

type Tone = "sumi" | "matcha" | "kincha" | "shu" | "ai";
const TONES: Record<Tone, string> = {
  sumi: "border-sumi-300 bg-washi-50 text-sumi-600",
  matcha: "border-matcha-700/40 bg-matcha-50 text-matcha-700",
  kincha: "border-kincha-700/40 bg-kincha-50 text-kincha-700",
  shu: "border-shu-600/40 bg-shu-50 text-shu-600",
  ai: "border-ai-600/40 bg-ai-50 text-ai-700",
};

export function Pill({ children, tone = "sumi" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`chip gap-1 ${TONES[tone]}`}>{children}</span>;
}

export function Hash({ value, n = 8 }: { value: string | null | undefined; n?: number }) {
  if (!value) return <span className="text-sumi-400">—</span>;
  return <code className="font-mono text-[11px] text-sumi-600" title={value}>{value.slice(0, n)}</code>;
}

export function fmt(x: number | null | undefined, digits = 2): string {
  return x === null || x === undefined ? "n/a" : x.toFixed(digits);
}

export function pct(x: number | null | undefined): string {
  return x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="px-6 py-16 text-center font-mono text-[12px] text-sumi-400">{label}</div>;
}

export function ErrorBox({ error }: { error: string }) {
  return <div role="alert" className="mx-auto my-10 max-w-2xl border border-shu-600/40 bg-shu-50 p-4 text-sm text-shu-600">{error}</div>;
}
