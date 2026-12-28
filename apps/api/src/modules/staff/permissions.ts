import type { StaffRole } from "./tokens";

const ALL = ["support", "admin", "super_admin"] as const;
const ADMIN = ["admin", "super_admin"] as const;
const SUPER = ["super_admin"] as const;

/**
 * Every staff action and the roles allowed to perform it (staff spec §1–3). Anything not listed is denied. Support is the
 * base role; Admin (operations) adds job, provider, privacy and reconciliation actions; Super Admin (platform owners
 * only) adds staff administration and the co-sign approvals. Customer workspace roles never grant any of these.
 */
export const STAFF_PERMISSIONS = {
  "staff.me.read": ALL,
  "staff.security.read": ALL,
  // Turning one's own two-factor sign-in on or off and setting it up (owner, 22 Nov).
  "staff.two_factor.manage": ALL,
  // Support: tickets, redacted lookups, read-only diagnostics and consented, read-only workspace access.
  "ops.overview.read": ALL,
  "ops.alerts.read": ALL,
  "ops.jobs.read": ALL,
  "ops.workspaces.read": ALL,
  "support.tickets.read": ALL,
  "support.tickets.reply": ALL,
  "support.tickets.note": ALL,
  "support.tickets.assign_self": ALL,
  // Founder-assisted trial: everyone sees the callback queue and records a call back (0050).
  "trials.read": ALL,
  "trials.contact": ALL,
  // Catalogue review queue (owner directive 2026-11-03): everyone can look. Owner, 30 Nov: Support also does the
  // checks (edits creators and decides reports in Creator Checks and Reported Profiles).
  "catalogue.review.read": ALL,
  "catalogue.review.decide": ALL,
  // The rate catalogue and rate questions: the database allows Admin and Super Admin only (0142, 0146, 0149) and the
  // console offers them to Admins only; the routes now say so (Stage 4 role matrix found Support's 500s, 26 Dec).
  "catalogue.rates.read": ADMIN,
  "catalogue.rates.manage": ADMIN,
  // Creator portal (Stage 2): claim and demographics queues for any staff member; contact-sharing warnings count toward
  // the 2026-12-14 Terms suspension rule, so issuing one is for admins.
  "creator_claims.read": ALL,
  "creator_claims.decide": ALL,
  "creator_claims.proof.read": ALL,
  "creator_demographics.read": ALL,
  "creator_demographics.decide": ALL,
  "conduct.leakage.read": ALL,
  "conduct.leakage.decide": ADMIN,
  // Escrow marketplace (Stage 3). Admins read every queue and moderate reviews; money steps (verifying a deposit, paying
  // out, refunding, settling a dispute) and the policy are the CEO's (founder decision pending, like billing.bank.decide).
  "escrow.read": ADMIN,
  "escrow.reviews.decide": ADMIN,
  "escrow.timers.run": ADMIN,
  "escrow.deposits.decide": SUPER,
  "escrow.payouts.decide": SUPER,
  "escrow.disputes.decide": SUPER,
  "escrow.policy.manage": SUPER,
  // Owner, 30 Nov: Support views every user's account (plan, credits, people, activity) and the stats, without changing
  // them, and approves trials. Credits, plans, suspensions, pricing and staff stay with Admin and the CEO.
  "ops.account.read": ALL,
  "ops.activity.read": ALL,
  "analytics.read": ALL,
  "trials.decide": ALL,
  // Each staff member's own bell and email setting (owner, 25 Nov). What they see is filtered by role in the query.
  "staff.notifications.read": ALL,
  // Their own profile photo (owner, 25 Nov).
  "staff.profile.manage": ALL,
  // Admin (operations) and above.
  "creators.removal.review": ADMIN,
  // Seeing the removal queue is viewing, so it needs no key (button sweep, 29 Nov); approving and rejecting still do.
  "creators.removal.read": ADMIN,
  "ops.providers.read": ADMIN,
  // Advisory AI review (CP-3): its status (configured or not, never the token) like Providers; any reviewer may ask for
  // a second opinion on a case they can already see. Model, budget and policy are deployment settings only the owner sets.
  "ai_review.status.read": ADMIN,
  "ai_review.request": ALL,
  // YouTube Creators (6 Dec): Admin-only like its menu entry; it names the customer who asked for each refresh.
  "ops.youtube.read": ADMIN,
  // Staff "Refresh now" (6 Dec): YouTube API only, a per-staff daily cap, audited as youtube.channel.refreshed.
  "ops.youtube.refresh": ADMIN,
  "ops.alerts.test": ADMIN,
  // Email preview and test send to oneself (owner, 8 Dec).
  "ops.emails.read": ADMIN,
  "ops.emails.test": ADMIN,
  "ops.providers.control": ADMIN,
  "ops.jobs.retry": ADMIN,
  "ops.jobs.cancel": ADMIN,
  "support.tickets.assign": ADMIN,
  "staff.audit.read": ADMIN,
  // Subscription totals (owner, 22 Nov: staff Subscriptions page).
  "ops.subscriptions.read": ADMIN,
  // Bank transfer receipts (owner, 8 Dec): Admins and the CEO see them; only the CEO approves or rejects, from a two-factor sign-in (TWO_FACTOR_ACTIONS).
  "billing.bank.read": ADMIN,
  // Outreach log (owner, 8 Dec): every customer conversation with a creator and every staff email to one.
  "ops.outreach.read": ADMIN,
  "ops.outreach.content.read": SUPER,
  // Creator inbox (owner, 10 Dec): the mailbox and replies are admin-only; sending a reply needs two-factor.
  "ops.inbox.read": ADMIN,
  // Content is opened only after a separate DB-level CEO account flag; reply inherits that same check.
  "ops.inbox.content.read": SUPER,
  "ops.inbox.reply": SUPER,
  // Suspending or restoring a customer account (owner, 22 Nov), with a reason, from a two-factor sign-in.
  "ops.account.suspend": ADMIN,
  "staff.list": ADMIN,
  // Owner, 6 Dec: resetting a staff password is a change, so it needs a two-factor sign-in like the other money and staff changes.
  "staff.password.reset": ADMIN,
  "approvals.read": ADMIN,
  // Every approval action is the CEO's (audit, 28 Dec): credit grants, staff role changes and suspensions.
  "approvals.request": SUPER,
  "approvals.decide": SUPER,
  // Product reviews and usage analytics (plan Phase 12, 2026-10-29): Staff Admin and Super Admin.
  "feedback.read": ADMIN,
  "feedback.review": ADMIN,
  // Super Admin only.
  // Staff performance oversight (plan Phase 11).
  "support.performance.read": SUPER,
  "staff.manage": SUPER,
  // A complimentary plan for an account (owner, 22 Nov: "assign plan" on the Users page), from a two-factor sign-in.
  "billing.plan.grant": SUPER,
  "billing.bank.decide": SUPER,
  // Plan credits, shown prices and action credit costs (owner, 22 Nov).
  "billing.pricing.manage": SUPER,
  // Trial feedback stays with the platform owners (owner decision 2026-10-19); approving moved to everyone on 30 Nov.
  "trials.feedback.read": SUPER,
} as const satisfies Record<string, readonly StaffRole[]>;

export type StaffAction = keyof typeof STAFF_PERMISSIONS;

/**
 * Actions refused (403 two_factor_required) unless the staff account has two-factor on, so its sign-in used an
 * authenticator code (the access token carries the "otp" factor). Viewing never needs it; the role check still applies.
 * Creator Checks changes (owner, 26 Nov; every staff role since 30 Nov), rates, inbox replies, the creator portal and
 * escrow decisions, and (audit, 28 Dec) every money and staff change: bank-transfer decisions, plan grants, prices,
 * credit grants and staff changes (approvals), adding staff, password resets and account suspensions. Every change is
 * audited. Hardware keys and passkeys were removed on 9 Dec (owner).
 */
export const TWO_FACTOR_ACTIONS: ReadonlySet<StaffAction> = new Set<StaffAction>(["catalogue.review.decide", "catalogue.rates.manage", "ops.inbox.reply", "creator_claims.decide", "creator_demographics.decide", "conduct.leakage.decide",
  "escrow.reviews.decide", "escrow.timers.run", "escrow.deposits.decide", "escrow.payouts.decide", "escrow.disputes.decide", "escrow.policy.manage",
  "billing.bank.decide", "billing.plan.grant", "billing.pricing.manage", "staff.manage", "staff.password.reset", "ops.account.suspend", "approvals.request", "approvals.decide"]);

/**
 * High-impact actions that need a second person (staff spec §2), who may request them, and whether the approver must be
 * a Super Admin (co-sign). The requester never approves their own request, except a Super Admin's own credit grant (0071). Not offered because nothing can execute
 * them yet: provider cap changes (caps are deployment configuration) and suspending a customer workspace (no
 * workspace status exists); the database lists them so they can be added without a schema change.
 */
export const APPROVAL_RULES = {
  // Credit grants are the CEO's alone (audit, 28 Dec): an Admin's request had no page to be approved from since 29 Nov.
  "credits.grant": { request: SUPER, superAdminCosign: false },
  "staff.role.change": { request: SUPER, superAdminCosign: true },
  "staff.suspend": { request: SUPER, superAdminCosign: true },
} as const satisfies Record<string, { request: readonly StaffRole[]; superAdminCosign: boolean }>;
export type ApprovalAction = keyof typeof APPROVAL_RULES;

export function can(role: StaffRole, action: string): boolean {
  const table: Record<string, readonly StaffRole[] | undefined> = STAFF_PERMISSIONS;
  // Own keys only: inherited names like "toString" or "__proto__" are not actions.
  if (!Object.hasOwn(table, action)) return false;
  return table[action]?.includes(role) ?? false;
}
