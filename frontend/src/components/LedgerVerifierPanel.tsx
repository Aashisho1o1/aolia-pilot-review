"use client";

import type { ApiErrorDetail, LedgerEvent, Verification } from "@/lib/api";
import { HashDiffBox } from "./DiffPrimitives";
import { Hash } from "./ui";

interface Props {
  label: string;
  events: LedgerEvent[];
  verification: Verification | null;
  tamperEnabled: boolean;
  tamperInfo: string | null;
  expiredResult: { status: number; detail: ApiErrorDetail } | null;
  busy: boolean;
  onVerify: () => void;
  onTamper: () => void;
  onExpired: () => void;
}

function payloadSummary(p: Record<string, unknown>): string {
  return Object.entries(p).filter(([k]) => !k.endsWith("_digest_sha256")).slice(0, 4)
    .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ");
}

export default function LedgerVerifierPanel(props: Props) {
  const { events, verification: v, expiredResult } = props;
  const brokenSeq = v?.status === "BROKEN" ? v.broken_at_seq : null;
  const head = events[events.length - 1]?.event_hash;
  return (
    <section aria-labelledby="ledger-h" className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="ledger-h" className="font-serif text-xl font-medium">Audit ledger</h2>
        <span className="font-mono text-[11px] text-ink-400">{props.label}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-ink-200 py-4">
        <div className="flex flex-wrap items-center gap-1.5" aria-label={`${events.length} events`}>
          {events.map((e) => (
            <span key={e.seq} title={`#${e.seq} ${e.action}`}
              className={`h-2 w-2 rounded-full ${brokenSeq !== null && e.seq >= brokenSeq ? "bg-vermilion-600" : e.action === "ACCESS_DENIED" ? "bg-ochre-700" : "bg-moss-700"}`} />
          ))}
        </div>
        <span className="font-mono text-[11px] text-ink-400">{events.length} events · head <Hash value={head} /></span>
        <button type="button" className="btn-primary ml-auto" onClick={props.onVerify} disabled={props.busy}>Verify Chain Integrity</button>
      </div>

      {v ? (
        v.status === "BROKEN" ? (
          <div className="space-y-2">
            <HashDiffBox v={v} events={events} />
            <p className="text-[12px] text-ink-600">Reset starts a fresh chain; the altered chain is kept as evidence.</p>
          </div>
        ) : (
          <p role="status" className="rise font-mono text-[13px] text-moss-700">✓ {v.message}</p>
        )
      ) : null}

      <div className="surface px-5 py-4">
        <p className="eyebrow">Sandbox governance tests</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="btn-quiet" onClick={props.onExpired} disabled={props.busy}>Test Expired Cycle Access (CYCLE-2026-FALL-CLOSED)</button>
          <button type="button" className="btn-alert" onClick={props.onTamper} disabled={props.busy || !props.tamperEnabled}
            title={props.tamperEnabled ? "Edits one row in this visitor's chain with triggers bypassed" : "Disabled on this deployment; use python eval/tamper_demo.py --seq <N>"}>
            Simulate Rogue DBA Tamper (Sandbox)
          </button>
        </div>
        {expiredResult ? (
          <p className="mt-3 text-[13px]">
            <span className="font-mono font-medium text-vermilion-600">HTTP {expiredResult.status} {expiredResult.detail.code}</span>
            <span className="text-ink-600"> — {expiredResult.detail.message}</span>
            {expiredResult.detail.audit_event ? <span className="text-ink-400"> Logged as ACCESS_DENIED (seq {expiredResult.detail.audit_event.seq}).</span> : null}
          </p>
        ) : null}
        {props.tamperInfo ? <p className="mt-3 text-[12px] leading-relaxed text-ink-600">{props.tamperInfo}</p> : null}
      </div>

      <div className="max-h-[440px] overflow-auto border-y border-ink-200">
        <table className="w-full min-w-[900px]">
          <thead className="sticky top-0 border-b border-ink-200 bg-paper-100">
            <tr><th className="th">Seq</th><th className="th">Time (UTC)</th><th className="th">Actor</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Payload (IDs only)</th><th className="th">Hash</th></tr>
          </thead>
          <tbody className="divide-y divide-ink-200">
            {events.map((e) => (
              <tr key={e.seq} className={brokenSeq !== null && e.seq === brokenSeq ? "bg-vermilion-50" : e.action === "ACCESS_DENIED" ? "bg-ochre-50" : ""}>
                <td className="td tabular py-3 font-mono text-[12px]">{e.seq}</td>
                <td className="td whitespace-nowrap py-3 font-mono text-[11px] text-ink-400">{e.created_at.replace("T", " ").replace("Z", "")}</td>
                <td className="td py-3 text-[12px]"><div className="text-ink-950">{e.actor_type}</div><div className="text-ink-400">{e.actor_id}</div></td>
                <td className="td py-3 font-mono text-[12px] text-ink-950">{e.action}</td>
                <td className="td py-3 font-mono text-[11px]">{e.entity_ref}</td>
                <td className="td max-w-[320px] truncate py-3 text-[11px] text-ink-600" title={JSON.stringify(e.payload)}>{payloadSummary(e.payload)}</td>
                <td className="td whitespace-nowrap py-3"><Hash value={e.event_hash} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
