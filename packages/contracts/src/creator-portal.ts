import { z } from "zod";
import { creatorPlatformSchema } from "./search";

/**
 * Creator portal (Stage 2, CP-4): claims, verification, the creator's own published data and the brand-side view of it.
 * The server enforces every rule again (apps/api/src/modules/creator-portal, migrations 0156 + 0158).
 */
const iso = z.iso.datetime();

/**
 * Creator Agreement version. Its text is a draft that needs founder and legal approval before launch; accepting it
 * records this version next to (never instead of) the 2026-12-14 Terms.
 */
export const CREATOR_AGREEMENT_VERSION = "creator-2026-12-26-draft";

export const claimStateSchema = z.enum(["unverified", "pending_review", "verified_anchor", "linked_pending", "auto_verified_via_anchor", "disputed_claim", "rejected", "suspended"]);
export type ClaimStateView = z.output<typeof claimStateSchema>;
export const verificationMethodSchema = z.enum(["tier1_email", "tier2_oauth", "tier3a_anchor_link", "tier3b_dm", "tier3c_bio_code", "tier3d_screenshot"]);
export type VerificationMethodView = z.output<typeof verificationMethodSchema>;
export const claimRelationshipSchema = z.enum(["owner", "authorized_manager"]);
export const creatorAvailabilitySchema = z.enum(["available", "busy", "paused"]);

export const verificationOptionSchema = z.object({
  method: verificationMethodSchema,
  available: z.boolean(),
  /** Why a method cannot be used right now (not configured, no link found, …), in plain words. */
  note: z.string().nullable(),
});

export const creatorClaimSchema = z.object({
  id: z.uuid(),
  profileId: z.uuid(),
  platform: creatorPlatformSchema,
  handle: z.string(),
  url: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  /** "10K–50K" style band: never the exact count, which is MUSHIN-measured and locked. */
  followerBand: z.string().nullable(),
  relationship: claimRelationshipSchema,
  state: claimStateSchema,
  method: verificationMethodSchema.nullable(),
  stateReason: z.string().nullable(),
  isAnchor: z.boolean(),
  /** A pending DM or bio code exists (its value is shown only once, when it is made). */
  openCode: z.object({ method: z.enum(["tier3b_dm", "tier3c_bio_code"]), expiresAt: iso }).nullable(),
  options: z.array(verificationOptionSchema),
  updatedAt: iso,
});
export type CreatorClaim = z.output<typeof creatorClaimSchema>;

export const creatorStudioSchema = z.object({
  account: z
    .object({
      id: z.uuid(),
      status: z.enum(["active", "suspended"]),
      availability: creatorAvailabilitySchema,
      agreementVersion: z.string().nullable(),
      notifyClaimAttempts: z.boolean(),
      notifyMessages: z.boolean(),
      deletionRequestedAt: iso.nullable(),
    })
    .nullable(),
  agreementVersion: z.string(),
  claims: z.array(creatorClaimSchema),
  /** At least one account is a verified anchor: the full portal is open and public edits publish. */
  verified: z.boolean(),
  /** The catalogue creator the verified anchor belongs to. */
  creatorId: z.uuid().nullable(),
  /** Protected minor: the portal is read-only and messages are closed until MUSHIN staff review. */
  protectedMinor: z.boolean(),
  completeness: z.object({ percent: z.number().int().min(0).max(100), missing: z.array(z.string()) }),
  /** Reliability metrics are MUSHIN-measured from completed MUSHIN deals (none before escrow launches). */
  reliability: z.object({ completedDeals: z.number().int(), responseTimeHours: z.number().nullable(), onTimeDeliveryPct: z.number().nullable(), completionRatePct: z.number().nullable() }),
  unreadMessages: z.number().int(),
});
export type CreatorStudio = z.output<typeof creatorStudioSchema>;

export const createCreatorAccountSchema = z.object({ agreementVersion: z.literal(CREATOR_AGREEMENT_VERSION, { message: "Please accept the current Creator Agreement." }) });
export const updateCreatorAccountSchema = z
  .object({ availability: creatorAvailabilitySchema.optional(), notifyClaimAttempts: z.boolean().optional(), notifyMessages: z.boolean().optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to change");

export const claimLinkPreviewSchema = z.object({
  platform: creatorPlatformSchema,
  handle: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  followerBand: z.string().nullable(),
  /** The address the outreach went to, masked (b***@g***.com). */
  maskedEmail: z.string().nullable(),
  /** match: your verified sign-in email is that address (instant Tier 1); mismatch: another method is needed. */
  emailMatch: z.enum(["match", "mismatch"]),
  alreadyClaimed: z.boolean(),
});
export type ClaimLinkPreview = z.output<typeof claimLinkPreviewSchema>;

export const startClaimSchema = z.union([
  z.object({ token: z.string().trim().min(20).max(100), relationship: claimRelationshipSchema.default("owner") }),
  // relist: the owner of an account they once asked MUSHIN to remove asks, in so many words, to list it again (28 Dec).
  z.object({ url: z.string().trim().min(5).max(500), relationship: claimRelationshipSchema.default("owner"), relist: z.literal(true).optional() }),
]);
export const startClaimResponseSchema = z.object({
  claim: creatorClaimSchema,
  outcome: z.enum(["verified", "linked_pending", "unverified", "disputed", "email_mismatch", "auto_verified"]),
  message: z.string(),
});

export const codeRequestSchema = z.object({ method: z.enum(["tier3b_dm", "tier3c_bio_code"]) });
export const codeResponseSchema = z.object({ code: z.string().regex(/^MUSHIN-[A-Z0-9]{6}$/), expiresAt: iso, instructions: z.string() });

/** A screenshot as a data URL; the API checks the type from its bytes. */
export const PROOF_MAX_BYTES = 2_000_000;
export const proofImageSchema = z.object({
  image: z.string().max(Math.ceil((PROOF_MAX_BYTES * 4) / 3) + 64).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, "Choose a PNG, JPEG or WebP image."),
});

export const verificationResultSchema = z.object({ claim: creatorClaimSchema, result: z.string(), message: z.string() });

/** Fields a creator can stage or publish. Followers, engagement, badges, minor status and reliability are locked. */
export const creatorProfileFieldsSchema = z.object({
  bio: z.string().trim().max(1000).nullable().optional(),
  languages: z.array(z.string().trim().min(2).max(30)).max(6).optional(),
  city: z.string().trim().max(60).nullable().optional(),
  country: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  niches: z.array(z.string().trim().min(2).max(40)).max(3).optional(),
  brandSafety: z.array(z.string().trim().min(2).max(40)).max(12).optional(),
}).strict();
export type CreatorProfileFields = z.output<typeof creatorProfileFieldsSchema>;

export const creatorRateTierSchema = z.object({
  service: z.string().trim().min(1).max(100),
  amount: z.number().int().min(0).max(100_000_000),
  amountLabel: z.string().trim().max(200).nullable().default(null),
  currency: z.string().regex(/^[A-Z]{3}$/).default("PKR"),
  turnaroundDays: z.number().int().min(1).max(120).nullable().default(null),
  revisions: z.number().int().min(0).max(10).nullable().default(null),
  usageRights: z.string().trim().max(300).default(""),
  exclusivityFee: z.number().int().min(0).max(100_000_000).nullable().default(null),
  terms: z.string().trim().max(1000).default(""),
});
export const creatorRatesSchema = z.object({ tiers: z.array(creatorRateTierSchema).max(12) });
export type CreatorRateTier = z.output<typeof creatorRateTierSchema>;

const share = z.object({ label: z.string().trim().min(1).max(60), pct: z.number().min(0).max(100) });
export const demographicsBreakdownSchema = z.object({
  countries: z.array(share).max(10).default([]),
  cities: z.array(share).max(10).default([]),
  ages: z.array(share).max(8).default([]),
  gender: z.array(share).max(4).default([]),
}).refine((b) => [b.countries, b.cities, b.ages, b.gender].every((g) => g.reduce((t, x) => t + x.pct, 0) <= 100.5), "Each group can add up to at most 100%.");
export type DemographicsBreakdown = z.output<typeof demographicsBreakdownSchema>;
export const demographicsStatusSchema = z.enum(["self_reported", "pending_verification", "verified", "rejected"]);

export const portfolioItemInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: z.url().max(500).refine((u) => u.startsWith("https://"), "Use an https:// link.").nullable().default(null),
  platform: z.enum(["instagram", "tiktok", "youtube", "facebook", "website"]).nullable().default(null),
  description: z.string().trim().max(1000).default(""),
  position: z.number().int().min(0).max(99).default(0),
});
export const portfolioItemSchema = portfolioItemInputSchema.extend({ id: z.uuid(), kind: z.enum(["creator_added", "mushin_order"]), createdAt: iso });

export const creatorPortalDataSchema = z.object({
  profile: z.object({ fields: creatorProfileFieldsSchema, staged: z.boolean(), publishedAt: iso.nullable() }),
  rates: z.object({ tiers: z.array(creatorRateTierSchema), staged: z.boolean() }),
  demographics: z.array(z.object({ profileId: z.uuid(), platform: creatorPlatformSchema, handle: z.string(), status: demographicsStatusSchema.nullable(), breakdown: demographicsBreakdownSchema.nullable(), staged: z.boolean(), reviewNote: z.string().nullable() })),
  portfolio: z.object({ items: z.array(portfolioItemSchema), staged: z.boolean() }),
});
export type CreatorPortalData = z.output<typeof creatorPortalDataSchema>;

export const creatorThreadSchema = z.object({
  id: z.uuid(),
  brand: z.string(),
  subject: z.string(),
  lastMessageAt: iso,
  messages: z.array(z.object({ id: z.uuid(), from: z.enum(["brand", "creator"]), body: z.string(), at: iso, masked: z.boolean() })),
});
export const creatorThreadsSchema = z.object({ threads: z.array(creatorThreadSchema), closedReason: z.string().nullable() });
export const creatorReplySchema = z.object({ body: z.string().trim().min(1).max(5000) });

/** Brand-side view of a creator's portal data (Creator Profile drawer). Only published data; nothing private. */
export const creatorMarketplaceSchema = z.object({
  claimed: z.boolean(),
  verifiedPlatforms: z.array(creatorPlatformSchema),
  creatorProvided: z.object({ bio: z.string().nullable(), languages: z.array(z.string()), city: z.string().nullable(), country: z.string().nullable(), niches: z.array(z.string()), brandSafety: z.array(z.string()), availability: creatorAvailabilitySchema.nullable() }).nullable(),
  demographics: z.array(z.object({ platform: creatorPlatformSchema, handle: z.string(), status: z.enum(["self_reported", "verified"]), breakdown: demographicsBreakdownSchema })),
  portfolio: z.array(portfolioItemSchema),
  /** The creator's own rate card (creator-provided; MUSHIN-confirmed rates stay in the profile's Rates). */
  rateCard: z.array(creatorRateTierSchema),
  /** Brands' revealed reviews from completed MUSHIN deals only (double-blind, 0165). */
  reviews: z.array(z.object({ id: z.uuid(), rating: z.number().int().min(1).max(5), text: z.string(), reply: z.string().nullable(), at: iso })),
});
export type CreatorMarketplace = z.output<typeof creatorMarketplaceSchema>;

// Staff queues ---------------------------------------------------------------------------------------------------------
export const claimQueueFilterSchema = z.enum(["pending_review", "auto_verified", "managers", "disputed", "rejected"]);
export const staffClaimSchema = z.object({
  id: z.uuid(),
  state: claimStateSchema,
  relationship: claimRelationshipSchema,
  method: verificationMethodSchema.nullable(),
  stateReason: z.string().nullable(),
  platform: creatorPlatformSchema,
  handle: z.string(),
  url: z.string(),
  creatorId: z.uuid(),
  creatorName: z.string(),
  protectedMinor: z.boolean(),
  claimant: z.object({ accountId: z.uuid(), email: z.string(), status: z.enum(["active", "suspended"]), otherClaims: z.number().int() }),
  otherClaimants: z.number().int(),
  attempts: z.array(z.object({ id: z.uuid(), method: z.string(), result: z.string(), detail: z.string().nullable(), sourceUrl: z.string().nullable(), hasImage: z.boolean(), reviewedBy: z.string().nullable(), at: iso })),
  createdAt: iso,
  updatedAt: iso,
});
export type StaffClaim = z.output<typeof staffClaimSchema>;
export const staffClaimListSchema = z.object({ claims: z.array(staffClaimSchema), counts: z.record(claimQueueFilterSchema, z.number().int()), securityEvents: z.array(z.object({ id: z.uuid(), kind: z.string(), handle: z.string().nullable(), at: iso })) });
export const staffClaimDecisionSchema = z.object({
  decision: z.enum(["approve", "reject", "freeze", "unfreeze", "mark_impersonator"]),
  reason: z.string().trim().min(3).max(500),
  /** For a DM proof: the code staff received in the DM, compared with the stored hash. */
  dmCode: z.string().trim().regex(/^MUSHIN-[A-Z0-9]{6}$/i).optional(),
});

export const staffDemographicsItemSchema = z.object({
  id: z.uuid(), platform: creatorPlatformSchema, handle: z.string(), creatorName: z.string(), status: demographicsStatusSchema,
  breakdown: demographicsBreakdownSchema, hasProof: z.boolean(), updatedAt: iso,
});
export const staffDemographicsListSchema = z.object({ items: z.array(staffDemographicsItemSchema) });
export const staffDemographicsDecisionSchema = z.object({ decision: z.enum(["verify", "reject"]), note: z.string().trim().min(3).max(500) });

export const leakageEventSchema = z.object({
  id: z.uuid(), actor: z.enum(["brand", "creator"]), email: z.string(), context: z.string(), kinds: z.array(z.string()), excerpt: z.string(),
  status: z.enum(["pending_review", "warning_issued", "dismissed"]), priorWarnings: z.number().int(), at: iso,
});
export const leakageListSchema = z.object({ events: z.array(leakageEventSchema) });
export const leakageDecisionSchema = z.object({ decision: z.enum(["warn", "dismiss"]), reason: z.string().trim().min(3).max(500) });

/** The creator's own revealed brand reviews (GET /v1/creator/reviews): average is null when there are none, never 0. */
export const creatorOwnReviewsSchema = z.object({
  count: z.number().int().nonnegative(),
  average: z.number().min(1).max(5).nullable(),
  reviews: z.array(z.object({ id: z.uuid(), rating: z.number().int().min(1).max(5), text: z.string(), reply: z.string().nullable(), at: iso })),
});
export type CreatorOwnReviews = z.infer<typeof creatorOwnReviewsSchema>;
