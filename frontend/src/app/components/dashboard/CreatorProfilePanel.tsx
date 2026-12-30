import { useEffect, useState, type ReactNode } from "react";
import { CreatorMarketplaceSection } from "./CreatorMarketplace";
import { AnimatePresence, motion } from "motion/react";
import { Bookmark, Mail, MapPin, Plus, ShieldCheck, Star, type TrendingUp, X } from "lucide-react";
import type { ContactAvailability, MatchReason } from "@mushin/contracts";
import { useBillingSummary } from "../../api/billing";
import { useActiveJobs, useStartJob } from "../../api/discovery";
import { isOpenJob, jobStatusText } from "../../api/discovery-mapping";
import { useCreatorProfile } from "../../api/search";
import { avatarFallback, formatCount, formatEr } from "../../api/search-mapping";
import { perViewLevel } from "../../api/levels";
import { EngagementScore } from "./EngagementScore";
import { blockedReasonFor } from "../../lib/eligibility";
import { providerActionsLockedText } from "../../lib/provider-actions";
import { relative } from "../../lib/time";
import { useConfirm, useToast } from "../../lib/toast";
import { CampaignDrawer } from "./CampaignDrawer";
import { ShortlistDrawer, type DrawerCreator } from "./ShortlistDrawer";
import { PLATFORM_LABEL, PlatformIcon } from "./PlatformIcon";
import { VerifiedBadge } from "./VerifiedBadge";
import type { BioLink } from "@mushin/contracts";
import { ApproachPicker } from "./Approach";
import { OtherAccountsRow, type OpenedAccount } from "./LinkedAccounts";

export type Creator = {
  /** The creator claimed this MUSHIN profile and verified it (Stage 2); absent on cards from older responses. */
  claimed?: boolean;
  /** Brands' revealed deal reviews (0165): shown as "4.9 ★ (12)" or "New". */
  dealRating?: { average: number | null; count: number };
  /** Set on catalogue search cards: why the creator matched the query (CAT-005). */
  matchedOn?: MatchReason[];
  /** Set on cards found by Find New Creators (sub-project 4B). */
  discovery?: { isNew: boolean; reason: string | null };
  id: string;
  handle: string;
  name: string;
  avatar: string;
  /** Facebook pages are added by creators in the portal (Stage 2) and are not measured by MUSHIN. */
  platform: "instagram" | "tiktok" | "youtube" | "facebook";
  city: string;
  country?: string | null;
  niche: string;
  primaryNiche?: string | null;
  /** "Estimated niche · Based on N recent posts" when the niche was read from posts, not the bio (directive 2026-11-03). */
  nicheNote?: string | null;
  followers: string;
  followersNum: number | null;
  /** null when unknown or not calculated for the source (e.g. YouTube data under policy review). */
  engagement: number | null;
  /** Median views per recent post on the main profile (search cards show it for YouTube and TikTok). */
  typicalViews?: number | null;
  /** The creator's own price for one video in PKR, as told to MUSHIN (owner, 10 Dec). */
  ratePerVideoPkr?: number | null;
  /** Profile and bio links as icons (search cards, owner 25 Nov). */
  bioLinks?: BioLink[];
  /** Why engagement is missing on the card: the API's own reason, never assumed from the platform. */
  engagementNote: "policy_restricted" | "insufficient_posts" | null;
  /** null until MUSHIN has assessed the creator (never shown without evidence, SRS §5.5). */
  authenticity: number | null;
  fake: number | null;
  /** IQ score for the current search (0 when opened outside a search). */
  score: number;
  fitLabel: string;
  verified: boolean;
  provenCreator?: boolean;
  approachable?: boolean;
  creatorTier?: "celebrity_mega" | "macro" | "mid_tier" | "micro" | "nano" | "emerging" | null;
  posts: number;
  avgLikes: string;
  avgComments: string;
  followersFreshness: "current" | "aging" | "unknown" | "stale";
  hasContact: boolean;
  /** null when not known yet (a creator opened from a link before its profile loads). */
  contactAvailability: ContactAvailability | null;
};

const PLATFORM_NAME: Record<Creator["platform"], string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook" };
const COUNTRY: Record<string, string> = { PK: "Pakistan" };
const CREATOR_TIER_LABEL: Record<NonNullable<Creator["creatorTier"]>, string> = { celebrity_mega: "Celebrity / Mega · 1M+", macro: "Macro", mid_tier: "Mid-tier", micro: "Micro", nano: "Nano", emerging: "Emerging" };


/** The API's own reason a metric is missing, never a generic "Unavailable" (master directive 2026-11-03, Part 7). */
function missingNote(note: "policy_restricted" | "not_collected" | "insufficient_posts" | null): string {
  if (note === "policy_restricted") return "Policy restricted for YouTube";
  if (note === "not_collected") return "Not collected yet";
  return "Likes hidden or too few recent posts";
}

/**
 * Content consistency: the posting rate measured on the profile's latest fetch (0097), else the one in the stored
 * assessment (signals.ts posting_regularity), else the date of the newest post. YouTube rates are policy restricted.
 */
export function consistency(evidence: { signal: string; detail: string }[], profile?: { platform: string; postsPerWeek?: number | null; lastPostAt?: string | null } | null, now = Date.now()): { value: string; note: string } {
  const level = (n: number) => ({ value: n >= 3 ? "High" : n >= 1 ? "Medium" : "Low", note: `~${n % 1 === 0 ? n : n.toFixed(1)} posts per week` });
  const idleDays = profile?.lastPostAt ? Math.floor((now - Date.parse(profile.lastPostAt)) / 86_400_000) : null;
  if (idleDays !== null && idleDays > 90) return { value: "Inactive", note: `No new posts for ${idleDays.toLocaleString()} days` };
  if (profile?.postsPerWeek !== null && profile?.postsPerWeek !== undefined) return level(profile.postsPerWeek);
  const row = evidence.find((e) => e.signal === "posting_regularity");
  const perWeek = row ? /about ([\d.]+) times? a week/i.exec(row.detail) : null;
  if (perWeek) return level(Number(perWeek[1]));
  const idle = row ? /no new posts for ([\d,]+) days/i.exec(row.detail) : null;
  if (idle) return { value: "Inactive", note: `No new posts for ${idle[1]} days` };
  if (idleDays !== null) return { value: idleDays <= 30 ? "Active" : "Occasional", note: idleDays === 0 ? "Posted today" : `Last post ${idleDays} day${idleDays === 1 ? "" : "s"} ago` };
  if (profile?.platform === "youtube") return { value: "—", note: "Policy restricted for YouTube" };
  return { value: "—", note: "No recent posts to measure" };
}

/**
 * View details (owner design, 18 Nov): one quick-view card — who, four measurements, location evidence, the direct
 * contact and the two main actions. Every value is the creator's own data; a value MUSHIN does not have shows "—".
 * Closes on Escape or a click outside.
 */
export { nextUntitled } from "../../lib/reach-out";

export function CreatorProfilePanel({ creator, onClose, onGoToCampaigns }: { creator: Creator | null; onClose: () => void; onCompare?: (c: Creator) => void; onGoToCampaigns?: () => void; sourceMode?: "db_search" | "live_discovery" }) {
  const id = creator?.id ?? null;
  const profile = useCreatorProfile(id);
  const start = useStartJob();
  const jobs = useActiveJobs();
  const confirm = useConfirm();
  const toast = useToast();
  const billing = useBillingSummary().data;
  const refreshLocked = providerActionsLockedText(billing);
  // The free trial has no Approach emails (owner's plan table, 7 Dec): the button says so instead of always refusing.
  const approachLocked = billing?.status === "trialing" ? "Approach is part of the paid plans, not the free trial." : null;
  const [campaignFor, setCampaignFor] = useState<DrawerCreator[] | null>(null);
  // Approach for this creator, or for another account of theirs that is a creator of its own (owner, 8 Dec).
  const [approachFor, setApproachFor] = useState<{ id: string; name: string; cost: number } | null>(null);
  const [shortlistFor, setShortlistFor] = useState<DrawerCreator[] | null>(null);
  // Owner, 6 Dec: another account of this creator, opened beside this card.
  const [side, setSide] = useState<OpenedAccount | null>(null);
  useEffect(() => setSide(null), [id]);
  const p = profile.data;
  const primary = p?.profiles.find((x) => x.platform === p.platform) ?? p?.profiles[0];
  const shownPlatform = primary?.platform ?? creator?.platform ?? "instagram";
  const blocked = p ? blockedReasonFor([p.eligibility]) : null;
  const refreshing = jobs.data?.jobs.find((j) => j.kind === "refresh" && j.creatorId === id && isOpenJob(j)) ?? null;
  // The Approach dialog over the profile takes Escape itself (UX-A11Y-01); the profile stays open under it.
  const drawerOpen = campaignFor !== null || shortlistFor !== null || approachFor !== null;

  useEffect(() => {
    if (!creator) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !drawerOpen && !document.querySelector("[role=alertdialog]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [creator, onClose, drawerOpen]);

  async function onRefresh() {
    if (!p || !id) return;
    const ok = await confirm({ title: `Refresh @${p.handle}'s data for ${p.refreshCost} credits?`, body: "MUSHIN fetches their latest public numbers and assesses them again. If it fails, the credits are returned.", confirmLabel: `Refresh for ${p.refreshCost} credits`, cancelLabel: "Not now" });
    if (!ok) return;
    start.mutate(
      { kind: "refresh", creatorId: id, confirmedCost: p.refreshCost },
      {
        onSuccess: (r) => (r.status === "up_to_date" ? toast.info("Already up to date", `Updated ${relative(r.updatedAt)}. No credits used.`) : toast.success("Refresh started", "The profile updates when it finishes.")),
        onError: (err) => toast.error("Couldn't refresh this creator", err instanceof Error ? err.message : undefined),
      },
    );
  }

  const asDrawer = (c: Creator): DrawerCreator => ({ id: c.id, name: p?.displayName ?? c.name, handle: c.handle, avatar: p?.avatarUrl ?? c.avatar, city: p?.city ?? null });
  const verified = primary ? primary.verified : (p?.verified ?? creator?.verified ?? false);
  // Owner, 6 Dec: Approach when MUSHIN holds a working email for the creator (never shown to the customer).
  const canApproach = !!p && !p.minorProtected && ["email_and_phone", "email_unverified", "email_verified"].includes(p.contactAvailability);
  const refreshTitle = refreshLocked ?? `Fetch this creator's latest public data for ${p?.refreshCost ?? 0} credits`;

  return (
    <>
      <AnimatePresence>
        {creator && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: "easeOut" }} onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 z-50 flex flex-col items-center gap-5 overflow-y-auto bg-slate-900/55 p-4 lg:flex-row lg:justify-center lg:p-6">
            <DetailsCard
              label="Creator profile"
              onClose={onClose}
              name={p?.displayName ?? creator.name}
              avatar={p?.avatarUrl ?? creator.avatar}
              verified={verified}
              provenCreator={creator.provenCreator}
              creatorTier={creator.creatorTier}
              approachable={creator.approachable}
              primaryNiche={p?.nicheClassification?.main ?? creator.primaryNiche}
              platform={shownPlatform}
  line={p ? detailsLine(p) : [creator.primaryNiche, creator.city, creator.niche].filter((v, i, a) => v && v !== "Unknown" && a.indexOf(v) === i).join(" • ")}
              badge={creator.score > 0 ? (
                <div className="flex items-center gap-1 rounded-full bg-cyan-50 px-3 py-1.5 text-[#006172]" title="IQ score: how well this creator matches your search.">
                  <Star aria-hidden className="h-4 w-4 fill-[#06B6D4] text-[#06B6D4]" />
                  <span className="text-base font-bold tracking-tight">{creator.score} IQ</span>
                </div>
              ) : null}
              updated={
                <>
                  <span>{refreshing ? jobStatusText(refreshing) : `Last updated ${p ? relative(p.lastScrapedAt) : "…"}`}</span>
                  {p && !refreshing && (
                    <>
                      <span>•</span>
                      <button onClick={() => void onRefresh()} disabled={start.isPending || refreshLocked !== null} title={refreshTitle} className="text-cyan-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50">↻ Refresh</button>
                    </>
                  )}
                </>
              }
            >
              {profile.isPending ? (
                <div className="flex flex-1 items-center justify-center py-12 text-sm text-slate-500">Loading…</div>
              ) : profile.isError ? (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  Couldn't load this creator. <button className="font-semibold underline" onClick={() => void profile.refetch()}>Try again</button>
                </div>
              ) : p ? (
                <>
                  {p.otherAccounts.length > 0 && <OtherAccountsRow creatorId={p.id} accounts={p.otherAccounts} onShow={setSide} />}
                  <Figures p={p} platform={shownPlatform} fallbackFollowers={creator.followersNum} />
                  {/* Stage 2: what the creator published themselves (claimed profiles), kept apart from MUSHIN's measured figures. */}
                  <CreatorMarketplaceSection creatorId={p.id} creatorName={p.displayName} />
                  {/* Owner, 6 Dec: no email, phone or link is shown; MUSHIN writes to the creator for the customer (Approach). */}
                  <CardActions
                    canApproach={canApproach}
                    blocked={blocked}
                    approachLocked={approachLocked}
                    onApproach={() => setApproachFor({ id: p.id, name: p.displayName, cost: p.revealCost })}
                    onShortlist={() => setShortlistFor([asDrawer(creator)])}
                    onCampaign={() => setCampaignFor([asDrawer(creator)])}
                  />
                </>
              ) : null}
            </DetailsCard>
            {side && (
              <SideAccount
                account={side}
                mainId={p?.id ?? null}
                approachLocked={approachLocked}
                onClose={() => setSide(null)}
                onApproach={setApproachFor}
                onShortlist={(c) => setShortlistFor([c])}
                onCampaign={(c) => setCampaignFor([c])}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {approachFor && <ApproachPicker creator={approachFor} onClose={() => setApproachFor(null)} />}
      <ShortlistDrawer open={shortlistFor !== null} creators={shortlistFor ?? []} onClose={() => setShortlistFor(null)} />
      <CampaignDrawer open={campaignFor !== null} creators={campaignFor ?? []} onClose={() => setCampaignFor(null)} onGoToCampaigns={onGoToCampaigns} />
    </>
  );
}

type Profile = NonNullable<ReturnType<typeof useCreatorProfile>["data"]>;

/** "Niche • City, Country": a specific topic replaces its niche ("PUBG", not "Gaming"; owner, 23 Nov). */
function detailsLine(p: Profile): string {
  const niche = (p.nicheLabels?.length ? p.nicheLabels.slice(0, 2).join(" · ") : null) ?? p.nicheClassification?.main ?? p.niches[0] ?? null;
  const place = [p.city, p.country ? (COUNTRY[p.country] ?? p.country) : null].filter(Boolean).join(", ");
  return [niche, place].filter(Boolean).join(" • ");
}

/**
 * One creator card (owner, 7 Dec): large and centred, the same for the opened profile and for each of the creator's
 * other accounts beside it. No handle or profile link is shown (owner, 7 Dec); the platform shows as its logo.
 */
function DetailsCard({ label, onClose, name, avatar, verified, provenCreator, creatorTier, approachable, primaryNiche, platform, line, badge, updated, children }: { label: string; onClose: () => void; name: string; avatar: string | null; verified: boolean; provenCreator?: boolean; creatorTier?: Creator["creatorTier"]; approachable?: boolean; primaryNiche?: string | null; platform: Creator["platform"]; line: string; badge?: ReactNode; updated?: ReactNode; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, y: 6 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="relative my-auto flex max-h-[94vh] min-h-[min(80vh,760px)] w-full max-w-[640px] shrink-0 flex-col overflow-hidden rounded-3xl bg-white shadow-2xl shadow-indigo-950/25"
    >
      <div className="h-1.5 w-full shrink-0 bg-gradient-to-r from-[#57dffe] via-[#06B6D4] to-[#0B112B]" />
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-7 pb-7 pt-6">
        <div className="flex items-start justify-between gap-4 pr-8">
          <div className="flex min-w-0 items-center gap-4">
            <div className="h-16 w-16 shrink-0 rounded-full bg-gradient-to-br from-[#06B6D4] to-[#0B112B] p-0.5 shadow-sm">
              <img src={avatar ?? ""} alt="" onError={avatarFallback(name)} className="h-full w-full rounded-full bg-white object-cover" />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-bold tracking-tight text-slate-900">{name}</h2>
                {verified && <VerifiedBadge platform={platform} />}
                {provenCreator && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Verified Creator</span>}
                {creatorTier && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">{CREATOR_TIER_LABEL[creatorTier]}</span>}
                {approachable && <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">Approachable</span>}
                {primaryNiche && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">Primary niche: {primaryNiche}</span>}
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700"><PlatformIcon platform={platform} className="h-3.5 w-3.5" />{PLATFORM_LABEL[platform]}</span>
              </div>
              <div className="flex items-center gap-1.5 text-sm text-slate-500">
                <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{line || "Niche and city not known yet"}</span>
              </div>
              {updated && <div className="flex items-center gap-1 text-xs text-slate-500">{updated}</div>}
            </div>
          </div>
          {badge}
        </div>
        {children}
      </div>
    </motion.div>
  );
}

/** The measurements of one account: the same tiles for the main profile and every other account. */
function Figures({ p, platform, fallbackFollowers = null }: { p: Profile; platform: Creator["platform"]; fallbackFollowers?: number | null }) {
  const prof = p.profiles.find((x) => x.platform === platform) ?? p.profiles[0];
  const engagement = prof?.engagementRate ?? null;
  const auth = p.authenticity;
  const authenticity = !auth
    ? { value: "—", note: "" }
    : auth.status === "assessed"
      ? { value: `${auth.score}%`, note: "" }
      : { value: "—", note: auth.status === "restricted" ? "Not assessed for YouTube" : auth.status === "pending" ? "Assessment in progress" : auth.status === "insufficient_data" ? "Not enough posts to assess" : "Not assessed yet" };
  const steady = consistency(auth?.status === "assessed" ? auth.evidence : [], prof);
  return (
    <div className="grid grid-cols-2 gap-3">
      <Tile label={platform === "youtube" ? "Subscribers" : "Followers"} value={formatCount(prof?.followers ?? fallbackFollowers)} note={prof?.freshness.followers === "aging" || prof?.freshness.followers === "stale" ? "Fetched 30+ days ago" : `On ${PLATFORM_NAME[platform]}`} />
      <div className="flex flex-col justify-between rounded-2xl bg-slate-50 px-4 py-3.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Engagement score</div>
        <div className="my-1"><EngagementScore rate={engagement} platform={platform} size="md" /></div>
        {engagement === null && <div className="text-xs text-slate-500">{missingNote(prof?.metricsNote ?? null)}</div>}
      </div>
      {/* Video reach next to engagement (owner, 25 Nov): typical views, and for TikTok engagement per view. */}
      {platform !== "instagram" && <Tile label="Typical views" value={prof?.typicalViews == null ? "—" : formatCount(prof.typicalViews)} note={prof?.typicalViews == null ? "Not enough recent videos" : ""} />}
      {platform === "tiktok" && <Tile label="Engagement per view" accent value={prof?.engagementPerView == null ? "—" : formatEr(prof.engagementPerView)} level={prof?.engagementPerView == null ? undefined : perViewLevel(prof.engagementPerView)} note="" />}
      <Tile label="Audience authenticity" value={authenticity.value} valueIcon={auth?.status === "assessed"} note={authenticity.note} />
      <Tile label="Content consistency" value={steady.value} note={steady.note} />
      {/* The creator's own price for one video, from their reply to MUSHIN (owner, 10 Dec). */}
      {p.rates.length ? (
        <div className="col-span-full rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">Published rates</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {p.rates.map((rate) => (
              <div key={rate.id} className="rounded-lg bg-slate-50 px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-semibold text-slate-700">{rate.service}</span>
                  <span className="text-[13px] font-bold tabular-nums text-slate-900">{rate.currency} {rate.amountLabel ?? rate.amount.toLocaleString(rate.currency === "PKR" ? "en-PK" : undefined, { maximumFractionDigits: 2 })}</span>
                </div>
                {rate.deliverables && <p className="mt-1 text-[11px] text-slate-600">{rate.deliverables}</p>}
                {rate.terms && <p className="mt-1 text-[11px] text-slate-500">{rate.terms}</p>}
                <p className="mt-1 text-[10px] text-slate-400">{rate.source === "creator" ? "Creator-submitted" : "Catalogue rate"}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Tile label="Rate per video" value={p.ratePerVideoPkr == null ? "—" : `Rs ${p.ratePerVideoPkr.toLocaleString("en-PK")}`} note={p.ratePerVideoPkr == null ? "No published rate" : "Legacy rate"} />
      )}
    </div>
  );
}

/** The Approach / Shortlist / Add to Campaign buttons, the same on the main card and on another account's card. */
function CardActions({ canApproach, blocked, approachLocked, onApproach, onShortlist, onCampaign }: { canApproach: boolean; blocked: string | null; approachLocked: string | null; onApproach: () => void; onShortlist: () => void; onCampaign: () => void }) {
  return (
        <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-2">
          {canApproach && (
            <button onClick={onApproach} disabled={blocked !== null || approachLocked !== null} title={blocked ?? approachLocked ?? undefined} className="flex items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm font-semibold text-cyan-800 shadow-sm transition-colors hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-50">
              <Mail aria-hidden className="h-4 w-4" /> <span>Approach</span>
            </button>
          )}
          <button onClick={onShortlist} disabled={blocked !== null} title={blocked ?? undefined} className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:border-[#06B6D4]/60 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            <Bookmark aria-hidden className="h-4 w-4 text-[#06B6D4]" /> <span>Shortlist</span>
          </button>
          <button onClick={onCampaign} disabled={blocked !== null} title={blocked ?? undefined} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0B112B] px-5 py-3 text-sm text-white shadow-md shadow-indigo-950/20 transition-all hover:bg-[#0F172A] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50">
            <Plus aria-hidden className="h-4 w-4 text-[#57dffe]" /> <span className="font-semibold">Add to Campaign</span>
          </button>
        </div>
  );
}

/**
 * Another account of the creator (owner, 6 Dec, "side by side"), shown with the same complete card (owner, 7 Dec): its own
 * figures from its own reading, its own Refresh (owner, 8 Dec), and, when it is a creator of its own in MUSHIN, the same
 * Approach / Shortlist / Add to Campaign buttons as the main card.
 */
function SideAccount({ account, mainId, approachLocked, onClose, onApproach, onShortlist, onCampaign }: {
  account: OpenedAccount;
  mainId: string | null;
  approachLocked: string | null;
  onClose: () => void;
  onApproach: (c: { id: string; name: string; cost: number }) => void;
  onShortlist: (c: DrawerCreator) => void;
  onCampaign: (c: DrawerCreator) => void;
}) {
  const q = useCreatorProfile(account.creatorId);
  const start = useStartJob();
  const jobs = useActiveJobs();
  const confirm = useConfirm();
  const toast = useToast();
  const refreshLocked = providerActionsLockedText(useBillingSummary().data);
  const p = q.data;
  const prof = p?.profiles.find((x) => x.platform === account.platform) ?? p?.profiles[0];
  const ownCreator = !!p && p.id !== mainId;
  const blocked = p ? blockedReasonFor([p.eligibility]) : null;
  const canApproach = !!p && !p.minorProtected && ["email_and_phone", "email_unverified", "email_verified"].includes(p.contactAvailability);
  const cost = p ? (p.refreshCosts?.[account.platform] ?? p.refreshCost) : 0;
  const refreshing = jobs.data?.jobs.find((j) => j.kind === "refresh" && j.creatorId === account.creatorId && isOpenJob(j)) ?? null;
  const drawer = (x: Profile): DrawerCreator => ({ id: x.id, name: x.displayName, handle: prof?.handle ?? x.handle, avatar: prof?.avatarUrl ?? x.avatarUrl, city: x.city ?? null });

  async function onRefresh() {
    if (!p) return;
    const ok = await confirm({ title: `Refresh this ${PLATFORM_LABEL[account.platform]} account for ${cost} credits?`, body: "MUSHIN reads this account's latest public numbers again. If it fails, the credits are returned." });
    if (!ok) return;
    start.mutate(
      { kind: "refresh", creatorId: account.creatorId, platform: account.platform, confirmedCost: cost },
      {
        onSuccess: (r) => (r.status === "up_to_date" ? toast.info("Already up to date", `Updated ${relative(r.updatedAt)}. No credits used.`) : toast.success("Refresh started", "The account updates when it finishes.")),
        onError: (err) => toast.error("Couldn't refresh this account", err instanceof Error ? err.message : undefined),
      },
    );
  }

  return (
    <DetailsCard
      label={`${PLATFORM_LABEL[account.platform]} account`}
      onClose={onClose}
      name={p?.displayName ?? PLATFORM_LABEL[account.platform]}
      avatar={prof?.avatarUrl ?? p?.avatarUrl ?? null}
      verified={prof?.verified ?? false}
      platform={account.platform}
      line={p ? detailsLine(p) : ""}
      updated={
        p ? (
          <>
            <span>{refreshing ? jobStatusText(refreshing) : `Last updated ${relative(p.lastScrapedAt)}`}</span>
            {!refreshing && (
              <>
                <span>•</span>
                <button onClick={() => void onRefresh()} disabled={start.isPending || refreshLocked !== null} title={refreshLocked ?? `Fetch this account's latest public data for ${cost} credits`} className="text-cyan-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50">Refresh</button>
              </>
            )}
          </>
        ) : undefined
      }
    >
      {q.isPending ? (
        <div className="flex flex-1 items-center justify-center py-12 text-sm text-slate-500">Loading…</div>
      ) : !p ? (
        <p className="text-sm text-slate-500">This account has no figures yet.</p>
      ) : (
        <>
          <Figures p={p} platform={account.platform} />
          {ownCreator && (
            <CardActions
              canApproach={canApproach}
              blocked={blocked}
              approachLocked={approachLocked}
              onApproach={() => onApproach({ id: p.id, name: p.displayName, cost: p.revealCost })}
              onShortlist={() => onShortlist(drawer(p))}
              onCampaign={() => onCampaign(drawer(p))}
            />
          )}
        </>
      )}
    </DetailsCard>
  );
}

function Tile({ label, value, note, accent = false, valueIcon = false, icon: Icon, level }: { label: string; value: string; note: string; accent?: boolean; valueIcon?: boolean; icon?: typeof TrendingUp; level?: { word: string; chip: string } }) {
  return (
    <div className="flex flex-col justify-between rounded-2xl bg-slate-50 px-4 py-3.5">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="my-1 flex items-baseline gap-1.5">
        <span className={`text-2xl font-bold tabular-nums ${accent ? "text-cyan-700" : "text-slate-900"}`}>{value}</span>
        {valueIcon && <ShieldCheck aria-hidden className="h-4 w-4 shrink-0 text-[#06B6D4]" />}
        {level && <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${level.chip}`}>{level.word}</span>}
      </div>
      {/* Notes only say why a figure is missing; filled tiles stay clean (owner, 29 Nov). */}
      {(note || Icon) && <div className={`flex items-center gap-1 text-xs ${Icon ? "font-medium text-cyan-700" : "text-slate-500"}`}>
        {Icon && <Icon aria-hidden className="h-3.5 w-3.5" />}
        <span>{note}</span>
      </div>}
    </div>
  );
}
