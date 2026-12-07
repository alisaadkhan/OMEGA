import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  creatorProfileSchema,
  eligibilityCoverageSchema,
  interpretRequestSchema,
  interpretResponseSchema,
  lookupQuerySchema,
  lookupResponseSchema,
  revealRequestSchema,
  revealResponseSchema,
  savedSearchCreateSchema,
  savedSearchListSchema,
  savedSearchSchema,
  searchRequestSchema,
  searchResponseSchema,
  removalReceivedSchema,
  removalRequestSchema,
  revealRemovedSchema,
  staffRejectSchema,
  staffRemovalListSchema,
} from "@mushin/contracts";
import { AppError } from "@mushin/core";
import { tenantOf } from "../../auth/customer-guard";
import type { Guards, PreHandler } from "../../http/types";
import type { HumanCheck } from "../../http/turnstile";
import type { StaffAction } from "../staff/index";
import type { RemovalService } from "./erasure/service";
import { parseInput, sendOk } from "../../http/validate";
import { rateLimitError, type RateLimiter } from "../../rate-limit/types";
import type { CreatorsService } from "./service";

const idParams = z.object({ id: z.uuid() });

export function registerCreatorRoutes(
  app: FastifyInstance,
  guards: Guards,
  service: CreatorsService,
  limiter: RateLimiter,
  extra?: { removals: RemovalService; requireStaff: (action: StaffAction) => PreHandler; humanCheck?: HumanCheck },
): void {
  const read = { preHandler: guards.customer };
  const write = { preHandler: [guards.customer, guards.idempotent] };

  // Search is read-only: POST only because filters do not fit a query string.
  app.post("/v1/search", read, async (req, reply) =>
    sendOk(reply, searchResponseSchema, await service.search(tenantOf(req), parseInput(searchRequestSchema, req.body))),
  );

  app.post("/v1/search/interpret", read, async (req, reply) => {
    const ctx = tenantOf(req);
    const body = parseInput(interpretRequestSchema, req.body);
    const r = await limiter.limit("ai", ctx.userId);
    if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
    return sendOk(reply, interpretResponseSchema, await service.interpret(ctx, body.text, body.previous));
  });

  app.get("/v1/creators/lookup", read, async (req, reply) => {
    const q = parseInput(lookupQuerySchema, req.query);
    const ctx = tenantOf(req);
    const r = await limiter.limit("lookup", ctx.userId);
    if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
    return sendOk(reply, lookupResponseSchema, await service.lookup(ctx, q.q));
  });

  app.get("/v1/search/saved", read, async (req, reply) => sendOk(reply, savedSearchListSchema, await service.listSaved(tenantOf(req))));
  app.post("/v1/search/saved", read, async (req, reply) => {
    const body = parseInput(savedSearchCreateSchema, req.body);
    return sendOk(reply, savedSearchSchema, await service.createSaved(tenantOf(req), body), 201);
  });
  app.delete("/v1/search/saved/:id", read, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    await service.deleteSaved(tenantOf(req), id);
    return reply.status(204).send();
  });

  app.get("/v1/creators/:id", read, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    return sendOk(reply, creatorProfileSchema, await service.profile(tenantOf(req), id));
  });
  // GET /v1/creators/:id/audience and the estimate request live in the audience module.
  app.post("/v1/creators/:id/reveal", write, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const body = parseInput(revealRequestSchema, req.body);
    return sendOk(reply, revealResponseSchema, await service.reveal(tenantOf(req), id, body.confirmedCost));
  });

  // Free reassessment from stored data; counted against the AI limit because the worker asks the AI again.
  app.post("/v1/creators/:id/reassess", read, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const ctx = tenantOf(req);
    const r = await limiter.limit("ai", ctx.userId);
    if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
    return sendOk(reply, z.object({ status: z.enum(["queued", "recent"]) }), await service.reassess(ctx, id), 202);
  });

  app.delete("/v1/creators/:id/reveal", read, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    await service.forgetReveal(tenantOf(req), id);
    return sendOk(reply, revealRemovedSchema, { status: "removed" });
  });

  if (extra) {
    const { removals, requireStaff } = extra;
    const staffOnly = { preHandler: requireStaff("creators.removal.review") };
    // Eligibility coverage (elig-1) for operations: counts by reason and platform, no creator data.
    app.get("/admin/v1/ops/eligibility", { preHandler: requireStaff("ops.overview.read") }, async (_req, reply) =>
      sendOk(reply, eligibilityCoverageSchema, await service.eligibilityCoverage()),
    );
    const meta = (req: FastifyRequest) => ({ ip: req.ip ?? null, requestId: req.id });

    // Public, no sign-in (SRS §6.3). The `auth` bucket keeps it to a few requests a minute per address.
    app.post("/v1/public/removal-requests", async (req, reply) => {
      const r = await limiter.limit("auth", `removal:${req.ip}`);
      if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
      const body = extra.humanCheck ? await extra.humanCheck(req.body, req.ip ?? null, "remove_my_data") : req.body;
      await removals.submit(parseInput(removalRequestSchema, body));
      return sendOk(reply, removalReceivedSchema, { status: "received" }, 202);
    });

    app.get("/admin/v1/removal-requests", { preHandler: requireStaff("creators.removal.read") }, async (req, reply) => {
      const { status } = parseInput(z.object({ status: z.enum(["received", "processed", "rejected"]).default("received") }), req.query);
      return sendOk(reply, staffRemovalListSchema, { requests: await removals.list(status) });
    });

    app.post("/admin/v1/removal-requests/:id/approve", staffOnly, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const staff = req.staff;
      if (!staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
      await removals.approve(id, staff, meta(req));
      return sendOk(reply, z.object({ status: z.literal("approved") }), { status: "approved" });
    });

    app.post("/admin/v1/removal-requests/:id/reject", staffOnly, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const { note } = parseInput(staffRejectSchema, req.body);
      const staff = req.staff;
      if (!staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
      await removals.reject(id, note, staff, meta(req));
      return sendOk(reply, z.object({ status: z.literal("rejected") }), { status: "rejected" });
    });
  }
}
