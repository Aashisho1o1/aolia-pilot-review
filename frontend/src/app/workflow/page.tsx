"use client";

import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { useState } from "react";

/* The whole Assurance-of-Learning cycle, end to end.
   Each stage: what happens, what this prototype does, and (optionally) a tool pattern that could speed it up.
   Tool descriptions are from public product docs; nothing here is integrated or affiliated. */

type Status = "built" | "simulated" | "human";

interface Stage {
  n: string;
  title: string;
  what: string;
  input: string;
  output: string;
  here: { text: string; href?: string; status: Status };
  boost?: { tool: string; idea: string; how: string };
}

const STAGES: Stage[] = [
  {
    n: "1", title: "Collect student work",
    what: "Pull the assignment and every student submission for the learning goal.",
    input: "PDFs, scans, LMS exports", output: "Clean text, every sentence numbered",
    here: { text: "Synthetic memos, already split into sentence IDs.", status: "simulated" },
    boost: { tool: "Reducto", idea: "Parse messy documents with coordinates",
      how: "Layout-aware parsing turns scans and PDFs into text blocks with page bounding boxes and parse confidence. Sentence IDs can then point to an exact spot on the page, and low-confidence pages go to a person first." },
  },
  {
    n: "2", title: "Check the assignment fits the goal",
    what: "Before scoring anyone, confirm the assignment can actually show each rubric criterion.",
    input: "Rubric + assignment brief", output: "Mismatches for the committee",
    here: { text: "Preflight flags that oral defence (C3) can’t be judged from a written memo.", href: "/lab", status: "built" },
    boost: { tool: "Legora Playbooks", idea: "The rubric as a rule set",
      how: "Like a contract playbook, encode the rubric’s rules once and run them across every syllabus and assignment, so deviations are flagged consistently instead of by memory." },
  },
  {
    n: "3", title: "AI proposes a grade",
    what: "For each memo and criterion, the AI marks each sub-criterion observed or not, citing sentences. Code turns that into a level.",
    input: "Numbered memo + rubric", output: "Proposed level, with citations",
    here: { text: "Scorer verdicts per sub-criterion; Python computes the level.", href: "/review", status: "built" },
    boost: { tool: "Harvey Vault · Legora Tabular Review", idea: "One grid: memos × criteria",
      how: "Documents as rows, questions as columns, every cell cited to its source. Save the grid as a reusable workflow so each new term runs the same review with no setup." },
  },
  {
    n: "4", title: "A second check, done blind",
    what: "An independent AI grades without seeing the first, and each citation is tested: does the sentence really support the claim?",
    input: "Proposal + cited sentences", output: "Agreement or a flag",
    here: { text: "Blind Critic + entailment check; disagreements route to faculty.", href: "/lab", status: "built" },
    boost: { tool: "Reducto confidence", idea: "Add document certainty to the routing",
      how: "Per-field extract and parse confidence become one more routing signal: a grade built on shaky OCR gets a human look even when both AIs agree." },
  },
  {
    n: "5", title: "Faculty confirm or correct",
    what: "Professors review flagged items first, accept or correct each grade with a reason. Hidden test items measure attention.",
    input: "Triage queue", output: "Signed decisions",
    here: { text: "Queue by risk, one item at a time, no “approve all”, planted anchors.", href: "/review", status: "built" },
    boost: { tool: "Harvey Vault · Legora", idea: "Verify cell by cell",
      how: "Mark cells reviewed, lock them, and track who verified what, with a live count of assigned, verified and flagged cells, so a committee can split the work and see progress." },
  },
  {
    n: "6", title: "Build the evidence",
    what: "Results go into the accreditation table, with an AI-use disclosure and a record anyone can verify.",
    input: "Confirmed decisions", output: "Table 5-1, disclosure, ledger",
    here: { text: "Only confirmed grades count; the hash-chained ledger shows any edit.", href: "/evidence", status: "built" },
    boost: { tool: "Harvey", idea: "Export with citations attached",
      how: "Exported review tables carry a citation column with source snippets, so the self-study can link every number back to the student work behind it." },
  },
  {
    n: "7", title: "Close the loop",
    what: "Faculty interpret the results and decide what to change in the curriculum.",
    input: "Evidence pack", output: "Curricular action",
    here: { text: "Left blank on purpose: “Faculty to Complete”.", href: "/evidence", status: "human" },
  },
];

const STATUS: Record<Status, { label: string; cls: string }> = {
  built: { label: "Built", cls: "text-emerald-700 border-emerald-300" },
  simulated: { label: "Simulated", cls: "text-amber-700 border-amber-300" },
  human: { label: "Human only", cls: "text-indigo-700 border-indigo-300" },
};

export default function WorkflowPage() {
  const [boost, setBoost] = useState(true);

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">AACSB · Assurance of Learning</p>
          <h1 className="mt-2 text-3xl">The accreditation cycle, with an AI agent</h1>
          <p className="mt-2 text-[15px] text-slate-600">Seven stages. The AI does the reading; faculty make every decision.</p>
        </div>
        <button type="button" role="switch" aria-checked={boost} onClick={() => setBoost(!boost)}
          className="flex items-center gap-2.5 text-sm text-slate-600">
          <span className={`relative h-5 w-9 rounded-full transition-colors ${boost ? "bg-indigo-800" : "bg-slate-300"}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-slate-50 transition-all ${boost ? "left-[18px]" : "left-0.5"}`} />
          </span>
          Show where tools help
        </button>
      </div>

      <ol className="relative mt-12">
        <span className="absolute bottom-6 left-[15px] top-2 w-px bg-slate-200" aria-hidden />
        {STAGES.map((s) => {
          const st = STATUS[s.here.status];
          return (
            <li key={s.n} className="relative grid grid-cols-[32px_minmax(0,1fr)] gap-5 pb-10">
              <span className="relative z-10 grid h-8 w-8 place-items-center rounded-full border border-slate-300 bg-slate-50 font-serif text-sm">{s.n}</span>
              <div>
                <h2 className="text-xl leading-8">{s.title}</h2>
                <p className="mt-1 text-[15px] text-slate-600">{s.what}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[12px] text-slate-500">
                  <span>{s.input}</span><ArrowRight className="h-3 w-3 text-rose-500" aria-hidden /><span className="text-slate-800">{s.output}</span>
                </div>

                <div className={`mt-4 grid gap-3 ${boost && s.boost ? "md:grid-cols-2" : ""}`}>
                  <div className="rounded-sm border border-slate-200 bg-white/70 p-4">
                    <div className="flex items-center justify-between">
                      <span className="eyebrow">In this prototype</span>
                      <span className={`rounded-full border px-2 py-px text-[10px] uppercase tracking-wider ${st.cls}`}>{st.label}</span>
                    </div>
                    <p className="mt-2 text-sm text-slate-700">{s.here.text}</p>
                    {s.here.href ? (
                      <Link href={s.here.href} className="group mt-3 inline-flex items-center gap-1 text-sm text-indigo-800">
                        See it <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" aria-hidden />
                      </Link>
                    ) : null}
                  </div>
                  {boost && s.boost ? (
                    <div className="rise rounded-sm border border-indigo-200 bg-indigo-50/60 p-4">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-indigo-700" aria-hidden />
                        <span className="eyebrow text-indigo-800">Optimize with {s.boost.tool}</span>
                      </div>
                      <p className="mt-2 font-serif text-[15px] text-slate-900">{s.boost.idea}</p>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">{s.boost.how}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <section className="border-t border-slate-200 pt-6">
        <p className="eyebrow">Borrowed from doc-heavy vertical AI</p>
        <ul className="mt-3 grid gap-x-8 gap-y-2 text-sm text-slate-700 sm:grid-cols-2">
          <li><b className="font-medium">Cite or abstain.</b> No claim without a pointer to the source.</li>
          <li><b className="font-medium">Grid, not chat.</b> Many documents × fixed questions beats one-off prompts.</li>
          <li><b className="font-medium">Reusable workflows.</b> Same review, every term, no setup.</li>
          <li><b className="font-medium">Verify per cell.</b> Humans sign off on items, not on a batch.</li>
          <li><b className="font-medium">Route by risk.</b> Spend human time where the AI is least sure.</li>
          <li><b className="font-medium">Export the receipts.</b> Citations travel with the numbers.</li>
        </ul>
        <p className="mt-6 text-[11px] leading-relaxed text-slate-400">
          Tool capabilities summarized from public product documentation (Reducto, Harvey, Legora), Dec 2026. None is integrated here; no affiliation.
        </p>
      </section>
    </div>
  );
}
