"use client";

import { useEffect, useState } from "react";
import { api, type HeldoutStatus, type PolicyRow } from "@/lib/api";
import { Hash } from "@/components/ui";

/* Authored replay vs. out-of-sample held-out set. Never fabricates live output: with no live run on disk it shows
   PENDING with the exact command to produce one. */
export default function HeldoutCard({ authored }: { authored: PolicyRow }) {
  const [s, setS] = useState<HeldoutStatus | null>(null);
  const [err, setErr] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { api.heldoutStatus().then(setS).catch(() => setErr(true)); }, []);
  if (err) return null;
  if (!s) return <p className="font-mono text-[12px] text-ink-400">Checking held-out manifest…</p>;
  const live = s.status === "AVAILABLE" ? s.policies?.find((p) => p.policy === authored.policy) : undefined;
  const pct = (n: number, d: number) => (d ? `${n}/${d}` : "—");
  return (
    <section aria-labelledby="ho-h" className="border border-ink-200 bg-paper-50 p-5">
      <p className="eyebrow">Out-of-sample check</p>
      <h2 id="ho-h" className="mt-1 font-serif text-xl font-medium">Out-of-Sample Held-Out Verification</h2>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[520px] text-[13px]">
          <thead><tr className="border-b border-ink-200"><th className="th pl-0">Policy {authored.policy}</th><th className="th">Authored replay (20 decisions)</th><th className="th">Held-out ({s.case_count} decisions)</th></tr></thead>
          <tbody className="tabular divide-y divide-ink-200">
            <tr><td className="py-2 text-ink-600">Deep review load</td><td className="px-4">{pct(authored.cases_routed_deep_review, authored.denominator)}</td>
              <td className="px-4">{live ? pct(live.cases_routed_deep_review, live.denominator) : <Pending />}</td></tr>
            <tr><td className="py-2 text-ink-600">Consequential caught</td><td className="px-4">{pct(authored.consequential_disagreements_caught, authored.consequential_disagreements_total)}</td>
              <td className="px-4">{live ? pct(live.consequential_disagreements_caught, live.consequential_disagreements_total) : <Pending />}</td></tr>
            <tr><td className="py-2 text-ink-600">Inflationary false clears</td><td className="px-4">{authored.inflationary_false_clears_count}</td>
              <td className="px-4">{live ? live.inflationary_false_clears_count : <Pending />}</td></tr>
          </tbody>
        </table>
      </div>
      {s.status === "AVAILABLE" ? (
        <div className="mt-4 text-[13px]">
          <p className="font-mono text-[11px] text-ink-400">Live run · {s.provider} · {s.model_id} · {s.run_date}</p>
          <ul className="mt-3 space-y-1.5">
            {Object.entries(s.highlights).map(([id, h]) => {
              const rows = (s.case_outcomes ?? []).filter((c) => c.artifact_id === id);
              return (
                <li key={id}><span className="font-mono text-[12px] text-ink-950">{id}</span> <span className="text-ink-600">{h}</span>
                  <span className="ml-2 font-mono text-[11px] text-ink-400">{rows.length ? rows.map((r) => `${r.criterion_id} ${r.direction}${r.caught_by.length ? ` · caught by ${r.caught_by.join("/")}` : " · missed"}`).join("; ") : "no consequential disagreement"}</span></li>
              );
            })}
          </ul>
          {s.ho03_note ? <p className="mt-3 text-[12px] text-ink-600">{s.ho03_note}</p> : null}
        </div>
      ) : (
        <div className="mt-4 text-[13px]">
          <p className={`font-mono text-[12px] ${s.manifest_verified ? "text-moss-700" : "text-vermilion-600"}`}>
            {s.manifest_verified ? "✓ Manifest Verified" : "✗ Manifest mismatch"} (SHA-256: <Hash value={s.manifest_sha256} n={12} />)
            {s.status === "PENDING_LIVE_RUN" ? " · Ready for Live Provider Run" : ` · ${s.status}`}
          </p>
          <p className="mt-2 text-ink-600">{s.memo_count} sealed memos, frozen {s.frozen_at_utc.slice(0, 10)}. No live results exist yet, so none are shown.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="block overflow-x-auto border border-ink-200 bg-paper-200 px-3 py-2 font-mono text-[12px] text-ink-800">{s.command}</code>
            <button type="button" className="text-[12px] text-indigo-600 hover:underline"
              onClick={() => { void navigator.clipboard?.writeText(s.command).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
    </section>
  );
}

function Pending() {
  return <span className="font-mono text-[11px] text-ochre-700">Pending live run</span>;
}
