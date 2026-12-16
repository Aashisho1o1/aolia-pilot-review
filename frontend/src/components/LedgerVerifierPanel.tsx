"use client";

import { Ban, FlaskConical, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ApiErrorDetail, LedgerEvent, Verification } from "@/lib/api";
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

const ACTOR_TONE: Record<string, string> = {
  HUMAN: "text-indigo-800", AI_SCORER: "text-slate-700", AI_CRITIC: "text-slate-700", SYSTEM_GUARD: "text-amber-800",
};

function payloadSummary(p: Record<string, unknown>): string {
  return Object.entries(p).filter(([k]) => !k.endsWith("_digest_sha256")).slice(0, 5)
    .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ");
}

export default function LedgerVerifierPanel(props: Props) {
  const { events, verification: v, expiredResult } = props;
  const brokenSeq = v?.status === "BROKEN" ? v.broken_at_seq : null;
  return (
    <section className="card" aria-labelledby="ledger-h">
      <div className="card-h flex flex-wrap items-center gap-2">
        <h2 id="ledger-h">Ledger</h2>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-600">{props.label}</span>
        <span className="text-xs font-normal text-slate-500">{events.length} events</span>
      </div>
      <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3">
        <button type="button" className="btn-primary" onClick={props.onVerify} disabled={props.busy}><ShieldCheck className="h-4 w-4" aria-hidden /> Verify chain</button>
        <button type="button" className="btn-danger" onClick={props.onTamper} disabled={props.busy || !props.tamperEnabled}
          title={props.tamperEnabled ? "Sandbox: simulate a rogue DBA editing one row" : "Disabled on this deployment; use python eval/tamper_demo.py --seq <N>"}>
          <FlaskConical className="h-4 w-4" aria-hidden /> Simulate tamper
        </button>
        <button type="button" className="btn-ghost" onClick={props.onExpired} disabled={props.busy}><Ban className="h-4 w-4" aria-hidden /> Try expired cycle</button>
      </div>

      {v ? (
        v.status === "BROKEN" ? (
          <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            <p className="flex items-center gap-1.5 text-base font-semibold"><ShieldAlert className="h-5 w-5" aria-hidden /> CHAIN BROKEN AT EVENT #{v.broken_at_seq}</p>
            <p className="mt-1 font-mono text-xs">{v.failure}: expected {v.expected_hash ?? v.expected_prev_hash} · stored {v.stored_hash ?? v.stored_prev_hash}</p>
            <p className="mt-1 text-xs">Reset to continue; the altered chain is kept.</p>
          </div>
        ) : (
          <div role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">
            <ShieldCheck className="mr-1 inline h-4 w-4" aria-hidden />{v.message}
          </div>
        )
      ) : null}
      {props.tamperInfo ? <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-600">{props.tamperInfo}</p> : null}
      {expiredResult ? (
        <div className="border-b border-slate-100 px-4 py-2 text-xs">
          <span className="font-semibold text-rose-700">HTTP {expiredResult.status} {expiredResult.detail.code}</span> — {expiredResult.detail.message}
          {expiredResult.detail.audit_event ? <span className="ml-1 text-slate-500">Logged as event #{expiredResult.detail.audit_event.seq}.</span> : null}
        </div>
      ) : null}

      <div className="max-h-[420px] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 bg-slate-50">
            <tr><th className="th">Seq</th><th className="th">Time (UTC)</th><th className="th">Actor</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Payload (structured)</th><th className="th">prev → hash</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {events.map((e) => (
              <tr key={e.seq} className={e.seq === brokenSeq ? "bg-rose-100" : e.action === "ACCESS_DENIED" ? "bg-amber-50" : ""}>
                <td className="td font-mono text-xs">#{e.seq}</td>
                <td className="td whitespace-nowrap font-mono text-[11px] text-slate-500">{e.created_at.replace("T", " ").replace("Z", "")}</td>
                <td className={`td text-xs ${ACTOR_TONE[e.actor_type] ?? ""}`}><div className="font-medium">{e.actor_type}</div><div className="text-slate-500">{e.actor_id}</div></td>
                <td className="td font-mono text-xs font-semibold">{e.action}</td>
                <td className="td font-mono text-[11px]">{e.entity_ref}</td>
                <td className="td max-w-[360px] truncate text-[11px] text-slate-600" title={JSON.stringify(e.payload)}>{payloadSummary(e.payload)}</td>
                <td className="td whitespace-nowrap text-[11px]"><Hash value={e.prev_hash === "GENESIS" ? null : e.prev_hash} n={6} />{e.prev_hash === "GENESIS" ? <code className="font-mono text-slate-500">GENESIS</code> : null} → <Hash value={e.event_hash} n={6} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
