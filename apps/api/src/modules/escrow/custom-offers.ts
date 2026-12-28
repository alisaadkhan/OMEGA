import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import type { createOfferSchema, CustomOffer, customOfferCreateSchema } from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import type { z } from "zod";
import { addEvent, creatorsOf, requireBrandManager, type BrandCtx, type Mask } from "./orders";
import { readPolicy, requireLiveMoney } from "./policy";

/**
 * Creator custom offers (scope C.4.7, 0162). A verified creator proposes terms in an open Approach conversation; the
 * brand declines it or accepts it, and accepting creates an ordinary order through the brand offer path in the same
 * transaction (commission, tax, masking, protected-minor and self-dealing checks all apply). No money moves here, the
 * creator still accepts the resulting order, and every step is closed while live money is off.
 */
type Row = {
  id: string; approach_id: string; creator_id: string; creator_name: string | null; brand: string | null; title: string; brief: string;
  amount_minor: string; due_days: number; revisions_allowed: number; status: CustomOffer["status"]; order_id: string | null; created_at: string; decided_at: string | null;
  brand_workspace_id: string;
};
const SELECT = sql`select o.id, o.approach_id, o.creator_id, c.display_name creator_name, w.name brand, o.title, o.brief, o.amount_minor::text amount_minor,
  o.due_days, o.revisions_allowed, o.status, o.order_id, o.created_at, o.decided_at, o.brand_workspace_id
  from escrow.custom_offers o join gcp.creators c on c.id = o.creator_id
  left join lateral (select n.name from escrow.brand_names(array[o.brand_workspace_id]) n) w on true`;
const toApi = (r: Row): CustomOffer => ({
  id: r.id, approachId: r.approach_id, creatorId: r.creator_id, creatorName: (r.creator_name ?? "").trim() || "Creator", brand: (r.brand ?? "").trim() || "A brand",
  title: r.title, brief: r.brief, amountMinor: Number(r.amount_minor), currency: "PKR", dueDays: r.due_days, revisionsAllowed: r.revisions_allowed,
  status: r.status, orderId: r.order_id, createdAt: new Date(r.created_at).toISOString(), decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
});

export function createCustomOffers(d: {
  db: Db;
  mask: Mask;
  now: () => Date;
  visibleToBrand: (b: BrandCtx, creatorId: string) => Promise<boolean>;
  createOfferIn: (tx: SystemTx, b: BrandCtx, input: z.output<typeof createOfferSchema>) => Promise<string>;
}) {
  const conflict = (message: string, reason: string) => new AppError("CONFLICT", message, { reason });
  const list = async (tx: SystemTx, where: ReturnType<typeof sql>) => ({
    liveMoney: (await readPolicy(tx)).live_money_enabled,
    offers: (await tx.execute<Row>(sql`${SELECT} where ${where} order by o.created_at desc limit 50`)).map(toApi),
  });
  const mineWhere = (ids: string[]) => (ids.length ? sql`o.creator_id in ${ids}` : sql`false`);

  /** The creator's offers, newest first. */
  async function creatorOffers(userId: string) {
    return d.db.withSystem(async (tx) => list(tx, mineWhere((await creatorsOf(tx, userId)).creatorIds)));
  }

  async function sendCustomOffer(userId: string, input: z.output<typeof customOfferCreateSchema>) {
    return d.db.withSystem(async (tx) => {
      await requireLiveMoney(tx);
      const mine = (await creatorsOf(tx, userId)).creatorIds;
      const [a] = await tx.execute<{ workspace_id: string; creator_id: string; status: string; protected_minor: boolean }>(sql`
        select a.workspace_id, a.creator_id, a.status, (c.is_minor and c.minor_override_by_staff_id is null) protected_minor
        from escrow.approach_for_offer(${input.approachId}) a join gcp.creators c on c.id = a.creator_id`);
      // A conversation of a creator profile this person has not verified looks the same as one that does not exist.
      if (!a || !mine.includes(a.creator_id)) throw new AppError("NOT_FOUND", "Conversation not found");
      if (a.protected_minor) throw new AppError("FORBIDDEN", "This creator's profile is protected: orders are closed.", { reason: "protected_minor" });
      if (a.status !== "open") throw conflict("This conversation is closed.", "closed");
      const say = (text: string) => d.mask(tx, { actor: "creator", userId, workspaceId: null, text, context: "order_message", contextId: input.approachId });
      try {
        await tx.execute(sql`insert into escrow.custom_offers (approach_id, brand_workspace_id, creator_id, created_by_user_id, title, brief, amount_minor, due_days, revisions_allowed)
          values (${input.approachId}, ${a.workspace_id}, ${a.creator_id}, ${userId}, ${await say(input.title)}, ${await say(input.brief)}, ${input.amountMinor}, ${input.dueDays}, ${input.revisionsAllowed})`);
      } catch (err) {
        if ((err as { cause?: { code?: string } }).cause?.code === "23505") throw conflict("You already have an open offer in this conversation. Withdraw it first.", "open_offer");
        throw err;
      }
      return list(tx, mineWhere(mine));
    });
  }

  /** Lock one offer; the caller decides who may see it. */
  const lock = async (tx: SystemTx, id: string) => (await tx.execute<Row>(sql`${SELECT} where o.id = ${id} for update of o`))[0];
  const decide = (tx: SystemTx, id: string, status: "withdrawn" | "declined" | "accepted", userId: string, orderId: string | null = null) =>
    tx.execute(sql`update escrow.custom_offers set status = ${status}, decided_by_user_id = ${userId}, decided_at = ${d.now().toISOString()}, order_id = ${orderId} where id = ${id}`);

  async function withdrawCustomOffer(userId: string, id: string) {
    return d.db.withSystem(async (tx) => {
      const mine = (await creatorsOf(tx, userId)).creatorIds;
      const o = await lock(tx, id);
      if (!o || !mine.includes(o.creator_id)) throw new AppError("NOT_FOUND", "Offer not found");
      if (o.status !== "sent") throw conflict(`This offer was already ${o.status}.`, "status");
      await decide(tx, id, "withdrawn", userId);
      return list(tx, mineWhere(mine));
    });
  }

  /** Offers creators sent to this brand team (optionally one conversation). Every member may read them. */
  async function brandOffers(b: BrandCtx, approachId: string | null) {
    return d.db.withSystem((tx) => list(tx, approachId ? sql`o.brand_workspace_id = ${b.workspaceId} and o.approach_id = ${approachId}` : sql`o.brand_workspace_id = ${b.workspaceId}`));
  }

  async function declineCustomOffer(b: BrandCtx, id: string) {
    requireBrandManager(b);
    return d.db.withSystem(async (tx) => {
      const o = await lock(tx, id);
      if (!o || o.brand_workspace_id !== b.workspaceId) throw new AppError("NOT_FOUND", "Offer not found");
      if (o.status !== "sent") throw conflict(`This offer was already ${o.status}.`, "status");
      await decide(tx, id, "declined", b.userId);
      return list(tx, sql`o.brand_workspace_id = ${b.workspaceId} and o.approach_id = ${o.approach_id}`);
    });
  }

  /** Accept: the order is created from exactly the creator's terms, in the same transaction, and sent to the creator. */
  async function acceptCustomOffer(b: BrandCtx, id: string): Promise<{ orderId: string }> {
    requireBrandManager(b);
    const [peek] = await d.db.withSystem((tx) => tx.execute<{ creator_id: string; brand_workspace_id: string }>(sql`select creator_id, brand_workspace_id from escrow.custom_offers where id = ${id}`));
    if (!peek || peek.brand_workspace_id !== b.workspaceId || !(await d.visibleToBrand(b, peek.creator_id))) throw new AppError("NOT_FOUND", "Offer not found");
    return d.db.withSystem(async (tx) => {
      const o = await lock(tx, id);
      if (!o || o.brand_workspace_id !== b.workspaceId) throw new AppError("NOT_FOUND", "Offer not found");
      if (o.status !== "sent") throw conflict(`This offer was already ${o.status}.`, "status");
      const due = new Date(d.now().getTime() + o.due_days * 86_400_000).toISOString().slice(0, 10);
      const orderId = await d.createOfferIn(tx, b, {
        creatorId: o.creator_id, title: o.title, brief: o.brief, usageRights: "", revisionsAllowed: o.revisions_allowed,
        milestones: [{ title: o.title, amountMinor: Number(o.amount_minor), dueDate: due }], acceptTerms: true,
      });
      await decide(tx, id, "accepted", b.userId, orderId);
      await addEvent(tx, { orderId, actor: "brand", actorId: b.userId, kind: "custom_offer_accepted", detail: { customOfferId: id } });
      return { orderId };
    });
  }

  return { creatorOffers, sendCustomOffer, withdrawCustomOffer, brandOffers, declineCustomOffer, acceptCustomOffer };
}
