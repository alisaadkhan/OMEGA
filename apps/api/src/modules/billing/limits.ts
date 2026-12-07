import type { Entitlements } from "@mushin/contracts";
import { AppError } from "@mushin/core";
import type { PlanEntitlements } from "@mushin/db";
import * as repo from "./repository";
import { allowancePeriodStart, effectiveStatus } from "./rules";
import { isPaying } from "./subscription-status";

/**
 * Plan limits (owner's plan table, 7 Dec; 0123). Every limit a feature checks comes from here: the workspace's plan
 * entitlements, or the trial's own while it is trialing. Counted allowances (Approach emails, live runs, uploads) run
 * per billing period on a plan and over the whole trial on a trial. Null = unlimited.
 */
export const NO_ENTITLEMENTS: Entitlements = {
  audienceViewsPerMonth: 0,
  outreachEmailsPerMonth: 0,
  campaignLimit: 0,
  export: false,
  listLimit: 0,
  listMemberLimit: 0,
  liveRunLimit: 0,
  uploadLimit: 0,
  seatLimit: 0,
  exportRowsPerMonth: 0,
};

/** Older catalogue rows lack the 7 Dec limits: missing means unlimited. */
export function toEntitlements(e: PlanEntitlements): Entitlements {
  return { listLimit: null, listMemberLimit: null, liveRunLimit: null, uploadLimit: null, seatLimit: null, exportRowsPerMonth: null, ...e };
}

type Resolved = { entitlements: Entitlements; periodStart: string };

/** The entitlements in force for a workspace now, and the start of the period its counted allowances run over. */
export async function resolveLimits(tx: Parameters<typeof repo.getSubscription>[0], workspaceId: string, now: Date): Promise<Resolved> {
  const sub = await repo.getSubscription(tx, workspaceId);
  const settings = await repo.getSettings(tx);
  const status = effectiveStatus(sub?.status ?? null, sub?.trialEndsAt ?? null, now);
  if (status === "trialing") {
    // The whole trial is one period, keyed by the day it started.
    const start = sub?.trialEndsAt ? new Date(sub.trialEndsAt.getTime() - settings.trialDays * 86_400_000) : now;
    const periodStart = start.toISOString().slice(0, 10);
    if (settings.trialEntitlements) return { entitlements: toEntitlements(settings.trialEntitlements), periodStart };
    const plan = await repo.getPlan(tx, settings.trialPlanId);
    return { entitlements: plan ? toEntitlements(plan.entitlements) : NO_ENTITLEMENTS, periodStart };
  }
  const plan = isPaying(sub) && sub?.planId ? await repo.getPlan(tx, sub.planId) : null;
  return { entitlements: plan ? toEntitlements(plan.entitlements) : NO_ENTITLEMENTS, periodStart: allowancePeriodStart(sub, now).toISOString().slice(0, 10) };
}

const LABEL = {
  campaignLimit: "active campaigns",
  listLimit: "lists",
  listMemberLimit: "creators on one list",
  outreachEmailsPerMonth: "Approach emails",
  liveRunLimit: "live searches",
  uploadLimit: "private creator uploads",
} as const;

export function planLimitError(key: keyof typeof LABEL, limit: number): AppError {
  return new AppError("ENTITLEMENT_REQUIRED", `Your plan allows ${limit} ${LABEL[key]}${key === "outreachEmailsPerMonth" ? " this period" : ""}. Upgrade your plan for more.`, { reason: "plan_limit", key, limit });
}

/** Throws a 403 "plan limit reached" when `current + adding` would pass the plan's limit. */
export async function assertWithinLimit(tx: Parameters<typeof resolveLimits>[0], workspaceId: string, key: "campaignLimit" | "listLimit" | "listMemberLimit", current: number, adding: number, now: Date): Promise<void> {
  const limit = (await resolveLimits(tx, workspaceId, now)).entitlements[key];
  if (limit !== null && current + adding > limit) throw planLimitError(key, limit);
}

const USAGE = { outreachEmailsPerMonth: "outreach_emails", liveRunLimit: "live_runs", uploadLimit: "uploads" } as const;

/**
 * Takes `count` of a counted allowance inside the caller's transaction (rolled back with it), or throws 403. Atomic:
 * two requests at the same moment cannot both take the last one.
 */
export async function takeAllowance(tx: Parameters<typeof resolveLimits>[0], workspaceId: string, key: keyof typeof USAGE, now: Date, count = 1): Promise<void> {
  const { entitlements, periodStart } = await resolveLimits(tx, workspaceId, now);
  const limit = entitlements[key];
  for (let i = 0; i < count; i++) {
    if (!(await repo.incrementUsage(tx, workspaceId, USAGE[key], periodStart, limit))) throw planLimitError(key, limit ?? 0);
  }
}

/** Undoes one takeAllowance whose action did not happen (an Approach email that could not be sent). */
export async function giveBackAllowance(tx: Parameters<typeof resolveLimits>[0], workspaceId: string, key: keyof typeof USAGE, now: Date): Promise<void> {
  const { periodStart } = await resolveLimits(tx, workspaceId, now);
  await repo.decrementUsage(tx, workspaceId, USAGE[key], periodStart);
}
