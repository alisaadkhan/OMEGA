import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { RateInquiry } from "@mushin/contracts";
import { AppError, decryptSecret, type Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import { replyAddress, type EmailProvider } from "@mushin/integrations";
import { creatorRateQuestionEmail } from "../../email/templates/creator-rate-question";

/** What rate questions need from the Approach setup (the same mailbox, sender and keys). */
export type RateQuestionDeps = { db: Db; provider: EmailProvider | null; mailbox: string | null; from: string; encryptionKey: Buffer; appUrl: string; logger: Logger };

/** At most this many emails per request, so one request stays well inside the hosting time limit. */
export const RATE_BATCH = 20;

/**
 * Rate questions (owner, 10 Dec): MUSHIN asks every creator with a usable email, once, their price for one video.
 * Each email has its own reply address (`+r_<token>`), so replies are filed against the creator; staff then type the
 * price, which shows on the creator's profile. Unsubscribed creators and creators asked before are never emailed.
 */
export function createRateQuestions(deps: RateQuestionDeps, h: { unsubscribeUrl: (hash: string) => string; deliver: (to: string, subject: string, creator: string) => { to: string; subject: string } }) {
  return {
    /** Sends the next batch; `remaining` is how many creators are still to ask after it. */
    async sendRateQuestions(limit = RATE_BATCH): Promise<{ sent: number; failed: number; remaining: number }> {
      const { provider, mailbox } = deps;
      if (!provider || !mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const n = Math.max(1, Math.min(RATE_BATCH, Math.floor(limit)));
      const tokens = Array.from({ length: n }, () => randomBytes(15).toString("hex"));
      const claimed = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; reply_token: string }>(sql`select * from platform.rate_inquiry_claim(${n}, array(select jsonb_array_elements_text(${JSON.stringify(tokens)}::jsonb)))`));
      let sent = 0;
      let failed = 0;
      for (const c of claimed) {
        let ok = false;
        try {
          const info = await deps.db.withSystem(async (tx) => {
            const [r] = await tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${c.creator_id})`);
            const [cr] = await tx.execute<{ name: string | null; handle: string | null; platform: string | null }>(sql`
              select display_name name, primary_handle handle, primary_platform platform from gcp.creators where id = ${c.creator_id}`);
            // The address actually emailed must not be unsubscribed (security review, 10 Dec): the claim checked any email.
            const [sup] = r ? await tx.execute<{ reason: string }>(sql`select reason from platform.email_suppressions where recipient_hash = ${r.value_hash}`) : [];
            return r && cr && !sup ? { to: decryptSecret(r.value_encrypted, deps.encryptionKey), hash: r.value_hash, name: (cr.name ?? "").trim() || "there", handle: cr.handle ?? "", platform: cr.platform ?? "" } : null;
          });
          if (info) {
            const mail = creatorRateQuestionEmail.render({ name: info.name, platform: info.platform, handle: info.handle, replyMailto: `mailto:${replyAddress(mailbox, c.reply_token)}`, unsubscribeUrl: h.unsubscribeUrl(info.hash) }, deps.appUrl);
            const d = h.deliver(info.to, mail.subject, info.name);
            const result = await provider.send({ sendId: `rate-question:${c.creator_id}`, from: deps.from, replyTo: replyAddress(mailbox, c.reply_token), to: d.to, subject: d.subject, text: mail.text, html: mail.html, unsubscribeUrl: h.unsubscribeUrl(info.hash) });
            ok = result.ok;
          }
        } catch (err) {
          deps.logger.warn({ err, creatorId: c.creator_id }, "rate question could not be sent");
        }
        await deps.db.withSystem((tx) => tx.execute(sql`select platform.rate_inquiry_sent(${c.creator_id}, ${ok})`));
        if (ok) sent++;
        else failed++;
      }
      const [left] = await deps.db.withSystem((tx) => tx.execute<{ n: number }>(sql`
        select count(distinct k.creator_id)::int n from gcp.creator_contacts k
        join gcp.creators cr on cr.id = k.creator_id and cr.status = 'active' and not (cr.is_minor and cr.minor_override_by_staff_id is null)
        join gcp.creator_search_documents d on d.creator_id = k.creator_id and d.eligible and d.eligible_until_epoch > extract(epoch from now())
        where k.kind = 'email' and k.status <> 'invalid'
          and not exists (select 1 from platform.rate_inquiries q where q.creator_id = k.creator_id)
          and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = k.value_hash)`));
      return { sent, failed, remaining: left?.n ?? 0 };
    },

    /** Failed sends are asked again on the next run. */
    async retryFailedRateQuestions(): Promise<{ reset: number }> {
      const [r] = await deps.db.withSystem((tx) => tx.execute<{ n: number }>(sql`select platform.rate_inquiry_forget_failed() n`));
      return { reset: r?.n ?? 0 };
    },

    /** Every creator asked, newest reply first, with their current price. */
    async rateInquiries(): Promise<RateInquiry[]> {
      const rows = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; name: string | null; handle: string | null; platform: string | null; status: RateInquiry["status"]; sent_at: string; replied_at: string | null; reply_body: string | null; rate: number | null }>(sql`
        select q.creator_id, c.display_name name, c.primary_handle handle, c.primary_platform platform, q.status, q.sent_at, q.replied_at, q.reply_body, c.rate_per_video_pkr rate
        from platform.rate_inquiries q join gcp.creators c on c.id = q.creator_id
        order by q.replied_at desc nulls last, q.sent_at desc limit 2000`));
      return rows.map((r) => ({
        creatorId: r.creator_id, name: r.name ?? "Creator", handle: r.handle, platform: r.platform, status: r.status,
        sentAt: new Date(r.sent_at).toISOString(), repliedAt: r.replied_at ? new Date(r.replied_at).toISOString() : null, reply: r.reply_body, ratePerVideoPkr: r.rate,
      }));
    },

    /** Puts (or clears, with null) the creator's price for one video, in PKR. */
    async setCreatorRate(creatorId: string, pkr: number | null, staffId: string): Promise<void> {
      await deps.db.withSystem((tx) => tx.execute(sql`select platform.set_creator_rate(${creatorId}, ${pkr}, ${staffId})`)).catch((err: unknown) => {
        const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
        if (code === "P0002") throw new AppError("NOT_FOUND", "Creator not found");
        if (code === "22023") throw new AppError("VALIDATION_FAILED", "The price must be between 0 and 100,000,000.");
        throw err;
      });
    },
  };
}
