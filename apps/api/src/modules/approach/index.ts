import { z } from "zod";
import { approachListQuerySchema, approachListSchema, approachReplySchema, approachStartSchema, approachThreadSchema } from "@mushin/contracts";
import { tenantOf } from "../../auth/customer-guard";
import type { AppModule } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { createApproachService, type ApproachDeps } from "./service";

export { createApproachService, hideContacts, approachSubject, APPROACH_INTRO, APPROACH_SENDS_PER_HOUR, type ApproachService } from "./service";

const idParams = z.object({ id: z.uuid() });

/** Approach (owner, 6 Dec): conversations with creators through MUSHIN. */
export function createApproachModule(deps: ApproachDeps): { module: AppModule; service: ReturnType<typeof createApproachService> } {
  const service = createApproachService(deps);
  const module: AppModule = {
    name: "approach",
    register: (app, guards) => {
      const read = { preHandler: guards.customer };
      const write = { preHandler: [guards.customer, guards.idempotent] };
      app.get("/v1/approaches", read, async (req, reply) => sendOk(reply, approachListSchema, { approaches: await service.list(tenantOf(req), parseInput(approachListQuerySchema, req.query).campaignId), sending: service.sending() }));
      app.get("/v1/approaches/:id", read, async (req, reply) => sendOk(reply, approachThreadSchema, await service.thread(tenantOf(req), parseInput(idParams, req.params).id)));
      app.post("/v1/approaches", write, async (req, reply) => sendOk(reply, approachThreadSchema, await service.start(tenantOf(req), parseInput(approachStartSchema, req.body)), 201));
      app.post("/v1/approaches/:id/messages", write, async (req, reply) =>
        sendOk(reply, approachThreadSchema, await service.reply(tenantOf(req), parseInput(idParams, req.params).id, parseInput(approachReplySchema, req.body).message)),
      );
    },
  };
  return { module, service };
}
