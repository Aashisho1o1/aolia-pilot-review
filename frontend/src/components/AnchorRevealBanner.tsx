import type { AnchorReveal } from "@/lib/api";
import { LevelBadge } from "./ui";

export default function AnchorRevealBanner({ reveal }: { reveal: AnchorReveal }) {
  const caught = reveal.result === "CAUGHT";
  const voided = reveal.result === "NOT_SCORED_REFERENCE_VIEWED";
  const label = caught ? "Caught" : reveal.result === "MISSED" ? "Missed" : voided ? "Not scored" : "Completed";
  const tone = caught ? "border-matcha-700 bg-matcha-50" : voided ? "border-sumi-300 bg-washi-200" : "border-kincha-700 bg-kincha-50";
  const text = caught ? "text-matcha-700" : voided ? "text-sumi-800" : "text-kincha-700";
  return (
    <div role="status" className={`rise border-l-2 px-4 py-3 ${tone}`}>
      <p className={`font-serif text-lg font-medium ${text}`}>Calibration Check: {label}</p>
      <p className="mt-1 text-[13px] text-sumi-600">
        {voided ? "The reference was opened before deciding, so this check is void. " : null}
        Excluded from student/program Table 5-1 totals; logged for committee oversight health.
      </p>
      {reveal.criterion_is_flawed_item ? (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-sumi-600">
          <span>AI proposal <LevelBadge level={reveal.ai_proposal_was} /></span>
          <span>Committee gold <LevelBadge level={reveal.gold_level} /></span>
        </div>
      ) : null}
      {reveal.gold_rationale ? <p className="mt-2 max-w-reading text-[12px] leading-relaxed text-sumi-600">{reveal.gold_rationale}</p> : null}
    </div>
  );
}
