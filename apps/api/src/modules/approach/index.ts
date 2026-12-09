import { z } from "zod";
import { approachCheckSchema, approachFileDownloadSchema, approachFileRequestSchema, approachFileSchema, approachFileUploadSchema, approachListQuerySchema, approachListSchema, approachReplySchema, approachStartSchema, approachThreadSchema, messageTemplateInputSchema, messageTemplateListSchema, messageTemplateSchema } from "@mushin/contracts";
import { tenantOf } from "../../auth/customer-guard";
import type { AppModule } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { createApproachService, type ApproachDeps } from "./service";

export { createApproachFiles, APPROACH_FILE_BUCKET, type ApproachFiles } from "./files";
export { approachReplyInbox, createApproachService, fileReplies, hideContacts, approachSubject, APPROACH_INTRO, APPROACH_SENDS_PER_HOUR, type ApproachService } from "./service";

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
      app.post("/v1/approaches/check-replies", read, async (_req, reply) => sendOk(reply, approachCheckSchema, await service.checkReplies()));
      app.get("/v1/approaches/:id", read, async (req, reply) => sendOk(reply, approachThreadSchema, await service.thread(tenantOf(req), parseInput(idParams, req.params).id)));
      app.post("/v1/approaches", write, async (req, reply) => sendOk(reply, approachThreadSchema, await service.start(tenantOf(req), parseInput(approachStartSchema, req.body)), 201));
      // Outreach templates (owner, 7 Dec).
      app.get("/v1/message-templates", read, async (req, reply) => sendOk(reply, messageTemplateListSchema, { templates: await service.templates(tenantOf(req)) }));
      app.post("/v1/message-templates", write, async (req, reply) => sendOk(reply, messageTemplateSchema, await service.saveTemplate(tenantOf(req), parseInput(messageTemplateInputSchema, req.body)), 201));
      app.put("/v1/message-templates/:id", write, async (req, reply) =>
        sendOk(reply, messageTemplateSchema, await service.saveTemplate(tenantOf(req), parseInput(messageTemplateInputSchema, req.body), parseInput(idParams, req.params).id)),
      );
      app.delete("/v1/message-templates/:id", write, async (req, reply) => {
        await service.deleteTemplate(tenantOf(req), parseInput(idParams, req.params).id);
        return reply.code(204).send();
      });
      app.post("/v1/approaches/:id/messages", write, async (req, reply) => {
        const body = parseInput(approachReplySchema, req.body);
        return sendOk(reply, approachThreadSchema, await service.reply(tenantOf(req), parseInput(idParams, req.params).id, body.message, body.attachmentIds));
      });
      // Attachments (owner, 9 Dec): upload link, check, one-minute download link. Only the uploading account sees a file.
      const files = deps.files;
      if (files) {
        app.post("/v1/approach-files", { preHandler: guards.customer }, async (req, reply) => sendOk(reply, approachFileUploadSchema, await files.request(tenantOf(req), parseInput(approachFileRequestSchema, req.body)), 201));
        app.post("/v1/approach-files/:id/complete", { preHandler: guards.customer }, async (req, reply) => sendOk(reply, approachFileSchema, await files.complete(tenantOf(req), parseInput(idParams, req.params).id)));
        app.get("/v1/approach-files/:id/download", read, async (req, reply) => sendOk(reply, approachFileDownloadSchema, await files.downloadUrl(tenantOf(req), parseInput(idParams, req.params).id)));
      }
    },
  };
  return { module, service };
}
