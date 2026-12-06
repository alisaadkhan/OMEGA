import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PreHandler } from "../../http/types";
import { staffNotificationEmailSchema, staffNotificationListSchema, staffNotificationPrefsSchema, staffNotificationReadSchema, type StaffNotification } from "@mushin/contracts";
import type { Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import { renderEmailHtml, type EmailBadge, type EmailProvider } from "@mushin/integrations";
import { parseInput, sendOk } from "../../http/validate";
import type { StaffAction, StaffPrincipal } from "../staff/index";

/**
 * Staff notifications (owner, 25 Nov, 0106). The database writes one wherever an event happens (new user, subscription,
 * trial form, ticket, profile report, creator auto-hidden); this shows them in the console bell and emails each staff
 * member who keeps email on. Support sees tickets only.
 */
/** Button and badge per staff alert kind (owner's staff email designs, 6 Dec). */
const STAFF_LOOK: Record<string, { button: string; badge?: EmailBadge; quote?: string }> = {
  new_user: { button: "Open in Users" },
  subscription: { button: "View the account" },
  trial_request: { button: "Review the trial request" },
  ticket: { button: "Reply in Support", quote: "Customer message" },
  profile_report: { button: "Review in Creator Checks", badge: { text: "Reported profile", tone: "danger" } },
  creator_review: { button: "Inspect the creator", badge: { text: "Auto-hidden · needs review", tone: "danger" } },
  payment_failed: { button: "Open the subscriptions", badge: { text: "Payment failed", tone: "danger" } },
  youtube_clearing: { button: "Open YouTube Creators", badge: { text: "Day 27 of 30", tone: "warning" } },
};

/** Plain text and designed HTML for one staff alert email. */
export function staffAlertEmail(r: { name: string | null; title: string; body: string; link: string | null; kind: string | null }, appUrl: string) {
  const open = `${appUrl}/_omega_${r.link ?? ""}`;
  const settings = `${appUrl}/_omega_#settings`;
  const look = STAFF_LOOK[r.kind ?? ""] ?? { button: "Open the staff console" };
  const text = [`Hello${r.name ? ` ${r.name}` : ""},`, "", r.title, ...(r.body ? ["", r.body] : []), "", `${look.button}: ${open}`, "", "Turn these emails off in the console under Settings."].join("\n");
  const html = renderEmailHtml({
    appUrl,
    preheader: r.body || r.title,
    badges: [{ text: "Staff alert" }, ...(look.badge ? [look.badge] : [])],
    heading: r.title,
    ...(r.body ? (look.quote ? { quote: { label: look.quote, text: r.body } } : { note: r.body }) : {}),
    button: { label: look.button, url: open },
    footer: { settingsUrl: settings },
  });
  return { text, html, unsubscribeUrl: settings };
}

export type StaffMailer = { drain: (limit?: number) => Promise<{ sent: number; failed: number }> };

export function createStaffMailer(d: { db: Db; provider: EmailProvider | null; from: string; appUrl: string; logger: Logger }): StaffMailer {
  let running: Promise<{ sent: number; failed: number }> | null = null;
  const run = async (limit: number) => {
    if (!d.provider) return { sent: 0, failed: 0 };
    const rows = await d.db.withSystem((tx) =>
      tx.execute<{ notification_id: string; staff_id: string; email: string; name: string | null; title: string; body: string; link: string | null; kind: string | null }>(
        sql`select e.*, n.kind from platform.staff_notification_emails_claim(${limit}) e left join staff.notifications n on n.id = e.notification_id`,
      ),
    );
    let sent = 0;
    let failed = 0;
    for (const r of rows) {
      const mail = staffAlertEmail(r, d.appUrl);
      const result = await d.provider
        .send({
          sendId: `staff-notification:${r.notification_id}:${r.staff_id}`,
          from: d.from,
          to: r.email,
          subject: `[MUSHIN staff] ${r.title}`,
          unsubscribeUrl: mail.unsubscribeUrl,
          text: mail.text,
          html: mail.html,
        })
        .catch((err: unknown) => ({ ok: false as const, reason: err instanceof Error ? err.message : "send failed", retryable: true }));
      if (result.ok) sent++;
      else {
        failed++;
        d.logger.warn({ notificationId: r.notification_id, reason: result.reason }, "staff notification email not sent");
      }
      await d.db.withSystem((tx) => tx.execute(sql`select platform.staff_notification_email_done(${r.notification_id}::uuid, ${r.staff_id}::uuid, ${result.ok}, ${!result.ok && result.retryable})`));
    }
    if (rows.length) d.logger.info({ claimed: rows.length, sent, failed }, "staff notification emails");
    return { sent, failed };
  };
  return {
    // One drain at a time per process; callers that arrive meanwhile share it.
    drain(limit = 25) {
      running ??= run(limit).finally(() => {
        running = null;
      });
      return running;
    },
  };
}

export function registerStaffNotificationRoutes(
  app: FastifyInstance,
  o: { db: Db; r: (a: StaffAction) => PreHandler; staffOf: (req: FastifyRequest) => StaffPrincipal; mailer?: StaffMailer },
) {
  // What each person sees: Support only staff-wide alerts, and nobody the kinds they muted in Settings (0111).
  const audience = (p: StaffPrincipal) =>
    sql`${p.role === "support" ? sql`n.audience = 'all'` : sql`true`} and not exists (select 1 from staff.staff_users s where s.id = ${p.staffId} and n.kind = any(s.notify_muted))`;
  app.get("/admin/v1/notifications", { preHandler: o.r("staff.notifications.read") }, async (req, reply) => {
    const p = o.staffOf(req);
    // The bell is the console's heartbeat: send any staff emails still waiting while we are here.
    if (o.mailer) void o.mailer.drain().catch((err: unknown) => req.log.warn({ err }, "staff mailer drain failed"));
    const out = await o.db.withSystem(async (tx) => {
      const rows = await tx.execute<{ id: string; kind: StaffNotification["kind"]; title: string; body: string; link: string | null; created_at: string; read: boolean }>(sql`
        select n.id, n.kind, n.title, n.body, n.link, n.created_at, (r.staff_id is not null) read
        from staff.notifications n left join staff.notification_reads r on r.notification_id = n.id and r.staff_id = ${p.staffId}
        where ${audience(p)} order by n.created_at desc limit 40`);
      const [u] = await tx.execute<{ n: number }>(sql`
        select count(*)::int n from staff.notifications n
        where ${audience(p)} and n.created_at > now() - interval '30 days'
          and not exists (select 1 from staff.notification_reads r where r.notification_id = n.id and r.staff_id = ${p.staffId})`);
      const [me] = await tx.execute<{ on: boolean }>(sql`select notify_email "on" from staff.staff_users where id = ${p.staffId}`);
      const pages = await tx.execute<{ page: string; n: number }>(sql`
        select substring(n.link from '^#([a-z]+)') page, count(*)::int n from staff.notifications n
        where ${audience(p)} and n.link is not null and n.created_at > now() - interval '30 days'
          and not exists (select 1 from staff.notification_reads r where r.notification_id = n.id and r.staff_id = ${p.staffId})
        group by 1`);
      return { rows, unread: u?.n ?? 0, emailOn: me?.on ?? true, byPage: Object.fromEntries(pages.filter((x) => x.page).map((x) => [x.page, x.n])) };
    });
    return sendOk(reply, staffNotificationListSchema, {
      notifications: out.rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, createdAt: new Date(r.created_at).toISOString(), read: r.read })),
      unread: out.unread,
      emailOn: out.emailOn,
      byPage: out.byPage,
    });
  });
  app.post("/admin/v1/notifications/read", { preHandler: o.r("staff.notifications.read") }, async (req, reply) => {
    const p = o.staffOf(req);
    const { ids, page } = parseInput(staffNotificationReadSchema, req.body ?? {});
    // Opening a page reads its notifications ("#tickets", "#users?…"); ids read single ones; neither reads all.
    const only = ids ? sql`and n.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : page ? sql`and substring(n.link from '^#([a-z]+)') = ${page}` : sql``;
    await o.db.withSystem((tx) =>
      tx.execute(sql`insert into staff.notification_reads (staff_id, notification_id)
        select ${p.staffId}, n.id from staff.notifications n where ${audience(p)} ${only} on conflict do nothing`),
    );
    return reply.status(204).send();
  });
  app.get("/admin/v1/notifications/preferences", { preHandler: o.r("staff.notifications.read") }, async (req, reply) => {
    const p = o.staffOf(req);
    const [me] = await o.db.withSystem((tx) => tx.execute<{ muted: string[] }>(sql`select notify_muted muted from staff.staff_users where id = ${p.staffId}`));
    return sendOk(reply, staffNotificationPrefsSchema, { muted: (me?.muted ?? []) as never });
  });
  app.put("/admin/v1/notifications/preferences", { preHandler: o.r("staff.notifications.read") }, async (req, reply) => {
    const p = o.staffOf(req);
    const { muted } = parseInput(staffNotificationPrefsSchema, req.body);
    const list = [...new Set(muted)];
    await o.db.withSystem((tx) => tx.execute(sql`update staff.staff_users set notify_muted = ${`{${list.join(",")}}`}::text[], updated_at = now() where id = ${p.staffId}`));
    return sendOk(reply, staffNotificationPrefsSchema, { muted: list });
  });
  app.put("/admin/v1/notifications/email", { preHandler: o.r("staff.notifications.read") }, async (req, reply) => {
    const p = o.staffOf(req);
    const { on } = parseInput(staffNotificationEmailSchema, req.body);
    await o.db.withSystem((tx) => tx.execute(sql`update staff.staff_users set notify_email = ${on}, updated_at = now() where id = ${p.staffId}`));
    return reply.status(204).send();
  });
}
