import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  trialApprovalResultSchema,
  trialApproveSchema,
  trialCandidateQuerySchema,
  trialCandidateSchema,
  trialFeedbackCreateSchema,
  trialFeedbackListSchema,
  trialReceivedSchema,
  trialRejectSchema,
  trialRequestCreateSchema,
  trialRequestListSchema,
  trialRequestQuerySchema,
  trialRequestSchema,
} from "@mushin/contracts";
import { AppError } from "@mushin/core";
import { tenantOf } from "../../auth/customer-guard";
import type { AppModule, PreHandler } from "../../http/types";
import type { HumanCheck } from "../../http/turnstile";
import { parseInput, sendOk } from "../../http/validate";
import { rateLimitError, type RateLimiter } from "../../rate-limit/types";
import type { StaffAction, StaffPrincipal } from "../staff/index";
import type { TrialService } from "./service";

export { createTrialService, type TrialService } from "./service";
export { trialReceivedEmail } from "./emails";

const idParams = z.object({ id: z.uuid() });
const meta = (req: FastifyRequest) => ({ ip: req.ip ?? null, requestId: req.id });
const staffOf = (req: FastifyRequest): StaffPrincipal => {
  if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
  return req.staff;
};

/**
 * Founder-assisted trial routes. Public: the callback form (rate-limited per address, small body, no sign-in, never
 * reveals anything stored). Customers: trial feedback for their own workspace. Staff: the request queue (all roles,
 * since Support calls people back), and approving, rejecting, the account lookup and the feedback export (Super Admin,
 * with the hardware-key step-up that every non-Support action needs).
 */
/** The fixed time the public trial form answers in (ms). */
export const TRIAL_ANSWER_MS = 2_000;

export function createTrialsModule(o: { service: TrialService; limiter: RateLimiter; requireStaff: (action: StaffAction) => PreHandler; onReceived?: (r: { email: string; name: string }) => Promise<void> | void; humanCheck?: HumanCheck }): AppModule {
  function register(app: FastifyInstance, guards: { customer: PreHandler }) {
    const r = o.requireStaff;
    // Owner, 7 Dec: every form needs a signed-in account. The request is made for the signed-in account's email (the
    // account the trial is activated on), whatever email the body names.
    app.post("/v1/public/trial-requests", { preHandler: guards.customer, bodyLimit: 8_192 }, async (req, reply) => {
      const limited = await o.limiter.limit("callback", req.ip);
      if (!limited.allowed) throw rateLimitError(limited.retryAfterSeconds);
      tenantOf(req);
      const body = o.humanCheck ? await o.humanCheck(req.body, req.ip ?? null, "free_trial") : req.body;
      const input = parseInput(trialRequestCreateSchema, { ...(body && typeof body === "object" ? body : {}), email: req.customer?.email });
      // "We got your request" email (owner's designs, 6 Dec): only for a newly stored request, once per contact window.
      // The answer comes at a fixed time on every path (new, repeat), so it never shows whether this contact asked
      // before; the email is awaited within that time so Vercel does not stop it (security review 7 Dec).
      const until = Date.now() + TRIAL_ANSWER_MS;
      const work = (async () => {
        if ((await o.service.submit(input)) && o.onReceived) await o.onReceived({ email: input.email.toLowerCase(), name: input.contactName });
      })().then(() => null, (err: unknown) => err);
      await Promise.race([work, new Promise((r) => setTimeout(r, TRIAL_ANSWER_MS))]);
      const left = until - Date.now();
      if (left > 0) await new Promise((r) => setTimeout(r, left));
      // A storing error still surfaces once the fixed time has passed (it is the same for every contact).
      const failed = await Promise.race([work, Promise.resolve(null)]);
      if (failed) throw failed;
      return sendOk(reply, trialReceivedSchema, { received: true }, 202);
    });

    app.post("/v1/trial-feedback", { preHandler: guards.customer, bodyLimit: 16_384 }, async (req, reply) => {
      await o.service.submitFeedback(tenantOf(req), parseInput(trialFeedbackCreateSchema, req.body));
      return sendOk(reply, trialReceivedSchema, { received: true }, 201);
    });

    app.get("/admin/v1/trial-requests", { preHandler: r("trials.read") }, async (req, reply) =>
      sendOk(reply, trialRequestListSchema, { requests: await o.service.list(parseInput(trialRequestQuerySchema, req.query).status) }),
    );
    app.post("/admin/v1/trial-requests/:id/contacted", { preHandler: r("trials.contact") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, trialRequestSchema, await o.service.markContacted(staffOf(req), id, meta(req)));
    });
    app.get("/admin/v1/trial-candidates", { preHandler: r("trials.decide") }, async (req, reply) => {
      const found = await o.service.candidate(parseInput(trialCandidateQuerySchema, req.query).email);
      if (!found) throw new AppError("NOT_FOUND", "No MUSHIN account uses that email.");
      return sendOk(reply, trialCandidateSchema, found);
    });
    app.post("/admin/v1/trial-requests/:id/approve", { preHandler: r("trials.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, trialApprovalResultSchema, await o.service.approve(staffOf(req), id, parseInput(trialApproveSchema, req.body), meta(req)));
    });
    app.post("/admin/v1/trial-requests/:id/reject", { preHandler: r("trials.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, trialRequestSchema, await o.service.reject(staffOf(req), id, parseInput(trialRejectSchema, req.body).note, meta(req)));
    });
    app.get("/admin/v1/trial-feedback", { preHandler: r("trials.feedback.read") }, async (req, reply) => {
      const { limit } = parseInput(z.object({ limit: z.coerce.number().int().min(1).max(1000).default(500) }), req.query);
      return sendOk(reply, trialFeedbackListSchema, { feedback: await o.service.feedback(limit) });
    });
  }
  return { name: "trials", register };
}
