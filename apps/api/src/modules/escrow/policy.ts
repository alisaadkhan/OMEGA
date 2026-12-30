import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import type { EscrowPolicy } from "@mushin/contracts";
import { FOUNDER_POLICY_KEYS } from "@mushin/contracts";
import type { SystemTx } from "@mushin/db";

/**
 * Marketplace policy (spec D.1, escrow.policy_settings): every number waits for the founder (REQUIRES_FOUNDER_CONFIRMATION)
 * and live money is off by default. The database refuses live money without a recorded founder confirmation and a
 * commission rate, and clears the confirmation whenever a number changes. No route turns live money on.
 */
export type PolicyRow = {
  creator_commission_bps: number | null; tax_withholding_bps: number; auto_release_hours: number; clearance_window_hours: number;
  unclaimed_expiry_days: number; payout_method_cooldown_hours: number; refund_policy: "full_refund_before_start"; pilot_payment_mode: "manual_verified";
  live_money_enabled: boolean; founder_confirmed_at: string | null; review_window_days: number; public_brand_profiles_enabled: boolean;
};

export async function readPolicy(tx: SystemTx, lock = false): Promise<PolicyRow> {
  const [p] = await tx.execute<PolicyRow>(sql`
    select creator_commission_bps, tax_withholding_bps, auto_release_hours, clearance_window_hours, unclaimed_expiry_days, payout_method_cooldown_hours,
      refund_policy, pilot_payment_mode, live_money_enabled, founder_confirmed_at, review_window_days, public_brand_profiles_enabled
    from escrow.policy_settings where id = 1 ${lock ? sql`for update` : sql``}`);
  if (!p) throw new AppError("INTERNAL", "Marketplace policy is missing");
  return p;
}

export function policyView(p: PolicyRow): EscrowPolicy {
  return {
    liveMoney: p.live_money_enabled,
    commissionBps: p.creator_commission_bps,
    taxBps: p.tax_withholding_bps,
    autoReleaseHours: p.auto_release_hours,
    clearanceWindowHours: p.clearance_window_hours,
    unclaimedExpiryDays: p.unclaimed_expiry_days,
    payoutCooldownHours: p.payout_method_cooldown_hours,
    refundPolicy: p.refund_policy,
    paymentMode: p.pilot_payment_mode,
    founderConfirmedAt: p.founder_confirmed_at ? new Date(p.founder_confirmed_at).toISOString() : null,
    requiresFounderConfirmation: p.founder_confirmed_at ? (p.creator_commission_bps === null ? ["commissionBps"] : []) : [...FOUNDER_POLICY_KEYS],
  };
}

/** Every money step (deposit verification, release, payout, refund) checks this inside its own transaction. */
export async function requireLiveMoney(tx: SystemTx): Promise<PolicyRow> {
  const p = await readPolicy(tx);
  if (!p.live_money_enabled) {
    throw new AppError("FORBIDDEN", "Escrow payments are not open yet. MUSHIN opens them after the founder confirms the fees and policy.", { reason: "live_money_off" });
  }
  return p;
}

export type PolicyChange = {
  commissionBps?: number | null | undefined; taxBps?: number | undefined; autoReleaseHours?: number | undefined; clearanceWindowHours?: number | undefined;
  unclaimedExpiryDays?: number | undefined; payoutCooldownHours?: number | undefined;
};

/** A number changed while live money is on would clear the founder's confirmation under live orders: refused. */
export async function updatePolicy(tx: SystemTx, staffId: string, c: PolicyChange): Promise<{ before: PolicyRow; after: PolicyRow }> {
  const before = await readPolicy(tx, true);
  if (before.live_money_enabled) throw new AppError("CONFLICT", "Live money is on: the policy cannot change until it is turned off.", { reason: "live_money_on" });
  const v = <T>(x: T | undefined, old: T) => (x === undefined ? old : x);
  await tx.execute(sql`
    update escrow.policy_settings set
      creator_commission_bps = ${v(c.commissionBps, before.creator_commission_bps)},
      tax_withholding_bps = ${v(c.taxBps, before.tax_withholding_bps)},
      auto_release_hours = ${v(c.autoReleaseHours, before.auto_release_hours)},
      clearance_window_hours = ${v(c.clearanceWindowHours, before.clearance_window_hours)},
      unclaimed_expiry_days = ${v(c.unclaimedExpiryDays, before.unclaimed_expiry_days)},
      payout_method_cooldown_hours = ${v(c.payoutCooldownHours, before.payout_method_cooldown_hours)},
      updated_by_staff_id = ${staffId}
    where id = 1`);
  return { before, after: await readPolicy(tx) };
}

/** Records that the founder confirmed the current numbers (the CEO's own sign-in). Live money stays off. */
export async function confirmPolicy(tx: SystemTx, staffId: string): Promise<PolicyRow> {
  const p = await readPolicy(tx, true);
  if (p.creator_commission_bps === null) throw new AppError("CONFLICT", "Set the commission before confirming the policy.", { reason: "commission_unset" });
  await tx.execute(sql`update escrow.policy_settings set founder_confirmed_at = now(), founder_confirmed_by_staff_id = ${staffId}, updated_by_staff_id = ${staffId} where id = 1`);
  return readPolicy(tx);
}
