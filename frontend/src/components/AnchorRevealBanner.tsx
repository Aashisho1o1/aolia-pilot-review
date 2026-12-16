import { Anchor } from "lucide-react";
import type { AnchorReveal } from "@/lib/api";
import { LevelBadge } from "./ui";

export default function AnchorRevealBanner({ reveal }: { reveal: AnchorReveal }) {
  const tone = reveal.result === "CAUGHT" ? "border-emerald-300 bg-emerald-50 text-emerald-950"
    : reveal.result === "MISSED" ? "border-amber-300 bg-amber-50 text-amber-950" : "border-slate-300 bg-slate-50 text-slate-900";
  return (
    <div role="status" className={`rounded-lg border p-4 ${tone}`}>
      <div className="flex items-center gap-2 font-semibold"><Anchor className="h-4 w-4" aria-hidden /> Calibration Anchor Completed</div>
      <p className="mt-1 text-sm">{reveal.message}</p>
      {reveal.criterion_is_flawed_item ? (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          <span>AI proposal was <LevelBadge level={reveal.ai_proposal_was} /></span>
          <span>Committee gold <LevelBadge level={reveal.gold_level} /></span>
        </div>
      ) : null}
      {reveal.gold_rationale ? <p className="mt-2 text-xs opacity-80">{reveal.gold_rationale}</p> : null}
    </div>
  );
}
