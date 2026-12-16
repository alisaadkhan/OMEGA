import { z } from "zod";

export const creditActionSchema = z.enum(["search_existing", "find_new", "live_creator", "reveal_contact", "refresh_data", "refresh_tiktok", "audience_estimate", "upload_creator", "open_account_small", "open_account_medium", "open_account_large", "approach_small", "approach_medium", "approach_large", "approach_xlarge"]);
export type CreditAction = z.infer<typeof creditActionSchema>;

export const planIdSchema = z.enum(["explorer", "growth", "scale"]);
export type PlanId = z.infer<typeof planIdSchema>;

export const billingIntervalSchema = z.enum(["month", "year"]);
export type BillingInterval = z.infer<typeof billingIntervalSchema>;

export const subscriptionStatusSchema = z.enum(["trialing", "active", "past_due", "canceled", "expired"]);
export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>;

export const meterStateSchema = z.enum(["normal", "amber", "red"]);
export type MeterState = z.infer<typeof meterStateSchema>;

export const lostAccessItemSchema = z.enum([
  "search_existing",
  "find_new",
  "reveal_contact",
  "refresh_data",
  "monthly_credits",
  "outreach",
  "audience_details",
  "export",
]);
export type LostAccessItem = z.infer<typeof lostAccessItemSchema>;

export const entitlementsSchema = z.object({
  audienceViewsPerMonth: z.number().int().nonnegative().nullable(),
  outreachEmailsPerMonth: z.number().int().nonnegative().nullable(),
  campaignLimit: z.number().int().nonnegative().nullable(),
  export: z.boolean(),
  // Owner's plan table (7 Dec). Null = unlimited; missing on older catalogue rows = unlimited.
  listLimit: z.number().int().nonnegative().nullable().default(null),
  listMemberLimit: z.number().int().nonnegative().nullable().default(null),
  /** Live search runs ("Find new"); counted over the trial, unlimited on paid plans. */
  liveRunLimit: z.number().int().nonnegative().nullable().default(null),
  /** Private creator uploads; counted over the trial, unlimited on paid plans. */
  uploadLimit: z.number().int().nonnegative().nullable().default(null),
  /** Team seats and CSV export rows: recorded for when those features exist (no team invites or CSV export today). */
  seatLimit: z.number().int().nonnegative().nullable().default(null),
  exportRowsPerMonth: z.number().int().nonnegative().nullable().default(null),
});
export type Entitlements = z.infer<typeof entitlementsSchema>;

/**
 * Capabilities switched on or off for every workspace by the server, independent of plans: audience details need an
 * approved data source, outreach email a configured and authorised provider. A plan entitlement is usable only when
 * the capability is also available.
 */
export const capabilitiesSchema = z.object({
  audienceDetails: z.boolean(),
  /** "test": sends are recorded through a mock provider and nothing is delivered (development only). */
  outreachEmail: z.enum(["off", "test", "live"]),
  export: z.boolean(),
});
export type Capabilities = z.infer<typeof capabilitiesSchema>;

/**
 * Live Discovery settlement (owner decisions 2026-10-14 #1 and #3; audit BIL-01): when a run delivers at least one
 * creator it costs the base fee (action find_new) plus each new creator (live_creator), at least this many credits when
 * TikTok is in scope, and never more than the confirmed quote. If it delivers nothing it costs nothing.
 */
export const TIKTOK_LIVE_MINIMUM_CREDITS = 100;

export const moneySchema = z.object({ amountMinor: z.number().int().nonnegative(), currency: z.string().length(3) });

export const billingSummarySchema = z.object({
  plan: z.object({ id: planIdSchema, name: z.string(), monthlyCredits: z.number().int().positive() }).nullable(),
  interval: billingIntervalSchema.nullable(),
  status: subscriptionStatusSchema,
  currentPeriodEnd: z.iso.datetime().nullable(),
  /** When the trial was activated (the subscription row's creation), shown with its end date. */
  trialStartedAt: z.iso.datetime().nullable(),
  trialEndsAt: z.iso.datetime().nullable(),
  trialDaysLeft: z.number().int().nonnegative().nullable(),
  /** No trial or plan yet: the free trial starts only when MUSHIN approves it (founder-assisted trial, 0050). */
  awaitingTrial: z.boolean(),
  cancelAtPeriodEnd: z.boolean(),
  /** A complimentary plan (owner grant): an entitlement, not a purchase. No billing interval, no invoice, no payment. */
  complimentary: z.boolean(),
  /** The plan was paid by bank transfer (owner, 8 Dec): it renews or changes by paying again, not through the provider. */
  bankTransfer: z.boolean().default(false),
  scheduledChange: z.object({ planId: planIdSchema, interval: billingIntervalSchema }).nullable(),
  balance: z.object({
    available: z.number().int().nonnegative(),
    reserved: z.number().int().nonnegative(),
    base: z.number().int().nonnegative(),
    meter: meterStateSchema,
  }),
  creditsUsedThisPeriod: z.number().int().nonnegative().default(0),
  canPurchase: z.boolean(),
  lostAccess: z.array(lostAccessItemSchema),
  /**
   * Monthly testing allowance (0061): credits for this Asia/Karachi month, what is left, and when it renews (unused
   * credits lapse then). Null when the workspace has no allowance. Without a plan they pay for searches and reveals only.
   */
  testingAllowance: z.object({ monthlyCredits: z.number().int().nonnegative(), remaining: z.number().int().nonnegative(), renewsAt: z.iso.datetime(), actions: z.array(z.string()) }).nullable(),
});
export type BillingSummary = z.infer<typeof billingSummarySchema>;

export const billingPlansSchema = z.object({
  plans: z.array(
    z.object({
      id: planIdSchema,
      name: z.string(),
      monthlyCredits: z.number().int().positive(),
      display: z.object({ monthly: moneySchema, yearlyPerMonth: moneySchema }),
      charge: z.object({ monthly: moneySchema, yearly: moneySchema }),
      entitlements: entitlementsSchema,
    }),
  ),
  topupPacks: z.array(
    z.object({
      id: z.string(),
      credits: z.number().int().positive(),
      display: moneySchema,
      charge: moneySchema,
      /** Null: top-up credits never expire. */
      validityMonths: z.number().int().positive().nullable(),
    }),
  ),
  actionCosts: z.record(creditActionSchema, z.number().int().nonnegative()),
  /** A catalogue search costs a random whole number from this up to actionCosts.search_existing (0127). */
  searchMinCredits: z.number().int().nonnegative().optional(),
  /** False until the owner approves annual prices (OD-002): yearly prices are not offered and yearly checkout is refused. */
  annualBilling: z.boolean(),
  /** Card checkout is open (the payment provider is live). When false, plans and top-ups are paid by bank transfer (owner, 8 Dec). */
  cardPayments: z.boolean().default(true),
  /** Minimum charge of a successful Live Discovery run with TikTok in scope (see TIKTOK_LIVE_MINIMUM_CREDITS). */
  liveTiktokMinimum: z.number().int().positive(),
  availability: capabilitiesSchema,
  /** The free trial (owner approves each one): its length, one-time credits and limits. */
  trial: z.object({ days: z.number().int().positive(), credits: z.number().int().positive(), entitlements: entitlementsSchema }).optional(),
});
export type BillingPlans = z.infer<typeof billingPlansSchema>;

export const ledgerKindSchema = z.enum(["grant", "spend", "refund", "expire", "adjust", "reserve", "release"]);
export const ledgerEntrySchema = z.object({
  id: z.uuid(),
  kind: ledgerKindSchema,
  amount: z.number().int(),
  action: creditActionSchema.nullable(),
  lotSource: z.enum(["trial", "monthly", "topup", "adjustment", "testing"]).nullable(),
  note: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const ledgerPageSchema = z.object({ entries: z.array(ledgerEntrySchema), nextCursor: z.string().nullable() });
export type LedgerPage = z.infer<typeof ledgerPageSchema>;
export const ledgerQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const invoicesResponseSchema = z.object({
  invoices: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(["subscription", "topup"]),
      amount: moneySchema,
      status: z.string(),
      invoiceUrl: z.string().nullable(),
      createdAt: z.iso.datetime(),
    }),
  ),
});
export type InvoicesResponse = z.infer<typeof invoicesResponseSchema>;

export const checkoutRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("subscription"), planId: planIdSchema, interval: billingIntervalSchema }),
  z.object({ kind: z.literal("topup"), packId: z.string().min(1).max(50) }),
]);
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;
export const checkoutResponseSchema = z.object({ checkoutId: z.uuid(), url: z.url() });

export const planChangeRequestSchema = z.object({ planId: planIdSchema, interval: billingIntervalSchema });
export type PlanChangeRequest = z.infer<typeof planChangeRequestSchema>;
export const planChangeResponseSchema = z.object({
  change: z.enum(["upgrade", "downgrade", "cancel"]),
  effective: z.enum(["now", "period_end"]),
});
export type PlanChangeResponse = z.infer<typeof planChangeResponseSchema>;
