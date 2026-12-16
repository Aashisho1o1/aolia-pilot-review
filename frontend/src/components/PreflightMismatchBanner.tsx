import type { Preflight } from "@/lib/api";
import { Pill } from "./ui";

export default function PreflightMismatchBanner({ items }: { items: Preflight[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="pf-h" className="surface p-6">
      <p className="eyebrow">Preflight · assignment–rubric alignment</p>
      {items.map((m) => (
        <div key={m.mismatch_id} className="mt-3 grid gap-6 md:grid-cols-[1fr_260px]">
          <div>
            <h2 id="pf-h" className="font-serif text-lg font-medium">
              <span className="font-mono text-[13px] text-sumi-400">{m.mismatch_id}</span> {m.criterion_id} · {m.criterion_title}
            </h2>
            <p className="mt-2 max-w-reading text-[14px] leading-relaxed text-sumi-800">{m.issue}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-sumi-400">
              <Pill tone="kincha">{m.status.replaceAll("_", " ")}</Pill> {m.classification} · not a student scoring error · {m.detected_by}
            </p>
          </div>
          <div className="text-[13px]">
            <p className="eyebrow">Owner</p>
            <p className="mt-1 text-sumi-950">{m.owner}</p>
            <p className="eyebrow mt-4">Committee options</p>
            <ul className="mt-1 space-y-1 text-[12px] text-sumi-600">{m.options.map((o) => <li key={o}>— {o}</li>)}</ul>
          </div>
        </div>
      ))}
    </section>
  );
}
