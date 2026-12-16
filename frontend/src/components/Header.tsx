"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Me } from "@/lib/api";

export const STEPS = [
  { href: "/lab", n: "一", label: "Pick policy" },
  { href: "/review", n: "二", label: "Check grades" },
  { href: "/evidence", n: "三", label: "Prove it" },
] as const;

export function activeStep(pathname: string): number {
  if (pathname === "/" || pathname.startsWith("/workflow")) return -1;
  return pathname.startsWith("/evidence") ? 2 : pathname.startsWith("/review") ? 1 : 0;
}

export default function Header() {
  const pathname = usePathname();
  const cur = activeStep(pathname);
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.me().then(setMe).catch(() => setMe(null)); }, []);

  async function switchUser(id: string) {
    setBusy(true);
    try { setMe(await api.switchUser(id)); window.location.reload(); } finally { setBusy(false); }
  }

  async function reset() {
    if (!window.confirm("Start a fresh session? Nothing is deleted.")) return;
    setBusy(true);
    try { await api.resetSession(); window.location.reload(); } finally { setBusy(false); }
  }

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-8 gap-y-2 px-6 py-3">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-sm bg-rose-600 font-serif text-sm text-slate-50" aria-hidden>検</span>
          <span className="font-serif text-lg tracking-wide">Pilot Review</span>
          <span className="eyebrow hidden sm:inline">Synthetic</span>
        </Link>

        <nav aria-label="Steps" className="flex items-center gap-1">
          {[{ href: "/workflow", label: "Workflow" }, { href: "/", label: "Walkthrough" }].map((l) => (
            <Link key={l.href} href={l.href} aria-current={pathname === l.href ? "page" : undefined}
              className={`rounded-sm px-2.5 py-1 text-sm ${pathname === l.href ? "border-b border-rose-500 text-slate-900" : "text-slate-500 hover:text-slate-800"}`}>{l.label}</Link>
          ))}
          <span className="mx-2 h-4 w-px bg-slate-200" aria-hidden />
          <span className="eyebrow mr-1 hidden md:inline">Explore</span>
          {STEPS.map((s, i) => {
            const active = i === cur;
            const done = i < cur;
            return (
              <div key={s.href} className="flex items-center gap-1">
                <Link href={s.href} aria-current={active ? "page" : undefined}
                  className={`group flex items-center gap-2 rounded-sm px-2.5 py-1 text-sm transition ${active ? "text-slate-900" : "text-slate-500 hover:text-slate-800"}`}>
                  <span className={`grid h-5 w-5 place-items-center rounded-full font-serif text-[11px] transition ${active ? "bg-indigo-800 text-slate-50" : done ? "bg-indigo-100 text-indigo-800" : "border border-slate-300 text-slate-500"}`}>{s.n}</span>
                  <span className={active ? "border-b border-rose-500 pb-px" : ""}>{s.label}</span>
                </Link>
                {i < STEPS.length - 1 ? <ChevronRight className="h-3.5 w-3.5 text-slate-300" aria-hidden /> : null}
              </div>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <select aria-label="Reviewer" className="rounded-sm border border-slate-200 bg-transparent px-2 py-1 text-sm text-slate-700"
            value={me?.user.id ?? ""} disabled={!me || busy} onChange={(e) => switchUser(e.target.value)}>
            {me?.accounts.map((a) => <option key={a.id} value={a.id}>{a.display_label}</option>)}
          </select>
          <button type="button" className="btn-ghost" onClick={reset} disabled={busy} title="Reset demo session">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
          </button>
        </div>
      </div>
    </header>
  );
}
