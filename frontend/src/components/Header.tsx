"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, RotateCcw, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type Me } from "@/lib/api";

export const WORKSPACE = [
  { href: "/lab", n: "01", label: "Policy Lab" },
  { href: "/review", n: "02", label: "Faculty Review" },
  { href: "/evidence", n: "03", label: "Evidence Pack" },
] as const;

export function workspaceIndex(pathname: string): number {
  if (pathname === "/") return 0; // the Policy Lab is the landing page
  return WORKSPACE.findIndex((s) => pathname.startsWith(s.href));
}

function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5">
      <span className="brand-emblem" aria-hidden />
      <span className="whitespace-nowrap font-serif text-[17px] font-medium text-ink-950">Pilot Review</span>
    </Link>
  );
}

function Rail({ cur, compact = false }: { cur: number; compact?: boolean }) {
  return (
    <nav aria-label="Workspace steps" className={`flex items-center ${compact ? "gap-1.5" : "gap-2"}`}>
      {WORKSPACE.map((s, i) => {
        const active = i === cur;
        const done = cur > i;
        return (
          <div key={s.href} className="flex items-center gap-2">
            {i > 0 ? <span className="h-px w-5 bg-ink-200" aria-hidden /> : null}
            <Link href={s.href} aria-current={active ? "page" : undefined}
              className={`relative flex items-center gap-1.5 py-1 text-[13px] transition-colors ${active ? "font-medium text-ink-950" : "text-ink-600 hover:text-ink-950"}`}>
              <span className="font-mono text-[11px] text-ink-400">{s.n}</span>
              <span className={compact ? "text-[12px]" : ""}>{s.label}</span>
              {done ? <Check className="h-3 w-3 text-moss-700" aria-label="visited before this step" /> : null}
              {active ? <span className="absolute -bottom-[9px] left-0 right-0 h-[2px] bg-ink-950" aria-hidden /> : null}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

function ReviewerSwitch({ me, busy, onSwitch }: { me: Me | null; busy: boolean; onSwitch: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} disabled={!me || busy} onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 text-[13px] text-ink-600 hover:text-ink-950">
        <UserRound className="h-3.5 w-3.5" aria-hidden />
        <span className="max-w-[140px] truncate">{me?.user.full_name ?? "…"}</span>
      </button>
      {open && me ? (
        <div role="menu" className="absolute right-0 top-8 z-30 w-64 border border-ink-200 bg-paper-50 py-1">
          <p className="eyebrow px-3 py-2">Signed-cookie session</p>
          {me.accounts.map((a) => (
            <button key={a.id} role="menuitemradio" aria-checked={a.id === me.user.id} type="button"
              onClick={() => { setOpen(false); if (a.id !== me.user.id) onSwitch(a.id); }}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-[13px] hover:bg-paper-200 ${a.id === me.user.id ? "text-ink-950" : "text-ink-600"}`}>
              {a.display_label}
              {a.id === me.user.id ? <Check className="h-3.5 w-3.5 text-moss-700" aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function Header() {
  const pathname = usePathname();
  const cur = workspaceIndex(pathname);
  const walkthrough = pathname.startsWith("/walkthrough");
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!walkthrough) api.me().then(setMe).catch(() => setMe(null)); }, [walkthrough]);

  async function switchUser(id: string) {
    setBusy(true);
    try { setMe(await api.switchUser(id)); window.location.reload(); } finally { setBusy(false); }
  }
  async function reset() {
    if (!window.confirm("Start a fresh visitor session? Nothing is deleted; the current chain is kept as evidence.")) return;
    setBusy(true);
    try { await api.resetSession(); window.location.reload(); } finally { setBusy(false); }
  }

  if (walkthrough) {
    return (
      <header className="sticky top-0 z-20 border-b border-ink-200 bg-paper-100/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center justify-between gap-4 px-6 sm:grid sm:grid-cols-[1fr_auto_1fr]">
          <Brand href="/" />
          <span className="eyebrow hidden sm:block">Guided Walkthrough</span>
          <Link href="/" className="justify-self-end whitespace-nowrap text-[13px] text-ink-600 hover:text-ink-950">Open workspace →</Link>
        </div>
      </header>
    );
  }

  return (
    <>
    <header className="sticky top-0 z-20 border-b border-ink-200 bg-paper-100/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-6 px-6">
        <Brand href="/" />
        <div className="hidden flex-1 justify-center md:flex"><Rail cur={cur} /></div>
        <div className="ml-auto flex items-center gap-4 md:ml-0">
          <Link href="/walkthrough" className="hidden text-[13px] text-ink-600 hover:text-ink-950 lg:inline">Guided walkthrough</Link>
          <span className="hidden h-4 w-px bg-ink-200 lg:block" aria-hidden />
          <Link href="/workflow" aria-current={pathname.startsWith("/workflow") ? "page" : undefined}
            className={`text-[13px] ${pathname.startsWith("/workflow") ? "font-medium text-ink-950" : "text-ink-600 hover:text-ink-950"}`}>Workflow</Link>
          <span className="h-4 w-px bg-ink-200" aria-hidden />
          <ReviewerSwitch me={me} busy={busy} onSwitch={switchUser} />
          <span className="h-4 w-px bg-ink-200" aria-hidden />
          <button type="button" onClick={reset} disabled={busy} className="flex items-center gap-1.5 text-[13px] text-ink-600 hover:text-ink-950">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
          </button>
        </div>
      </div>
      <div className="flex h-10 items-center gap-4 overflow-x-auto border-t border-ink-200 px-6 md:hidden">
        <Rail cur={cur} compact />
        <Link href="/walkthrough" className="ml-auto shrink-0 whitespace-nowrap text-[12px] text-indigo-600">Walkthrough →</Link>
      </div>
    </header>
      {/* Side tab: the guided walkthrough is always one click away, without taking the landing page. */}
    <Link href="/walkthrough"
      className="fixed right-0 top-1/2 z-20 hidden -translate-y-1/2 rounded-l-[2px] border border-r-0 border-ink-200 bg-paper-50 px-2 py-4 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-600 transition-colors [writing-mode:vertical-rl] hover:border-indigo-600 hover:text-indigo-600 md:block">
      Guided walkthrough →
    </Link>
    </>
  );
}
