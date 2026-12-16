import { ClipboardList } from "lucide-react";
import type { Preflight } from "@/lib/api";
import { Pill } from "./ui";

export default function PreflightMismatchBanner({ items }: { items: Preflight[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="pf-h" className="rounded-lg border border-dashed border-slate-300 bg-white p-4">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-4 w-4 text-slate-500" aria-hidden />
        <h2 id="pf-h" className="text-sm font-semibold">Preflight · rubric alignment</h2>
      </div>
      {items.map((m) => (
        <div key={m.mismatch_id} className="mt-3 grid gap-3 md:grid-cols-[auto_1fr_auto]">
          <div className="flex flex-col gap-1">
            <code className="font-mono text-sm font-semibold">{m.mismatch_id}</code>
            <Pill tone="amber">{m.status.replaceAll("_", " ")}</Pill>
          </div>
          <div>
            <p className="text-sm"><span className="font-medium">{m.criterion_id}: {m.criterion_title}.</span> {m.issue}</p>
            <p className="mt-1 text-xs text-slate-500">Classification: {m.classification} · not a student scoring error · detected by {m.detected_by}</p>
          </div>
          <div className="text-sm">
            <p className="text-xs uppercase tracking-wide text-slate-500">Owner</p>
            <p className="font-medium">{m.owner}</p>
            <p className="mt-2 text-xs uppercase tracking-wide text-slate-500">Committee options</p>
            <ul className="list-inside list-disc text-xs text-slate-700">{m.options.map((o) => <li key={o}>{o}</li>)}</ul>
          </div>
        </div>
      ))}
    </section>
  );
}
