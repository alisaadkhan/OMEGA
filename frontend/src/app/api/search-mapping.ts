import type { ContactAvailability, CreatorCard, CreatorProfile, InterpretResponse, LookupResponse, MatchReason, SearchFilters, SearchRequest, SearchResponse, SearchResult } from "@mushin/contracts";
import { ApiError } from "./http";
import { expandNiche, nicheGroupLabel } from "./niche-groups";
import type { Creator } from "../components/dashboard/CreatorProfilePanel";
import type { ContactTrust } from "../components/dashboard/states";

// Facebook (scope C.5): pages added by the creator or staff; a page counts once it has a recorded audience (projection.ts).
export type UiPlatform = "all" | "instagram" | "tiktok" | "youtube" | "facebook";
export type UiFilters = {
  platform: UiPlatform;
  city: string | null;
  niche: string | null;
  followerBand: string | null;
  minEng: string | null;
  minScore: string | null;
  verifiedOnly: boolean;
  contactOnly: boolean;
  freshOnly: boolean;
  /** Price per video band (owner, 10 Dec), e.g. "Under Rs 25k"; optional so saved searches from before still load. */
  rateBand?: string | null;
  /** Only creators who claimed their MUSHIN profile (Stage 2); optional so saved searches from before still load. */
  claimedOnly?: boolean;
  /** Filters the screen has no control for (e.g. from AI chips): sent as-is and shown as removable chips. */
  extra: Partial<SearchFilters>;
};

const BANDS: Record<string, { followersMin: number; followersMax?: number }> = {
  "10K–100K": { followersMin: 10_000, followersMax: 99_999 },
  "100K–1M": { followersMin: 100_000, followersMax: 999_999 },
  "1M+": { followersMin: 1_000_000 },
};
/** Price per video bands in PKR (owner, 10 Dec): only creators who shared a price. */
export const RATE_BANDS: Record<string, { rateMinPkr?: number; rateMaxPkr?: number }> = {
  "Under Rs 25k": { rateMaxPkr: 24_999 },
  "Rs 25k–75k": { rateMinPkr: 25_000, rateMaxPkr: 75_000 },
  "Rs 75k–200k": { rateMinPkr: 75_001, rateMaxPkr: 200_000 },
  "Over Rs 200k": { rateMinPkr: 200_001 },
  "Price shared": { rateMinPkr: 0 },
};
const PERCENT = (v: string | null) => (v ? Number.parseInt(v, 10) : undefined);
const ENGAGEMENT_PRESETS = [2, 5, 8];

type ExtraKey = "creatorCountry" | "audienceCountry" | "followers" | "engagementMin" | "engagement" | "niches";

/** Removes one filter the screen has no control for (`followers` and `engagement` remove both ends of the range). */
export function withoutExtra(extra: Partial<SearchFilters>, key: ExtraKey): Partial<SearchFilters> {
  const { creatorCountry, audienceCountry, followersMin, followersMax, engagementMin, engagementMax, niches, ...rest } = extra;
  return {
    ...rest,
    ...(key !== "creatorCountry" && creatorCountry !== undefined ? { creatorCountry } : {}),
    ...(key !== "audienceCountry" && audienceCountry !== undefined ? { audienceCountry } : {}),
    ...(key !== "followers" && followersMin !== undefined ? { followersMin } : {}),
    ...(key !== "followers" && followersMax !== undefined ? { followersMax } : {}),
    ...(key !== "engagement" && key !== "engagementMin" && engagementMin !== undefined ? { engagementMin } : {}),
    ...(key !== "engagement" && engagementMax !== undefined ? { engagementMax } : {}),
    ...(key !== "niches" && niches !== undefined ? { niches } : {}),
  };
}

/** Labels for every filter the screen has no control for, so none is applied silently (SRS REQ-02.02). */
/**
 * The conditions a search actually ran with, in the user's terms (natural-language master prompt §5): read from the
 * executed request, never from the screen, so a filter changed after the search is not reported as applied.
 */
export function appliedFilterLabels(f: SearchFilters): string[] {
  const out: string[] = [];
  if (f.platform) out.push(`platform ${f.platform}`);
  if (f.niches.length > 0) out.push(`niche ${[...new Set(f.niches.map(nicheGroupLabel))].join(" or ")}`);
  if (f.creatorCity) out.push(`city ${f.creatorCity}`);
  if (f.creatorCountry) out.push(`creator country ${f.creatorCountry}`);
  if (f.audienceCountry) out.push(`audience country ${f.audienceCountry}`);
  if (f.followersMin !== undefined && f.followersMax !== undefined) out.push(`followers ${formatCount(f.followersMin)}–${formatCount(f.followersMax)}`);
  else if (f.followersMin !== undefined) out.push(`followers ${formatCount(f.followersMin)}+`);
  else if (f.followersMax !== undefined) out.push(`followers up to ${formatCount(f.followersMax)}`);
  if (f.engagementMin !== undefined) out.push(`engagement ${f.engagementMin}%+`);
  if (f.engagementMax !== undefined) out.push(`engagement up to ${f.engagementMax}%`);
  if (f.minAuthenticity !== undefined) out.push(`authenticity ${f.minAuthenticity}+`);
  if (f.verifiedOnly) out.push("verified only");
  if (f.claimedOnly) out.push("claimed by the creator");
  if (f.hasContact) out.push("has contact");
  if (f.freshOnly) out.push("fresh data only");
  return out;
}

export function extraChips(extra: Partial<SearchFilters>): { key: ExtraKey; label: string }[] {
  const out: { key: ExtraKey; label: string }[] = [];
  if (extra.creatorCountry) out.push({ key: "creatorCountry", label: extra.creatorCountry });
  if (extra.audienceCountry) out.push({ key: "audienceCountry", label: `Audience ${extra.audienceCountry}` });
  const { followersMin: fMin, followersMax: fMax } = extra;
  if (fMin !== undefined && fMax !== undefined) out.push({ key: "followers", label: `Followers ${formatCount(fMin)}–${formatCount(fMax)}` });
  else if (fMin !== undefined) out.push({ key: "followers", label: `Followers ${formatCount(fMin)}+` });
  else if (fMax !== undefined) out.push({ key: "followers", label: `Followers up to ${formatCount(fMax)}` });
  const { engagementMin: eMin, engagementMax: eMax } = extra;
  if (eMin !== undefined && eMax !== undefined) out.push({ key: "engagement", label: `ER ${eMin}–${eMax}%` });
  else if (eMin !== undefined) out.push({ key: "engagement", label: `ER ${eMin}%+` });
  else if (eMax !== undefined) out.push({ key: "engagement", label: `ER up to ${eMax}%` });
  if (extra.niches && extra.niches.length > 0) out.push({ key: "niches", label: extra.niches.join(" + ") });
  return out;
}

/** The one place the screen's state becomes an API request. */
/** The first page of a search; later pages reuse the request with the cursor the API returned. */
export function requestFor(text: string, ui: UiFilters, confirmedCost: number, cursor?: string): SearchRequest {
  return { text: text.trim(), filters: catalogueFilters(toFilters(ui)), confirmedCost, ...(cursor ? { cursor } : {}) };
}

/**
 * Catalogue search (owner, 29 Nov) filters by platform and follower size only: niche works for "Find new creators"
 * alone, and the engagement, authenticity, verified, contact and fresh-data filters were removed.
 */
export function catalogueFilters(f: SearchFilters): SearchFilters {
  const { engagementMin: _e, engagementMax: _x, minAuthenticity: _a, ...rest } = f;
  return { ...rest, niches: [], verifiedOnly: false, hasContact: false, freshOnly: false };
}

/** Same request = same query key: re-running it must re-fetch, since setting an equal key fetches nothing. */
export function sameRequest(a: SearchRequest | null, b: SearchRequest | null): boolean {
  return a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b);
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** 4xx means the request itself is wrong; repeating it cannot help. */
export function shouldRetrySearch(failures: number, err: unknown): boolean {
  if (err instanceof ApiError && err.status >= 400 && err.status < 500) return false;
  return failures < 2;
}

export function searchErrorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong while searching. Please try again.";
}

/**
 * No City filter in search (owner master directive 2026-11-03, Part 2; it had been switched on earlier that day). Cities
 * stay extracted, stored and shown on creator profiles; no search, typed, AI-suggested or saved, sends a city condition.
 */
export const CITY_FILTER_ENABLED = false;

/** The cities offered as filter chips: the Pakistani cities the catalogue covers (most creators first). */
export const FILTER_CITIES = ["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Peshawar", "Multan", "Faisalabad", "Quetta"] as const;

export function toFilters(s: UiFilters): SearchFilters {
  const band = s.followerBand ? BANDS[s.followerBand] : undefined;
  const engagementMin = PERCENT(s.minEng);
  const minAuthenticity = PERCENT(s.minScore);
  // A preset the user picked replaces the matching exact value from the AI, so the two can never form an impossible range.
  let extra = s.extra;
  if (!CITY_FILTER_ENABLED && extra.creatorCity !== undefined) {
    const { creatorCity: _city, ...rest } = extra;
    extra = rest;
  }
  if (band) extra = withoutExtra(extra, "followers");
  if (engagementMin !== undefined) extra = withoutExtra(extra, "engagementMin");
  return {
    ...extra,
    ...(s.platform !== "all" ? { platform: s.platform } : {}),
    ...(CITY_FILTER_ENABLED && s.city ? { creatorCity: s.city } : {}),
    // A niche group searches every catalogue niche in it (owner directive 2026-11-15 §4).
    niches: s.niche ? expandNiche(s.niche) : (extra.niches ?? []),
    ...(band ? band : {}),
    ...(s.rateBand && RATE_BANDS[s.rateBand] ? RATE_BANDS[s.rateBand] : {}),
    ...(s.claimedOnly ? { claimedOnly: true } : {}),
    ...(engagementMin !== undefined ? { engagementMin } : {}),
    ...(minAuthenticity !== undefined ? { minAuthenticity } : {}),
    verifiedOnly: s.verifiedOnly,
    hasContact: s.contactOnly,
    freshOnly: s.freshOnly,
  };
}

export type ChipState = Pick<UiFilters, "platform" | "city" | "niche" | "followerBand" | "minEng" | "verifiedOnly" | "extra">;

/**
 * Applying the AI's reading fills in what it read and keeps the user's own choices for anything it did not read:
 * a reading without a platform must not widen an explicit YouTube search to every platform (and its pricing).
 */
export function applySuggestion(current: ChipState, suggested: ChipState): ChipState {
  return {
    platform: suggested.platform === "all" ? current.platform : suggested.platform,
    city: CITY_FILTER_ENABLED ? (suggested.city ?? current.city) : null,
    niche: suggested.niche ?? current.niche,
    followerBand: suggested.followerBand ?? current.followerBand,
    minEng: suggested.minEng ?? current.minEng,
    verifiedOnly: suggested.verifiedOnly || current.verifiedOnly,
    extra: { ...current.extra, ...suggested.extra },
  };
}

/** AI chips are suggestions (SRS REQ-03.06): they only fill the screen's own filter controls when the user applies them. */
export function fromChips(chips: InterpretResponse["chips"]): ChipState {
  const extra: Partial<SearchFilters> = {};
  if (chips.creatorCountry) extra.creatorCountry = chips.creatorCountry;
  if (chips.audienceCountry) extra.audienceCountry = chips.audienceCountry;
  if (chips.niches.length > 1) extra.niches = chips.niches;
  const band = Object.entries(BANDS).find(
    ([, b]) => b.followersMin === chips.followersMin && (b.followersMax === chips.followersMax || (b.followersMax !== undefined && b.followersMax + 1 === chips.followersMax)),
  )?.[0];
  if (!band) {
    if (chips.followersMin !== undefined) extra.followersMin = chips.followersMin;
    if (chips.followersMax !== undefined) extra.followersMax = chips.followersMax;
  }
  const e = chips.engagementMin;
  const minEng = e !== undefined && ENGAGEMENT_PRESETS.includes(e) ? `${e}%+` : null;
  if (e !== undefined && minEng === null) extra.engagementMin = e;
  if (chips.engagementMax !== undefined) extra.engagementMax = chips.engagementMax;
  return {
    // Facebook pages are creator-added and unmeasured (Stage 2): no search qualifies on them, so no Facebook filter.
    platform: chips.platform && chips.platform !== "facebook" ? chips.platform : "all",
    city: CITY_FILTER_ENABLED ? (chips.creatorCity ?? null) : null,
    niche: chips.niches.length === 1 && chips.niches[0] ? nicheGroupLabel(chips.niches[0]) : null,
    followerBand: band ?? null,
    minEng,
    verifiedOnly: chips.verifiedOnly,
    extra,
  };
}

/**
 * An engagement rate for display, as stored (owner, 17 Nov: the shown percentage must match the stored one): two decimals
 * below 1% ("0.02%", "0.43%"), one from 1% ("3.6%"), and "<0.01%" only for a real rate too small for two decimals.
 */
export function formatEr(n: number): string {
  if (n > 0 && n < 0.005) return "<0.01%";
  return n < 1 ? `${n.toFixed(2)}%` : `${n.toFixed(1)}%`;
}

export function formatCount(n: number | null): string {
  if (n === null) return "Unknown";
  const trim = (v: string) => v.replace(/\.0$/, "");
  if (n >= 1_000_000) return `${trim((n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1))}M`;
  if (n >= 1_000) return `${trim((n / 1_000).toFixed(n >= 100_000 ? 0 : 1))}K`;
  return String(n);
}

/** A local initials avatar (no third-party image service) for creators without a stored photo. */
export function initialsAvatar(name: string): string {
  const initials = name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80'><rect width='80' height='80' fill='#e0e7ff'/><text x='50%' y='54%' text-anchor='middle' dominant-baseline='middle' font-family='Inter,sans-serif' font-size='30' font-weight='600' fill='#4338ca'>${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function toCreator(c: CreatorCard): Creator {
  return {
    id: c.id,
    handle: c.handle,
    name: c.displayName,
    avatar: c.avatarUrl ?? initialsAvatar(c.displayName),
    platform: c.platform,
    city: c.city ?? "",
    country: c.country ?? null,
    niche: (c.nicheLabels ?? c.niches).join(" · "),
    primaryNiche: c.primaryNiche ?? null,
    nicheNote: c.niches.length > 0 && c.nicheSource === "post_estimated" ? (c.nichePostsAssessed === 0 ? "Estimated niche · AI estimate" : c.platform === "youtube" ? `Estimated niche · Based on ${c.nichePostsAssessed ?? "recent"} recent video titles` : `Estimated niche · Based on tags in ${c.nichePostsAssessed ?? "recent"} recent posts`) : null,
    followers: formatCount(c.followers),
    followersNum: c.followers,
    engagement: c.engagementRate, // unknown stays unknown, never 0
    engagementNote: c.engagementNote ?? null,
    typicalViews: c.typicalViews ?? null,
    ratePerVideoPkr: c.ratePerVideoPkr ?? null,
    bioLinks: c.bioLinks ?? [],
    platforms: c.platforms ?? [],
    authenticity: c.authenticityScore,
    fake: c.fakeFollowerPct,
    score: c.fitScore,
    fitLabel: c.fitLabel,
    verified: c.verified,
    claimed: c.claimed ?? false,
    ...(c.dealRating ? { dealRating: { average: c.dealRating.average ?? null, count: c.dealRating.count } } : {}),
    provenCreator: c.provenCreator,
    approachable: c.approachable,
    creatorTier: c.creatorTier,
    posts: 0,
    avgLikes: "—",
    avgComments: "—",
    followersFreshness: c.followersFreshness,
    hasContact: c.hasContact,
    contactAvailability: c.contactAvailability,
  };
}

/** A catalogue search result: the card plus why it matched. */
export function searchResultToCreator(r: SearchResult): Creator {
  return { ...toCreator(r), matchedOn: r.matchedOn };
}

const FIELD_TEXT: Record<MatchReason["field"], string> = { name: "name", handle: "handle", niche: "niche", city: "city", tag: "tag", bio: "bio" };

/** "karachi in city · food (as khana) in bio · malik ≈ Mullick in name"; empty when the cause is not shown. */
export function matchSummary(reasons: MatchReason[] | undefined): string {
  return (reasons ?? [])
    .map((r) => {
      if (!r.exact) return `${r.term} ≈ ${r.matched} in ${FIELD_TEXT[r.field]}`;
      return r.matched === r.term.toLowerCase() ? `${r.matched} in ${FIELD_TEXT[r.field]}` : `${r.term} (as ${r.matched}) in ${FIELD_TEXT[r.field]}`;
    })
    .join(" · ");
}

/** An omnibar match opens the same profile panel; the panel loads everything else itself. */
export function matchToCreator(m: LookupResponse["matches"][number]): Creator {
  return {
    id: m.id,
    handle: m.handle,
    name: m.displayName,
    avatar: m.avatarUrl ?? initialsAvatar(m.displayName),
    platform: m.platform,
    city: "",
    niche: "",
    followers: "—",
    followersNum: null,
    engagement: null,
    engagementNote: null,
    authenticity: null,
    fake: null,
    score: 0,
    fitLabel: "",
    verified: false,
    posts: 0,
    avgLikes: "—",
    avgComments: "—",
    followersFreshness: "unknown",
    hasContact: false,
    contactAvailability: null, // unknown until the profile loads
  };
}

/** What a search card says about reaching the creator; a public address is never presented as working. */
export const CONTACT_AVAILABILITY_TEXT: Record<ContactAvailability, { label: string; title: string }> = {
  // Owner plan 2026-11-14 (Phase 2): the same states the API computes, in the same words on cards and profiles.
  email_and_phone: { label: "Email & mobile available", title: "An email and a mobile number were found on the creator's public profile. Nothing proves yet that they work." },
  email_unverified: { label: "Email available · Unverified", title: "An email was found on the creator's public profile. Nothing proves yet that it works." },
  email_verified: { label: "Email available · Verified", title: "There is delivery or confirmation evidence for this email." },
  email_invalid: { label: "Email invalid", title: "A check showed that the email found cannot receive mail." },
  phone_unverified: { label: "Mobile available · Unverified", title: "Only a mobile number was found on the public profile. Nothing proves yet that it works." },
  collab_route: { label: "Collab route in bio", title: "No email or number is listed, but the creator's bio says how to reach them (for example \"DM for collab\")." },
  none: { label: "Not publicly listed", title: "No email, mobile number or collab route was found on the creator's public profiles." },
};

/** The badge for one contact follows what has been established about it, not where it was found. */
export function uiContactState(status: string): ContactTrust {
  if (status === "verified") return "verified";
  if (status === "invalid") return "invalid";
  return "unverified"; // unverified, or domain checked: the inbox itself is still unproven
}

const SOURCE_TEXT: Record<string, string> = {
  business_field: "From the profile's business contact field",
  bio: "Written in the creator's bio",
  video_description: "Written under the creator's recent videos",
  post_caption: "Written in the creator's recent posts",
  whatsapp_link: "From the WhatsApp link on the creator's profile",
  linked_profile: "From the creator's own profile on another platform, linked from this one",
  bio_link_page: "From the website or link page in the creator's bio",
};
const INVALID_TEXT: Record<string, string> = {
  no_such_domain: "the email's domain does not exist",
  null_mx: "the domain says it accepts no email",
  no_mail_host: "the domain has no mail server",
  bounced: "an email sent to it bounced",
  malformed_or_reserved: "it is not a valid address",
};

/** Where a contact came from, when it was seen and what a check established, in one line. */
export function contactEvidenceText(k: Pick<CreatorProfile["contacts"][number], "source" | "lastSeenAt" | "status" | "checkedAt" | "checkDetail">, formatDate: (iso: string) => string): string {
  const seen = `${SOURCE_TEXT[k.source] ?? "Found on the public profile"} · seen ${formatDate(k.lastSeenAt)}`;
  if (k.status === "invalid") return `${seen}. Checked ${k.checkedAt ? formatDate(k.checkedAt) : ""}: ${INVALID_TEXT[k.checkDetail ?? ""] ?? "it cannot receive mail"}. Do not use.`;
  if (k.status === "domain_ok") return `${seen}. Checked ${k.checkedAt ? formatDate(k.checkedAt) : ""}: the domain accepts email, but that does not prove this inbox exists.`;
  if (k.status === "verified") return `${seen}. Verified.`;
  return `${seen}. Not checked: nothing proves yet that it works.`;
}

/** Opens the profile panel for a creator known only by id (job results, add-by-link); the panel loads the rest. */
export function creatorStub(id: string, platform: Creator["platform"], handle: string): Creator {
  return matchToCreator({ id, displayName: `@${handle}`, handle, platform, avatarUrl: null });
}

/**
 * For an "All platforms" search: how the matches split by platform, and, when a platform has none or very few, that
 * this is the catalogue's coverage so far (no platform was left out of the search). Search audit 2026-10-22.
 */
export function platformMixText(counts: SearchResponse["platformCounts"]): string {
  const parts = [`YouTube ${counts.youtube.toLocaleString("en-PK")}`, `Instagram ${counts.instagram.toLocaleString("en-PK")}`, `TikTok ${counts.tiktok.toLocaleString("en-PK")}`];
  const total = counts.youtube + counts.instagram + counts.tiktok;
  const thin = (["Instagram", "TikTok", "YouTube"] as const).filter((p) => total > 0 && counts[p.toLowerCase() as keyof typeof counts] * 10 < total);
  const note = thin.length ? ` All platforms were searched; MUSHIN's catalogue has few ${thin.join(" and ")} creators for this search so far.` : "";
  return `Matches by platform: ${parts.join(" · ")}.${note}`;
}

/** An <img> onError handler: a stored photo that no longer loads falls back to the initials avatar (never a blank). */
export function avatarFallback(name: string) {
  return (e: { currentTarget: HTMLImageElement }) => {
    const fallback = initialsAvatar(name);
    if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
  };
}
