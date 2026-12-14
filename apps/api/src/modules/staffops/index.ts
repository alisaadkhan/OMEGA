import { registerYoutubeRoutes } from "./youtube";
import { registerEmailPreviewRoutes } from "./email-preview";
import type { EmailProvider } from "@mushin/integrations";
import type { RefreshKnown } from "../creators/index";
import { sql } from "drizzle-orm";
import { registerStaffAvatarRoutes } from "./staff-avatar";
import { registerStaffNotificationRoutes, type StaffMailer } from "./staff-notifications";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  alertTestResultSchema,
  approvalDecisionSchema,
  attachmentDownloadSchema,
  attachmentListSchema,
  attachmentRequestSchema,
  attachmentSchema,
  attachmentUploadSchema,
  approvalListSchema,
  approvalRequestSchema,
  approvalSchema,
  jobActionResultSchema,
  jobActionSchema,
  pausableProviderSchema,
  providerControlListSchema,
  providerControlUpdateSchema,
  staffAlertsSchema,
  staffAuditListSchema,
  staffAuditQuerySchema,
  staffCreatedSchema,
  staffCreateSchema,
  staffDirectorySchema,
  staffTicketAssignSchema,
  staffTicketPrioritySchema,
  staffTicketDetailSchema,
  staffTicketNoteSchema,
  supportAccessCreateSchema,
  supportAccessGrantSchema,
  supportAccessListSchema,
  supportAccessSchema,
  supportAccessViewSchema,
  creatorFlagDecisionSchema,
  creatorFlagListSchema,
  creatorFlagQuerySchema,
  creatorRateInputSchema,
  creatorRateInputV2Schema,
  creatorRateListSchema,
  creatorRateHistorySchema,
  rateCataloguePreviewSchema,
  rateCatalogueSendInputSchema,
  rateCatalogueSendResultSchema,
  rateCatalogueSendsSchema,
  rateTargetsSchema,
  inboxListSchema,
  inboxDetailSchema,
  inboxReplyInputSchema,
  type InboxMessage,
  type InboxMetadata,
  type RateInquiry,
  rateInquiryListSchema,
  rateQuestionPreviewSchema,
  rateQuestionSendInputSchema,
} from "@mushin/contracts";
import { AppError } from "@mushin/core";
import type { Db } from "@mushin/db";
import { tenantOf } from "../../auth/customer-guard";
import type { AppModule, PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import type { BillingService } from "../billing/index";
import { can, recordStaffAudit, type StaffAction, type StaffPrincipal } from "../staff/index";
import { createSupportAccess } from "./access";
import { createStaffActions } from "./actions";
import type { AlertNotifier } from "./alert-notifier";
import { createApprovals } from "./approvals";
import type { Attachments } from "../support/index";
import { catalogueSearchQuerySchema, catalogueSearchSchema, clearMinorSchema, clearOrganisationSchema, createCatalogueReview, reviewListSchema, reviewQuerySchema, setCountrySchema } from "./catalogue-review";
import { createCreatorFlags } from "./creator-flags";
import { createCreatorEditor } from "./creator-editor";
import { registerCreatorEditorRoutes } from "./creator-editor-routes";

const idParams = z.object({ id: z.uuid() });
const meta = (req: FastifyRequest) => ({ ip: req.ip ?? null, requestId: req.id });

/**
 * Internal operations beyond the read-only views (staff spec §4): approvals, provider and job controls, ticket
 * assignment and internal notes, the staff directory, audit search, alerts and consented support access. Every route
 * passes the staff authorization chain (requireStaff) and every change is audited by the service doing it.
 */
export function createStaffOpsModule(o: {
  db: Db;
  billing: Pick<BillingService, "engine">;
  /** Support ticket attachments (0076); staff read and add them on any ticket. */
  attachments?: Attachments | null;
  requireStaff: (action: StaffAction) => PreHandler;
  createStaffAccount: (input: { email: string; name: string; role: "support" }) => Promise<{ id: string; password: string; totpSecret: string; totpUri: string }>;
  /** Alert delivery (audit OPS-03); its channel is "webhook" when ALERT_WEBHOOK_URL is set, otherwise the log. */
  alerts?: { notifier: Pick<AlertNotifier, "sendTest">; channel: "webhook" | "log" };
  /** Staff notification emails (0106), sent while the console is open and after every write request. */
  staffMailer?: StaffMailer;
  /** Email preview and test send (owner, 8 Dec): the app's mail settings, or null when email is off. */
  emailPreview?: { provider: EmailProvider | null; from: string; appUrl: string } | null;
  /** Staff email a creator from Creator Checks (owner, 6 Dec), through the Approach mailbox. */
  emailCreator?: (creatorId: string, subject: string, message: string) => Promise<{ sent: true }>;
  /** Rate questions (owner, 10 Dec): ask every creator their price for one video, then set it on their profile. */
  rates?: {
    sendRateQuestions: (limit?: number) => Promise<{ sent: number; failed: number; remaining: number }>;
    previewSelectedRateQuestions: (input: z.infer<typeof rateQuestionSendInputSchema>, staffId: string) => Promise<z.infer<typeof rateQuestionPreviewSchema>>;
    sendSelectedRateQuestions: (input: z.infer<typeof rateQuestionSendInputSchema>, staffId: string) => Promise<{ sent: number; failed: number; skippedRecentlyEmailed: number; skippedIneligible: number }>;
    retryFailedRateQuestions: () => Promise<{ reset: number }>;
    rateInquiries: (staffId: string) => Promise<{ inquiries: RateInquiry[]; canReadReplies: boolean }>;
    setCreatorRate: (creatorId: string, pkr: number | null, staffId: string) => Promise<void>;
    rateTargets: (staffId: string) => Promise<z.infer<typeof rateTargetsSchema>["targets"]>;
    creatorRates: (creatorId: string, staffId: string) => Promise<z.infer<typeof creatorRateListSchema>["rates"]>;
    saveCreatorRate: (input: z.infer<typeof creatorRateInputV2Schema> & { creatorId: string }, staffId: string) => Promise<void>;
    creatorRateHistory: (creatorId: string, staffId: string) => Promise<z.infer<typeof creatorRateHistorySchema>["history"]>;
    previewRateCatalogue: (creatorIds: string[], staffId: string) => Promise<z.infer<typeof rateCataloguePreviewSchema>["previews"]>;
    sendRateCatalogue: (selections: z.infer<typeof rateCatalogueSendInputSchema>["selections"], staffId: string) => Promise<z.infer<typeof rateCatalogueSendResultSchema>>;
    rateCatalogueSends: (creatorId: string, staffId: string) => Promise<z.infer<typeof rateCatalogueSendsSchema>["sends"]>;
    /** Reads the reply mailbox first, so new replies are listed (no worker runs in production). */
    checkReplies: () => Promise<{ checked: boolean }>;
    /** Staff inbox (owner, 10 Dec). */
    inboxMessages: (staffId: string) => Promise<InboxMetadata[]>;
    canReadInboxContent: (staffId: string) => Promise<boolean>;
    inboxMessage: (id: string, staffId: string) => Promise<InboxMessage>;
    markInboxRead: (id: string) => Promise<void>;
    replyToInbox: (id: string, message: string, staffId: string) => Promise<void>;
  } | null;
  /**
   * Creator changes reach search at once (owner, 22 Nov: no worker runs in production): `reindex` re-projects the
   * creators into search, `remove` erases one through the removal process. Without them the outbox carries the change.
   */
  creators?: { encryptionKey?: Buffer; reindex: (ids: string[]) => Promise<unknown>; remove: (creatorId: string, staff: StaffPrincipal, reason: string, m: { ip: string | null; requestId: string | null }) => Promise<unknown> };
  /** YouTube Creators "Refresh now" (owner, 6 Dec): the YouTube-API-only refresher, null when YouTube calls are off. */
  youtubeRefresher?: (() => Promise<RefreshKnown>) | null;
  now?: () => Date;
}): AppModule {
  const deps = { db: o.db, ...(o.now ? { now: o.now } : {}) };
  const approvals = createApprovals({ ...deps, billing: o.billing });
  const review = createCatalogueReview({ db: o.db });
  const flags = createCreatorFlags({ db: o.db });
  const reindex = (ids: string[]) => (o.creators ? o.creators.reindex(ids) : Promise.resolve());
  const editor = o.creators ? createCreatorEditor({ db: o.db, ...o.creators }) : null;
  const actions = createStaffActions(deps);
  const access = createSupportAccess(deps);
  const staffOf = (req: FastifyRequest): StaffPrincipal => {
    if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
    return req.staff;
  };

  function register(app: FastifyInstance, guards: { customer: PreHandler }) {
    const r = o.requireStaff;
    // ── Alerts, providers, jobs ──
    app.get("/admin/v1/ops/alerts", { preHandler: r("ops.alerts.read") }, async (_req, reply) => sendOk(reply, staffAlertsSchema, await actions.alerts()));
    // Proves the alert channel works: a fixed test message, no alert state, audited (audit OPS-03).
    app.post("/admin/v1/ops/alerts/test", { preHandler: r("ops.alerts.test") }, async (req, reply) => {
      if (!o.alerts) throw new AppError("NOT_FOUND", "Alert delivery is not configured");
      try {
        await o.alerts.notifier.sendTest();
      } catch {
        throw new AppError("PROVIDER_UNAVAILABLE", "The alert channel did not accept the test message. Check ALERT_WEBHOOK_URL.");
      }
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "ops.alerts.test_sent", metadata: { channel: o.alerts?.channel ?? "log" }, ...meta(req) }));
      return sendOk(reply, alertTestResultSchema, { sent: true, channel: o.alerts.channel });
    });
    app.get("/admin/v1/ops/provider-controls", { preHandler: r("ops.providers.read") }, async (_req, reply) => sendOk(reply, providerControlListSchema, { providers: await actions.providers() }));
    app.put("/admin/v1/ops/provider-controls/:provider", { preHandler: r("ops.providers.control") }, async (req, reply) => {
      const { provider } = parseInput(z.object({ provider: pausableProviderSchema }), req.params);
      const body = parseInput(providerControlUpdateSchema, req.body);
      await actions.setProvider(staffOf(req), provider, body.paused, body.reason, meta(req));
      return sendOk(reply, providerControlListSchema, { providers: await actions.providers() });
    });
    app.post("/admin/v1/ops/jobs/:id/cancel", { preHandler: r("ops.jobs.cancel") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, jobActionResultSchema, await actions.cancelJob(staffOf(req), id, parseInput(jobActionSchema, req.body).reason, meta(req)));
    });
    app.post("/admin/v1/ops/jobs/:id/retry", { preHandler: r("ops.jobs.retry") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, jobActionResultSchema, await actions.retryJob(staffOf(req), id, parseInput(jobActionSchema, req.body).reason, meta(req)));
    });

    // ── Tickets ──
    const ticket = async (id: string) => staffTicketDetailSchema.parse((await o.db.withSystem((tx) => tx.execute<{ v: unknown }>(sql`select platform.staff_ticket(${id}) v`)))[0]?.v);
    app.post("/admin/v1/support/tickets/:id/notes", { preHandler: r("support.tickets.note") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      await actions.noteTicket(staffOf(req), id, parseInput(staffTicketNoteSchema, req.body).body, meta(req));
      return sendOk(reply, staffTicketDetailSchema, await ticket(id), 201);
    });
    // Attachments (0076): staff see and add files on any ticket; downloads are 60-second signed links.
    const att = o.attachments ?? null;
    if (att) {
      const fileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
      const staffWho = (req: FastifyRequest) => ({ kind: "staff" as const, staffId: staffOf(req).staffId });
      app.get("/admin/v1/support/tickets/:id/attachments", { preHandler: r("support.tickets.read") }, async (req, reply) =>
        sendOk(reply, attachmentListSchema, { attachments: await att.list(staffWho(req), parseInput(idParams, req.params).id) }),
      );
      app.post("/admin/v1/support/tickets/:id/attachments", { preHandler: r("support.tickets.reply") }, async (req, reply) =>
        sendOk(reply, attachmentUploadSchema, await att.request(staffWho(req), parseInput(idParams, req.params).id, parseInput(attachmentRequestSchema, req.body)), 201),
      );
      app.post("/admin/v1/support/tickets/:id/attachments/:fileId/complete", { preHandler: r("support.tickets.reply") }, async (req, reply) => {
        const p = parseInput(fileParams, req.params);
        return sendOk(reply, attachmentSchema, await att.complete(staffWho(req), p.id, p.fileId));
      });
      app.get("/admin/v1/support/tickets/:id/attachments/:fileId/download", { preHandler: r("support.tickets.read") }, async (req, reply) => {
        const p = parseInput(fileParams, req.params);
        await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "support.attachment.downloaded", metadata: { ticketId: p.id, attachmentId: p.fileId }, ...meta(req) }));
        return sendOk(reply, attachmentDownloadSchema, await att.downloadUrl(staffWho(req), p.id, p.fileId));
      });
    }

    // Triage level (0073): any staff member who can reply may set it; audited.
    app.put("/admin/v1/support/tickets/:id/priority", { preHandler: r("support.tickets.reply") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const { priority } = parseInput(staffTicketPrioritySchema, req.body);
      const p = staffOf(req);
      const ok = await o.db.withSystem(async (tx) => {
        const [row] = await tx.execute<{ ok: boolean }>(sql`select platform.staff_ticket_set_priority(${id}, ${priority}) ok`);
        if (row?.ok) await recordStaffAudit(tx, { staffId: p.staffId, action: "support.ticket.priority_set", metadata: { ticketId: id, priority }, ...meta(req) });
        return row?.ok === true;
      });
      if (!ok) throw new AppError("NOT_FOUND", "Ticket not found");
      return sendOk(reply, staffTicketDetailSchema, await ticket(id));
    });
    app.put("/admin/v1/support/tickets/:id/assignee", { preHandler: r("support.tickets.assign_self") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const { assigneeId } = parseInput(staffTicketAssignSchema, req.body);
      const p = staffOf(req);
      // Assigning to someone else is the Admin capability.
      const others = can(p.role, "support.tickets.assign");
      await actions.assignTicket(p, id, assigneeId, others, meta(req));
      return sendOk(reply, staffTicketDetailSchema, await ticket(id));
    });
    app.get("/admin/v1/staff/assignable", { preHandler: r("support.tickets.read") }, async (_req, reply) =>
      sendOk(reply, z.object({ staff: z.array(z.object({ id: z.uuid(), name: z.string() })) }), { staff: await actions.assignable() }),
    );

    // ── Audit search, staff directory ──
    app.get("/admin/v1/audit/search", { preHandler: r("staff.audit.read") }, async (req, reply) =>
      sendOk(reply, staffAuditListSchema, staffAuditListSchema.parse({ events: await actions.auditSearch(parseInput(staffAuditQuerySchema, req.query)) })),
    );
    app.get("/admin/v1/staff", { preHandler: r("staff.list") }, async (_req, reply) => sendOk(reply, staffDirectorySchema, { staff: await actions.directory() }));
    app.post("/admin/v1/staff", { preHandler: r("staff.manage") }, async (req, reply) => {
      const body = parseInput(staffCreateSchema, req.body);
      const p = staffOf(req);
      let acct;
      try {
        acct = await o.createStaffAccount({ email: body.email, name: body.name, role: "support" });
      } catch (err) {
        if (err instanceof Error && /staff_users_email_key|unique/i.test(`${err.message} ${String((err as { cause?: unknown }).cause ?? "")}`)) throw new AppError("CONFLICT", "A staff member with this email already exists.");
        throw err;
      }
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: p.staffId, action: "staff.created", targetType: "staff", targetId: acct.id, metadata: { role: "support", reason: body.reason }, ...meta(req) }));
      // The temporary password and TOTP secret are shown once, to the Super Admin, for an out-of-band hand-over.
      return sendOk(reply, staffCreatedSchema, { id: acct.id, temporaryPassword: acct.password, totpSecret: acct.totpSecret, totpUri: acct.totpUri }, 201);
    });

    // ── Approvals ──
    // Catalogue review (owner directive 2026-11-03): unknown or conflicting countries, possible minors, pending assessments.
    app.get("/admin/v1/catalogue/review", { preHandler: r("catalogue.review.read") }, async (req, reply) =>
      sendOk(reply, reviewListSchema, await review.list(parseInput(reviewQuerySchema, req.query))),
    );
    app.get("/admin/v1/catalogue/creators", { preHandler: r("catalogue.review.read") }, async (req, reply) =>
      sendOk(reply, catalogueSearchSchema, await review.search(parseInput(catalogueSearchQuerySchema, req.query))),
    );
    app.post("/admin/v1/catalogue/creators/:id/email", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const body = parseInput(z.object({ subject: z.string().trim().min(3).max(200), message: z.string().trim().min(10).max(5000) }), req.body);
      if (!o.emailCreator) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const out = await o.emailCreator(id, body.subject, body.message);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.creator.emailed", targetType: "creator", targetId: id, metadata: { contentStored: true }, ...meta(req) }));
      return sendOk(reply, z.object({ sent: z.literal(true) }), out);
    });

    // Rate questions (owner, 10 Dec): the UI previews explicit selections before any outbound send.
    app.get("/admin/v1/catalogue/rate-questions", { preHandler: r("catalogue.review.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      await o.rates.checkReplies().catch(() => undefined);
      const { inquiries, canReadReplies } = await o.rates.rateInquiries(staffOf(req).staffId);
      if (canReadReplies) await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.rate_replies.read", metadata: { count: inquiries.filter((q) => q.hasReply).length }, ...meta(req) }));
      return sendOk(reply, rateInquiryListSchema, { inquiries, canReadReplies });
    });
    app.post("/admin/v1/catalogue/rate-questions/preview-selected", { preHandler: r("catalogue.review.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const input = parseInput(rateQuestionSendInputSchema, req.body);
      return sendOk(reply, rateQuestionPreviewSchema, await o.rates.previewSelectedRateQuestions(input, staffOf(req).staffId));
    });
    app.post("/admin/v1/catalogue/rate-questions/send-selected", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const input = parseInput(rateQuestionSendInputSchema, req.body);
      const out = await o.rates.sendSelectedRateQuestions(input, staffOf(req).staffId);
      if (out.sent + out.failed > 0) await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.rate_questions.sent", targetType: "creator", metadata: { ...out, selected: input.creatorIds.length }, ...meta(req) }));
      return sendOk(reply, z.object({ sent: z.number().int(), failed: z.number().int(), skippedRecentlyEmailed: z.number().int(), skippedIneligible: z.number().int() }), out);
    });
    app.post("/admin/v1/catalogue/rate-questions/retry-failed", { preHandler: r("catalogue.review.decide") }, async (_req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      return sendOk(reply, z.object({ reset: z.number().int() }), await o.rates.retryFailedRateQuestions());
    });
    app.get("/admin/v1/catalogue/rate-targets", { preHandler: r("catalogue.review.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate catalogue is unavailable.");
      return sendOk(reply, rateTargetsSchema, { targets: await o.rates.rateTargets(staffOf(req).staffId) });
    });
    app.get("/admin/v1/catalogue/creators/:id/rates", { preHandler: r("catalogue.review.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate catalogue is unavailable.");
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, creatorRateListSchema, { rates: await o.rates.creatorRates(id, staffOf(req).staffId) });
    });
    app.put("/admin/v1/catalogue/creators/:id/rates", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate catalogue is unavailable.");
      const { id } = parseInput(idParams, req.params);
      const body = parseInput(creatorRateInputV2Schema, req.body);
      await o.rates.saveCreatorRate({ ...body, creatorId: id }, staffOf(req).staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.rate.saved", targetType: "creator", targetId: id,
        metadata: { rateId: body.id ?? null, origin: body.origin, publicationStatus: body.publicationStatus }, ...meta(req) }));
      return sendOk(reply, z.object({ saved: z.literal(true) }), { saved: true });
    });
    app.get("/admin/v1/catalogue/creators/:id/rate-history", { preHandler: r("catalogue.review.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate history is unavailable.");
      const { id } = parseInput(idParams, req.params);
      return sendOk(reply, creatorRateHistorySchema, { history: await o.rates.creatorRateHistory(id, staffOf(req).staffId) });
    });
    app.get("/admin/v1/catalogue/creators/:id/rate-emails", { preHandler: r("ops.inbox.content.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate email history is unavailable.");
      const { id } = parseInput(idParams, req.params);
      const sends = await o.rates.rateCatalogueSends(id, staffOf(req).staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.rate_email_history.read", targetType: "creator", targetId: id, metadata: { count: sends.length }, ...meta(req) }));
      return sendOk(reply, rateCatalogueSendsSchema, { sends });
    });
    app.post("/admin/v1/catalogue/rates/preview", { preHandler: r("catalogue.review.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate email preview is unavailable.");
      const { creatorIds } = parseInput(z.object({ creatorIds: z.array(z.uuid()).min(1).max(100).refine((ids) => new Set(ids).size === ids.length) }), req.body);
      const previews = await o.rates.previewRateCatalogue(creatorIds, staffOf(req).staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.rate_email.previewed", metadata: { requested: creatorIds.length, eligible: previews.length }, ...meta(req) }));
      return sendOk(reply, rateCataloguePreviewSchema, { previews });
    });
    app.post("/admin/v1/catalogue/rates/send", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Rate email sending is unavailable.");
      const body = parseInput(rateCatalogueSendInputSchema, req.body);
      const out = await o.rates.sendRateCatalogue(body.selections, staffOf(req).staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.rate_emails.sent", metadata: { requested: body.selections.length, sent: out.sent, failed: out.failed, stale: out.stale.length }, ...meta(req) }));
      return sendOk(reply, rateCatalogueSendResultSchema, out);
    });
    // Staff inbox (owner, 10 Dec): mail creators send to MUSHIN; read first so new mail is listed.
    app.get("/admin/v1/inbox", { preHandler: r("ops.inbox.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Email is not set up yet.");
      await o.rates.checkReplies().catch(() => undefined);
      const staffId = staffOf(req).staffId;
      const canReadContent = await o.rates.canReadInboxContent(staffId);
      const messages = await o.rates.inboxMessages(staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId, action: "inbox.metadata.read", metadata: { count: messages.length, canReadContent }, ...meta(req) }));
      return sendOk(reply, inboxListSchema, { messages, canReadContent });
    });
    app.get("/admin/v1/inbox/:id", { preHandler: r("ops.inbox.content.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Email is not set up yet.");
      const { id } = parseInput(idParams, req.params);
      const staffId = staffOf(req).staffId;
      const message = await o.rates.inboxMessage(id, staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId, action: "inbox.message_content.read", targetType: "inbox_message", targetId: id, metadata: { kind: message.kind }, ...meta(req) }));
      return sendOk(reply, inboxDetailSchema, { message });
    });
    app.post("/admin/v1/inbox/:id/read", { preHandler: r("ops.inbox.read") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Email is not set up yet.");
      await o.rates.markInboxRead(parseInput(idParams, req.params).id);
      return sendOk(reply, z.object({ ok: z.literal(true) }), { ok: true });
    });
    app.post("/admin/v1/inbox/:id/reply", { preHandler: r("ops.inbox.reply") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Email is not set up yet.");
      const { id } = parseInput(idParams, req.params);
      const body = parseInput(inboxReplyInputSchema, req.body);
      await o.rates.replyToInbox(id, body.message, staffOf(req).staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "inbox.reply_sent", metadata: { messageId: id }, ...meta(req) }));
      return sendOk(reply, z.object({ sent: z.literal(true) }), { sent: true });
    });

    // Demo customers (owner, 10 Dec): how many there are, and one button on Overview that removes them all.
    app.get("/admin/v1/ops/demo-accounts", { preHandler: r("staff.manage") }, async (_req, reply) => {
      const [row] = await o.db.withSystem((tx) => tx.execute<{ n: number }>(sql`select count(*)::int n from wp.users where is_demo`));
      return sendOk(reply, z.object({ count: z.number().int() }), { count: row?.n ?? 0 });
    });
    app.post("/admin/v1/ops/demo-accounts/remove", { preHandler: r("staff.manage") }, async (req, reply) => {
      const removed = await o.db.withSystem(async (tx) => {
        const [row] = await tx.execute<{ n: number }>(sql`select platform.remove_demo_accounts() n`);
        await recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "ops.demo_accounts.removed", metadata: { removed: row?.n ?? 0 }, ...meta(req) });
        return row?.n ?? 0;
      });
      return sendOk(reply, z.object({ removed: z.number().int() }), { removed });
    });
    app.put("/admin/v1/catalogue/creators/:id/rate", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      if (!o.rates) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const { id } = parseInput(idParams, req.params);
      const body = parseInput(creatorRateInputSchema, req.body);
      await o.rates.setCreatorRate(id, body.ratePerVideoPkr, staffOf(req).staffId);
      await o.db.withSystem((tx) => recordStaffAudit(tx, { staffId: staffOf(req).staffId, action: "catalogue.creator.rate_set", targetType: "creator", targetId: id, metadata: body, ...meta(req) }));
      return sendOk(reply, z.object({ saved: z.literal(true) }), { saved: true });
    });

    app.post("/admin/v1/catalogue/creators/:id/country", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const out = await review.setCountry(staffOf(req), id, parseInput(setCountrySchema, req.body), meta(req));
      await reindex([id]);
      return sendOk(reply, z.object({ changed: z.array(z.object({ platform: z.string(), from: z.string(), to: z.string() })) }), out);
    });
    app.post("/admin/v1/catalogue/creators/:id/organisation-override", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const out = await review.clearOrganisation(staffOf(req), id, parseInput(clearOrganisationSchema, req.body), meta(req));
      await reindex([id]);
      return sendOk(reply, z.object({ cleared: z.literal(true) }), out);
    });
    if (editor) registerCreatorEditorRoutes(app, { editor, r, staffOf, meta });
    registerStaffNotificationRoutes(app, { db: o.db, r, staffOf, mailer: o.staffMailer });
    registerEmailPreviewRoutes(app, { db: o.db, r, staffOf, meta, mail: o.emailPreview ?? null });
    registerYoutubeRoutes(app, { db: o.db, r, staffOf, refresher: o.youtubeRefresher ?? null, reindex });
    registerStaffAvatarRoutes(app, { db: o.db, r, staffOf });
    // Customer flags on creator profiles (owner directive 2026-11-15 §3, 0090).
    app.get("/admin/v1/catalogue/flags", { preHandler: r("catalogue.review.read") }, async (req, reply) =>
      sendOk(reply, creatorFlagListSchema, await flags.list(parseInput(creatorFlagQuerySchema, req.query))),
    );
    app.post("/admin/v1/catalogue/flags/:id/decision", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const out = await flags.decide(staffOf(req), id, parseInput(creatorFlagDecisionSchema, req.body), meta(req));
      await reindex([out.creatorId]);
      return sendOk(reply, z.object({ status: z.enum(["resolved", "dismissed"]), creatorId: z.uuid() }), out);
    });
    app.post("/admin/v1/catalogue/creators/:id/minor-override", { preHandler: r("catalogue.review.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const out = await review.clearMinor(staffOf(req), id, parseInput(clearMinorSchema, req.body), meta(req));
      await reindex([id]);
      return sendOk(reply, z.object({ cleared: z.literal(true) }), out);
    });

    app.get("/admin/v1/approvals", { preHandler: r("approvals.read") }, async (req, reply) => {
      const { status } = parseInput(z.object({ status: approvalSchema.shape.status.optional() }), req.query);
      return sendOk(reply, approvalListSchema, { approvals: await approvals.list(status ?? null) });
    });
    app.post("/admin/v1/approvals", { preHandler: r("approvals.request") }, async (req, reply) =>
      sendOk(reply, approvalSchema, await approvals.request(staffOf(req), parseInput(approvalRequestSchema, req.body), meta(req)), 201),
    );
    app.post("/admin/v1/approvals/:id/decision", { preHandler: r("approvals.decide") }, async (req, reply) => {
      const { id } = parseInput(idParams, req.params);
      const body = parseInput(approvalDecisionSchema, req.body);
      return sendOk(reply, approvalSchema, await approvals.decide(staffOf(req), id, body.decision, body.note, meta(req)));
    });

    // ── Consented support access: staff side ──
    app.get("/admin/v1/access-requests", { preHandler: r("support.access.request") }, async (req, reply) => sendOk(reply, supportAccessListSchema, { requests: await access.mine(staffOf(req)) }));
    app.post("/admin/v1/access-requests", { preHandler: r("support.access.request") }, async (req, reply) => {
      const body = parseInput(supportAccessCreateSchema, req.body);
      return sendOk(reply, supportAccessSchema, await access.request(staffOf(req), body.workspaceId, body.purpose, meta(req)), 201);
    });
    app.post("/admin/v1/access-requests/:id/end", { preHandler: r("support.access.request") }, async (req, reply) =>
      sendOk(reply, supportAccessSchema, await access.staffEnd(staffOf(req), parseInput(idParams, req.params).id, meta(req))),
    );
    app.get("/admin/v1/access-requests/:id/view", { preHandler: r("support.access.view") }, async (req, reply) =>
      sendOk(reply, supportAccessViewSchema, await access.view(staffOf(req), parseInput(idParams, req.params).id, meta(req))),
    );

    // ── Consented support access: customer side (owner or admin of the workspace) ──
    app.get("/v1/support/access-requests", { preHandler: guards.customer }, async (req, reply) => sendOk(reply, supportAccessListSchema, { requests: await access.list(tenantOf(req)) }));
    app.post("/v1/support/access-requests/:id/grant", { preHandler: guards.customer }, async (req, reply) => {
      const { minutes } = parseInput(supportAccessGrantSchema, req.body ?? {});
      return sendOk(reply, supportAccessSchema, await access.decide(tenantOf(req), parseInput(idParams, req.params).id, "grant", minutes));
    });
    app.post("/v1/support/access-requests/:id/decline", { preHandler: guards.customer }, async (req, reply) =>
      sendOk(reply, supportAccessSchema, await access.decide(tenantOf(req), parseInput(idParams, req.params).id, "decline")),
    );
    app.post("/v1/support/access-requests/:id/end", { preHandler: guards.customer }, async (req, reply) =>
      sendOk(reply, supportAccessSchema, await access.decide(tenantOf(req), parseInput(idParams, req.params).id, "end")),
    );
  }

  return { name: "staffops", register };
}

export { createStaffActions } from "./actions";
export { createAlertNotifier, createLogSender, createWebhookSender, type AlertNotifier } from "./alert-notifier";
export { createStaffMailer, type StaffMailer } from "./staff-notifications";
export { createCreatorFlags } from "./creator-flags";
