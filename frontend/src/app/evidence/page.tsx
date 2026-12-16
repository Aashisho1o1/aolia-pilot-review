"use client";

import { Copy, Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import LedgerVerifierPanel from "@/components/LedgerVerifierPanel";
import Table51Preview from "@/components/Table51Preview";
import { DeltaStrip, PageHead } from "@/components/Flow";
import { ErrorBox, Hash, Loading, fmt } from "@/components/ui";
import { api, ApiError, type ApiErrorDetail, type EvidencePack, type LedgerEvent, type Me, type Verification } from "@/lib/api";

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

  async function download() {
    window.location.href = api.evidenceDownloadUrl("B");
    window.setTimeout(() => { void refreshLedger(); }, 800);
  }

  if (error) return <ErrorBox error={error} />;
  if (!pack) return <Loading label="Assembling evidence pack…" />;
  const o = pack.oversight;

  return (
    <div className="space-y-8">
      <PageHead title="Prove the record" sub="What an accreditation reviewer can check for themselves."
        done="The professor’s decisions were recorded, each linked to the one before."
        now="Verify the record is intact, and export the evidence."
        right={<button type="button" className="btn-primary" onClick={download}><Download className="h-4 w-4" aria-hidden /> Download .json</button>} />
      <DeltaStrip caption="Oversight" items={[
        { label: "Confirmed", to: String(o.confirmed_count), tone: "neutral" },
        { label: "Corrected", to: String(o.overridden_count), dir: o.overridden_count ? "up" : "flat", tone: "good" },
        { label: "Anchors caught", to: `${o.anchors_caught}/${o.anchor_items_total}`, dir: o.anchors_caught ? "up" : "flat", tone: "good" },
        { label: "α  AI vs human ceiling", from: fmt(o.ai_human_alpha), to: fmt(o.human_human_alpha), tone: "neutral" },
        { label: "Chain", to: verification?.status ?? o.ledger.status, dir: (verification?.status ?? o.ledger.status) === "BROKEN" ? "down" : "flat", tone: (verification?.status ?? o.ledger.status) === "BROKEN" ? "bad" : "good" },
      ]} />

      <section aria-label="Measured oversight summary" className="card p-4">
        <p className="eyebrow">Detail</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          <span>Rubric <Hash value={o.rubric_sha256} /></span>
          <span>Model <code className="font-mono">{o.scorer_model_id}</code></span>
          <span>Prompt <Hash value={o.prompt_template_sha256} /></span>
          <span>Ledger head <Hash value={o.ledger.head_hash} /></span>
          <span>Reviewer: {me?.user.display_label}</span>
          <span title={o.review_duration_note}>Median review {o.median_review_duration_sec ?? "—"}s</span>
        </div>
      </section>

      <LedgerVerifierPanel label={label} events={events} verification={verification} tamperEnabled={me?.demo_tamper_enabled ?? false}
        tamperInfo={tamperInfo} expiredResult={expired} busy={busy} onVerify={verify} onTamper={tamper} onExpired={testExpired} />

      <section className="card" aria-labelledby="disc-h">
        <div className="card-h flex items-center justify-between">
          <h2 id="disc-h">AI-use disclosure</h2>
          <button type="button" className="btn-ghost" onClick={async () => { await navigator.clipboard.writeText(disclosure); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }}>
            <Copy className="h-4 w-4" aria-hidden /> {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <textarea aria-label="AI-use disclosure draft" className="h-72 w-full resize-y border-0 p-4 font-mono text-xs leading-relaxed text-slate-800 focus:ring-0"
          value={disclosure} onChange={(e) => setDisclosure(e.target.value)} />
              </section>

      <Table51Preview table={pack.table_5_1} />
    </div>
  );
}
