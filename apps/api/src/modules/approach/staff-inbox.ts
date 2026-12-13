import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { InboxMessage, InboxMetadata } from "@mushin/contracts";
import { AppError, decryptSecret } from "@mushin/core";
import { escapeHtml, replyAddress } from "@mushin/integrations";
import type { RateQuestionDeps } from "./rates";

/** Creator-mailbox metadata is separated from message content; only a designated CEO session can open a message. */
export function createStaffInbox(deps: RateQuestionDeps, h: { unsubscribeUrl: (hash: string) => string; deliver: (to: string, subject: string, creator: string) => { to: string; subject: string } }) {
  async function readMessage(id: string, staffId: string) {
    try {
      const [row] = await deps.db.withStaff(staffId, (tx) => tx.execute<{
        id: string; direction: "in" | "out"; kind: InboxMessage["kind"]; address_encrypted: string; address_hash: string;
        from_name: string | null; subject: string; body: string; creator_id: string | null; rate_send_id: string | null;
        reply_token: string | null; creator_name: string | null; rate_per_video_pkr: number | null; received_at: string | Date; read_at: string | Date | null;
      }>(sql`select * from platform.staff_inbox_message(${id}, ${staffId})`));
      if (!row) throw new AppError("NOT_FOUND", "Message not found");
      let address: string;
      try { address = decryptSecret(row.address_encrypted, deps.encryptionKey); }
      catch { address = "(address unavailable)"; }
      return {
        token: row.reply_token,
        message: { id: row.id, direction: row.direction, kind: row.kind, address, addressHash: row.address_hash,
          fromName: row.from_name, subject: row.subject, body: row.body, creatorId: row.creator_id, creatorName: row.creator_name,
          ratePerVideoPkr: row.rate_per_video_pkr, receivedAt: new Date(row.received_at).toISOString(),
          read: row.direction === "out" || row.read_at !== null } satisfies InboxMessage,
      };
    } catch (err) {
      const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
      if (code === "42501") throw new AppError("FORBIDDEN", "Only the designated CEO account can read creator conversations.");
      throw err;
    }
  }

  return {
    async inboxMessages(staffId: string): Promise<InboxMetadata[]> {
      const rows = await deps.db.withStaff(staffId, (tx) => tx.execute<{
        id: string; direction: "in" | "out"; kind: InboxMetadata["kind"]; creator_id: string | null;
        creator_name: string | null; received_at: string | Date; read_at: string | Date | null;
      }>(sql`select * from platform.staff_inbox_metadata(300)`));
      return rows.map((r) => ({ id: r.id, direction: r.direction, kind: r.kind, creatorId: r.creator_id, creatorName: r.creator_name,
        receivedAt: new Date(r.received_at).toISOString(), read: r.direction === "out" || r.read_at !== null }));
    },

    async canReadInboxContent(staffId: string): Promise<boolean> {
      const [row] = await deps.db.withStaff(staffId, (tx) => tx.execute<{ allowed: boolean }>(sql`select platform.staff_can_read_creator_conversations(${staffId}) allowed`));
      return row?.allowed === true;
    },

    async inboxMessage(id: string, staffId: string): Promise<InboxMessage> {
      return (await readMessage(id, staffId)).message;
    },

    async markInboxRead(id: string): Promise<void> {
      await deps.db.withSystem((tx) => tx.execute(sql`select platform.inbox_mark_read(${id})`));
    },

    /** Sending also requires the same DB-verified CEO session that can open the source message. */
    async replyToInbox(id: string, message: string, staffId: string): Promise<void> {
      const { provider, mailbox } = deps;
      if (!provider || !mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const { message: original, token } = await readMessage(id, staffId);
      const [sup] = await deps.db.withSystem((tx) => tx.execute<{ reason: string }>(sql`select reason from platform.email_suppressions where recipient_hash = ${original.addressHash}`));
      if (sup) throw new AppError("CONFLICT", "This person asked not to receive emails from MUSHIN.", { reason: "recipient_suppressed" });
      const subject = (/^re:/i.test(original.subject) ? original.subject : `Re: ${original.subject || "your message"}`).slice(0, 250);
      const d = h.deliver(original.address, subject, original.creatorName ?? original.address);
      const html = message.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;font:15px/1.6 Arial,sans-serif;color:#0f172a">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
      const sendId = `inbox-reply:${randomUUID()}`;
      const result = await provider.send({ sendId, from: deps.from, replyTo: token ? replyAddress(mailbox, token) : mailbox,
        to: d.to, subject: d.subject, text: message, html, unsubscribeUrl: h.unsubscribeUrl(original.addressHash) });
      if (!result.ok) throw new AppError("PROVIDER_UNAVAILABLE", "The email could not be sent. Try again in a minute.");
      await deps.db.withStaff(staffId, (tx) => tx.execute(sql`select platform.inbox_record_reply(${id}, ${sendId}, ${d.subject}, ${message}, ${staffId})`));
    },
  };
}
