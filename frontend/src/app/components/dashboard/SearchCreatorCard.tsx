import { RatingBadge } from "../orders/Reviews";
import { memo, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Bookmark, Check, MapPin, Star } from "lucide-react";
import { iqLevel } from "../../api/levels";
import { initialsAvatar } from "../../api/search-mapping";
import type { Creator } from "./CreatorProfilePanel";
import { ReviewCreatorButton } from "./ReviewCreatorButton";
import { VerifiedBadge } from "./VerifiedBadge";
import { EngagementScore } from "./EngagementScore";
import { PLATFORM_LABEL, PlatformIcon } from "./PlatformIcon";

/**
 * Search result card: photo first (platform and fit score over it), then name, handle, place and niche, the two
 * headline figures, the honesty markers (why it matched, freshness, contact) and the actions. Every value is the
 * creator's stored record; an unknown figure shows as "—", never as zero.
 */
/** The IQ pill's star colour (owner's Discovery mockup): emerald 90+, cyan 75+, amber 55+, coral below. */
const starColor = (iq: number) => (iq >= 90 ? "#34D399" : iq >= 75 ? "#06B6D4" : iq >= 55 ? "#FBBF24" : "#F87171");

function SearchCreatorCardView({
  creator,
  index,
  selected,
  onSelect,
  onOpen,
  onShortlist,
  sourceMode = "db_search",
}: {
  creator: Creator;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onShortlist: () => void;
  /** Email the creator through outreach (owner, 18 Nov); shown only when the creator has an email address. */
  /** Where the card is shown, recorded with a review (owner directive 2026-11-15 §3). */
  sourceMode?: "db_search" | "live_discovery";
}) {
  // A stored photo that fails to load shows the initials avatar, like a creator with no photo (never an empty box).
  const [photoFailed, setPhotoFailed] = useState(false);
  const noPhoto = creator.avatar.startsWith("data:") || photoFailed;
  const place = [creator.city, creator.country, creator.niche].filter((x) => x && x !== "Unknown").join(" • ");
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, delay: Math.min(index, 12) * 0.03, ease: [0.22, 1, 0.36, 1] }}>
      <div
        className={`lift group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-white shadow-sm hover:border-[#0A0F24]/30 ${
          selected ? "border-[#06B6D4] ring-2 ring-[#06B6D4]/25" : "border-[#E2E8F0]"
        }`}
      >
        <div className="relative aspect-square w-full overflow-hidden bg-gradient-to-br from-slate-800 to-cyan-900">
          <button type="button" onClick={onOpen} tabIndex={-1} aria-hidden className="block h-full w-full">
            {noPhoto ? (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-cyan-50">
                <img src={photoFailed ? initialsAvatar(creator.name) : creator.avatar} alt="" className="h-20 w-20 rounded-full ring-4 ring-white" />
              </div>
            ) : (
              <img src={creator.avatar} alt="" loading="lazy" onError={() => setPhotoFailed(true)} className="h-full w-full object-cover object-top transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
            )}

          </button>
          <button
            type="button"
            role="checkbox"
            aria-checked={selected}
            onClick={onSelect}
            aria-label={`Select ${creator.name}`}
            className={`absolute left-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-lg border shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-[#06B6D4] ${
              selected ? "border-[#0A0F24] bg-[#0A0F24] text-white" : "border-white/60 bg-white/85 text-transparent hover:bg-white"
            }`}
          >
            <Check aria-hidden className="h-4 w-4" strokeWidth={3} />
          </button>
          {creator.score > 0 && (
            <span className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-full bg-[#0A0F24] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-white shadow-sm" title="IQ score: how well this creator fits your search and how well their content performs (0-100).">
              <Star aria-hidden className="h-3.5 w-3.5" style={{ color: starColor(creator.score), fill: starColor(creator.score) }} />
              IQ {creator.score}
              <span className="sr-only">({iqLevel(creator.score).word})</span>
            </span>
          )}
          <span className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-black/5 transition-transform duration-300 group-hover:scale-110" title={PLATFORM_LABEL[creator.platform]}>
            <PlatformIcon platform={creator.platform} className="h-4 w-4" />
            <span className="sr-only">{PLATFORM_LABEL[creator.platform]}</span>
          </span>
        </div>

        <div className="flex flex-1 flex-col justify-between p-4">
          <button type="button" onClick={onOpen} className="block w-full rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4]">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-base font-bold tracking-tight text-slate-900 transition-colors group-hover:text-teal-700">{creator.name}</span>
              {creator.verified && <VerifiedBadge platform={creator.platform} />}
            </span>
            <span className="mb-2 block text-xs font-medium text-slate-500">@{creator.handle}</span>
            <span className="mb-2 flex flex-wrap gap-1.5">
              {creator.claimed && <span title="The creator claimed this profile on MUSHIN and verified it" className="rounded-full bg-[#ecfeff] px-2 py-0.5 text-[10px] font-semibold text-[#0E7490] ring-1 ring-[#06B6D4]/40">Claimed by creator</span>}
              {creator.provenCreator && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Verified Creator</span>}
              {creator.creatorTier && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">{creator.creatorTier === "celebrity_mega" ? "Celebrity / Mega · 1M+" : creator.creatorTier.replace("_", " ")}</span>}
              {creator.approachable && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">Approachable</span>}
              {creator.primaryNiche && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">Primary niche: {creator.primaryNiche}</span>}
            </span>
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">{place || "Place and niche not known yet"}</span>
            </span>
          </button>

          <div className="mt-4">
            <dl className="mb-3 grid grid-cols-2 gap-2 tabular-nums">
              <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                <dt className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#475569]">{creator.platform === "youtube" ? "Subscribers" : "Followers"}</dt>
                <dd className="text-[14px] font-bold leading-5 text-[#0A0F24]">{creator.followers}</dd>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                <dt className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#475569]">Engagement</dt>
                {creator.engagement !== null ? (
                  <dd><EngagementScore rate={creator.engagement} platform={creator.platform} tier={false} /></dd>
                ) : creator.engagementNote === "policy_restricted" ? (
                  <dd className="text-[11px] font-medium leading-tight text-slate-500" title="YouTube's API rules don't allow MUSHIN to calculate engagement for YouTube channels.">Not available for YouTube</dd>
                ) : (
                  <dd className="text-[11px] font-medium leading-tight text-slate-500" title="Likes are hidden on recent posts, or there are too few recent posts to calculate it.">Likes hidden or too few posts</dd>
                )}
              </div>
            </dl>
            <div className="mb-3 -mt-1 flex items-center justify-between gap-2 text-[12px]">
              <RatingBadge average={creator.dealRating?.average ?? null} count={creator.dealRating?.count ?? 0} className="text-[11px]" />
              {creator.ratePerVideoPkr != null
                ? <span className="tabular-nums" title="The creator's own price for one video, as told to MUSHIN"><span className="text-[#64748B]">From </span><span className="font-bold text-[#0A0F24]">Rs {creator.ratePerVideoPkr.toLocaleString("en-PK")}</span></span>
                : <span className="text-[#64748B]">Rate not listed</span>}
            </div>
            <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
              <button onClick={onOpen} className="press group/btn flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#0A0F24] px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#06B6D4]/50 disabled:opacity-50">
                View Profile
                <ArrowRight aria-hidden className="h-3.5 w-3.5 text-[#06B6D4] transition-transform group-hover/btn:translate-x-0.5" />
              </button>
              <button onClick={onShortlist} title="Save to shortlist" aria-label={`Save ${creator.name} to a shortlist`} className="press rounded-full border border-[#E2E8F0] p-2 text-[#475569] transition-colors hover:bg-slate-50 hover:text-[#06B6D4] focus:outline-none focus:ring-2 focus:ring-[#06B6D4]/50 disabled:opacity-50">
                <Bookmark aria-hidden className="h-4 w-4" />
              </button>
              <ReviewCreatorButton creatorId={creator.id} creatorName={creator.name} platform={creator.platform === "facebook" ? null : creator.platform} sourceMode={sourceMode} compact />
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Memoised (owner, 25 Nov: lag): selecting one card no longer re-renders every card on the page. The callbacks are
 * fresh arrows on each parent render but only call state setters, so a card re-renders only when what it shows changes.
 */
export const SearchCreatorCard = memo(SearchCreatorCardView, (a, b) => a.creator === b.creator && a.selected === b.selected && a.index === b.index && a.sourceMode === b.sourceMode);
