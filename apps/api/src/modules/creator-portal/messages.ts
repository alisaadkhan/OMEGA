import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import type { Db, SystemTx } from "@mushin/db";
import { hideContacts } from "../approach/index";
import type { ClaimCore, Identity } from "./claims";
import { maskLeaks } from "./contact-leakage";
import { logLeak, maskForBrands } from "./portal-data";
import * as repo from "./repository";

/**
 * Brand messages in the creator portal (Stage 2). A verified creator reads the Approach conversations brands opened with
 * their catalogue creator and answers in the same thread (platform.approach_receive, as an emailed reply would). Contact
 * details are masked both ways before anything is stored; a masked creator reply is logged for staff review. Protected
 * minors' messages stay closed.
 */
export function createMessages(o: { db: Db; core: ClaimCore }) {
  async function home(tx: SystemTx, id: Identity): Promise<{ creatorId: string | null; closed: string | null; account: repo.AccountRow }> {
    const a = await o.core.requireAccount(tx, id.userId);
    const anchor = await repo.verifiedAnchor(tx, a.id);
    if (!anchor) return { creatorId: null, closed: "Verify your account to read brand messages.", account: a };
    if (anchor.protected_minor) return { creatorId: null, closed: "Messages stay closed until MUSHIN staff review this account.", account: a };
    return { creatorId: anchor.creator_id, closed: null, account: a };
  }

  async function threads(id: Identity) {
    return o.db.withSystem(async (tx) => {
      const h = await home(tx, id);
      if (!h.creatorId) return { threads: [], closedReason: h.closed };
      const rows = await tx.execute<{ id: string; brand: string | null; subject: string; last_message_at: string; messages: { id: string; direction: "out" | "in"; body: string; created_at: string }[] }>(sql`
        select id, brand, subject, last_message_at, messages from creator.creator_threads(${h.creatorId})`);
      return {
        closedReason: null,
        threads: rows.map((r) => ({
          id: r.id, brand: (r.brand ?? "").trim() || "A brand", subject: r.subject, lastMessageAt: new Date(r.last_message_at).toISOString(),
          messages: r.messages.map((m) => ({ id: m.id, from: m.direction === "out" ? ("brand" as const) : ("creator" as const), body: m.body, at: new Date(m.created_at).toISOString(), masked: /\[(email|phone|link|messaging link|payment link|handle) hidden\]/.test(m.body) })),
        })),
      };
    });
  }

  async function reply(id: Identity, approachId: string, body: string) {
    await o.db.withSystem(async (tx) => {
      const h = await home(tx, id);
      if (!h.creatorId) throw new AppError("FORBIDDEN", h.closed ?? "Messages are closed.");
      const [a] = await tx.execute<{ reply_token: string; status: string }>(sql`select reply_token, status from creator.creator_thread_target(${h.creatorId}, ${approachId})`);
      if (!a) throw new AppError("NOT_FOUND", "Conversation not found");
      if (a.status !== "open") throw new AppError("CONFLICT", "This conversation is closed.");
      const masked = await maskForBrands(tx, { userId: id.userId, text: body, context: "creator_reply", contextId: approachId });
      await tx.execute(sql`select platform.approach_receive(${a.reply_token}, ${`portal:${randomUUID()}`}, ${hideContacts(masked.text)})`);
    });
    return threads(id);
  }

  return { threads, reply };
}

/**
 * Brand side (log only): contact details a brand writes in an Approach message are already removed by Approach; the
 * attempt is recorded so staff can see repeated off-platform asks. Nothing changes for the brand.
 */
export async function logBrandLeak(db: Db, o: { userId: string; workspaceId: string; approachId: string; text: string }): Promise<void> {
  const m = maskLeaks(o.text);
  if (m.kinds.length === 0) return;
  await db.withSystem((tx) => logLeak(tx, { actor: "brand", userId: o.userId, workspaceId: o.workspaceId, context: "approach_message", contextId: o.approachId, kinds: m.kinds, excerpt: m.text }));
}
