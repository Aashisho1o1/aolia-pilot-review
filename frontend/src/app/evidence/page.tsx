"use client";

import { Copy, Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import LedgerVerifierPanel from "@/components/LedgerVerifierPanel";
import Table51Preview from "@/components/Table51Preview";
import { LevelDiffPill } from "@/components/DiffPrimitives";
import { Container, DeltaStrip, NextNav, PageHead } from "@/components/Flow";
import { ErrorBox, Hash, Loading, fmt } from "@/components/ui";
import { api, ApiError, type ApiErrorDetail, type EvidencePack, type LedgerEvent, type Me, type QueueItem, type Spine, type Verification } from "@/lib/api";

export default function EvidencePage() {
  const [pack, setPack] = useState<EvidencePack | null>(null);
  const [events, setEvents] = useState<LedgerEvent[]>([]);
  const [label, setLabel] = useState("");
  const [verification, setVerification] = useState<Verification | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [disclosure, setDisclosure] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tamperInfo, setTamperInfo] = useState<string | null>(null);
  const [expired, setExpired] = useState<{ status: number; detail: ApiErrorDetail } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spine, setSpine] = useState<Spine | null>(null);
  const [decided, setDecided] = useState<QueueItem[]>([]);

  const refreshLedger = useCallback(async () => {
    const l = await api.ledger();
    setEvents(l.events);
    setLabel(l.label);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [p, m] = await Promise.all([api.evidencePack("B"), api.me()]);
        setPack(p); setMe(m); setDisclosure(p.disclosure_draft);
        const [s, q] = await Promise.all([api.summary("B"), api.queue("B")]);
        setSpine(s.spine ?? null);
        // Calibration items are committee-level only and never listed with cohort decisions.
        setDecided(q.items.filter((i) => i.decision && i.is_calibration_anchor !== true));
        await refreshLedger();
      } catch (e) { setError(e instanceof ApiError ? e.message : String(e)); }
    })();
  }, [refreshLedger]);

  async function verify() {
    setBusy(true);
    try { setVerification(await api.verify()); } finally { setBusy(false); }
  }

  async function tamper() {
    setBusy(true);
    try {
      const r = await api.demoTamper();
      setTamperInfo(`Sandbox: event #${r.tampered_seq} (${r.action}) altered with triggers bypassed. ${r.explanation} CLI equivalent: ${r.cli_equivalent}`);
      setVerification(null);
      await refreshLedger();
    } catch (e) { setTamperInfo(e instanceof ApiError ? e.message : String(e)); } finally { setBusy(false); }
  }

  async function testExpired() {
    setBusy(true);
    try {
      await api.testExpired();
      setExpired({ status: 200, detail: { message: "Unexpectedly allowed — check fixture expiry." } });
    } catch (e) {
      if (e instanceof ApiError) setExpired({ status: e.status, detail: e.detail });
    } finally {
      await refreshLedger();
      setBusy(false);
    }
  }

  async function downloadSnapshot() {
    window.location.href = api.evidenceDownloadUrl("B");
    window.setTimeout(() => { void refreshLedger(); }, 800);
  }

  if (error) return <ErrorBox error={error} />;
  if (!pack) return <Loading label="Assembling evidence pack…" />;
  const o = pack.oversight;
  const chain = verification?.status ?? o.ledger.status;
  const download = (
    <button type="button" className="btn-primary" onClick={downloadSnapshot}><Download className="h-3.5 w-3.5" aria-hidden /> Download Evidence Snapshot (.json)</button>
  );

  return (
    <Container>
      <PageHead eyebrow="03 · Evidence Pack / Stage 5 Close the Loop · Governance Ledger" title="What an accreditation reviewer can verify"
        sub="Measured oversight, an append-only hash chain, scope enforcement, and a Table 5-1 built only from confirmed decisions." />
      <DeltaStrip caption="Demo contains 1 calibration check; production norming uses 5–8% pooled across reviewers with both flawed-AI and correct-AI anchors."
        items={[
          { label: "Confirmed · Overrides", value: `${o.confirmed_count} · ${o.overridden_count}`, note: `${o.overrides_with_rationale} overrides with rationale`, tone: o.overridden_count ? "gain" : "neutral" },
          { label: "Calibration caught", value: `${o.anchors_caught}/${o.anchor_items_total}`,
            note: o.anchors_voided_reference_viewed ? `${o.anchors_voided_reference_viewed} void (reference opened first)` : "Committee-level only", tone: o.anchors_caught ? "gain" : "neutral" },
          { label: "AI vs. human α", value: fmt(o.ai_human_alpha), note: `Human–human ceiling ${fmt(o.human_human_alpha)}`, tone: "neutral" },
          { label: "Ledger chain", value: chain === "BROKEN" ? "Broken" : chain === "VERIFIED" ? "Intact" : chain,
            note: verification ? "Verified just now" : "Status at load", tone: chain === "BROKEN" ? "risk" : "gain" },
        ]} />
      <p className="-mt-6 font-mono text-[11px] text-ink-400">
        rubric <Hash value={o.rubric_sha256} /> · model {o.scorer_model_id} · prompts <Hash value={o.prompt_template_sha256} /> · reviewer {me?.user.full_name ?? "—"} · median review {o.median_review_duration_sec ?? "—"}s
      </p>

      <LedgerVerifierPanel label={label} events={events} verification={verification} tamperEnabled={me?.demo_tamper_enabled ?? false}
        tamperInfo={tamperInfo} expiredResult={expired} busy={busy} onVerify={verify} onTamper={tamper} onExpired={testExpired} />

      <section aria-labelledby="disc-h">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="disc-h" className="font-serif text-xl font-medium">AI-use disclosure draft</h2>
          <button type="button" className="btn-quiet" onClick={async () => { await navigator.clipboard.writeText(disclosure); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }}>
            <Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? "Copied" : "Copy Disclosure"}
          </button>
        </div>
        <textarea aria-label="AI-use disclosure draft" value={disclosure} onChange={(e) => setDisclosure(e.target.value)}
          className="mt-4 h-72 w-full resize-y border border-ink-200 bg-paper-50 p-5 font-mono text-[12px] leading-relaxed text-ink-800" />
        <p className="mt-2 text-[11px] text-ink-400">Generated from ledger counts and run metadata; edits stay in this browser until copied.</p>
      </section>

      <section aria-labelledby="dec-h">
        <h2 id="dec-h" className="font-serif text-xl font-medium">Recorded decisions</h2>
        <p className="mt-1 text-[13px] text-ink-600">What faculty changed, item by item. Only these feed Table 5-1.</p>
        {decided.length ? (
          <ul className="mt-4 divide-y divide-ink-200 border-y border-ink-200">
            {decided.map((i) => (
              <li key={i.proposal_id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
                <span className="w-28 font-mono text-[12px] text-ink-950">{i.anon_code} · {i.criterion_id}</span>
                <LevelDiffPill from={i.proposed_level} to={i.decision?.final_level} outcome={i.decision?.decision_type === "OVERRIDDEN" ? "override" : "confirm"} />
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 border-y border-ink-200 py-3 text-[13px] text-ink-400">No cohort decisions recorded in this session yet.</p>}
      </section>

      <Table51Preview table={pack.table_5_1} action={download} term={spine?.term_label} traces={pack.confirmed_traces ?? []} />
      <NextNav prev={{ href: "/review", label: "Faculty Review" }} next={{ href: "/workflow", label: "The 5-stage accreditation workflow" }} />
    </Container>
  );
}
