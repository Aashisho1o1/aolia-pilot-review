"use client";

import Link from "next/link";
import { useState } from "react";
import { Container, NextNav, PageHead } from "@/components/Flow";

/* The Assurance-of-Learning cycle end to end: what happens, what this prototype does,
   and (optionally) a vertical-AI pattern that could speed the stage up.
   Tool notes are summarized from public vendor material; nothing is integrated or affiliated. */

type Status = "built" | "simulated" | "human";

interface Stage {
  n: string;
  title: string;
  what: string;
  io: [string, string];
  here: { text: string; href?: string; status: Status };
  tool?: { name: string; idea: string; how: string };
}

const STAGES: Stage[] = [
  {
    n: "01", title: "Collect student work",
    what: "Pull the assignment and every submission for the learning goal.",
    io: ["PDFs, scans, LMS exports", "Clean text, every sentence numbered"],
    here: { text: "Synthetic memos, pre-segmented into sentence IDs.", status: "simulated" },
    tool: { name: "Reducto", idea: "Parse with coordinates and confidence",
      how: "Layout-aware parsing returns blocks with normalized page bounding boxes and per-block confidence; extraction can cite spreadsheet cells. Sentence IDs could then resolve to an exact region of the page, and low-confidence pages go to a person first. If a cited claim comes back with an empty citation, treat it as unsupported rather than guessing." },
  },
  {
    n: "02", title: "Check the assignment fits the goal",
    what: "Before scoring anyone, confirm the assignment can actually evidence each criterion.",
    io: ["Rubric + assignment brief", "Mismatches for the committee"],
    here: { text: "Preflight flags that the oral defence (C3) cannot be judged from a written memo.", href: "/lab", status: "built" },
    tool: { name: "Legora Playbooks", idea: "The rubric as a rule set",
      how: "Encode the rubric’s rules once and run them across every syllabus and assignment, so deviations are flagged consistently rather than from memory." },
  },
  {
    n: "03", title: "AI proposes a level",
    what: "Per memo and criterion, the AI marks each sub-criterion observed or not, citing sentences. Code turns that into a level.",
    io: ["Numbered memo + rubric", "Proposed level with citations"],
    here: { text: "Scorer verdicts per sub-criterion; Python computes the level.", href: "/review", status: "built" },
    tool: { name: "Hebbia Matrix · Harvey Vault · Legora Tabular Review", idea: "One grid: memos × criteria",
      how: "Documents as rows, questions as columns, every cell cited to its source. Saved as a reusable workflow, each new term runs the same review with no setup." },
  },
  {
    n: "04", title: "A second check, done blind",
    what: "An independent AI scores without seeing the first, and each citation is tested for entailment.",
    io: ["Proposal + cited sentences", "Agreement or a flag"],
    here: { text: "Blind Critic + entailment check; disagreements route to faculty.", href: "/lab", status: "built" },
    tool: { name: "Reducto confidence · EvenUp-style gap check", idea: "Route on document certainty and missing evidence",
      how: "Parse confidence becomes one more routing signal: a level built on shaky OCR gets a human look even when both AIs agree. A missing-documents pass, as in EvenUp’s claims workflow, flags absent sections before anyone scores them." },
  },
  {
    n: "05", title: "Faculty confirm or correct",
    what: "Professors review flagged items first and confirm or correct each level with a reason. A hidden calibration item measures attention.",
    io: ["Triage queue", "Signed decisions"],
    here: { text: "Risk-bucketed queue, one item at a time, no “Approve All”, calibration anchor.", href: "/review", status: "built" },
    tool: { name: "Harvey · Legora", idea: "Verify cell by cell, with permissions intact",
      how: "Cells are marked reviewed and attributed to a person. Both vendors describe connecting document systems so the agent only sees what the signed-in user may see — Legora announces this for NetDocuments; in an MCP-style integration the user’s scope would pass through to every tool call." },
  },
  {
    n: "06", title: "Build the evidence",
    what: "Results enter the accreditation table with an AI-use disclosure and a record anyone can verify.",
    io: ["Confirmed decisions", "Table 5-1, disclosure, ledger"],
    here: { text: "Only confirmed decisions count; the hash-chained ledger exposes any edit.", href: "/evidence", status: "built" },
    tool: { name: "Harvey", idea: "Export with citations attached",
      how: "Exported review tables carry a citation column with source snippets, so the self-study can link every number back to the work behind it." },
  },
  {
    n: "07", title: "Close the loop",
    what: "Faculty interpret the results and decide what changes in the curriculum.",
    io: ["Evidence pack", "Curricular action"],
    here: { text: "Left blank on purpose: “Faculty to Complete”.", href: "/evidence", status: "human" },
  },
];

const STATUS: Record<Status, { label: string; cls: string }> = {
  built: { label: "Built", cls: "text-matcha-700" },
  simulated: { label: "Simulated", cls: "text-kincha-700" },
  human: { label: "Human only", cls: "text-ai-700" },
};

export default function WorkflowPage() {
  const [notes, setNotes] = useState(false);

  return (
    <Container narrow>
      <PageHead eyebrow="AACSB · Assurance of Learning" title="The accreditation cycle, with an AI agent"
        sub="Seven stages. The AI does the reading; faculty make every decision."
        action={
          <button type="button" role="switch" aria-checked={notes} onClick={() => setNotes(!notes)} className="flex items-center gap-2.5 text-[13px] text-sumi-600">
            <span className={`relative h-4 w-8 border transition-colors ${notes ? "border-ai-600 bg-ai-600" : "border-sumi-300 bg-washi-50"}`}>
              <span className={`absolute top-[1px] h-3 w-3 transition-all ${notes ? "left-[17px] bg-washi-50" : "left-[1px] bg-sumi-300"}`} />
            </span>
            Show vertical-AI tool notes
          </button>
        } />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="border-l-2 border-sumi-300 bg-washi-50 px-5 py-4">
          <p className="eyebrow">Before</p>
          <p className="mt-2 text-[14px] leading-relaxed text-sumi-800">Faculty hand-score a sample each term in spreadsheets; evidence is reassembled for the AACSB visit from email and memory.</p>
        </div>
        <div className="border-l-2 border-ai-600 bg-ai-50 px-5 py-4">
          <p className="eyebrow text-ai-700">After</p>
          <p className="mt-2 text-[14px] leading-relaxed text-sumi-800">The agent reads every artifact and cites sentences; faculty spend their time on the flagged decisions; the evidence pack is a by-product of the review.</p>
        </div>
      </div>

      <ol className="border-l border-sumi-300 pl-8">
        {STAGES.map((s) => {
          const st = STATUS[s.here.status];
          return (
            <li key={s.n} className="relative pb-12 last:pb-0">
              <span className="absolute -left-[41px] top-1 bg-washi-100 py-1 font-mono text-[11px] text-sumi-400">{s.n}</span>
              <h2 className="font-serif text-xl font-medium">{s.title}</h2>
              <p className="mt-1 max-w-reading text-[15px] text-sumi-600">{s.what}</p>
              <p className="mt-2 font-mono text-[12px] text-sumi-400">{s.io[0]} <span className="text-shu-600">→</span> <span className="text-sumi-800">{s.io[1]}</span></p>

              <div className={`mt-4 grid gap-3 ${notes && s.tool ? "md:grid-cols-2" : ""}`}>
                <div className="surface px-4 py-3">
                  <div className="flex items-center justify-between">
                    <span className="eyebrow">In this prototype</span>
                    <span className={`font-mono text-[10px] uppercase tracking-wider ${st.cls}`}>{st.label}</span>
                  </div>
                  <p className="mt-2 text-[14px] text-sumi-800">{s.here.text}</p>
                  {s.here.href ? <Link href={s.here.href} className="link mt-2 inline-block text-[13px]">See it →</Link> : null}
                </div>
                {notes && s.tool ? (
                  <div className="rise border-l-2 border-ai-600 bg-ai-50 px-4 py-3">
                    <span className="eyebrow text-ai-700">Pattern · {s.tool.name}</span>
                    <p className="mt-2 font-serif text-[15px] text-sumi-950">{s.tool.idea}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-sumi-600">{s.tool.how}</p>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <section className="border-t border-sumi-200 pt-6">
        <p className="eyebrow">Borrowed from doc-heavy vertical AI</p>
        <ul className="mt-3 grid gap-x-8 gap-y-2 text-[14px] text-sumi-800 sm:grid-cols-2">
          <li><b className="font-medium">Cite or abstain.</b> No claim without a pointer to the source.</li>
          <li><b className="font-medium">Grid, not chat.</b> Many documents × fixed questions.</li>
          <li><b className="font-medium">Reusable workflows.</b> Same review every term, no setup.</li>
          <li><b className="font-medium">Verify per cell.</b> Humans sign off on items, never a batch.</li>
          <li><b className="font-medium">Route by risk.</b> Spend human time where the AI is least sure.</li>
          <li><b className="font-medium">Permissions travel.</b> The agent sees only what the user may see.</li>
        </ul>
        <p className="mt-6 text-[11px] leading-relaxed text-sumi-400">
          Patterns summarized from public vendor documentation and announcements (Reducto, Harvey, Legora, Hebbia, EvenUp), Dec 2026; some are vendor claims we have not tested. None is integrated here; no affiliation.
        </p>
      </section>
      <NextNav prev={{ href: "/evidence", label: "Evidence Pack" }} next={{ href: "/", label: "Back to the walkthrough" }} />
    </Container>
  );
}
