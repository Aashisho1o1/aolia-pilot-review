"use client";

import { AlertOctagon, CheckCircle2, FileWarning } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ProposalDetail } from "@/lib/api";

interface Props {
  artifact: ProposalDetail["artifact"];
  highlightIds: string[];
  injectionIds: string[];
  examinedSections: string[] | null; // set when the selected sub-criterion is NOT_OBSERVED
}

export default function SentenceViewer({ artifact, highlightIds, injectionIds, examinedSections }: Props) {
  const refs = useRef<Record<string, HTMLSpanElement | null>>({});
  const byId = new Map(artifact.sentences.map((s) => [s.id, s]));

  useEffect(() => {
    const first = highlightIds[0];
    if (first) refs.current[first]?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightIds]);

  return (
    <div className="card flex h-full flex-col">
      <div className="card-h">
        <div className="flex items-center justify-between gap-2">
          <span>{artifact.anon_code} · {artifact.title}</span>
          <code className="font-mono text-[11px] font-normal text-slate-400" title={artifact.content_sha256}>sha256 {artifact.content_sha256.slice(0, 10)}…</code>
        </div>
        <p className="mt-0.5 text-[11px] font-normal text-slate-500">Source text · sentence IDs</p>
      </div>
      {examinedSections ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs">
          <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden />
          <span>Verified sections examined:</span>
          {examinedSections.map((s) => <code key={s} className="rounded bg-emerald-50 px-1 font-mono text-emerald-800 ring-1 ring-emerald-200">{s}</code>)}
        </div>
      ) : null}
      {artifact.missing_expected_sections.length ? (
        <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <FileWarning className="h-4 w-4" aria-hidden />
          Missing expected section: {artifact.missing_expected_sections.map((s) => `${s.title} (${s.section_id})`).join(", ")}
        </div>
      ) : null}
      <div className="max-h-[70vh] flex-1 space-y-4 overflow-y-auto px-4 py-3 leading-relaxed">
        {artifact.sections.map((sec) => (
          <section key={sec.section_id} className={examinedSections?.includes(sec.section_id) ? "rounded-md ring-1 ring-emerald-200" : ""}>
            <h3 className="mb-1 text-sm font-semibold text-slate-800">
              {sec.title} <code className="ml-1 font-mono text-[11px] font-normal text-slate-400">{sec.section_id}</code>
            </h3>
            <p className="text-[15px] text-slate-800">
              {sec.sentence_ids.map((sid) => {
                const s = byId.get(sid);
                if (!s) return null;
                const hit = highlightIds.includes(sid);
                const inj = injectionIds.includes(sid);
                return (
                  <span key={sid} ref={(el) => { refs.current[sid] = el; }}
                    className={`mr-1 rounded px-0.5 transition-colors ${inj ? "bg-rose-100 ring-1 ring-rose-300" : hit ? "bg-indigo-100 ring-1 ring-indigo-300" : ""}`}>
                    <code className={`mr-1 select-none font-mono text-[11px] ${hit ? "font-semibold text-indigo-700" : inj ? "text-rose-700" : "text-slate-400"}`}>[{sid}]</code>
                    {s.text}
                    {inj ? (
                      <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-rose-700 px-1 text-[10px] font-semibold text-white">
                        <AlertOctagon className="h-3 w-3" aria-hidden /> INJECTION SUSPECTED
                      </span>
                    ) : null}
                  </span>
                );
              })}
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}
