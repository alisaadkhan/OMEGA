import { z } from "zod";
import { bioLinkSchema } from "./creator-links";

/**
 * Catalogue platforms. Facebook (Stage 2, 26 Dec) is listed, filtered and claimed like the others, but its data comes
 * only from the creator, MUSHIN staff or a submitted link: MUSHIN collects no Facebook data itself.
 */
export const creatorPlatformSchema = z.enum(["instagram", "tiktok", "youtube", "facebook"]);
/** Platforms MUSHIN measures itself (refresh, live search, audience estimates). */
export const measuredPlatformSchema = z.enum(["instagram", "tiktok", "youtube"]);
export type MeasuredPlatform = z.output<typeof measuredPlatformSchema>;
/** Owner rule 2026-11-03: under 30 days since the platform profile's last fetch "current", 30 or more "aging", no fetch "unknown". "stale" is kept for older clients only. */
export const freshnessSchema = z.enum(["current", "aging", "unknown", "stale"]);
/**
 * What is known about reaching a creator, without revealing anything (2026-10-15). email_unverified: an address was
 * found on the public profile but nothing proves it works ("Email available · Unverified"); email_verified: real
 * delivery or confirmation evidence (nothing sets it yet); email_invalid: every email found was shown not to work and
 * no other contact exists; phone_unverified: only a phone number; none: "Not publicly listed".
 * Owner plan 2026-11-14 (Phase 2): email_and_phone: a usable email and a usable mobile number; collab_route: no usable
 * email or number, but the creator's bio says how to reach them ("DM for collab"): nothing to reveal, the words are public.
 */
export const contactAvailabilitySchema = z.enum(["email_and_phone", "email_unverified", "email_verified", "email_invalid", "phone_unverified", "collab_route", "none"]);
export type ContactAvailability = z.output<typeof contactAvailabilitySchema>;
/** unverified: not checked; domain_ok: format and domain mail servers check out, the inbox is still unproven. */
export const contactStatusSchema = z.enum(["unverified", "domain_ok", "invalid", "verified"]);
export const fitLabelSchema = z.enum(["Best match", "Strong match", "Possible match", "Needs review"]);
const iso = z.iso.datetime();
const country = z.string().regex(/^[A-Z]{2}$/, "must be a 2-letter ISO country code");

/** Filters without cross-field rules (reused for interpretation chips). */
export const searchFiltersShape = z.object({
  platform: creatorPlatformSchema.optional(),
  creatorCountry: country.optional(),
  creatorCity: z.string().trim().min(1).max(60).optional(),
  audienceCountry: country.optional(),
  followersMin: z.number().int().min(0).max(500_000_000).optional(),
  followersMax: z.number().int().min(0).max(500_000_000).optional(),
  engagementMin: z.number().min(0).max(100).optional(),
  engagementMax: z.number().min(0).max(100).optional(),
  // Up to every catalogue niche: a niche group in the filter sends all of its niches (owner directive 2026-11-15 §4).
  niches: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  verifiedOnly: z.boolean().default(false),
  /** Only creators who claimed and verified their MUSHIN profile (Stage 2). */
  claimedOnly: z.boolean().optional(),
  minAuthenticity: z.number().int().min(0).max(100).optional(),
  hasContact: z.boolean().default(false),
  /** Only creators with an email / a phone number not shown to be invalid (owner, 22 Nov). The values stay server-side. */
  hasEmail: z.boolean().optional(),
  hasPhone: z.boolean().optional(),
  freshOnly: z.boolean().default(false),
  /** Price per video in PKR (owner, 10 Dec): only creators who shared a price within the range. */
  rateMinPkr: z.number().int().min(0).max(100_000_000).optional(),
  rateMaxPkr: z.number().int().min(0).max(100_000_000).optional(),
});

export const searchFiltersSchema = searchFiltersShape
  .refine((f) => f.followersMin === undefined || f.followersMax === undefined || f.followersMin <= f.followersMax, {
    message: "followersMin must not exceed followersMax",
    path: ["followersMin"],
  })
  .refine((f) => f.engagementMin === undefined || f.engagementMax === undefined || f.engagementMin <= f.engagementMax, {
    message: "engagementMin must not exceed engagementMax",
    path: ["engagementMin"],
  })
  .refine((f) => f.rateMinPkr === undefined || f.rateMaxPkr === undefined || f.rateMinPkr <= f.rateMaxPkr, {
    message: "rateMinPkr must not exceed rateMaxPkr",
    path: ["rateMinPkr"],
  });
export type SearchFilters = z.output<typeof searchFiltersSchema>;

export const searchRequestSchema = z.object({
  text: z.string().trim().max(300).default(""),
  filters: searchFiltersSchema,
  /** Opaque position from a previous answer (nextCursor/prevCursor); absent for the first page. */
  cursor: z.string().min(1).max(200).optional(),
  /** The standalone search price the user was shown; a different current price is refused and charges nothing. */
  confirmedCost: z.number().int().min(0),
});
export type SearchRequest = z.output<typeof searchRequestSchema>;

/**
 * Creator display eligibility (policy elig-1): whether the creator may be shown to customers and added to lists or
 * campaigns. Saved records of creators who no longer qualify stay, labelled with the reasons.
 */
export const creatorEligibilitySchema = z.object({
  eligible: z.boolean(),
  version: z.string(),
  /** Stable reason codes, e.g. below_follower_minimum, followers_unknown, followers_stale, inactive, not_evaluated. */
  reasons: z.array(z.string()),
  /** Platforms whose own profile meets the threshold; a lower-count linked account is never presented as qualifying. */
  qualifyingPlatforms: z.array(creatorPlatformSchema),
  /** Evidence the policy could not check, e.g. activity_unverified. */
  flags: z.array(z.string()),
});
export type CreatorEligibilityView = z.output<typeof creatorEligibilitySchema>;

/** Staff coverage report under the eligibility policy: counts only, never creator data. */
export const eligibilityCoverageSchema = z.object({
  policy: z.string(),
  at: z.iso.datetime(),
  total: z.number().int(),
  eligible: z.number().int(),
  activityUnverified: z.number().int(),
  byReason: z.array(z.object({ reason: z.string(), creators: z.number().int() })),
  byPlatform: z.array(z.object({ platform: z.string(), eligibleCreators: z.number().int() })),
});
export type EligibilityCoverage = z.output<typeof eligibilityCoverageSchema>;

export const creatorCardSchema = z.object({
  id: z.uuid(),
  /** The creator verified this profile in the creator portal (Stage 2); absent = not known on this read. */
  claimed: z.boolean().optional(),
  /** Brands' revealed reviews from completed MUSHIN deals (0165); absent = not known on this read. Null average = "New". */
  dealRating: z.object({ average: z.number().nullable(), count: z.number().int() }).optional(),
  displayName: z.string(),
  handle: z.string(),
  platform: creatorPlatformSchema,
  avatarUrl: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  niches: z.array(z.string()),
  primaryNiche: z.string().nullable().optional(),
  /** The niche line as shown: each niche replaced by the creator's specific topics when named ("PUBG · Comedy", owner 23 Nov). */
  nicheLabels: z.array(z.string()).optional(),
  /** "post_estimated": the card says "Estimated niche · Based on N recent posts". */
  nicheSource: z.enum(["bio_identified", "post_estimated"]).nullable().default(null),
  nichePostsAssessed: z.number().int().nullable().default(null),
  tags: z.array(z.string()),
  verified: z.boolean(),
  /** Search-gated, classified as a genuine individual creator. */
  provenCreator: z.boolean().optional(),
  /** Search-gated, with an unsuppressed usable email held privately by MUSHIN. */
  approachable: z.boolean().optional(),
  creatorTier: z.enum(["celebrity_mega", "macro", "mid_tier", "micro", "nano", "emerging"]).nullable().optional(),
  followers: z.number().int().nullable(),
  engagementRate: z.number().nullable(),
  /** Why the engagement rate is missing, when it is (owner plan 2026-11-14 parity): source policy, or too few posts yet. */
  engagementNote: z.enum(["policy_restricted", "insufficient_posts"]).nullable().optional(),
  authenticityScore: z.number().int().nullable(),
  fakeFollowerPct: z.number().nullable(),
  hasContact: z.boolean(),
  /** Whether an email / a phone number not shown to be invalid is on file; never the value itself. */
  hasEmail: z.boolean().optional(),
  hasPhone: z.boolean().optional(),
  contactAvailability: contactAvailabilitySchema,
  followersFreshness: freshnessSchema,
  fitScore: z.number().int().min(0).max(100),
  fitLabel: fitLabelSchema,
  eligibility: creatorEligibilitySchema,
  /** The main profile's median views per recent post (owner, 25 Nov: "Typical views" beside ER on YouTube and TikTok). */
  typicalViews: z.number().int().nullable().default(null),
  /** The creator's own price for one video in PKR, as told to MUSHIN (owner, 10 Dec); null when not shared. */
  ratePerVideoPkr: z.number().int().nullable().optional(),
  /** Profile and bio links as icons, as on the profile: phone-bearing links only after a reveal; a possible minor's own profiles only. */
  bioLinks: z.array(bioLinkSchema).default([]),
  /**
   * Each of this creator's own platform profiles, as stored (31 Dec Discovery: the card switches its two figures between
   * them). The same profiles the creator's free profile view shows; never another creator's paid-to-open account. A
   * missing figure is null, and a restricted source's derived figures are always null.
   */
  platforms: z
    .array(z.object({
      platform: creatorPlatformSchema,
      handle: z.string(),
      verified: z.boolean(),
      followers: z.number().int().nullable(),
      engagementRate: z.number().nullable(),
      engagementNote: z.enum(["policy_restricted", "insufficient_posts"]).nullable(),
      typicalViews: z.number().int().nullable(),
      checkedAt: z.string().nullable(),
    }))
    .optional(),
});
export type CreatorCard = z.output<typeof creatorCardSchema>;

/**
 * Why a catalogue result matched (CAT-005): the query concept or word, the form found and the field it was found in.
 * `exact: false` marks a close spelling of the creator's name. An empty list means the cause is not shown, not that the
 * creator did not match. It explains a match; it never changes the order.
 */
export const matchReasonSchema = z.object({
  term: z.string(),
  matched: z.string(),
  field: z.enum(["name", "handle", "niche", "city", "tag", "bio"]),
  exact: z.boolean(),
});
export type MatchReason = z.output<typeof matchReasonSchema>;
export const searchResultSchema = creatorCardSchema.extend({ matchedOn: z.array(matchReasonSchema) });
export type SearchResult = z.output<typeof searchResultSchema>;

export const searchResponseSchema = z.object({
  results: z.array(searchResultSchema),
  total: z.number().int(),
  /** 1-based page number for display only; pages are requested with the cursors. */
  page: z.number().int(),
  pageSize: z.number().int(),
  nextCursor: z.string().nullable(),
  prevCursor: z.string().nullable(),
  fewResults: z.boolean(),
  /**
   * Matches per creator's main platform across the whole result set (not only this page), so a mostly-YouTube answer
   * to "All platforms" is visibly the catalogue's coverage, not a filter (search audit 2026-10-22).
   */
  platformCounts: z.object({ instagram: z.number().int(), tiktok: z.number().int(), youtube: z.number().int(), facebook: z.number().int().default(0) }),
  /** What was searched: the topic words and any filters read from the text (not the ones the user set). */
  understood: z.object({
    text: z.string(),
    filters: z.object({ platform: creatorPlatformSchema.optional(), followersMin: z.number().int().optional(), followersMax: z.number().int().optional(), engagementMin: z.number().optional() }),
  }),
  /** Whether this call started a new logical search and paid for it; further pages and repeats inside the window are free. */
  charged: z.boolean(),
  creditsCharged: z.number().int().nonnegative(),
  /**
   * False when more creators matched than were scored (the candidate pool was full): the results are the best of a
   * larger set, not every match. A search with no eligible result is never charged (owner decision 2026-10-28).
   */
  complete: z.boolean(),
});
export type SearchResponse = z.output<typeof searchResponseSchema>;

export const interpretRequestSchema = z.object({
  text: z.string().trim().min(1).max(300),
  /** The search on screen when this is a follow-up ("only YouTube"): the reading refines it instead of starting over. */
  previous: z.object({ text: z.string().trim().max(300), filters: searchFiltersShape }).optional(),
});
export const interpretResponseSchema = z.object({
  chips: searchFiltersShape,
  keywords: z.array(z.string()),
  /**
   * What was taken from the request: per suggested filter, "stated" (written in the request) or "inferred" (deduced by the
   * AI), keyed by filter (platform, creatorCountry, audienceCountry, creatorCity, followers, engagement, verifiedOnly,
   * niche:<label>); and parts of the request no filter covers (a campaign purpose).
   */
  understood: z
    .object({ basis: z.record(z.string(), z.enum(["stated", "inferred", "kept"])), notFilters: z.array(z.string()) })
    .default({ basis: {}, notFilters: [] }),
  /**
   * For a follow-up: whether it refined the current search or started a new one, the combined search text, and which
   * current filters were kept, replaced or cleared ("kept" in basis marks a filter carried over from the current search).
   */
  followUp: z
    .object({ mode: z.enum(["refine", "new"]), text: z.string(), kept: z.array(z.string()), replaced: z.array(z.string()), cleared: z.array(z.string()) })
    .nullable()
    .default(null),
});
export type InterpretResponse = z.output<typeof interpretResponseSchema>;

export const lookupQuerySchema = z.object({ q: z.string().trim().min(2).max(300) });
export const lookupResponseSchema = z.object({
  matches: z.array(
    z.object({ id: z.uuid(), displayName: z.string(), handle: z.string(), platform: creatorPlatformSchema, avatarUrl: z.string().nullable() }),
  ),
  /** A supported profile link MUSHIN does not know yet: it can be added for `cost` credits (spec §7). */
  addable: z.object({ platform: creatorPlatformSchema, handle: z.string(), url: z.string(), cost: z.number().int() }).nullable().default(null),
});
export type LookupResponse = z.output<typeof lookupResponseSchema>;

export const savedSearchSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  queryText: z.string(),
  filters: searchFiltersShape,
  createdAt: iso,
});
export type SavedSearch = z.output<typeof savedSearchSchema>;
export const savedSearchCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  queryText: z.string().trim().max(300).default(""),
  filters: searchFiltersSchema,
});
export const savedSearchListSchema = z.object({ searches: z.array(savedSearchSchema) });

export const evidenceItemSchema = z.object({ signal: z.string(), detail: z.string(), weight: z.number() });
export type EvidenceItem = z.output<typeof evidenceItemSchema>;
const metricTimes = z.object({ followers: iso.nullable(), engagement: iso.nullable(), audience: iso.nullable() });
/**
 * A creator's other platform accounts (owner, 6 Dec): Instagram, TikTok and YouTube only, never an address. "ready": MUSHIN
 * has read it; "not_read": known from the creator's links, read when opened; "opened": paid for, its numbers are in
 * `profiles` (same creator) or in the creator `creatorId`; "reading": being read now.
 */
export const otherAccountSchema = z.object({
  platform: z.enum(["instagram", "tiktok", "youtube"]),
  status: z.enum(["ready", "not_read", "opened", "reading"]),
  price: z.number().int().nonnegative(),
  creatorId: z.uuid().nullable(),
});
export type OtherAccount = z.infer<typeof otherAccountSchema>;
/** Which price opens another account, by the creator's size (owner, 6 Dec: 100 / 200 / 300 credits, editable). */
export const accountOpenAction = (followers: number | null): "open_account_small" | "open_account_medium" | "open_account_large" =>
  (followers ?? 0) >= 1_000_000 ? "open_account_large" : (followers ?? 0) >= 100_000 ? "open_account_medium" : "open_account_small";

/** Approach price band by the creator's largest following (owner, 9 Dec: 100 to 750 credits by size). */
export type ApproachAction = "approach_small" | "approach_medium" | "approach_large" | "approach_xlarge";
export const approachAction = (followers: number | null): ApproachAction => {
  const f = followers ?? 0;
  return f >= 1_000_000 ? "approach_xlarge" : f >= 500_000 ? "approach_large" : f >= 100_000 ? "approach_medium" : "approach_small";
};

export const creatorProfileSchema = z.object({
  otherAccounts: z.array(otherAccountSchema).default([]),
  /** Published public rates only; staff notes and draft rates never leave the staff API. */
  rates: z.array(z.object({ id: z.uuid(), service: z.string(), amount: z.number().nonnegative(), amountLabel: z.string().nullable().default(null), currency: z.string().length(3),
    deliverables: z.string(), terms: z.string(), source: z.enum(["creator", "catalogue"]), updatedAt: iso })).default([]),
  /** The creator's own price for one video, in PKR, from their reply to MUSHIN's rate question (owner, 10 Dec). */
  ratePerVideoPkr: z.number().int().nullable().default(null),
  id: z.uuid(),
  displayName: z.string(),
  handle: z.string(),
  platform: creatorPlatformSchema,
  avatarUrl: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  /** Where the shown country comes from (0054): the creator's confirmation, the creator's own bio, or the platform. */
  countrySource: z.enum(["creator_confirmed", "creator_stated", "platform_declared", "public_record", "linked_profile"]).nullable().default(null),
  niches: z.array(z.string()),
  nicheLabels: z.array(z.string()).optional(),
  /** How the niches were reached (0054): one main niche (plus up to two secondary), variety, or unknown. Null = not yet classified. */
  nicheClassification: z
    .object({
      main: z.string().nullable(),
      status: z.enum(["classified", "variety", "unknown"]),
      confidence: z.enum(["high", "medium", "low"]).nullable(),
      /** Bio-identified, or estimated from recent posts read together (owner master directive 2026-11-03, Part 3). */
      source: z.enum(["bio_identified", "post_estimated"]).nullable().default(null),
      postsAssessed: z.number().int().nullable().default(null),
    })
    .nullable()
    .default(null),
  tags: z.array(z.string()),
  verified: z.boolean(),
  profiles: z.array(
    z.object({
      platform: creatorPlatformSchema,
      handle: z.string(),
      url: z.string(),
      /** This platform profile's own photo (0084); null shows the creator's photo or initials. */
      avatarUrl: z.string().nullable().default(null),
      /** This platform profile's own blue tick (0086). */
      verified: z.boolean().default(false),
      followers: z.number().int().nullable(),
      following: z.number().int().nullable(),
      posts: z.number().int().nullable(),
      engagementRate: z.number().nullable(),
      /** TikTok: (likes + comments + shares) / plays, % (owner, 25 Nov); null on other platforms or when not measured. */
      engagementPerView: z.number().nullable().default(null),
      avgLikes: z.number().int().nullable(),
      avgComments: z.number().int().nullable(),
      avgViews: z.number().int().nullable(),
      /**
       * Typical views (owner master directive 2026-11-03, Part 7): the MEDIAN views of recent comparable non-pinned videos
       * (Instagram Reels, YouTube long-form, TikTok videos), never the mean; null below 3 comparable videos.
       */
      typicalViews: z.number().int().nullable().default(null),
      typicalViewsSample: z.number().int().nullable().default(null),
      typicalViewsFormat: z.enum(["reel", "video"]).nullable().default(null),
      /** Posts with visible likes behind the engagement rate (median of recent non-pinned posts). */
      engagementSample: z.number().int().nullable().default(null),
      /** Why engagement / typical views are missing, when they are: shown instead of a generic "Unavailable". */
      metricsNote: z.enum(["policy_restricted", "not_collected", "insufficient_posts"]).nullable().default(null),
      /** Content consistency (0097): posts a week over recent posts; null when not measured (and always for YouTube). */
      postsPerWeek: z.number().nullable().default(null),
      lastPostAt: z.string().nullable().default(null),
      /** Where this profile is based (master directive Part 4): decided from this profile's own evidence. */
      location: z.enum(["PAKISTAN_CONFIRMED", "NON_PAKISTANI_CONFIRMED", "PAKISTANI_DIASPORA", "UNKNOWN", "CONFLICTING_EVIDENCE"]).default("UNKNOWN"),
      /** elig-3 quality badge (owner decision 2026-11-03): a badge only, never a reason to hide the creator. */
      performanceBadge: z.enum(["meets_standard", "below_benchmark", "incomplete"]).default("incomplete"),
      /** Campaign-fit signals for a person to weigh (directive §4.2): shown, never used to hide a creator. */
      qualitySignals: z.array(z.string()).default([]),
      bio: z.string().nullable(),
      freshness: z.object({ followers: freshnessSchema, engagement: freshnessSchema, audience: freshnessSchema }),
      updatedAt: metricTimes,
    }),
  ),
  summary: z.object({
    status: z.enum(["ready", "generating", "unavailable"]),
    text: z.string().nullable(),
    model: z.string().nullable(),
    generatedAt: iso.nullable(),
  }),
  // A score is never shown without the evidence that produced it (SRS REQ-01.02, §5.5).
  authenticity: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("assessed"),
      score: z.number().int().min(0).max(100),
      fakeFollowerPct: z.number().nullable(),
      evidence: z.array(evidenceItemSchema).min(1),
      assessedAt: iso,
    }),
    z.object({ status: z.literal("not_assessed") }),
    z.object({ status: z.literal("pending") }),
    z.object({ status: z.literal("insufficient_data") }),
    /** Not computed for this source until its policy allows it (DATA-004: YouTube API data). */
    z.object({ status: z.literal("restricted"), reason: z.literal("youtube_api_policy") }),
  ]),
  contacts: z.array(z.object({
    id: z.uuid(), kind: z.enum(["email", "phone"]), masked: z.string(), trust: z.string(), value: z.string().nullable(),
    /** Where it was found and when, and what has been established about it (with the latest check's outcome). */
    source: z.string(), firstSeenAt: iso, lastSeenAt: iso, status: contactStatusSchema, checkedAt: iso.nullable(), checkDetail: z.string().nullable(),
  })),
  contactAvailability: contactAvailabilitySchema,
  /** Creator eligibility (elig-1), with each profile's own verdict: only qualifying profiles meet the threshold. */
  eligibility: creatorEligibilitySchema.extend({ profiles: z.array(z.object({ platform: creatorPlatformSchema, qualifies: z.boolean(), reasons: z.array(z.string()), flags: z.array(z.string()) })) }),
  revealed: z.boolean(),
  revealCost: z.number().int(),
  refreshCost: z.number().int(),
  /** Refresh price of each of the creator's accounts (owner, 8 Dec: another account has its own Refresh). */
  refreshCosts: z.object({ instagram: z.number().int(), tiktok: z.number().int(), youtube: z.number().int() }).optional(),
  linkedAccounts: z.array(z.object({ platform: z.enum(["instagram", "tiktok", "youtube", "website"]), url: z.string() })),
  /**
   * Every link from the bio and About sections plus the creator's own profiles, classified for icons (owner, 24 Nov):
   * one entry per destination, never shown as raw URLs. Bio links are withheld under minor protection, like linkedAccounts.
   */
  bioLinks: z.array(bioLinkSchema).default([]),
  /** Structured contact routes from the creator's public bio and links (owner master directive 2026-11-03, Part 7.6). */
  contactRoutes: z
    .object({
      email: z.enum(["listed", "not_listed"]),
      phone: z.enum(["listed", "not_listed"]),
      routes: z.array(
        z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("business_contact"), handle: z.string(), cue: z.string() }),
          z.object({ kind: z.literal("social_contact"), handle: z.string(), cue: z.string() }),
          z.object({ kind: z.literal("external_link"), url: z.string() }),
          z.object({ kind: z.literal("linked_profile"), platform: z.string(), url: z.string() }),
          z.object({ kind: z.literal("collab_route"), statement: z.string() }),
        ]),
      ),
    })
    .nullable()
    .default(null),
  lastScrapedAt: iso.nullable(),
  minorProtected: z.boolean(),
  hasContacts: z.boolean(),
  mergedInto: z.uuid().nullable(),
  /**
   * Why city, country, niches and languages are shown (search-v2 evidence layer): each observation with its source and
   * status. Supported values are stored on the creator; weak and conflicting ones are shown but never stored. Empty for
   * creators enriched before the evidence layer and for creators under minor protection.
   */
  attributeEvidence: z
    .array(
      z.object({
        attribute: z.enum(["city", "country", "niche", "language"]),
        value: z.string(),
        source: z.enum(["profile_text", "post_text", "platform_registration", "ai_assessment", "display_name", "account_category"]),
        status: z.enum(["supported", "weak", "conflicting"]),
        quote: z.string(),
        observedAt: iso,
      }),
    )
    .default([]),
});
export type CreatorProfile = z.output<typeof creatorProfileSchema>;

export const revealRequestSchema = z.object({ confirmedCost: z.number().int().min(1) });
export const revealResponseSchema = z.object({
  contacts: z.array(z.object({ id: z.uuid(), kind: z.enum(["email", "phone"]), value: z.string(), trust: z.string() })),
  charged: z.boolean(),
});
export type RevealResponse = z.output<typeof revealResponseSchema>;
