"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Container, NextNav, PageHead } from "@/components/Flow";
import { api, type Spine } from "@/lib/api";

/* The Assurance-of-Learning cycle as five platform stages, threaded by one provenance spine.
   Tool patterns are summarized from public vendor material; nothing is integrated and there is no affiliation. */

type Tag = { label: string; tone: "moss" | "ochre" | "indigo" };

interface Stage {
  n: string;
  title: string;
  scope: string;
  steps: string;
  body: string;
  tag: Tag;
  links: { href: string; label: string }[];
  patterns?: { name: string; idea: string; how: string }[];
}

const BUILT: Tag = { label: "Built", tone: "moss" };

const STAGES: Stage[] = [
  {
    n: "01", title: "Setup", scope: "Pre-collection · zero student PII", steps: "AoL Steps 1–2 · curriculum mapping & rater norming",
    body: "The program context (mission, PLOs, draft rubric, candidate assignment prompts, AGENTS.md) is assembled first. The agent audits the rubric and checks assignment-to-outcome fit before any work is collected: PF-01 catches that the oral criterion C3 cannot be scored from a written memo. Faculty approve the rubric, the benchmark and the sampling plan, which are then locked by hash.",
    tag: { label: "Simulated in PF-01", tone: "ochre" }, links: [{ href: "/lab", label: "See PF-01 in Policy Lab" }],
    patterns: [{ name: "Legora Playbooks", idea: "The rubric as a reusable rule set",
      how: "Encode rubric and assignment-fit rules once, then run them over every syllabus and prompt so mismatches are flagged consistently rather than from memory." }],
  },
  {
    n: "02", title: "Baseline", scope: "Cycle-scoped active evaluation", steps: "AoL Steps 3–6 · sampling, direct & indirect measures, aggregation",
    body: "A representative sample is drawn and HUMAN_ONLY modalities are routed away from the model. For direct evaluation, the Scorer cites sentence-level observations, a blind Critic contests them, and an entailment check tests each citation. Indirect measures are kept on their own denominator. Every level passes a mandatory faculty confirmation gate with override rationales and embedded calibration checks.",
    tag: BUILT, links: [{ href: "/lab", label: "Policy Lab" }, { href: "/review", label: "Faculty Review" }],
    patterns: [
      { name: "Reducto", idea: "Parse with coordinates and confidence",
        how: "Layout-aware parsing returns blocks with normalized page bounding boxes and confidence; extraction can cite spreadsheet cells. Sentence IDs could resolve to an exact page region, low-confidence pages route to a person first, and an empty citation is treated as unsupported rather than guessed." },
      { name: "Harvey Vault · Legora Tabular Review", idea: "Verify cell by cell, permissions intact",
        how: "Documents × questions in one grid, each cell cited and signed off individually. Legora has announced NetDocuments permission passthrough (a vendor claim, untested here): the agent only sees what the signed-in reviewer may see." },
    ],
  },
  {
    n: "03", title: "Gap Analysis & Intervention", scope: "Committee diagnosis", steps: "AoL Steps 7–8 · diagnose, assign curricular action",
    body: "A decoupled pattern flagger surfaces neutral cohort counts, such as repeated C2.2 source misses, out-of-scope courses or writing ceiling effects, and never judges individual students. The AoL committee diagnoses the root cause (teaching, assignment or rubric) and assigns a curricular action with a named owner and a target term.",
    tag: { label: "Counts built · judgment human", tone: "indigo" }, links: [{ href: "/lab", label: "Sub-criterion counts" }, { href: "/evidence", label: "Evidence Pack" }],
    patterns: [{ name: "Hebbia Matrix", idea: "Cross-cohort synthesis",
      how: "Run the same fixed questions across cohorts and course sections in one matrix, so the committee compares patterns rather than reading summaries." }],
  },
  {
    n: "04", title: "Remeasure", scope: "Next cohort", steps: "AoL Step 9a · re-run the approved protocol",
    body: "The approved protocol runs again on the post-intervention cohort. Baseline and remeasurement sit side by side, with rubric version, sample denominators and any scoring-method change highlighted, so faculty can judge whether the two measures are comparable.",
    tag: { label: "Schema & Table 5-1 ready", tone: "ochre" }, links: [{ href: "/evidence", label: "Measure 1 vs. Measure 2" }],
    patterns: [{ name: "EvenUp-style gap check", idea: "Missing evidence before the second run",
      how: "Before remeasuring, confirm every sampled submission and required section is present, so a gap in collection is not mistaken for a gap in learning." }],
  },
  {
    n: "05", title: "Close the Loop", scope: "Accreditation record", steps: "AoL Steps 9b–10 · report & close",
    body: "AACSB Table 5-1 is assembled from human-confirmed records only, with direct and indirect denominators kept separate. The tamper-evident human oversight trail is exported alongside it. Interpretation, action and closure fields stay locked as Faculty to Complete.",
    tag: BUILT, links: [{ href: "/evidence", label: "Evidence Pack" }],
    patterns: [{ name: "Harvey", idea: "Export with citations attached",
      how: "Review tables export with a citation column, so every number in the self-study links back to the student work behind it." }],
  },
];

const TAG_CLS: Record<Tag["tone"], string> = {
  moss: "border-moss-700/40 bg-moss-50 text-moss-700",
  ochre: "border-ochre-700/40 bg-ochre-50 text-ochre-700",
  indigo: "border-indigo-600/40 bg-indigo-50 text-indigo-700",
};

function SpineNode({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <li className="flex items-center gap-3">
      <span className="rounded-[2px] border border-ink-200 bg-paper-50 px-3 py-2">
        <span className="eyebrow block">{label}</span>
        <span className="mt-0.5 block font-mono text-[12px] text-ink-950">{value}</span>
      </span>
      {last ? null : <span className="font-mono text-vermilion-600" aria-hidden>→</span>}
    </li>
  );
}

export default function WorkflowPage() {
  const [notes, setNotes] = useState(false);
  const [spine, setSpine] = useState<Spine | null>(null);
  useEffect(() => { api.summary("B").then((s) => setSpine(s.spine ?? null)).catch(() => setSpine(null)); }, []);

  return (
    <Container narrow>
      <PageHead eyebrow="Aolia Architecture / 5 Platform Stages · 2 Loops" title="One provenance thread, five stages"
        sub="The AI does the reading; faculty make every decision. Every number traces back to a sentence and a person."
        action={
          <button type="button" role="switch" aria-checked={notes} onClick={() => setNotes(!notes)} className="flex items-center gap-2.5 text-[13px] text-ink-600">
            <span className={`relative h-4 w-8 border transition-colors ${notes ? "border-indigo-600 bg-indigo-600" : "border-ink-300 bg-paper-50"}`}>
              <span className={`absolute top-[1px] h-3 w-3 transition-all ${notes ? "left-[17px] bg-paper-50" : "left-[1px] bg-ink-300"}`} />
            </span>
            Show vertical-AI document patterns
          </button>
        } />

      <section aria-label="Provenance spine" className="space-y-5">
        <ol className="flex flex-wrap items-center gap-3">
          <SpineNode label="Learning goal" value={spine?.learning_goal_code ?? "PLO-2"} />
          <SpineNode label="Locked rubric + prompt" value={spine ? `${spine.rubric_sha256.slice(0, 8)} + ${spine.assignment_prompt_sha256.slice(0, 8)}` : "sha-256 + sha-256"} />
          <SpineNode label="Criterion · sentence" value="C2 · [S12]" />
          <SpineNode label="Faculty decision" value="Override" />
          <SpineNode label="Record" value="Table 5-1 + audit trail" last />
        </ol>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="border-l-2 border-ink-300 bg-paper-50 px-5 py-4">
            <p className="eyebrow">Loop 1 · Institutional learning (multi-term)</p>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-800">Does a curricular change improve student learning between Cohort 1 and Cohort 2?</p>
          </div>
          <div className="border-l-2 border-indigo-600 bg-indigo-50 px-5 py-4">
            <p className="eyebrow text-indigo-700">Loop 2 · Cycle 1 AI pilot (this prototype)</p>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-800">Does AI-assisted scoring agree with faculty, and is the extra verification load worth what it catches?</p>
          </div>
        </div>
      </section>

      <ol className="border-l border-ink-300 pl-8">
        {STAGES.map((s) => (
          <li key={s.n} className="relative pb-12 last:pb-0">
            <span className="absolute -left-[41px] top-1 bg-paper-100 py-1 font-mono text-[11px] text-ink-400">{s.n}</span>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-serif text-xl font-medium">{s.title}</h2>
              <span className="font-mono text-[11px] text-ink-400">{s.scope}</span>
              <span className={`chip ml-auto uppercase tracking-wider ${TAG_CLS[s.tag.tone]}`}>{s.tag.label}</span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-ink-600">{s.steps}</p>
            <p className="mt-3 max-w-reading text-[15px] leading-relaxed text-ink-800">{s.body}</p>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
              {s.links.map((l) => <Link key={l.label} href={l.href} className="link">{l.label} →</Link>)}
            </p>
            {notes && s.patterns ? (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {s.patterns.map((p) => (
                  <div key={p.name} className="rise border-l-2 border-indigo-600 bg-indigo-50 px-4 py-3">
                    <span className="eyebrow text-indigo-700">Pattern · {p.name}</span>
                    <p className="mt-2 font-serif text-[15px] text-ink-950">{p.idea}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-600">{p.how}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      <p className="border-t border-ink-200 pt-6 text-[11px] leading-relaxed text-ink-400">
        Patterns summarized from public vendor documentation and announcements (Reducto, Harvey, Legora, Hebbia, EvenUp), Dec 2026; some are vendor claims we have not tested.
        None is integrated here, and there is no affiliation.
      </p>
      <NextNav prev={{ href: "/evidence", label: "Evidence Pack" }} next={{ href: "/walkthrough", label: "Guided walkthrough" }} />
    </Container>
  );
}
