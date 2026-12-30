import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { loadOrder, viewerOf } from "./orders";
import { escrowHarness, reasonOf } from "./test-fixtures";
import { workroom } from "./workroom";

const db = createTestDatabase();
beforeEach(async () => {
  await resetTables();
});
afterAll(() => db.close());

/** An open Approach conversation between a brand team and a catalogue creator (as Approach writes it). */
async function conversation(workspaceId: string, creatorId: string, userId: string): Promise<string> {
  const token = randomUUID().replace(/-/g, "").slice(0, 24);
  const [a] = await ownerQuery<{ id: string }>(`insert into wp.approaches (workspace_id, creator_id, requested_by, reply_token, subject)
    values ('${workspaceId}', '${creatorId}', '${userId}', '${token}', 'Launch collaboration') returning id`);
  return a?.id ?? "";
}
const terms = (approachId: string) => ({ approachId, title: "Two reels for the launch", brief: "Two reels and one story, call me on 0300 1234567 for details.", amountMinor: 3_000_000, dueDays: 10, revisionsAllowed: 2 });

describe("creator custom offers (scope C.4.7, 0162)", () => {
  it("are closed while live money is off", async () => {
    const h = escrowHarness(db);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const approach = await conversation(br.b.workspaceId, c.creatorId, br.b.userId);
    expect(await reasonOf(h.deals.sendCustomOffer(c.userId, terms(approach)))).toBe("live_money_off");
  });

  it("a creator proposes, the brand accepts once, and an ordinary order waits for the creator's acceptance", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const br = await h.brand();
    const other = await h.brand();
    const c = await h.verifiedCreator();
    const stranger = await h.verifiedCreator();
    const approach = await conversation(br.b.workspaceId, c.creatorId, br.b.userId);

    // Only the verified creator of this conversation may propose; a stranger's attempt looks like a missing conversation.
    await expect(h.deals.sendCustomOffer(stranger.userId, terms(approach))).rejects.toThrow(/Conversation not found/);
    const sent = await h.deals.sendCustomOffer(c.userId, terms(approach));
    expect(sent.offers).toHaveLength(1);
    const offer = sent.offers[0];
    expect(offer?.brief).not.toContain("1234567"); // contact details masked like any order text
    expect(offer).toMatchObject({ status: "sent", amountMinor: 3_000_000, dueDays: 10, revisionsAllowed: 2, orderId: null });
    expect(await reasonOf(h.deals.sendCustomOffer(c.userId, terms(approach)))).toBe("open_offer");

    // The brand team sees it; another team does not, and a plain member cannot accept.
    expect((await h.deals.brandOffers(br.b, approach)).offers.map((o) => o.id)).toEqual([offer?.id]);
    expect((await h.deals.brandOffers(other.b, null)).offers).toEqual([]);
    expect(await reasonOf(h.deals.acceptCustomOffer({ ...br.b, role: "member" }, offer?.id ?? ""))).toBe("role");
    await expect(h.deals.acceptCustomOffer(other.b, offer?.id ?? "")).rejects.toThrow(/Offer not found/);

    const { orderId } = await h.deals.acceptCustomOffer(br.b, offer?.id ?? "");
    expect(await h.status(orderId)).toBe("offer_sent");
    const [o] = await ownerQuery<{ gross_minor: string; revisions_allowed: number; title: string }>(
      `select gross_minor::text, revisions_allowed, contract_snapshot->>'title' title from escrow.orders where id = '${orderId}'`);
    expect(o).toEqual({ gross_minor: "3000000", revisions_allowed: 2, title: "Two reels for the launch" });
    expect(await ownerQuery(`select 1 from escrow.order_events where order_id = '${orderId}' and kind = 'custom_offer_accepted' and detail->>'customOfferId' = '${offer?.id}'`)).toHaveLength(1);
    expect(await reasonOf(h.deals.acceptCustomOffer(br.b, offer?.id ?? ""))).toBe("status");
    expect((await h.deals.creatorOffers(c.userId)).offers[0]).toMatchObject({ status: "accepted", orderId });

    // The creator still accepts the order itself, as for any brand offer.
    await h.deals.accept(c.who, orderId);
    expect(await h.status(orderId)).toBe("awaiting_deposit");

    // The database refuses to edit or re-decide an offer.
    await expect(ownerQuery(`update escrow.custom_offers set amount_minor = 1 where id = '${offer?.id}'`)).rejects.toThrow(/never edited/);
    await expect(ownerQuery(`update escrow.custom_offers set status = 'declined' where id = '${offer?.id}'`)).rejects.toThrow(/already accepted/);
  });

  it("the creator withdraws, the brand declines, and a decided offer stays decided", async () => {
    const h = escrowHarness(db);
    await h.liveMoney(await h.staffer(), 1000, 0);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const approach = await conversation(br.b.workspaceId, c.creatorId, br.b.userId);
    const first = (await h.deals.sendCustomOffer(c.userId, terms(approach))).offers[0]?.id ?? "";
    expect((await h.deals.withdrawCustomOffer(c.userId, first)).offers[0]).toMatchObject({ id: first, status: "withdrawn" });
    const second = (await h.deals.sendCustomOffer(c.userId, terms(approach))).offers[0]?.id ?? "";
    expect((await h.deals.declineCustomOffer(br.b, second)).offers.find((x) => x.id === second)?.status).toBe("declined");
    expect(await reasonOf(h.deals.withdrawCustomOffer(c.userId, second))).toBe("status");
    expect(await reasonOf(h.deals.acceptCustomOffer(br.b, second))).toBe("status");
    expect(await ownerQuery(`select 1 from escrow.orders where brand_workspace_id = '${br.b.workspaceId}'`)).toHaveLength(0);
  });
});

describe("creator replies to a brand review (scope C.4.6, 0162)", () => {
  it("once, in public, masked; never edited; only the creator; shown in the workroom and on the profile", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId, [1_000_000]));
    await h.deals.accept(c.who, id);
    await h.fund(br.who, id, staffId);
    await h.deals.start(c.who, id);
    await h.deliverAll(c.who, id);
    await h.deals.approve(br.who, id);

    expect(await reasonOf(h.deals.replyToReview(c.who, id, "Thank you!"))).toBe("no_review");
    await h.deals.review(br.who, id, 5, "Great reels, on time.");
    const room = async (w: typeof c.who) => db.withSystem(async (tx) => { const o = await loadOrder(tx, id, false); return workroom(tx, o, await viewerOf(tx, o, w)); });
    // Double-blind (0165): sealed for the creator until they review too (or the window passes); no reply before that.
    expect((await room(c.who)).reviews).toEqual([expect.objectContaining({ state: "pending_reveal", by: "brand", mine: false })]);
    expect((await room(c.who)).reviews[0]).not.toHaveProperty("rating");
    expect((await room(br.who)).reviews[0]).toMatchObject({ state: "waiting_for_other_side", rating: 5 });
    expect(await reasonOf(h.deals.replyToReview(c.who, id, "Too early"))).toBe("sealed");
    expect((await h.deals.creatorReviews(br.b, c.creatorId)).count).toBe(0);
    await h.deals.review(c.who, id, 4, "Clear brief, quick approval.");
    const both = await room(c.who);
    expect(both.reviews.map((r) => r.state)).toEqual(["revealed", "revealed"]);
    expect(both.actions).toContain("reply_review");
    await h.deals.replyToReview(c.who, id, "Thank you, message me at me@example.com for the next one.");
    const after = await room(c.who);
    expect(after.actions).not.toContain("reply_review");
    const theirs = after.reviews.find((r) => r.by === "brand");
    const reply = theirs?.state === "revealed" ? (theirs.reply ?? "") : "";
    expect(reply).toMatch(/^Thank you/);
    expect(reply).not.toContain("me@example.com");
    expect(await reasonOf(h.deals.replyToReview(c.who, id, "Changed my mind"))).toBe("already");
    expect((await h.deals.creatorReviews(br.b, c.creatorId)).reviews[0]?.reply).toBe(reply);
    await expect(ownerQuery(`update escrow.order_reviews set reply = 'edited' where order_id = '${id}' and reviewer_role = 'brand'`)).rejects.toThrow(/never edited/);
    // Since 0165 the brand answers the creator's review once too.
    await h.deals.replyToReview(br.who, id, "Thanks for the smooth work.");
    expect(await reasonOf(h.deals.replyToReview(br.who, id, "Again"))).toBe("already");
  });
});
