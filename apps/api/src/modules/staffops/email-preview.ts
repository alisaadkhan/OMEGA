import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { emailLogQuerySchema, emailLogSchema, type EmailLogEntry, emailTemplateListSchema, emailTemplatePreviewSchema, emailTestResultSchema } from "@mushin/contracts";
import { AppError } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { EmailProvider } from "@mushin/integrations";
import { EMAIL_TEMPLATES, emailTemplate } from "../../email/registry";
import { sendMushinEmail } from "../../email/send";
import type { PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { recordStaffAudit, type StaffAction, type StaffPrincipal } from "../staff/index";

/** Test sends a staff member may make in a day (each is a real email from the app's mailbox). */
export const EMAIL_TEST_DAILY_LIMIT = 20;

/**
 * Staff email preview (owner, 8 Dec): the list of every email, each rendered with its sample data, and a test send of
 * the sample to the signed-in staff member's own address (never to anyone else). Admin and the CEO only; audited.
 */
export function registerEmailPreviewRoutes(
  app: FastifyInstance,
  o: {
    db: Db;
    r: (action: StaffAction) => PreHandler;
    staffOf: (req: FastifyRequest) => StaffPrincipal;
    meta: (req: FastifyRequest) => { ip: string | null; requestId: string | null };
    mail: { provider: EmailProvider | null; from: string; appUrl: string } | null;
  },
) {
  const appUrl = o.mail?.appUrl ?? "https://mushin.site";
  const find = (id: string) => {
    const t = emailTemplate(id);
    if (!t) throw new AppError("NOT_FOUND", "No email template with this id.");
    return t;
  };
  const idParam = z.object({ id: z.string().regex(/^[a-z_]{2,60}$/) });

  app.get("/admin/v1/emails", { preHandler: o.r("ops.emails.read") }, async (_req, reply) =>
    sendOk(reply, emailTemplateListSchema, {
      templates: EMAIL_TEMPLATES.map((t) => ({ id: t.id, name: t.name, audience: t.audience, sentBy: t.sentBy, when: t.when, subject: t.render(t.sample, appUrl).subject, supabase: t.supabase ?? null })),
    }),
  );

  // Sent emails, newest first (0132): search by recipient, subject or template; filter sent or failed.
  app.get("/admin/v1/email-log", { preHandler: o.r("ops.emails.read") }, async (req, reply) => {
    const q = parseInput(emailLogQuerySchema, req.query);
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const rows = await o.db.withSystem((tx) =>
      tx.execute<EmailLogEntry>(sql`select id::int id, to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "createdAt", template, recipient, sender, subject, status, provider,
          provider_message_id "providerMessageId", error
        from staff.email_log
        where (${q.status ?? null}::text is null or status = ${q.status ?? null})
          and (${like}::text is null or recipient ilike ${like} or subject ilike ${like} or template ilike ${like})
        order by created_at desc, id desc limit ${q.limit}`),
    );
    return sendOk(reply, emailLogSchema, { entries: [...rows] });
  });

  app.get("/admin/v1/emails/:id", { preHandler: o.r("ops.emails.read") }, async (req, reply) => {
    const t = find(parseInput(idParam, req.params).id);
    return sendOk(reply, emailTemplatePreviewSchema, { id: t.id, ...t.render(t.sample, appUrl) });
  });

  app.post("/admin/v1/emails/:id/test", { preHandler: o.r("ops.emails.test") }, async (req, reply) => {
    const t = find(parseInput(idParam, req.params).id);
    if (!o.mail?.provider) throw new AppError("PROVIDER_UNAVAILABLE", "Sending email is not switched on (NOTIFY_EMAIL_MODE).");
    const staff = o.staffOf(req);
    const to = await o.db.withSystem(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`email-test:${staff.staffId}`}))`);
      const [used] = await tx.execute<{ n: number }>(sql`select count(*)::int n from staff.audit_log where staff_id = ${staff.staffId} and action = 'emails.test_sent' and created_at >= date_trunc('day', now())`);
      if ((used?.n ?? 0) >= EMAIL_TEST_DAILY_LIMIT) throw new AppError("RATE_LIMITED", `You have sent ${EMAIL_TEST_DAILY_LIMIT} test emails today, the daily limit.`);
      const [me] = await tx.execute<{ email: string }>(sql`select email from staff.staff_users where id = ${staff.staffId}`);
      if (!me) throw new AppError("NOT_FOUND", "Your staff account was not found.");
      await recordStaffAudit(tx, { staffId: staff.staffId, action: "emails.test_sent", metadata: { template: t.id }, ...o.meta(req) });
      return me.email;
    });
    const r = await sendMushinEmail(o.mail.provider, t, to, t.sample, { from: o.mail.from, appUrl, sendId: `email-test:${t.id}:${staff.staffId}:${Date.now()}` });
    if (!r.ok) throw new AppError("PROVIDER_UNAVAILABLE", "The test email could not be sent. Try again.");
    return sendOk(reply, emailTestResultSchema, { sent: true, to });
  });
}
