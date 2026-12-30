import { z } from "zod";

/**
 * Marketplace escrow (Stage 3, CP-5): funded orders between a brand workspace and a creator, the creator's payouts and
 * the /_omega_ escrow consoles. Amounts are whole paisa (PKR minor units). The server enforces every rule again
 * (apps/api/src/modules/escrow, migrations 0157 + 0159). Live money is off until the founder confirms the policy.
 */
const iso = z.iso.datetime();
const minor = z.number().int().min(0).max(100_000_000_000);

export const ORDER_STATUSES = [
  "draft", "offer_sent", "awaiting_deposit", "funded", "funded_awaiting_claim", "expired_unclaimed", "in_progress", "delivered",
  "revision_requested", "completed", "completed_payout_on_hold", "clearing", "payout_queued", "paid", "disputed", "refunded", "cancelled",
] as const;
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

/** Policy keys that wait for the founder (spec D.1). Shown as REQUIRES_FOUNDER_CONFIRMATION until confirmed. */
export const FOUNDER_POLICY_KEYS = ["commissionBps", "taxBps", "autoReleaseHours", "clearanceWindowHours", "unclaimedExpiryDays", "payoutCooldownHours", "refundPolicy"] as const;
export const escrowPolicySchema = z.object({
  liveMoney: z.boolean(),
  commissionBps: z.number().int().min(0).max(5000).nullable(),
  taxBps: z.number().int().min(0).max(5000),
  autoReleaseHours: z.number().int().min(48).max(168),
  clearanceWindowHours: z.number().int().min(0).max(720),
  unclaimedExpiryDays: z.number().int().min(1).max(60),
  payoutCooldownHours: z.number().int().min(24).max(336),
  refundPolicy: z.enum(["full_refund_before_start"]),
  paymentMode: z.literal("manual_verified"),
  founderConfirmedAt: iso.nullable(),
  /** Every key here still says REQUIRES_FOUNDER_CONFIRMATION. */
  requiresFounderConfirmation: z.array(z.enum(FOUNDER_POLICY_KEYS)),
});
export type EscrowPolicy = z.infer<typeof escrowPolicySchema>;
export const escrowPolicyUpdateSchema = z.object({
  commissionBps: z.number().int().min(0).max(5000).nullable().optional(),
  taxBps: z.number().int().min(0).max(5000).optional(),
  autoReleaseHours: z.number().int().min(48).max(168).optional(),
  clearanceWindowHours: z.number().int().min(0).max(720).optional(),
  unclaimedExpiryDays: z.number().int().min(1).max(60).optional(),
  payoutCooldownHours: z.number().int().min(24).max(336).optional(),
  reason: z.string().trim().min(3).max(500),
}).strict();

export const milestoneInputSchema = z.object({
  title: z.string().trim().min(2).max(160),
  amountMinor: z.number().int().min(100).max(100_000_000_000),
  dueDate: z.iso.date().nullable().default(null),
});
export const createOfferSchema = z.object({
  creatorId: z.uuid(),
  title: z.string().trim().min(3).max(160),
  brief: z.string().trim().min(10).max(4000),
  usageRights: z.string().trim().max(500).default(""),
  revisionsAllowed: z.number().int().min(0).max(10).default(1),
  milestones: z.array(milestoneInputSchema).min(1).max(20),
  /** The brand read the breakdown (commission, tax, what the creator receives) and the escrow terms. */
  acceptTerms: z.literal(true),
});
export type CreateOffer = z.input<typeof createOfferSchema>;

/**
 * A bank or wallet transfer reference as printed (security review of 003e1ed): letters, digits, spaces and . _ / # : -
 * only, with at least 3 letters or digits, so it has one normal form everywhere: the API's normalizeReference and the
 * database's escrow.normalized_reference (0160) strip the rest and upper-case, and 0161 checks the same characters.
 */
export const TRANSFER_REFERENCE = /^[A-Za-z0-9 ._/#:-]+$/;
export const transferReferenceSchema = z.string().trim().min(3).max(200)
  .regex(TRANSFER_REFERENCE, "Write the reference with the letters, digits and . _ / # : - printed on the receipt.")
  .refine((r) => r.replace(/[^A-Za-z0-9]/g, "").length >= 3, "A reference has at least 3 letters or digits.");

export const depositSubmitSchema = z.object({
  transferReference: transferReferenceSchema,
  /** A photo of the bank / wallet receipt: JPEG, PNG or WebP, base64, at most 2.5 MB. */
  imageBase64: z.string().min(8).max(3_500_000).regex(/^[A-Za-z0-9+/]+=*$/),
});
export const deliverSchema = z.object({
  milestoneId: z.uuid().nullable().default(null),
  note: z.string().trim().min(1).max(4000),
  links: z.array(z.url().max(500).refine((u) => u.startsWith("https://"), "Use https:// links.")).max(10).default([]),
});
export const orderMessageSchema = z.object({ body: z.string().trim().min(1).max(4000) });
export const revisionRequestSchema = z.object({ note: z.string().trim().min(3).max(2000) });
export const disputeOpenSchema = z.object({
  reason: z.enum(["not_delivered", "not_as_agreed", "late", "payment", "other"]),
  details: z.string().trim().min(10).max(4000),
});
export const changeRequestSchema = z.object({
  kind: z.enum(["scope", "deadline", "price"]),
  description: z.string().trim().min(3).max(2000),
  newDueDate: z.iso.date().nullable().default(null),
  extraAmountMinor: z.number().int().min(0).max(100_000_000_000).default(0),
});
export const changeAnswerSchema = z.object({ answer: z.enum(["accept", "decline", "withdraw"]) });
/** Brands' reviews of a creator (completed MUSHIN orders only), shown on the creator's profile. */
export const creatorDealReviewsSchema = z.object({
  count: z.number().int(),
  /** Null when there is no revealed review (never 0.0). */
  average: z.number().nullable(),
  /** Revealed reviews per star, 1 to 5 (index 0 is one star). */
  distribution: z.array(z.number().int()).length(5).default([0, 0, 0, 0, 0]),
  reviews: z.array(z.object({ rating: z.number().int(), comment: z.string(), reply: z.string().nullable().default(null), at: iso })),
});
export type CreatorDealReviews = z.infer<typeof creatorDealReviewsSchema>;
export const reviewSubmitSchema = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).default("") });
/** One public reply to the other side's review (0162, both sides since 0165), after the reveal: never edited. */
export const reviewReplySchema = z.object({ reply: z.string().trim().min(1).max(1000) });
export const REVIEW_FLAG_REASONS = ["contact_details", "abusive", "false_or_misleading", "off_topic", "other"] as const;
export const reviewFlagSchema = z.object({ reason: z.enum(REVIEW_FLAG_REASONS), note: z.string().trim().max(500).default("") });
/**
 * A review as one side of the order sees it (double-blind, 0165). The other side's review stays sealed (only when it
 * opens) until both sides have reviewed or the window has passed; the viewer always sees their own.
 */
export const orderReviewSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("revealed"), id: z.uuid(), by: z.enum(["brand", "creator"]), mine: z.boolean(), rating: z.number().int(), comment: z.string(),
    reply: z.string().nullable(), repliedAt: iso.nullable(), flagged: z.boolean(), at: iso }),
  z.object({ state: z.literal("waiting_for_other_side"), id: z.uuid(), by: z.enum(["brand", "creator"]), mine: z.literal(true), rating: z.number().int(), comment: z.string(), revealAt: iso, at: iso }),
  z.object({ state: z.literal("pending_reveal"), id: z.uuid(), by: z.enum(["brand", "creator"]), mine: z.literal(false), revealAt: iso }),
]);
export type OrderReview = z.infer<typeof orderReviewSchema>;
export const orderReviewsSchema = z.object({ reviews: z.array(orderReviewSchema), revealAt: iso.nullable(), canReview: z.boolean() });
/** A brand's public profile (0165): safe fields only; never billing, emails, bank references, credits or briefs. */
export const brandProfileSchema = z.object({
  workspaceId: z.uuid(),
  name: z.string(),
  /** MUSHIN keeps no brand location yet: always null until a brand field exists. */
  city: z.string().nullable(),
  country: z.string().nullable(),
  /** At least one deposit confirmed by MUSHIN. */
  paymentVerified: z.boolean(),
  memberSince: z.number().int().nullable(),
  averageRating: z.number().nullable(),
  reviewCount: z.number().int(),
  distribution: z.array(z.number().int()).length(5),
  completedDeals: z.number().int(),
  confirmedDeposits: z.number().int(),
  averageApprovalHours: z.number().nullable(),
  reviews: z.array(z.object({ rating: z.number().int(), comment: z.string(), reply: z.string().nullable(), at: iso })),
});
export type BrandProfile = z.infer<typeof brandProfileSchema>;

/**
 * A creator's custom offer to a brand, sent from an Approach conversation (scope C.4.7, 0162). It is a proposal: no money
 * moves. When the brand accepts it, an ordinary order is created (same limits as createOfferSchema) and the creator then
 * accepts that order as usual.
 */
export const customOfferCreateSchema = z.object({
  approachId: z.uuid(),
  title: z.string().trim().min(3).max(160),
  brief: z.string().trim().min(10).max(4000),
  amountMinor: z.number().int().min(100).max(100_000_000_000),
  dueDays: z.number().int().min(1).max(365),
  revisionsAllowed: z.number().int().min(0).max(10).default(1),
});
export const customOfferSchema = z.object({
  id: z.uuid(),
  approachId: z.uuid(),
  creatorId: z.uuid(),
  creatorName: z.string(),
  brand: z.string(),
  title: z.string(),
  brief: z.string(),
  amountMinor: minor,
  currency: z.literal("PKR"),
  dueDays: z.number().int(),
  revisionsAllowed: z.number().int(),
  status: z.enum(["sent", "withdrawn", "declined", "accepted"]),
  orderId: z.uuid().nullable(),
  createdAt: iso,
  decidedAt: iso.nullable(),
});
export type CustomOffer = z.infer<typeof customOfferSchema>;
export const customOfferListSchema = z.object({ liveMoney: z.boolean(), offers: z.array(customOfferSchema) });
/** The brand read the breakdown (commission, tax, what the creator receives) and the escrow terms before accepting. */
export const customOfferAcceptSchema = z.object({ acceptTerms: z.literal(true) });
export const customOfferAcceptedSchema = z.object({ orderId: z.uuid() });
export const declineSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const dealActionSchema = z.enum([
  "fund_now", "submit_deposit", "cancel", "request_refund", "approve", "request_revision", "accept", "decline", "start", "deliver",
  "dispute", "message", "change_request", "answer_change", "review", "reply_review", "flag_review",
]);
export type DealAction = z.infer<typeof dealActionSchema>;

const party = z.object({ id: z.uuid(), name: z.string(), avatarUrl: z.string().nullable() });
export const orderSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: orderStatusSchema,
  role: z.enum(["brand", "creator"]),
  creator: party,
  brand: z.object({ id: z.uuid(), name: z.string() }),
  grossMinor: minor, commissionMinor: minor, taxMinor: minor, netMinor: minor,
  currency: z.literal("PKR"),
  /** What the person is waiting for, in plain words ("Waiting for the creator to accept"). */
  waitingFor: z.string(),
  parentOrderId: z.uuid().nullable(),
  createdAt: iso, updatedAt: iso,
  /** The other party's revealed rating (0165): average null when there are none, shown as "New", never 0.0. */
  counterpartRating: z.object({ average: z.number().nullable(), count: z.number().int() }).default({ average: null, count: 0 }),
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;
export const orderListSchema = z.object({ liveMoney: z.boolean(), orders: z.array(orderSummarySchema) });

export const invoiceLineSchema = z.object({ label: z.string(), kind: z.enum(["deposit", "pass_through", "commission", "tax", "refund"]), amountMinor: minor });
export const workroomSchema = z.object({
  order: orderSummarySchema.extend({
    brief: z.string(), usageRights: z.string(), revisionsAllowed: z.number().int(), revisionsUsed: z.number().int(),
    deliveredAt: iso.nullable(), autoCompleteAt: iso.nullable(), clearanceAt: iso.nullable(), claimExpiresAt: iso.nullable(), refundRequestedAt: iso.nullable(),
    /** Latest agreed deadline (an accepted deadline change), else the last milestone's due date. */
    dueAt: iso.nullable(),
  }),
  liveMoney: z.boolean(),
  /** The brand quotes this on its bank transfer (brand only; null for the creator). */
  depositReference: z.string().nullable(),
  actions: z.array(dealActionSchema),
  milestones: z.array(z.object({ id: z.uuid(), position: z.number().int(), title: z.string(), amountMinor: minor, dueAt: iso.nullable(), status: z.enum(["open", "delivered", "approved"]) })),
  deliverables: z.array(z.object({ id: z.uuid(), milestoneId: z.uuid().nullable(), note: z.string(), links: z.array(z.string()), revisionRound: z.number().int(), createdAt: iso })),
  timeline: z.array(z.object({ id: z.number().int(), actor: z.enum(["brand", "creator", "staff", "system"]), kind: z.string(), text: z.string(), message: z.boolean(), masked: z.boolean(), at: iso })),
  changeRequests: z.array(z.object({
    id: z.uuid(), requestedBy: z.enum(["brand", "creator"]), kind: z.enum(["scope", "deadline", "price"]), description: z.string(), newDueAt: iso.nullable(),
    extraAmountMinor: minor, status: z.enum(["pending", "accepted", "declined", "withdrawn"]), fundingOrderId: z.uuid().nullable(), createdAt: iso, respondedAt: iso.nullable(), mine: z.boolean(),
  })),
  dispute: z.object({
    id: z.uuid(), openedBy: z.enum(["brand", "creator"]), reason: z.string(), details: z.string(), status: z.enum(["open", "resolved"]),
    resolution: z.enum(["full_release", "full_refund", "split"]).nullable(), creatorShareMinor: minor.nullable(), resolutionNote: z.string().nullable(), createdAt: iso, resolvedAt: iso.nullable(),
  }).nullable(),
  /** The brand's deposit receipts and their review (brand only; empty for the creator). */
  deposits: z.array(z.object({ id: z.uuid(), transferReference: z.string(), amountMinor: minor, status: z.enum(["submitted", "verified", "rejected"]), reviewNote: z.string().nullable(), createdAt: iso, reviewedAt: iso.nullable() })),
  invoices: z.array(z.object({ id: z.uuid(), number: z.string(), kind: z.enum(["deposit_receipt", "commission_invoice", "creator_statement"]), lines: z.array(invoiceLineSchema), totalMinor: minor, issuedAt: iso })),
  reviews: z.array(orderReviewSchema),
  /** When both sealed reviews open on their own (null before the first review). */
  reviewRevealAt: iso.nullable().default(null),
  /** The other party's revealed rating (null average with no reviews: shown as "New"). */
  counterpartRating: z.object({ average: z.number().nullable(), count: z.number().int() }).default({ average: null, count: 0 }),
  money: z.object({ heldMinor: minor, releasedMinor: minor, refundedMinor: minor, paidMinor: minor }),
});
export type Workroom = z.infer<typeof workroomSchema>;

// ── Creator payouts ─────────────────────────────────────────────────────────────────────────────────────────────────
export const payoutRailSchema = z.enum(["raast", "ibft", "jazzcash", "easypaisa", "nayapay"]);
export const addPayoutMethodSchema = z.object({
  rail: payoutRailSchema,
  /** IBAN, account number or wallet number: letters and digits only, never stored readable (only the last 4). */
  accountIdentifier: z.string().trim().transform((v) => v.replace(/[\s-]/g, "").toUpperCase()).pipe(z.string().regex(/^[0-9A-Z]{6,34}$/, "Enter the account or wallet number (letters and digits).")),
  accountTitle: z.string().trim().min(2).max(120),
});
export const payoutMethodSchema = z.object({ id: z.uuid(), rail: payoutRailSchema, last4: z.string(), accountTitle: z.string(), verified: z.boolean(), cooldownUntil: iso, coolingDown: z.boolean(), createdAt: iso });
export const payoutsSummarySchema = z.object({
  liveMoney: z.boolean(),
  verifiedCreator: z.boolean(),
  balances: z.object({ heldMinor: minor, pendingClearanceMinor: minor, availableMinor: minor, onHoldMinor: minor, paidMinor: minor }),
  method: payoutMethodSchema.nullable(),
  /** Changing where you are paid needs a sign-in within this many minutes. */
  recentSignInMinutes: z.number().int(),
  history: z.array(z.object({ orderId: z.uuid(), title: z.string(), amountMinor: minor, status: orderStatusSchema, paidAt: iso.nullable(), referenceLast4: z.string().nullable() })),
  methodEvents: z.array(z.object({ kind: z.enum(["added", "verified", "revoked"]), at: iso })),
});
export type PayoutsSummary = z.infer<typeof payoutsSummarySchema>;

// ── /_omega_ escrow consoles ────────────────────────────────────────────────────────────────────────────────────────
const staffOrder = z.object({ id: z.uuid(), title: z.string(), status: orderStatusSchema, brand: z.string(), creator: z.string(), grossMinor: minor, netMinor: minor, updatedAt: iso });
export const staffDepositListSchema = z.object({
  deposits: z.array(z.object({ id: z.uuid(), order: staffOrder, transferReference: z.string(), amountMinor: minor, receiptType: z.string(), status: z.enum(["submitted", "verified", "rejected"]), reviewNote: z.string().nullable(), createdAt: iso })),
});
export const staffDepositDecisionSchema = z.object({ decision: z.enum(["verify", "reject"]), reason: z.string().trim().min(3).max(1000) });
export const payoutQueueFilterSchema = z.enum(["ready", "awaiting_claim", "cooldown", "paid"]);
export const staffPayoutListSchema = z.object({
  counts: z.record(payoutQueueFilterSchema, z.number().int()),
  payouts: z.array(z.object({
    order: staffOrder, amountMinor: minor,
    method: z.object({ id: z.uuid(), rail: payoutRailSchema, last4: z.string(), accountTitle: z.string(), verified: z.boolean(), cooldownUntil: iso }).nullable(),
    paidAt: iso.nullable(), transferReference: z.string().nullable(),
    // More than one verified owner account: nobody can be paid until staff settle the claim (0160).
    ownerAmbiguous: z.boolean(),
  })),
});
export const staffPayoutConfirmSchema = z.object({ transferReference: transferReferenceSchema, reason: z.string().trim().min(3).max(500) });
export const staffReasonSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const staffRefundSchema = z.object({ transferReference: transferReferenceSchema, reason: z.string().trim().min(3).max(500) });
export const staffDisputeListSchema = z.object({
  disputes: z.array(z.object({
    id: z.uuid(), order: staffOrder, openedBy: z.enum(["brand", "creator"]), reason: z.string(), details: z.string(), status: z.enum(["open", "resolved"]),
    resolution: z.enum(["full_release", "full_refund", "split"]).nullable(), creatorShareMinor: minor.nullable(), createdAt: iso,
    evidence: z.object({
      deliverables: z.array(z.object({ note: z.string(), links: z.array(z.string()), at: iso })),
      messages: z.array(z.object({ actor: z.string(), text: z.string(), at: iso })),
    }),
  })),
});
export const staffDisputeResolveSchema = z.object({
  resolution: z.enum(["full_release", "full_refund", "split"]),
  creatorShareMinor: z.number().int().min(1).max(100_000_000_000).optional(),
  refundReference: transferReferenceSchema.optional(),
  reason: z.string().trim().min(3).max(2000),
});
export const staffReviewListSchema = z.object({
  reviews: z.array(z.object({ id: z.uuid(), orderId: z.uuid(), orderTitle: z.string(), by: z.enum(["brand", "creator"]), rating: z.number().int(), comment: z.string(), reply: z.string().nullable().default(null), status: z.enum(["visible", "flagged", "hidden"]),
    flags: z.array(z.object({ reason: z.enum(REVIEW_FLAG_REASONS), note: z.string(), at: iso })).default([]), revealed: z.boolean().default(true), moderationReason: z.string().nullable(), createdAt: iso })),
});
export const staffReviewDecisionSchema = z.object({ decision: z.enum(["hide", "show"]), reason: z.string().trim().min(3).max(500) });
export const reconciliationSchema = z.object({
  orders: z.number().int(),
  postings: z.number().int(),
  /** Orders whose ledger does not sum to exactly zero (must be empty). */
  unbalanced: z.array(z.object({ orderId: z.uuid(), sumMinor: z.number().int() })),
  negativeHolds: z.array(z.object({ orderId: z.uuid(), account: z.string(), balanceMinor: z.number().int() })),
  totals: z.record(z.string(), z.number().int()),
  checkedAt: iso,
});
export const timerRunSchema = z.object({ dryRun: z.boolean().default(true) });
export const timerReportSchema = z.object({
  dryRun: z.boolean(),
  ranAt: iso,
  autoReleased: z.array(z.uuid()),
  releaseWarnings: z.array(z.uuid()),
  toPayoutQueue: z.array(z.uuid()),
  holdsReleased: z.array(z.uuid()),
  claimReminders: z.array(z.object({ orderId: z.uuid(), day: z.number().int() })),
  expiredUnclaimed: z.array(z.uuid()),
  /** Orders a step could not move (for example live money is off), with the reason. */
  skipped: z.array(z.object({ orderId: z.uuid(), step: z.string(), reason: z.string() })),
});
export type TimerReport = z.infer<typeof timerReportSchema>;
export const staffRefundQueueSchema = z.object({ orders: z.array(staffOrder.extend({ refundFrom: z.enum(["escrow_hold", "escrow_awaiting_claim"]), refundMinor: minor, requestedAt: iso.nullable() })) });
export type StaffDepositList = z.infer<typeof staffDepositListSchema>;
export type StaffPayoutList = z.infer<typeof staffPayoutListSchema>;
export type StaffDisputeList = z.infer<typeof staffDisputeListSchema>;
export type StaffReviewList = z.infer<typeof staffReviewListSchema>;
