import { sql } from "drizzle-orm";
import type { Logger } from "@mushin/core";
import { markNotificationsReadResultSchema, markNotificationsReadSchema, notificationListSchema, type Notification } from "@mushin/contracts";
import type { Db } from "@mushin/db";
import { renderEmailHtml, type EmailContent, type EmailProvider } from "@mushin/integrations";
import { tenantOf } from "../../auth/customer-guard";
import type { AppModule } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";

/**
 * Customer notifications (0100). The database makes them (support replies and resolutions, credits, trial, payments,
 * finished live searches); this module shows them in the bell and emails the waiting ones. Production has no background
 * worker, so the API sends them itself: right after a staff action that makes one, and in the daily cron as a retry.
 */
/** Button, badge and layout per notification kind (owner's email designs, 6 Dec). Unknown kinds get "Open MUSHIN". */
const LOOK: Record<string, { button: string; tone?: "accent"; badge?: EmailContent["badges"]; quote?: boolean }> = {
  plan_purchased: { button: "Open your workspace" },
  plan_assigned: { button: "Go to your dashboard" },
  credits_added: { button: "Start searching", tone: "accent" },
  topup_paid: { button: "Start searching", tone: "accent" },
  payment_received: { button: "Open Credits & Billing" },
  credits_low: { button: "Top up credits", badge: [{ text: "Running low", tone: "info" }] },
  credits_very_low: { button: "Add more credits", badge: [{ text: "Almost used up", tone: "danger" }] },
  payment_failed: { button: "Update payment method", badge: [{ text: "Action required", tone: "danger" }] },
  subscription_canceled: { button: "Manage billing" },
  trial_started: { button: "Start discovering creators", tone: "accent" },
  trial_ending: { button: "Choose a plan" },
  trial_expired: { button: "Choose a plan" },
  ticket_reply: { button: "Reply in MUSHIN", tone: "accent", quote: true },
  ticket_resolved: { button: "View the conversation" },
  ticket_closed: { button: "View the conversation" },
  live_search_done: { button: "View results", tone: "accent" },
  live_search_failed: { button: "Open Search" },
  approach_reply: { button: "Read the reply", tone: "accent", quote: true },
};

/** Plain text and designed HTML for one customer notification email. */
export function customerNotificationEmail(r: { name: string | null; title: string; body: string; link: string | null; kind: string | null }, appUrl: string) {
  const open = `${appUrl}/${r.link ?? "#/dashboard"}`;
  const settings = `${appUrl}/#/dashboard/settings`;
  const look = LOOK[r.kind ?? ""] ?? { button: "Open MUSHIN" };
  const text = [`Hello${r.name ? ` ${r.name}` : ""},`, "", r.title, ...(r.body ? ["", r.body] : []), "", `${look.button}: ${open}`, "", "MUSHIN", `Email settings: ${settings}`].join("\n");
  const html = renderEmailHtml({
    appUrl,
    preheader: r.body || r.title,
    ...(look.badge ? { badges: look.badge } : {}),
    heading: r.title,
    ...(r.body ? (look.quote ? { quote: { label: r.kind === "approach_reply" ? "About your message" : "MUSHIN Support", text: r.body } } : { paragraphs: [r.body] }) : {}),
    button: { label: look.button, url: open, ...(look.tone ? { tone: look.tone } : {}) },
    footer: { settingsUrl: settings },
  });
  return { text, html, unsubscribeUrl: settings };
}

export type NotificationMailer = { drain: (limit?: number) => Promise<{ sent: number; failed: number }> };

export function createNotificationMailer(d: { db: Db; provider: EmailProvider | null; from: string; appUrl: string; logger: Logger }): NotificationMailer {
  return {
    async drain(limit = 25) {
      // Off: the emails stay waiting (they are dropped after 7 days); the bell still shows every notification.
      if (!d.provider) return { sent: 0, failed: 0 };
      const rows = await d.db.withSystem((tx) =>
        tx.execute<{ id: string; email: string; name: string | null; title: string; body: string; link: string | null; kind: string | null }>(sql`select * from platform.notification_emails_claim(${limit})`),
      );
      let sent = 0;
      let failed = 0;
      for (const r of rows) {
        const mail = customerNotificationEmail(r, d.appUrl);
        const result = await d.provider
          .send({ sendId: `notification:${r.id}`, from: d.from, to: r.email, subject: r.title, text: mail.text, html: mail.html, unsubscribeUrl: mail.unsubscribeUrl })
          .catch((err: unknown) => ({ ok: false as const, reason: err instanceof Error ? err.message : "send failed", retryable: true }));
        if (result.ok) sent++;
        else {
          failed++;
          d.logger.warn({ notificationId: r.id, reason: result.reason, retryable: result.retryable }, "notification email not sent");
        }
        await d.db.withSystem((tx) => tx.execute(sql`select platform.notification_email_done(${r.id}::uuid, ${result.ok}, ${!result.ok && result.retryable})`));
      }
      if (rows.length) d.logger.info({ claimed: rows.length, sent, failed }, "notification emails");
      return { sent, failed };
    },
  };
}

const VIEW = /^#\/dashboard\/([a-z]+)$/;

export function createNotificationsModule(o: { db: Db }): AppModule {
  return {
    name: "notifications",
    register(app, guards) {
      app.get("/v1/notifications", { preHandler: guards.customer }, async (req, reply) => {
        const t = tenantOf(req);
        const out = await o.db.withTenant({ userId: t.userId, workspaceId: t.workspaceId }, async (tx) => {
          const rows = await tx.execute<{ id: string; kind: string; title: string; body: string; link: string | null; created_at: string; read_at: string | null }>(sql`
            select id, kind, title, body, link, created_at, read_at from wp.notifications order by created_at desc limit 30`);
          const [u] = await tx.execute<{ n: number }>(sql`select count(*)::int n from wp.notifications where read_at is null`);
          const byView = await tx.execute<{ v: string; n: number }>(sql`
            select substring(link from '^#/dashboard/([a-z]+)$') v, count(*)::int n from wp.notifications
            where read_at is null and link is not null group by 1 having substring(link from '^#/dashboard/([a-z]+)$') is not null`);
          return { rows, unread: u?.n ?? 0, byView };
        });
        const notifications: Notification[] = out.rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          body: r.body,
          view: r.link ? (VIEW.exec(r.link)?.[1] ?? null) : null,
          createdAt: new Date(r.created_at).toISOString(),
          read: r.read_at !== null,
        }));
        return sendOk(reply, notificationListSchema, { notifications, unread: out.unread, unreadByView: Object.fromEntries(out.byView.map((b) => [b.v, b.n])) });
      });
      app.post("/v1/notifications/read", { preHandler: guards.customer }, async (req, reply) => {
        const t = tenantOf(req);
        const { ids, view } = parseInput(markNotificationsReadSchema, req.body ?? {});
        await o.db.withTenant({ userId: t.userId, workspaceId: t.workspaceId }, (tx) =>
          tx.execute(
            ids ? sql`update wp.notifications set read_at = now() where read_at is null and id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`
            : view ? sql`update wp.notifications set read_at = now() where read_at is null and link = ${`#/dashboard/${view}`}`
            : sql`update wp.notifications set read_at = now() where read_at is null`,
          ),
        );
        return sendOk(reply, markNotificationsReadResultSchema, { ok: true as const });
      });
    },
  };
}
