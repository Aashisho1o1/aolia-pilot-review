"use client";

import Link from "next/link";
import { useEffect } from "react";
import { X } from "lucide-react";
import { LEVEL_SHORT, type ConfirmedTrace } from "@/lib/api";
import { LevelDiffPill } from "@/components/DiffPrimitives";
import { Hash } from "@/components/ui";

/* Five-link chain from a Table 5-1 figure back to the cited student sentences. */
export default function ProvenanceDrawer({ traces, open, onClose }: { traces: ConfirmedTrace[]; open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink-950/30" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Provenance trace" onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-xl overflow-y-auto border-l border-ink-200 bg-paper-50 p-6">
        <div className="flex items-start justify-between">
          <div><p className="eyebrow">Provenance</p><h2 className="mt-1 font-serif text-xl font-medium">Trace to source evidence</h2></div>
          <button type="button" aria-label="Close" onClick={onClose} className="text-ink-600 hover:text-ink-950"><X className="h-5 w-5" /></button>
        </div>
        <ol className="mt-6 space-y-8">
          {traces.map((t) => (
            <li key={t.decision_id} className="border-t border-ink-200 pt-5">
              <Link_ n={1} label="Table 5-1 metric">
                <p>{t.criterion_id} {t.criterion_name} · {t.anon_code} counted as <b className="font-medium text-ink-950">{LEVEL_SHORT[t.final_level] ?? t.final_level}</b></p>
              </Link_>
              <Link_ n={2} label="Faculty decision">
                <LevelDiffPill from={t.ai_proposed_level} to={t.final_level} outcome={t.decision_type === "OVERRIDDEN" ? "override" : "confirm"} />
                <p className="mt-2">{t.reviewer_name} · {t.decided_at.replace("T", " ").slice(0, 19)} · <code className="font-mono text-[12px]">{t.reason_code}</code></p>
                {t.rationale ? <p className="mt-1 italic text-ink-600">“{t.rationale}”</p> : null}
                <p className="mt-1 font-mono text-[11px] text-ink-400">Ledger #{t.ledger_seq ?? "—"} · <Hash value={t.ledger_event_hash} n={12} /></p>
              </Link_>
              <Link_ n={3} label="Rubric">
                <p className="font-mono text-[12px]">{t.rubric_id} · <Hash value={t.rubric_sha256} n={12} /></p>
              </Link_>
              <Link_ n={4} label="Assignment requirement">
                <p className="italic text-ink-600">{t.assignment_prompt_excerpt ? `“${t.assignment_prompt_excerpt}”` : "—"}</p>
              </Link_>
              <Link_ n={5} label="Cited sentences">
                <div className="space-y-1.5">
                  {(t.cited_sentences ?? t.cited_sentence_ids.map((id) => ({ id, text: null }))).map((c) => (
                    <p key={c.id} className="grid grid-cols-[3.25rem_1fr] font-serif text-[15px] leading-relaxed">
                      <span className="font-mono text-[12px] text-indigo-600">[{c.id}]</span><span>{c.text ?? "—"}</span>
                    </p>
                  ))}
                </div>
                <Link className="link mt-2 inline-block text-[13px]" href={`/review?proposal=${encodeURIComponent(t.proposal_id)}`}>Open full memo in Review Workbench →</Link>
              </Link_>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

function Link_({ n, label, children }: { n: number; label: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 grid grid-cols-[1.5rem_1fr] gap-2 text-[13px] text-ink-800">
      <span className="font-mono text-[11px] text-ink-400">{n}</span>
      <div><p className="eyebrow">{label}</p><div className="mt-1">{children}</div></div>
    </div>
  );
}
