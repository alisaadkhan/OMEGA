import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "@mushin/core";
import {
  escrowPolicySchema, escrowPolicyUpdateSchema, payoutQueueFilterSchema, reconciliationSchema, staffDepositDecisionSchema, staffDepositListSchema,
  staffDisputeListSchema, staffDisputeResolveSchema, staffPayoutConfirmSchema, staffPayoutListSchema, staffReasonSchema, staffRefundQueueSchema,
  staffRefundSchema, staffReviewDecisionSchema, staffReviewListSchema, timerReportSchema, timerRunSchema,
} from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import type { PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { recordStaffAudit, type StaffAction } from "../staff/index";
import { sniffType } from "../support/index";
import type { EscrowJobs } from "./jobs";
import type { Payouts } from "./payouts";
import { confirmPolicy, policyView, readPolicy, updatePolicy } from "./policy";
import * as svc from "./staff-service";

/**
 * /_omega_ Escrow & Deposits, Payouts, Refunds, Disputes, Reviews and Policy (Stage 3). Reading needs Admin; every
 * decision needs Admin with two-factor (Policy: the CEO), is written to the staff audit log in the same transaction,
 * and is idempotent by construction: each money step has one ledger key per order (a retry is refused, never posted twice).
 */
type Deps = { db: Db; payouts: Payouts; jobs: EscrowJobs; requireStaff: (a: StaffAction) => PreHandler; clock?: () => Date };
const idParams = z.object({ id: z.uuid() });
const RECEIPT_MAX = 2_621_440;

const staffId = (req: FastifyRequest): string => {
  if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
  return req.staff.staffId;
};
const audit = (tx: SystemTx, req: FastifyRequest, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>) =>
  recordStaffAudit(tx, { staffId: staffId(req), action, targetType, targetId, ip: req.ip, requestId: req.id, metadata });

export function registerEscrowStaffRoutes(app: FastifyInstance, d: Deps): void {
  const r = d.requireStaff;
  const now = () => (d.clock ?? (() => new Date()))();
  const id = (req: FastifyRequest) => parseInput(idParams, req.params).id;

  // ── Policy ──────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/policy", { preHandler: r("escrow.read") }, async (_req, reply) => sendOk(reply, escrowPolicySchema, await d.db.withSystem(async (tx) => policyView(await readPolicy(tx)))));
  app.put("/admin/v1/escrow/policy", { preHandler: r("escrow.policy.manage") }, async (req, reply) => {
    const body = parseInput(escrowPolicyUpdateSchema, req.body);
    const { reason, ...change } = body;
    return sendOk(reply, escrowPolicySchema, await d.db.withSystem(async (tx) => {
      const { before, after } = await updatePolicy(tx, staffId(req), change);
      await audit(tx, req, "escrow.policy.updated", "escrow_policy", "1", { reason, before: policyView(before), after: policyView(after) });
      return policyView(after);
    }));
  });
  app.post("/admin/v1/escrow/policy/confirm", { preHandler: r("escrow.policy.manage") }, async (req, reply) => {
    const { reason } = parseInput(staffReasonSchema, req.body);
    return sendOk(reply, escrowPolicySchema, await d.db.withSystem(async (tx) => {
      const p = await confirmPolicy(tx, staffId(req));
      await audit(tx, req, "escrow.policy.founder_confirmed", "escrow_policy", "1", { reason, policy: policyView(p) });
      return policyView(p);
    }));
  });

  // ── Deposits ────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/deposits", { preHandler: r("escrow.read") }, async (req, reply) => {
    const { status } = parseInput(z.object({ status: z.enum(["submitted", "verified", "rejected"]).default("submitted") }), req.query);
    return sendOk(reply, staffDepositListSchema, { deposits: await d.db.withSystem((tx) => svc.listDeposits(tx, status)) });
  });
  app.get("/admin/v1/escrow/deposits/:id/receipt", { preHandler: r("escrow.read") }, async (req, reply) => {
    const img = await d.db.withSystem((tx) => svc.depositReceipt(tx, id(req)));
    return reply.header("cache-control", "no-store").header("x-content-type-options", "nosniff").header("content-disposition", "inline").type(img.type).send(img.bytes);
  });
  app.post("/admin/v1/escrow/deposits/:id/decision", { preHandler: r("escrow.deposits.decide") }, async (req, reply) => {
    const body = parseInput(staffDepositDecisionSchema, req.body);
    const out = await d.db.withSystem(async (tx) => {
      const x = await svc.decideDeposit(tx, id(req), body.decision, body.reason, staffId(req), now());
      await audit(tx, req, `escrow.deposit.${body.decision === "verify" ? "verified" : "rejected"}`, "escrow_order", x.orderId, { depositId: id(req), reason: body.reason });
      return x;
    });
    return sendOk(reply, z.object({ orderId: z.uuid() }), out);
  });

  // ── Payouts ─────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/payouts", { preHandler: r("escrow.read") }, async (req, reply) => {
    const { filter } = parseInput(z.object({ filter: payoutQueueFilterSchema.default("ready") }), req.query);
    return sendOk(reply, staffPayoutListSchema, await d.db.withSystem((tx) => svc.payoutQueue(tx, filter, now())));
  });
  app.post("/admin/v1/escrow/payout-methods/:id/verify", { preHandler: r("escrow.payouts.decide") }, async (req, reply) => {
    const { reason } = parseInput(staffReasonSchema, req.body);
    await d.db.withSystem(async (tx) => {
      const m = await d.payouts.verifyMethod(tx, id(req), staffId(req));
      await audit(tx, req, "escrow.payout_method.verified", "creator_account", m.accountId, { methodId: id(req), reason });
    });
    return sendOk(reply, z.object({ ok: z.literal(true) }), { ok: true });
  });
  app.post("/admin/v1/escrow/payouts/:id/confirm", { preHandler: r("escrow.payouts.decide"), bodyLimit: 3_700_000 }, async (req, reply) => {
    const body = parseInput(staffPayoutConfirmSchema.extend({ imageBase64: z.string().min(8).max(3_500_000).regex(/^[A-Za-z0-9+/]+=*$/).optional() }), req.body);
    let receipt: { bytes: Buffer; type: string } | null = null;
    if (body.imageBase64) {
      const bytes = Buffer.from(body.imageBase64, "base64");
      const type = sniffType(bytes);
      if (bytes.length > RECEIPT_MAX || (type !== "image/jpeg" && type !== "image/png" && type !== "image/webp")) throw new AppError("VALIDATION_FAILED", "Attach the transfer receipt as a JPG, PNG or WebP under 2.5 MB.", { reason: "receipt" });
      receipt = { bytes, type };
    }
    const out = await d.db.withSystem(async (tx) => {
      const x = await d.payouts.confirmPayout(tx, id(req), { transferReference: body.transferReference, staffId: staffId(req), receipt });
      await audit(tx, req, "escrow.payout.sent", "escrow_order", id(req), { amountMinor: x.amountMinor, referenceLast4: body.transferReference.slice(-4), reason: body.reason, receipt: receipt !== null });
      return x;
    });
    return sendOk(reply, z.object({ amountMinor: z.number().int() }), out);
  });

  // ── Refunds ─────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/refunds", { preHandler: r("escrow.read") }, async (_req, reply) => sendOk(reply, staffRefundQueueSchema, { orders: await d.db.withSystem((tx) => svc.refundQueue(tx)) }));
  app.post("/admin/v1/escrow/refunds/:id/confirm", { preHandler: r("escrow.payouts.decide") }, async (req, reply) => {
    const body = parseInput(staffRefundSchema, req.body);
    const out = await d.db.withSystem(async (tx) => {
      const x = await svc.refundOrder(tx, id(req), body.transferReference, staffId(req));
      await audit(tx, req, "escrow.refund.sent", "escrow_order", id(req), { amountMinor: x.amountMinor, referenceLast4: body.transferReference.slice(-4), reason: body.reason });
      return x;
    });
    return sendOk(reply, z.object({ amountMinor: z.number().int() }), out);
  });

  // ── Disputes ────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/disputes", { preHandler: r("escrow.read") }, async (req, reply) => {
    const { status } = parseInput(z.object({ status: z.enum(["open", "resolved"]).default("open") }), req.query);
    return sendOk(reply, staffDisputeListSchema, { disputes: await d.db.withSystem((tx) => svc.listDisputes(tx, status)) });
  });
  app.post("/admin/v1/escrow/disputes/:id/resolve", { preHandler: r("escrow.disputes.decide") }, async (req, reply) => {
    const body = parseInput(staffDisputeResolveSchema, req.body);
    const out = await d.db.withSystem(async (tx) => {
      const x = await svc.resolveDispute(tx, id(req), body, staffId(req), now());
      await audit(tx, req, "escrow.dispute.resolved", "escrow_order", x.orderId, { disputeId: id(req), resolution: body.resolution, creatorShareMinor: body.creatorShareMinor ?? null, reason: body.reason });
      return x;
    });
    return sendOk(reply, z.object({ orderId: z.uuid() }), out);
  });

  // ── Reviews ─────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/reviews", { preHandler: r("escrow.read") }, async (req, reply) => {
    const q = parseInput(z.object({ status: z.enum(["visible", "flagged", "hidden"]).default("visible"), direction: z.enum(["all", "brand", "creator"]).default("all") }), req.query);
    return sendOk(reply, staffReviewListSchema, { reviews: await d.db.withSystem((tx) => svc.listReviews(tx, q.status, q.direction)) });
  });
  app.post("/admin/v1/escrow/reviews/:id/decision", { preHandler: r("escrow.reviews.decide") }, async (req, reply) => {
    const body = parseInput(staffReviewDecisionSchema, req.body);
    await d.db.withSystem(async (tx) => {
      const x = await svc.moderateReview(tx, id(req), body.decision, body.reason, staffId(req), now());
      await audit(tx, req, `escrow.review.${body.decision === "hide" ? "hidden" : "shown"}`, "escrow_order", x.orderId, { reviewId: id(req), reason: body.reason });
    });
    return sendOk(reply, z.object({ ok: z.literal(true) }), { ok: true });
  });

  // ── Ledger and timers ───────────────────────────────────────────────────────────────────────────────────────────
  app.get("/admin/v1/escrow/ledger/reconcile", { preHandler: r("escrow.read") }, async (_req, reply) => sendOk(reply, reconciliationSchema, await d.db.withSystem((tx) => svc.reconcile(tx, now()))));
  app.post("/admin/v1/escrow/timers/run", { preHandler: r("escrow.timers.run") }, async (req, reply) => {
    const { dryRun } = parseInput(timerRunSchema, req.body ?? {});
    const out = await d.jobs.run({ dryRun, now: now() });
    await d.db.withSystem((tx) => audit(tx, req, dryRun ? "escrow.timers.previewed" : "escrow.timers.ran", "escrow_timers", "1", {
      autoReleased: out.autoReleased.length, toPayoutQueue: out.toPayoutQueue.length, holdsReleased: out.holdsReleased.length, expired: out.expiredUnclaimed.length, reminders: out.claimReminders.length, skipped: out.skipped.length,
    }));
    return sendOk(reply, timerReportSchema, out);
  });
}
