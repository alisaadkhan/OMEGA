import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "@mushin/core";
import {
  addPayoutMethodSchema, changeAnswerSchema, creatorDealReviewsSchema, changeRequestSchema, createOfferSchema, customOfferAcceptedSchema, customOfferAcceptSchema,
  customOfferCreateSchema, customOfferListSchema, declineSchema, deliverSchema, depositSubmitSchema, disputeOpenSchema,
  brandProfileSchema, escrowPolicySchema, orderListSchema, orderReviewsSchema, reviewFlagSchema, orderMessageSchema, payoutsSummarySchema, reviewReplySchema, reviewSubmitSchema, revisionRequestSchema, workroomSchema,
} from "@mushin/contracts";
import type { Db } from "@mushin/db";
import { tenantOf } from "../../auth/customer-guard";
import type { Guards } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { sniffType } from "../support/index";
import type { Deals, Who } from "./deals";
import { creatorsOf, loadOrder, ordersWhere, viewerOf, type BrandCtx } from "./orders";
import type { Payouts } from "./payouts";
import { policyView, readPolicy } from "./policy";
import { summaries, workroom } from "./workroom";

/**
 * Brand (/v1/deals/*), creator (/v1/creator/deals/*) and payout (/v1/payouts/*) routes (Stage 3). Every write needs an
 * Idempotency-Key (a retried request returns the first answer) and is checked again by the step under the order's lock.
 */
const idParams = z.object({ id: z.uuid() });
const changeParams = z.object({ id: z.uuid(), changeId: z.uuid() });
const brandParams = z.object({ workspaceId: z.uuid() });
const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).max(10_000).default(0) });
const RECEIPT_MAX = 2_621_440;

export function registerDealRoutes(app: FastifyInstance, guards: Guards, d: { db: Db; deals: Deals; payouts: Payouts }): void {
  const read = { preHandler: guards.customer };
  const write = { preHandler: [guards.customer, guards.idempotent] };
  // The creator side acts as the person, never in a brand workspace (roles, 29 Dec).
  const cread = { preHandler: guards.account ?? guards.customer };
  const cwrite = { preHandler: [guards.account ?? guards.customer, guards.idempotent] };
  const customer = (req: FastifyRequest) => {
    if (!req.customer) throw new AppError("UNAUTHENTICATED", "Authentication required");
    return req.customer;
  };
  const brand = (req: FastifyRequest): Who => { const t = tenantOf(req); return { brand: { userId: t.userId, workspaceId: t.workspaceId, role: t.role }, userId: t.userId }; };
  const brandCtx = (req: FastifyRequest): BrandCtx => { const t = tenantOf(req); return { userId: t.userId, workspaceId: t.workspaceId, role: t.role }; };
  const creator = (req: FastifyRequest): Who => ({ brand: null, userId: customer(req).userId });
  const room = (who: Who, id: string) => d.db.withSystem(async (tx) => { const o = await loadOrder(tx, id, false); return workroom(tx, o, await viewerOf(tx, o, who)); });
  const id = (req: FastifyRequest) => parseInput(idParams, req.params).id;

  // ── Brand ───────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/v1/deals/policy", read, async (req, reply) => { tenantOf(req); return sendOk(reply, escrowPolicySchema, await d.db.withSystem(async (tx) => policyView(await readPolicy(tx)))); });
  app.get("/v1/deals", read, async (req, reply) => {
    const t = tenantOf(req);
    return sendOk(reply, orderListSchema, await d.db.withSystem(async (tx) => ({
      liveMoney: (await readPolicy(tx)).live_money_enabled,
      orders: await summaries(tx, await ordersWhere(tx, sql`o.brand_workspace_id = ${t.workspaceId}`), "brand"),
    })));
  });
  app.post("/v1/deals", write, async (req, reply) => {
    const who = brand(req);
    const orderId = await d.deals.createOffer(brandCtx(req), parseInput(createOfferSchema, req.body));
    return sendOk(reply, workroomSchema, await room(who, orderId), 201);
  });
  app.get("/v1/deals/creators/:id/reviews", read, async (req, reply) => {
    const q = parseInput(pageQuery, req.query);
    return sendOk(reply, creatorDealReviewsSchema, await d.deals.creatorReviews(brandCtx(req), id(req), { limit: q.limit, offset: q.offset }));
  });
  // A brand's public profile (0165): signed-in people only, unless the founder turns public_brand_profiles_enabled on.
  const signedIn = guards.account ?? guards.customer;
  app.get("/v1/brands/:workspaceId/profile", {
    preHandler: async (req, reply) => {
      const open = await d.db.withSystem(async (tx) => (await readPolicy(tx)).public_brand_profiles_enabled);
      if (!open) return signedIn(req, reply);
    },
  }, async (req, reply) => {
    const ws = parseInput(brandParams, req.params).workspaceId;
    const own = req.tenant?.workspaceId ?? null;
    return sendOk(reply, brandProfileSchema, await d.deals.brandProfileOf(ws, own));
  });
  app.get("/v1/deals/:id", read, async (req, reply) => sendOk(reply, workroomSchema, await room(brand(req), id(req))));

  const brandStep = (path: string, run: (who: Who, orderId: string, body: unknown) => Promise<unknown>) =>
    app.post(`/v1/deals/:id/${path}`, write, async (req, reply) => {
      const who = brand(req);
      await run(who, id(req), req.body);
      return sendOk(reply, workroomSchema, await room(who, id(req)));
    });
  brandStep("fund-now", (w, o) => d.deals.fundNow(w, o));
  brandStep("cancel", (w, o) => d.deals.cancel(w, o));
  brandStep("refund-request", (w, o) => d.deals.requestRefund(w, o));
  brandStep("approve", (w, o) => d.deals.approve(w, o));
  brandStep("revision", (w, o, b) => d.deals.requestRevision(w, o, parseInput(revisionRequestSchema, b).note));
  app.post("/v1/deals/:id/deposit", { preHandler: write.preHandler, bodyLimit: 3_700_000 }, async (req, reply) => {
    const who = brand(req);
    const body = parseInput(depositSubmitSchema, req.body);
    const bytes = Buffer.from(body.imageBase64, "base64");
    const type = sniffType(bytes);
    if (bytes.length > RECEIPT_MAX) throw new AppError("VALIDATION_FAILED", "The receipt photo is larger than 2.5 MB.", { reason: "too_large" });
    if (type !== "image/jpeg" && type !== "image/png" && type !== "image/webp") throw new AppError("VALIDATION_FAILED", "Attach a photo of the receipt (JPG, PNG or WebP).", { reason: "not_an_image" });
    await d.deals.submitDeposit(who, id(req), { transferReference: body.transferReference, bytes, type });
    return sendOk(reply, workroomSchema, await room(who, id(req)));
  });

  // ── Either side (same handlers under both prefixes) ─────────────────────────────────────────────────────────────
  // Each side keeps its own guard (29 Dec): the creator side must not need a brand workspace.
  for (const [prefix, who, guard] of [["/v1/deals", brand, write], ["/v1/creator/deals", creator, cwrite]] as const) {
    const step = (path: string, run: (w: Who, orderId: string, body: unknown, req: FastifyRequest) => Promise<unknown>) =>
      app.post(`${prefix}/:id/${path}`, guard, async (req, reply) => {
        const w = who(req);
        await run(w, id(req), req.body, req);
        return sendOk(reply, workroomSchema, await room(w, id(req)));
      });
    step("messages", (w, o, b) => d.deals.message(w, o, parseInput(orderMessageSchema, b).body));
    step("dispute", (w, o, b) => d.deals.dispute(w, o, parseInput(disputeOpenSchema, b)));
    step("changes", (w, o, b) => d.deals.changeRequest(w, o, parseInput(changeRequestSchema, b)));
    step("review", (w, o, b) => { const r = parseInput(reviewSubmitSchema, b); return d.deals.review(w, o, r.rating, r.comment); });
    step("review-reply", (w, o, b) => d.deals.replyToReview(w, o, parseInput(reviewReplySchema, b).reply));
    step("review-flag", (w, o, b) => { const f = parseInput(reviewFlagSchema, b); return d.deals.flagReview(w, o, f.reason, f.note); });
    // The order's reviews for this side only (double-blind, 0165): participants only, NOT_FOUND to anyone else.
    app.get(`${prefix}/:id/reviews`, { preHandler: (prefix === "/v1/deals" ? read : cread).preHandler }, async (req, reply) => {
      const w = who(req);
      return sendOk(reply, orderReviewsSchema, await d.db.withSystem(async (tx) => {
        const o = await loadOrder(tx, id(req), false);
        const v = await viewerOf(tx, o, w);
        const room = await workroom(tx, o, v);
        return { reviews: room.reviews, revealAt: room.reviewRevealAt, canReview: room.actions.includes("review") };
      }));
    });
    app.post(`${prefix}/:id/changes/:changeId/answer`, guard, async (req, reply) => {
      const w = who(req);
      const p = parseInput(changeParams, req.params);
      await d.deals.answerChange(w, p.id, p.changeId, parseInput(changeAnswerSchema, req.body).answer);
      return sendOk(reply, workroomSchema, await room(w, p.id));
    });
  }

  // ── Creator ─────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/v1/creator/deals", cread, async (req, reply) => {
    const userId = customer(req).userId;
    return sendOk(reply, orderListSchema, await d.db.withSystem(async (tx) => {
      const c = await creatorsOf(tx, userId);
      const rows = c.creatorIds.length ? await ordersWhere(tx, sql`o.creator_id in ${c.creatorIds} and o.status <> 'draft'`) : [];
      return { liveMoney: (await readPolicy(tx)).live_money_enabled, orders: await summaries(tx, rows, "creator") };
    }));
  });
  app.get("/v1/creator/deals/:id", cread, async (req, reply) => sendOk(reply, workroomSchema, await room(creator(req), id(req))));
  const creatorStep = (path: string, run: (w: Who, orderId: string, body: unknown) => Promise<unknown>) =>
    app.post(`/v1/creator/deals/:id/${path}`, cwrite, async (req, reply) => {
      const w = creator(req);
      await run(w, id(req), req.body);
      return sendOk(reply, workroomSchema, await room(w, id(req)));
    });
  creatorStep("accept", (w, o) => d.deals.accept(w, o));
  creatorStep("decline", (w, o, b) => d.deals.decline(w, o, parseInput(declineSchema, b).reason));
  creatorStep("start", (w, o) => d.deals.start(w, o));
  creatorStep("deliver", (w, o, b) => d.deals.deliver(w, o, parseInput(deliverSchema, b)));

  // ── Custom offers (scope C.4.7, 0162): creator proposes, brand declines or accepts (accept creates the order) ──────
  const approachQuery = z.object({ approachId: z.uuid().optional() });
  app.get("/v1/creator/offers", cread, async (req, reply) => sendOk(reply, customOfferListSchema, await d.deals.creatorOffers(customer(req).userId)));
  app.post("/v1/creator/offers", cwrite, async (req, reply) =>
    sendOk(reply, customOfferListSchema, await d.deals.sendCustomOffer(customer(req).userId, parseInput(customOfferCreateSchema, req.body)), 201));
  app.post("/v1/creator/offers/:id/withdraw", cwrite, async (req, reply) => sendOk(reply, customOfferListSchema, await d.deals.withdrawCustomOffer(customer(req).userId, id(req))));
  app.get("/v1/deals/offers", read, async (req, reply) =>
    sendOk(reply, customOfferListSchema, await d.deals.brandOffers(brandCtx(req), parseInput(approachQuery, req.query).approachId ?? null)));
  app.post("/v1/deals/offers/:id/decline", write, async (req, reply) => sendOk(reply, customOfferListSchema, await d.deals.declineCustomOffer(brandCtx(req), id(req))));
  app.post("/v1/deals/offers/:id/accept", write, async (req, reply) => {
    parseInput(customOfferAcceptSchema, req.body);
    return sendOk(reply, customOfferAcceptedSchema, await d.deals.acceptCustomOffer(brandCtx(req), id(req)));
  });

  // ── Payouts ─────────────────────────────────────────────────────────────────────────────────────────────────────
  app.get("/v1/payouts", cread, async (req, reply) => sendOk(reply, payoutsSummarySchema, await d.payouts.summary(customer(req))));
  app.post("/v1/payouts/methods", cwrite, async (req, reply) => sendOk(reply, payoutsSummarySchema, await d.payouts.addMethod(customer(req), parseInput(addPayoutMethodSchema, req.body))));
  app.post("/v1/payouts/methods/revoke", cwrite, async (req, reply) => sendOk(reply, payoutsSummarySchema, await d.payouts.revokeMethod(customer(req))));
}
