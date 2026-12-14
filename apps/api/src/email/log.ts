import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { EmailProvider, OutboundEmail, SendResult } from "@mushin/integrations";
import { maskContact } from "../modules/creators";

const RETENTION_SWEEP_MS = 60 * 60_000;
let lastSweep = 0;

/** The template name for the log: the email's own, else the part of its sendId before the first ":". */
export function emailLogTemplate(email: OutboundEmail): string {
  const t = email.template ?? email.sendId.split(":")[0] ?? "";
  return (t || "email").slice(0, 80);
}

/**
 * Emails to creators and to people outside MUSHIN (removal requests, trial forms) keep only a masked address and a
 * random send id in the log (security review, 8 Dec): creator contacts stay hidden from staff (6 Dec), and a removal
 * request must not leave the address behind. Customer and staff addresses are kept as they are.
 */
const MASKED = new Set(["approach", "staff-approach", "outreach", "removal-done", "trial-received", "rate-question", "rate-catalogue", "creator_rate_catalogue_update", "inbox-reply"]);
/** A provider's error text without any email address in it (the address may be a creator's). */
export function emailLogError(reason: string): string {
  return reason.replace(/[^\s@<>"']+@[^\s@<>"']+/g, (m) => maskContact("email", m)).slice(0, 500);
}

export function emailLogParty(email: OutboundEmail): { recipient: string; sendId: string } {
  const template = emailLogTemplate(email);
  if (!MASKED.has(template)) return { recipient: email.to.slice(0, 320), sendId: email.sendId.slice(0, 300) };
  return { recipient: maskContact("email", email.to), sendId: `${template}:${randomUUID()}` };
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
        const who = emailLogParty(email);
        await tx.execute(sql`insert into staff.email_log (template, send_id, recipient, sender, subject, status, provider, provider_message_id, error)
          values (${emailLogTemplate(email)}, ${who.sendId}, ${who.recipient}, ${email.from.slice(0, 200)}, ${email.subject.slice(0, 300)},
            ${r.ok ? "sent" : "failed"}, ${p.mode}, ${r.ok ? r.messageId.slice(0, 300) : null}, ${r.ok ? null : emailLogError(r.reason)})`);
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

/**
 * Testing (owner, 9 Dec: "do not email them, just email me"): every email through this provider goes to `address`
 * instead, with the intended recipient's place taken in the subject. Null address = unchanged.
 */
export function redirectedTo<P extends EmailProvider>(provider: P | null, address: string | null): P | null {
  if (!provider || !address) return provider;
  const p: P = provider;
  return { mode: p.mode, send: (email) => p.send({ ...email, to: address, subject: `[TEST, for a creator] ${email.subject}`.slice(0, 250) }) } as P;
}
