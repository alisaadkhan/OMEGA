import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import type { TimerReport } from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import { addEvent, iso, loadOrder, setStatus, type OrderRow } from "./orders";
import { readPolicy } from "./policy";
import { completeOrder, releaseHeldPayable } from "./settle";

/**
 * Escrow timers (spec D.3, cases 9 and 10). The worker runs them every 5 minutes (system.escrow_timers,
 * apps/worker/src/schedules.ts); staff can also press "Run timers" in /_omega_, and tests call run() with their own
 * clock. Each order is handled in its own transaction under the order's row lock, so a brand
 * approving, a dispute opening and this job at the same moment are serialised and only the first takes effect.
 * dryRun does the same work and rolls every transaction back, reporting what would happen. Notices (the 24-hour
 * warning, claim reminders) are timeline entries only: MUSHIN sends no email for them yet.
 */
const REMINDER_DAYS = [2, 5, 10] as const;
class RolledBack extends Error {
  constructor(readonly applied: boolean) {
    super("dry run");
  }
}

export function createEscrowJobs(d: { db: Db; clock?: () => Date }) {
  async function run(o: { dryRun: boolean; now?: Date }): Promise<TimerReport> {
    const now = o.now ?? (d.clock ?? (() => new Date()))();
    const report: TimerReport = { dryRun: o.dryRun, ranAt: now.toISOString(), autoReleased: [], releaseWarnings: [], toPayoutQueue: [], holdsReleased: [], claimReminders: [], expiredUnclaimed: [], skipped: [] };
    const policy = await d.db.withSystem((tx) => readPolicy(tx));

    /** Runs one step on each candidate in its own transaction; returns the ids it applied to. */
    async function each(step: string, where: ReturnType<typeof sql>, fn: (tx: SystemTx, o: OrderRow) => Promise<boolean>): Promise<string[]> {
      const ids = await d.db.withSystem((tx) => tx.execute<{ id: string }>(sql`select id from escrow.orders where ${where} order by updated_at limit 500`));
      const done: string[] = [];
      for (const { id } of ids) {
        try {
          const applied = await d.db.withSystem(async (tx) => {
            const ok = await fn(tx, await loadOrder(tx, id, true));
            if (o.dryRun) throw new RolledBack(ok);
            return ok;
          });
          if (applied) done.push(id);
        } catch (err) {
          if (err instanceof RolledBack) {
            if (err.applied) done.push(id);
          } else if (err instanceof AppError) {
            report.skipped.push({ orderId: id, step, reason: err.message });
          } else throw err;
        }
      }
      return done;
    }

    // 1. A delivery the brand neither approved nor disputed in time is approved (case 9).
    report.autoReleased = await each("auto_release", sql`status = 'delivered' and auto_complete_at <= ${now.toISOString()}`, async (tx, x) => {
      if (x.status !== "delivered" || !x.auto_complete_at || new Date(x.auto_complete_at) > now) return false;
      await completeOrder(tx, x, { actor: "system", actorId: null }, now);
      await addEvent(tx, { orderId: x.id, actor: "system", actorId: null, kind: "auto_released" });
      return true;
    });

    // 2. The 24-hour warning before that, once per delivery.
    report.releaseWarnings = await each("release_warning", sql`status = 'delivered' and auto_complete_at > ${now.toISOString()} and auto_complete_at <= ${new Date(now.getTime() + 86_400_000).toISOString()}`, async (tx, x) => {
      if (x.status !== "delivered" || !x.delivered_at) return false;
      const key = iso(x.delivered_at);
      const [sent] = await tx.execute(sql`select 1 from escrow.order_events where order_id = ${x.id} and kind = 'notice_release_warning' and detail->>'deliveredAt' = ${key}`);
      if (sent) return false;
      await addEvent(tx, { orderId: x.id, actor: "system", actorId: null, kind: "notice_release_warning", body: "This delivery is approved automatically within 24 hours unless the brand asks for a revision or opens a dispute.", detail: { deliveredAt: key } });
      return true;
    });

    // 3. Cleared payments join the payout queue.
    report.toPayoutQueue = await each("clearing", sql`status = 'clearing' and clearance_at <= ${now.toISOString()}`, async (tx, x) => {
      if (x.status !== "clearing" || !x.clearance_at || new Date(x.clearance_at) > now) return false;
      await setStatus(tx, x.id, "payout_queued");
      await addEvent(tx, { orderId: x.id, actor: "system", actorId: null, kind: "payout_queued" });
      return true;
    });

    // 4. A payment held for an unverified creator moves on once the creator is the verified owner.
    report.holdsReleased = await each("payout_hold", sql`status = 'completed_payout_on_hold'`, async (tx, x) => x.status === "completed_payout_on_hold" && releaseHeldPayable(tx, x, now));

    // 5. Reminders to an unclaimed creator on days 2, 5 and 10 of the hold (logged only).
    await each("claim_reminder", sql`status = 'funded_awaiting_claim' and claim_expires_at > ${now.toISOString()}`, async (tx, x) => {
      if (x.status !== "funded_awaiting_claim" || !x.claim_expires_at) return false;
      const start = new Date(x.claim_expires_at).getTime() - policy.unclaimed_expiry_days * 86_400_000;
      const day = Math.floor((now.getTime() - start) / 86_400_000);
      let any = false;
      for (const r of REMINDER_DAYS) {
        if (day < r) continue;
        const [sent] = await tx.execute(sql`select 1 from escrow.order_events where order_id = ${x.id} and kind = 'claim_reminder' and (detail->>'day')::int = ${r}`);
        if (sent) continue;
        await addEvent(tx, { orderId: x.id, actor: "system", actorId: null, kind: "claim_reminder", detail: { day: r, delivery: "logged_only" } });
        report.claimReminders.push({ orderId: x.id, day: r });
        any = true;
      }
      return any;
    });

    // 6. Day 14 (policy): the hold expires and the brand's deposit goes to the staff refund queue (case 10).
    report.expiredUnclaimed = await each("expire_unclaimed", sql`status = 'funded_awaiting_claim' and claim_expires_at <= ${now.toISOString()}`, async (tx, x) => {
      if (x.status !== "funded_awaiting_claim" || !x.claim_expires_at || new Date(x.claim_expires_at) > now) return false;
      await setStatus(tx, x.id, "expired_unclaimed");
      await addEvent(tx, { orderId: x.id, actor: "system", actorId: null, kind: "expired_unclaimed" });
      await addEvent(tx, { orderId: x.id, actor: "system", actorId: null, kind: "notice_refund_due", body: "The creator did not claim this order in time. MUSHIN returns the full deposit to the brand." });
      return true;
    });
    return report;
  }
  return { run };
}
export type EscrowJobs = ReturnType<typeof createEscrowJobs>;
