import { sql } from "drizzle-orm";
import type { Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { EmailProvider, OutboundEmail, SendResult } from "@mushin/integrations";

const RETENTION_SWEEP_MS = 60 * 60_000;
let lastSweep = 0;

/** The template name for the log: the email's own, else the part of its sendId before the first ":". */
export function emailLogTemplate(email: OutboundEmail): string {
  const t = email.template ?? email.sendId.split(":")[0] ?? "";
  return (t || "email").slice(0, 80);
}

/**
 * Every send through `provider` is recorded in staff.email_log (0132, owner 8 Dec): template, recipient, sender,
 * subject, sent or failed, the provider's message id or its reason. Recording never changes the send's result and never
 * throws: a log write that fails is only logged. Rows older than 90 days are removed at most once an hour per process.
 */
export function withEmailLog<P extends EmailProvider>(provider: P | null, db: Db, logger: Logger): P | null {
  if (!provider) return null;
  const p: P = provider;
  // Same object shape (mode and send), so callers that need a narrower mode keep their type.
  return {
    mode: p.mode,
    async send(email) {
      let result: SendResult;
      try {
        result = await p.send(email);
      } catch (err) {
        result = { ok: false, reason: err instanceof Error ? err.message : "send failed", retryable: true };
        await record(email, result);
        throw err;
      }
      await record(email, result);
      return result;
    },
  } as P;

  async function record(email: OutboundEmail, r: SendResult) {
    try {
      await db.withSystem(async (tx) => {
        await tx.execute(sql`insert into staff.email_log (template, send_id, recipient, sender, subject, status, provider, provider_message_id, error)
          values (${emailLogTemplate(email)}, ${email.sendId.slice(0, 300)}, ${email.to.slice(0, 320)}, ${email.from.slice(0, 200)}, ${email.subject.slice(0, 300)},
            ${r.ok ? "sent" : "failed"}, ${p.mode}, ${r.ok ? r.messageId.slice(0, 300) : null}, ${r.ok ? null : r.reason.slice(0, 500)})`);
        if (Date.now() - lastSweep > RETENTION_SWEEP_MS) {
          lastSweep = Date.now();
          await tx.execute(sql`delete from staff.email_log where created_at < now() - interval '90 days'`);
        }
      });
    } catch (err) {
      logger.warn({ err, template: emailLogTemplate(email) }, "email send not recorded");
    }
  }
}
