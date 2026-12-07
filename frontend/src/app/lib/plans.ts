import type { BillingPlans, Entitlements } from "@mushin/contracts";

/**
 * Presentation only (owner plan model 2026-10-16; owner's plan table 7 Dec). Prices, credits, limits and what is
 * switched on all come from the server catalogue (GET /v1/public/plans: platform.plans and billing_settings);
 * nothing here decides what a plan includes.
 */
export type CatalogPlan = BillingPlans["plans"][number];
export type Availability = BillingPlans["availability"];
export type PlanId = CatalogPlan["id"];
export type Trial = NonNullable<BillingPlans["trial"]>;

export const PLAN_COPY: Record<PlanId, { tagline: string; positioning: string; cta: string; highlight?: boolean }> = {
  explorer: { tagline: "For freelancers and solo brands", positioning: "Everything you need to start finding the right creators.", cta: "Choose Starter" },
  growth: { tagline: "For active brands and agencies", positioning: "More credits, more campaigns and more outreach.", cta: "Choose Growth", highlight: true },
  scale: { tagline: "For agencies operating at volume", positioning: "The most credits, unlimited campaigns and lists.", cta: "Choose Agency" },
};

export type PlanFeature = {
  key: "campaigns" | "lists" | "members" | "approach" | "live" | "uploads";
  label: string;
  /** What the plan gives; "Not included" when it does not. */
  value: string;
  included: boolean;
  /** Included in the plan but not usable yet on this server (honest status, never shown as live). */
  status?: "coming_soon" | "test_mode";
  note?: string;
};

const fmt = (n: number) => new Intl.NumberFormat("en-US").format(n);
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** A catalogue amount in its own currency: "$1.50", "Rs. 1,200". */
export function money(m: { amountMinor: number; currency: string }): string {
  if (m.currency === "PKR") return `Rs. ${fmt(Math.round(m.amountMinor / 100))}`;
  const whole = m.amountMinor % 100 === 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: m.currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(m.amountMinor / 100);
}

/** How much the yearly price saves against paying monthly, in whole percent (from the catalogue, never hard-coded). */
export function annualSaving(p: CatalogPlan): number {
  const monthly = p.display.monthly.amountMinor;
  return monthly > 0 ? Math.round((1 - p.display.yearlyPerMonth.amountMinor / monthly) * 100) : 0;
}

/** The pricing facts the copy needs, all from the server catalogue. */
export type PricingFacts = Pick<BillingPlans, "availability" | "actionCosts" | "liveTiktokMinimum">;

/**
 * Live Discovery charging, worded exactly as the server settles it (audit BIL-01): base fee when at least one creator is
 * delivered (already-known creators included), plus each new creator, a TikTok minimum, never above the quote.
 */
export function liveDiscoveryRule(f: Pick<PricingFacts, "actionCosts" | "liveTiktokMinimum">): string {
  const tiktok = f.liveTiktokMinimum > f.actionCosts.find_new;
  // Owner, 6 Dec: a flat price per run (each new creator 0) reads as one number.
  if (f.actionCosts.live_creator === 0) return `A run that delivers at least one creator costs ${fmt(Math.max(f.actionCosts.find_new, f.liveTiktokMinimum))} credits${tiktok ? " with TikTok included" : ""}. If it delivers no creator, it costs nothing.`;
  return `A run that delivers at least one creator costs ${fmt(f.actionCosts.find_new)} credits plus ${fmt(f.actionCosts.live_creator)} for each new creator${tiktok ? `, and at least ${fmt(f.liveTiktokMinimum)} when TikTok is included` : ""}, never more than the quote you confirm. If it delivers no creator, it costs nothing.`;
}

/**
 * The rows of the owner's plan table for one plan (`period: "month"`) or the free trial (`"trial"`, counted over the
 * whole trial), from its server entitlements. Null = unlimited.
 */
export function planFeatures(e: Entitlements, facts: PricingFacts, period: "month" | "trial" = "month"): PlanFeature[] {
  const each = period === "trial" ? " total" : " / mo";
  const memberTotal = e.listMemberLimit !== null && e.listLimit !== null ? ` (${fmt(e.listMemberLimit * e.listLimit)} total)` : e.listMemberLimit !== null ? " per list" : "";
  const emails = e.outreachEmailsPerMonth;
  return [
    { key: "campaigns", label: "Active campaigns", value: e.campaignLimit === null ? "Unlimited" : plural(e.campaignLimit, "campaign"), included: e.campaignLimit !== 0, ...(e.campaignLimit === null ? {} : { note: "Archived campaigns don't count towards the limit." }) },
    { key: "lists", label: "Campaign lists", value: e.listLimit === null ? "Unlimited" : plural(e.listLimit, "list"), included: e.listLimit !== 0 },
    { key: "members", label: "Creators per list", value: e.listMemberLimit === null ? "Unlimited" : `Up to ${fmt(e.listMemberLimit)}${memberTotal}`, included: e.listMemberLimit !== 0 },
    { key: "approach", label: "Outreach (Approach)", value: emails === 0 ? "Not included" : emails === null ? "Unlimited" : `Up to ${plural(emails, "email")}${each}`, included: emails !== 0, note: `MUSHIN emails the creator for you; each creator uses ${fmt(facts.actionCosts.reveal_contact)} credits.` },
    { key: "live", label: "Live search (Find new)", value: e.liveRunLimit === null ? "Unlimited (uses credits)" : e.liveRunLimit === 0 ? "Not included" : `Up to ${plural(e.liveRunLimit, "run")}`, included: e.liveRunLimit !== 0, note: `Quoted before you confirm. ${liveDiscoveryRule(facts)}` },
    { key: "uploads", label: "Private creator uploads", value: e.uploadLimit === null ? "Unlimited (uses credits)" : e.uploadLimit === 0 ? "Not included" : `Up to ${plural(e.uploadLimit, "creator")}`, included: e.uploadLimit !== 0, note: `Yours alone for 90 days; ${fmt(facts.actionCosts.upload_creator)} credits each.` },
  ];
}
