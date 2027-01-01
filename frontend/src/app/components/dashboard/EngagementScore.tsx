import { engagementScore, scoreTier, SCORE_TIER_LABEL, type ScorePlatform, type ScoreTier } from "@mushin/contracts";

/** Tier colours (owner, 25 Nov): Top 10% / Strong cyan, Typical soft indigo, Low muted slate. */
const TIER_CHIP: Record<ScoreTier, string> = {
  top: "bg-cyan-700 text-white",
  strong: "bg-cyan-100 text-cyan-800",
  typical: "bg-indigo-50 text-indigo-700",
  low: "bg-slate-100 text-slate-600",
  unknown: "bg-slate-100 text-slate-500",
};

/**
 * The headline engagement figure: the 1.0–10.0 Engagement Score with its tier (owner, 29 Nov: the number only, no
 * per-follower line under it). Size "sm" for cards, "md" for the profile panel.
 */
/** `tier` false hides the Typical / Strong word (owner, 7 Dec: not on cards). */
/** Facebook pages are creator-added and not measured by MUSHIN (Stage 2), so they never get a score. */
export const scoreFor = (rate: number | null, platform: ScorePlatform | "facebook") => (platform === "facebook" ? null : engagementScore(rate, platform));

/** The score's own colour (31 Dec): emerald 9+, cyan 7+, amber 5+, red below; all AA on white. */
export const scoreTextColor = (score: number): string => (score >= 9 ? "text-[#047857]" : score >= 7 ? "text-[#0E7490]" : score >= 5 ? "text-[#92400E]" : "text-[#B91C1C]");

export function EngagementScore({ rate, platform, size = "sm", tier: showTier = true }: { rate: number | null; platform: ScorePlatform | "facebook"; size?: "sm" | "md"; tier?: boolean }) {
  const score = scoreFor(rate, platform);
  const tier = scoreTier(score);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-1.5">
        {score === null ? (
          <span className={`${size === "md" ? "text-[15px]" : "text-[13px]"} font-bold text-slate-500`}>—</span>
        ) : (
          <span className={`${size === "md" ? "text-[18px]" : "text-lg"} font-bold leading-none tabular-nums ${scoreTextColor(score)}`} data-testid="engagement-score">
            {score.toFixed(1)}
            <span className="text-[11px] font-semibold text-slate-600"> / 10</span>
          </span>
        )}
        {showTier && <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${TIER_CHIP[tier]}`}>{SCORE_TIER_LABEL[tier]}</span>}
      </div>
    </div>
  );
}
