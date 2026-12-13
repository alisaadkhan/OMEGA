import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { staffBankProofDecisionSchema, staffBankProofListSchema, staffOutreachListSchema, staffOutreachThreadSchema } from "@mushin/contracts";
import { AppError } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import type { BillingService } from "../billing/index";
import { recordStaffAudit, type StaffAction } from "../staff/index";

const idParams = z.object({ id: z.uuid() });
const statusQuery = z.object({ status: z.enum(["pending", "approved", "rejected", "all"]).default("pending") });

/**
 * Staff side of bank transfers and the outreach log (owner, 8 Dec).
 * - Subscriptions: receipts customers sent, the receipt photo, and approve (gives the plan or credits) or reject.
 * - Outreach: every conversation a customer started with a creator and every staff email to a creator, with the messages.
 * Opening a receipt photo or a conversation, and every decision, is audited.
 */
export function registerBankOutreachRoutes(app: FastifyInstance, o: { db: Db; requireStaff: (action: StaffAction) => PreHandler; billing: Pick<BillingService, "bankTransfer">; sendNotifications?: (() => Promise<unknown>) | null }) {
  const staffId = (req: FastifyRequest) => {
    if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
    return req.staff.staffId;
  };
  const audit = (req: FastifyRequest, action: string, metadata: Record<string, unknown>, workspaceId?: string) =>
    o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffId(req), action, metadata, ...(workspaceId ? { workspaceId } : {}), ip: req.ip, requestId: req.id }));

  app.get("/admin/v1/ops/bank-transfers", { preHandler: o.requireStaff("billing.bank.read") }, async (req, reply) => {
    const { status } = parseInput(statusQuery, req.query);
    return sendOk(reply, staffBankProofListSchema, { proofs: await o.billing.bankTransfer.staffList(status === "all" ? null : status) });
  });

  app.get("/admin/v1/ops/bank-transfers/:id/image", { preHandler: o.requireStaff("billing.bank.read") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const img = await o.billing.bankTransfer.staffImage(id);
    await audit(req, "billing.bank.receipt_viewed", { proofId: id }, img.workspaceId);
    // Only images whose bytes were checked on upload are stored; still never cached and never treated as a page.
    void reply.header("content-type", img.type).header("cache-control", "no-store").header("x-content-type-options", "nosniff").header("content-security-policy", "default-src 'none'; sandbox");
    return reply.status(200).send(img.bytes);
  });

  app.post("/admin/v1/ops/bank-transfers/:id/decision", { preHandler: o.requireStaff("billing.bank.decide") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const body = parseInput(staffBankProofDecisionSchema, req.body);
    const r = await o.billing.bankTransfer.decide(id, staffId(req), body);
    await audit(req, r.status === "approved" ? "billing.bank.approved" : "billing.bank.rejected", { proofId: id, note: body.note ?? null }, r.workspaceId);
    // The customer's "payment received" / "plan active" or "not accepted" notice: email it now, not at the daily cron.
    await o.sendNotifications?.().catch((err: unknown) => req.log.warn({ err }, "notification emails not sent; the daily cron retries"));
    return sendOk(reply, z.object({ status: z.enum(["approved", "rejected"]) }), { status: r.status });
  });

  app.get("/admin/v1/ops/outreach", { preHandler: o.requireStaff("ops.outreach.read") }, async (req, reply) => {
    const id = staffId(req);
    const [row] = await o.db.withStaff(id, (tx) => tx.execute<{ v: unknown }>(sql`select platform.staff_outreach(500, ${id}) v`));
    const [access] = await o.db.withStaff(id, (tx) => tx.execute<{ allowed: boolean }>(sql`select platform.staff_can_read_creator_conversations(${id}) allowed`));
    const items = staffOutreachListSchema.shape.items.parse(row?.v ?? []);
    await audit(req, "ops.outreach.metadata.read", { count: items.length, canReadContent: access?.allowed === true });
    return sendOk(reply, staffOutreachListSchema, { items, canReadContent: access?.allowed === true });
  });

  app.get("/admin/v1/ops/outreach/:id", { preHandler: o.requireStaff("ops.outreach.content.read") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const staff = staffId(req);
    let row: { v: unknown } | undefined;
    try {
      [row] = await o.db.withStaff(staff, (tx) => tx.execute<{ v: unknown }>(sql`select platform.staff_outreach_thread_for_staff(${id}, ${staff}) v`));
    } catch (err) {
      const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
      if (code === "42501") throw new AppError("FORBIDDEN", "Only the designated CEO account can read creator conversations.");
      throw err;
    }
    await audit(req, "ops.outreach.viewed", { approachId: id });
    return sendOk(reply, staffOutreachThreadSchema, { messages: staffOutreachThreadSchema.shape.messages.parse(row?.v ?? []) });
  });
}
