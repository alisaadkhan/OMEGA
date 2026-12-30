import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { loadOrder, viewerOf } from "./orders";
import type { Who } from "./deals";
import * as staff from "./staff-service";
import { escrowHarness, reasonOf } from "./test-fixtures";
import { workroom } from "./workroom";
import { ownReviews } from "../creator-portal/index";

const db = createTestDatabase();
beforeEach(async () => {
  await resetTables();
});
afterAll(() => db.close());

async function completedOrder() {
  const h = escrowHarness(db);
  const staffId = await h.staffer();
  await h.liveMoney(staffId);
  const { id, br, c } = await h.deliveredOrder(staffId, [1_000_000]);
  await h.deals.approve(br.who, id);
  const room = (w: Who) => db.withSystem(async (tx) => { const o = await loadOrder(tx, id, false); return workroom(tx, o, await viewerOf(tx, o, w), h.clock()); });
  return { h, staffId, id, br, c, room };
}

describe("double-blind deal reviews (0165)", () => {
  it("stay sealed until the window passes, then open on read and stay open", async () => {
    const { h, id, br, c, room } = await completedOrder();
    const member: Who = { brand: { ...br.b, role: "member" }, userId: br.b.userId };
    expect(await reasonOf(h.deals.review(member, id, 5, "Nice"))).toBe("role");
    await h.deals.review(br.who, id, 5, "On time, clear posts.");
    // A retry of the same review is not an error; a different one is.
    await h.deals.review(br.who, id, 5, "On time, clear posts.");
    expect(await reasonOf(h.deals.review(br.who, id, 3, "Changed"))).toBe("already");
    const sealed = (await room(c.who)).reviews;
    expect(sealed).toHaveLength(1);
    expect(sealed[0]).toMatchObject({ state: "pending_reveal", by: "brand" });
    expect(JSON.stringify(sealed)).not.toContain("On time");
    expect((await room(c.who)).actions).toEqual(expect.arrayContaining(["review"]));
    expect((await room(c.who)).actions).not.toContain("flag_review");
    expect((await h.deals.creatorReviews(br.b, c.creatorId)).count).toBe(0);
    // The database refuses an early reveal.
    await expect(ownerQuery(`update escrow.order_reviews set revealed_at = now() where order_id = '${id}'`)).rejects.toThrow(/both sides reviewed or the window passed/);

    h.later(14 * 24 - 1);
    expect((await room(c.who)).reviews[0]?.state).toBe("pending_reveal");
    h.later(2);
    expect((await room(c.who)).reviews[0]).toMatchObject({ state: "revealed", rating: 5, comment: "On time, clear posts." });
    expect(await ownerQuery(`select (revealed_at is not null) stamped from escrow.order_reviews where order_id = '${id}'`)).toEqual([{ stamped: true }]);
    expect(await h.deals.creatorReviews(br.b, c.creatorId)).toMatchObject({ count: 1, average: 5 });
    // The window has closed: the creator, who can now read the brand's review, cannot add one (security review, 30 Dec).
    expect((await room(c.who)).actions).not.toContain("review");
    expect(await reasonOf(h.deals.review(c.who, id, 1, "Late reply"))).toBe("review_window_closed");
    await expect(ownerQuery(`update escrow.order_reviews set revealed_at = null where order_id = '${id}'`)).rejects.toThrow(/never undone/);
    await expect(ownerQuery(`update escrow.order_reviews set rating = 1 where order_id = '${id}'`)).rejects.toThrow(/never edited/);
    await expect(ownerQuery(`update escrow.order_reviews set reveal_at = now() where order_id = '${id}'`)).rejects.toThrow(/never edited/);
    await expect(ownerQuery(`delete from escrow.order_reviews where order_id = '${id}'`)).rejects.toThrow();
  });

  it("the second review opens both at once; the brand gets an in-app notice (no email, no rating) when the creator goes first", async () => {
    const { h, id, br, c, room } = await completedOrder();
    await h.deals.review(c.who, id, 2, "Late feedback, call me 0300 1234567");
    const notes = await ownerQuery<{ title: string; body: string; email_status: string }>(`select title, body, email_status from wp.notifications where user_id = '${br.b.userId}' and kind = 'review_received'`);
    expect(notes).toEqual([{ title: "New review received", body: "Leave yours to reveal both now, or wait 14 days.", email_status: "skipped" }]);
    expect((await ownerQuery<{ status: string; comment: string }>(`select status, comment from escrow.order_reviews where order_id = '${id}'`))[0]).toMatchObject({ status: "flagged" });
    expect((await room(br.who)).reviews[0]?.state).toBe("pending_reveal");
    // The creator's own page shows the brand's review only once revealed; no reviews means a null average, never 0.
    const [acc] = await ownerQuery<{ id: string }>(`select id from creator.accounts where user_id = '${c.who.userId}'`);
    const own = () => db.withSystem((tx) => ownReviews(tx, acc?.id ?? ""));
    expect(await own()).toEqual({ count: 0, average: null, reviews: [] });
    await h.deals.review(br.who, id, 4, "");
    expect(await own()).toMatchObject({ count: 1, average: 4, reviews: [{ rating: 4 }] });
    const both = await room(br.who);
    expect(both.reviews.map((r) => r.state)).toEqual(["revealed", "revealed"]);
    const theirs = both.reviews.find((r) => !r.mine);
    expect(theirs?.state === "revealed" && theirs.comment).toContain("[phone hidden]");
    expect(both.actions).toEqual(expect.arrayContaining(["reply_review"]));
    // One reply each, masked; a contact attempt in it flags the review.
    await h.deals.replyToReview(br.who, id, "Thanks, email me at brand@example.com");
    expect(await reasonOf(h.deals.replyToReview(br.who, id, "Again"))).toBe("already");
    const after = (await room(c.who)).reviews.find((r) => r.mine);
    expect(after?.state === "revealed" && after.reply).not.toContain("brand@example.com");
  });

  it("reports and staff moderation: flagged stays shown, hidden disappears, restore needs a reason", async () => {
    const { h, staffId, id, br, c, room } = await completedOrder();
    await h.deals.review(br.who, id, 1, "Rude.");
    expect(await reasonOf(h.deals.flagReview(c.who, id, "abusive", ""))).toBe("no_review");
    await h.deals.review(c.who, id, 5, "Great brand.");
    await h.deals.flagReview(c.who, id, "abusive", "Not true");
    await h.deals.flagReview(c.who, id, "abusive", "Twice");
    expect(await ownerQuery(`select reason from escrow.review_flags`)).toEqual([{ reason: "abusive" }]);
    await expect(ownerQuery(`update escrow.review_flags set reason = 'other'`)).rejects.toThrow();
    const flagged = await db.withSystem((tx) => staff.listReviews(tx, "flagged", "brand"));
    expect(flagged).toHaveLength(1);
    expect(flagged[0]).toMatchObject({ by: "brand", status: "flagged", revealed: true, flags: [expect.objectContaining({ reason: "abusive", note: "Not true" })] });
    expect(await db.withSystem((tx) => staff.listReviews(tx, "flagged", "creator"))).toHaveLength(0);
    expect((await room(c.who)).reviews.find((r) => !r.mine)).toMatchObject({ state: "revealed", flagged: true });

    const reviewId = flagged[0]?.id ?? "";
    await db.withSystem((tx) => staff.moderateReview(tx, reviewId, "hide", "Abusive language", staffId, h.clock()));
    expect((await room(c.who)).reviews.filter((r) => !r.mine)).toEqual([]);
    expect((await h.deals.creatorReviews(br.b, c.creatorId)).count).toBe(0);
    await db.withSystem((tx) => staff.moderateReview(tx, reviewId, "show", "Checked again: allowed", staffId, h.clock()));
    expect((await h.deals.creatorReviews(br.b, c.creatorId)).count).toBe(1);
  });

  it("the brand profile shows only safe fields and creator reviews, and never lists a workspace without an order", async () => {
    const { h, id, br, c } = await completedOrder();
    const empty = await h.brand();
    await expect(h.deals.brandProfileOf(empty.b.workspaceId, null)).rejects.toThrow(/Brand not found/);
    expect(await h.deals.brandProfileOf(empty.b.workspaceId, empty.b.workspaceId)).toMatchObject({ reviewCount: 0, averageRating: null, completedDeals: 0 });

    await h.deals.review(c.who, id, 4, "Paid on time.");
    const before = await h.deals.brandProfileOf(br.b.workspaceId, null);
    expect(before).toMatchObject({ reviewCount: 0, averageRating: null, completedDeals: 1, confirmedDeposits: 1, paymentVerified: true, city: null, country: null });
    await h.deals.review(br.who, id, 5, "");
    const after = await h.deals.brandProfileOf(br.b.workspaceId, null);
    expect(after).toMatchObject({ reviewCount: 1, averageRating: 4, distribution: [0, 0, 0, 1, 0], reviews: [expect.objectContaining({ rating: 4, comment: "Paid on time." })] });
    const text = JSON.stringify(after);
    for (const leak of ["@", "IBFT", c.creatorId, br.b.userId]) expect(text).not.toContain(leak);

    // A protected minor's reviews never show.
    await ownerQuery(`update gcp.creators set is_minor = true where id = '${c.creatorId}'`);
    expect(await h.deals.brandProfileOf(br.b.workspaceId, null)).toMatchObject({ reviewCount: 0, reviews: [] });
  });
});
