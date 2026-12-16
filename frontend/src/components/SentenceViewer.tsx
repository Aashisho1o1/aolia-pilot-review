"use client";

import { useEffect, useRef } from "react";
import type { ProposalDetail } from "@/lib/api";

interface Props {
  artifact: ProposalDetail["artifact"];
  highlightIds: string[];
  injectionIds: string[];
  examinedSections: string[] | null; // set when the selected sub-criterion is NOT_OBSERVED
}

export default function SentenceViewer({ artifact, highlightIds, injectionIds, examinedSections }: Props) {
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  const byId = new Map(artifact.sentences.map((s) => [s.id, s]));

  useEffect(() => {
    const first = highlightIds[0];
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (first) refs.current[first]?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  }, [highlightIds]);

  return (
    <article className="surface px-6 py-8 sm:px-8" aria-label={`Student artifact ${artifact.anon_code}`}>
      <p className="eyebrow">{artifact.anon_code} · Untrusted Student Artifact (Read-Only)</p>
      <h2 className="mt-2 font-serif text-xl font-medium text-sumi-950">{artifact.title}</h2>
      <p className="mt-1 font-mono text-[11px] text-sumi-400" title={artifact.content_sha256}>sha256 {artifact.content_sha256.slice(0, 12)}</p>

      {artifact.missing_expected_sections.length ? (
        <p className="mt-5 border-l-2 border-kincha-700 bg-kincha-50 px-3 py-2 text-[13px] text-kincha-700">
          Missing expected section: {artifact.missing_expected_sections.map((s) => `${s.title} (${s.section_id})`).join(", ")}
        </p>
      ) : null}

      <div className="mt-6 space-y-7">
        {artifact.sections.map((sec) => {
          const examined = examinedSections?.includes(sec.section_id);
          return (
            <section key={sec.section_id}>
              <div className="mb-2 flex items-baseline justify-between gap-3 border-b border-sumi-200 pb-1.5">
                <h3 className="font-serif text-[15px] font-medium text-sumi-950">{sec.title}</h3>
                <span className={`font-mono text-[10px] uppercase tracking-wider ${examined ? "text-matcha-700" : "text-sumi-400"}`}>
                  {examined ? "Examined for absence" : sec.section_id}
                </span>
              </div>
              {sec.sentence_ids.map((sid) => {
                const s = byId.get(sid);
                if (!s) return null;
                const hit = highlightIds.includes(sid);
                const inj = injectionIds.includes(sid);
                return (
                  <div key={sid} ref={(el) => { refs.current[sid] = el; }}
                    className={`grid grid-cols-[3.25rem_1fr] items-baseline rounded-[2px] border-l-2 px-2 py-1.5 transition-colors ${inj ? "border-shu-600 bg-shu-50" : hit ? "border-ai-600 bg-ai-50" : "border-transparent"}`}>
                    <span className={`tabular select-none font-mono text-[12px] ${hit ? "text-ai-600" : inj ? "text-shu-600" : "text-sumi-400"}`}>[{sid}]</span>
                    <span className="max-w-reading text-[15px] leading-[1.75] text-sumi-800">
                      {s.text}
                      {inj ? <span className="ml-2 inline-block bg-shu-600 px-1.5 py-px align-middle font-mono text-[10px] text-white">INJECTION SUSPECTED</span> : null}
                    </span>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </article>
  );
}
