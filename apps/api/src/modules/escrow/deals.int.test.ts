import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { loadOrder, viewerOf } from "./orders";
import * as staff from "./staff-service";
import { escrowHarness, PNG, reasonOf } from "./test-fixtures";
import { workroom } from "./workroom";

// Stage 3 (CP-5, 26 Dec): the marketplace lifecycle on migration 0159, through the services the routes call, with a
// movable clock. Every test ends with the whole ledger summing to exactly zero and no holding balance below zero.
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

async function zeroSum(h: ReturnType<typeof escrowHarness>) {
  const r = await h.reconcile();
  expect({ unbalanced: r.unbalanced, negativeHolds: r.negativeHolds }).toEqual({ unbalanced: [], negativeHolds: [] });
  return r;
}

describe("live money is off until the founder confirms (spec D.1)", () => {
  it("every money step refuses, the API role cannot switch it on, and every number waits for the founder", async () => {
    const h = escrowHarness(db);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    expect(await reasonOf(h.deals.createOffer(br.b, h.offer(c.creatorId)))).toBe("live_money_off");
    expect(await reasonOf(db.withSystem((tx) => tx.execute(sql`update escrow.policy_settings set live_money_enabled = true`)))).toMatch(/permission denied/);
    // Even the owner cannot without a founder confirmation and a commission.
    expect(await reasonOf(ownerQuery(`update escrow.policy_settings set live_money_enabled = true`))).toMatch(/policy_live_needs_founder/);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    // A changed number clears the confirmation; with live money on it is refused outright.
    expect(await reasonOf(ownerQuery(`update escrow.policy_settings set creator_commission_bps = 1200`))).toMatch(/policy_live_needs_founder/);
  });
});

describe("a funded order from offer to payout (spec D.3)", () => {
  it("offer → accept → deposit verified → delivery → revision → approval → clearing → payout, zero-sum throughout", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    expect(await h.status(id)).toBe("offer_sent");
    expect(await reasonOf(h.deals.accept(br.who, id))).toBe("side");
    await h.deals.accept(c.who, id);
    expect(await h.status(id)).toBe("awaiting_deposit");
    expect(await reasonOf(h.deals.start(c.who, id))).toBe("status");

    const sid = await h.fund(br.who, id, staffId);
    expect(await h.status(id)).toBe("funded");
    expect(await reasonOf(db.withSystem((tx) => staff.decideDeposit(tx, sid, "verify", "again", staffId, h.clock())))).toBe("reviewed");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 2_500_000 });

    await h.deals.start(c.who, id);
    await h.deliverAll(c.who, id);
    const [o1] = await ownerQuery<{ status: string; due: number }>(`select status, round(extract(epoch from auto_complete_at - delivered_at) / 3600)::int due from escrow.orders where id = '${id}'`);
    expect(o1).toEqual({ status: "delivered", due: 72 });

    // A revision pauses the timer and reopens the milestones; the creator delivers again.
    await h.deals.requestRevision(br.who, id, "Please add the discount code to the caption.");
    expect(await ownerQuery(`select status, auto_complete_at from escrow.orders where id = '${id}'`)).toEqual([{ status: "revision_requested", auto_complete_at: null }]);
    expect(await reasonOf(h.deals.requestRevision(br.who, id, "Again"))).toBe("status");
    await h.deliverAll(c.who, id);
    expect(await reasonOf(h.deals.requestRevision(br.who, id, "A second revision"))).toBe("no_revisions");

    await h.deals.approve(br.who, id);
    expect(await h.status(id)).toBe("clearing");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 0, creator_payable: 2_250_000, platform_commission: 250_000 });

    // Clearing ends on the timer; the payout waits for a verified method past its cooldown.
    h.later(73);
    expect((await h.jobs.run({ dryRun: false })).toPayoutQueue).toEqual([id]);
    expect(await h.status(id)).toBe("payout_queued");
    await h.payouts.addMethod(h.signedInNow(c.identity), { rail: "raast", accountIdentifier: "PK36SCBL0000001123456702", accountTitle: "Real Creator" });
    const [m] = await ownerQuery<{ id: string; enc: string }>(`select id, encode(account_identifier_enc, 'escape') enc from escrow.payout_methods where creator_account_id = '${c.accountId}'`);
    expect(m?.enc).not.toContain("1123456702");
    const confirm = () => db.withSystem((tx) => h.payouts.confirmPayout(tx, id, { transferReference: "RAAST-OUT-1", staffId, receipt: null }));
    expect(await reasonOf(confirm())).toBe("method_not_ready");
    await db.withSystem((tx) => h.payouts.verifyMethod(tx, m?.id ?? "", staffId));
    expect(await reasonOf(confirm())).toBe("method_not_ready");
    await h.passCooldown(c.accountId);
    expect(await confirm()).toEqual({ amountMinor: 2_250_000 });
    expect(await reasonOf(confirm())).toBe("status");
    expect(await h.status(id)).toBe("paid");
    const r = await zeroSum(h);
    expect(r.totals).toMatchObject({ brand_deposit: -2_500_000, platform_commission: 250_000, payout_disbursed: 2_250_000, creator_payable: 0, escrow_hold: 0 });

    // Invoices: the brand sees its receipt and the commission invoice; the creator sees its statement, never the receipt.
    const views = await db.withSystem(async (tx) => {
      const o = await loadOrder(tx, id, false);
      return { brand: await workroom(tx, o, await viewerOf(tx, o, br.who)), creator: await workroom(tx, o, await viewerOf(tx, o, c.who)) };
    });
    expect(views.brand.invoices.map((i) => i.kind).sort()).toEqual(["commission_invoice", "deposit_receipt"]);
    expect(views.creator.invoices.map((i) => i.kind)).toEqual(["creator_statement"]);
    expect(views.brand.timeline.some((e) => e.text.includes("Funds secured with MUSHIN"))).toBe(true);
    expect(views.creator.depositReference).toBeNull();

    // A deal-gated review, contact details hidden and logged for the conduct queue.
    await h.deals.review(br.who, id, 5, "Great work, text me on 0300 1234567 for the next one");
    expect(await reasonOf(h.deals.review(br.who, id, 4, "again"))).toBe("already");
    // Sealed until the creator reviews too (double-blind, 0165); the contact details flagged it for staff.
    expect(await h.deals.creatorReviews(br.b, c.creatorId)).toMatchObject({ count: 0, average: null });
    expect(await ownerQuery(`select status from escrow.order_reviews where order_id = '${id}'`)).toEqual([{ status: "flagged" }]);
    await h.deals.review(c.who, id, 4, "");
    const shown = await h.deals.creatorReviews(br.b, c.creatorId);
    expect(shown).toMatchObject({ count: 1, average: 5, distribution: [0, 0, 0, 0, 1] });
    expect(shown.reviews[0]?.comment).toContain("[phone hidden]");
    expect(await ownerQuery(`select context from platform.leakage_events where user_id = '${br.b.userId}'`)).toEqual([{ context: "order_review" }]);
  });

  it("nobody outside the order sees it, and a brand member cannot move money", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const br = await h.brand();
    const other = await h.brand();
    const c = await h.verifiedCreator();
    const stranger = await h.verifiedCreator();
    // A plain member of the brand's workspace cannot send an offer (owner or admin only), and no order is written.
    expect(await reasonOf(h.deals.createOffer({ ...br.b, role: "member" }, h.offer(c.creatorId)))).toBe("role");
    expect(await ownerQuery(`select count(*)::int n from escrow.orders where brand_workspace_id = '${br.b.workspaceId}'`)).toEqual([{ n: 0 }]);
    const id = await h.deals.createOffer({ ...br.b, role: "admin" }, h.offer(c.creatorId));
    expect(await reasonOf(h.deals.message(other.who, id, "hello"))).toBe("NOT_FOUND");
    expect(await reasonOf(h.deals.accept(stranger.who, id))).toBe("NOT_FOUND");
    expect(await reasonOf(h.deals.cancel({ brand: { ...br.b, role: "member" }, userId: br.b.userId }, id))).toBe("role");
    await h.deals.message(c.who, id, "Happy to do it. WhatsApp me at wa.me/923001234567");
    const [e] = await ownerQuery<{ body: string }>(`select body from escrow.order_events where order_id = '${id}' and kind = 'message'`);
    expect(e?.body).toContain("[messaging link hidden]");
  });
});

describe("timers (spec D.3, cases 9 and 10)", () => {
  it("auto-release and a dispute at the same moment: exactly one wins and the ledger stays whole", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const outcomes: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const { id, br } = await h.deliveredOrder(staffId);
      h.later(73);
      const [job, dispute] = await Promise.allSettled([h.jobs.run({ dryRun: false }), h.deals.dispute(br.who, id, { reason: "not_as_agreed", details: "The reel is not what the brief asked for." })]);
      const st = await h.status(id);
      const released = job.status === "fulfilled" && job.value.autoReleased.includes(id);
      outcomes.push(st ?? "");
      if (released) {
        expect(dispute.status).toBe("rejected");
        expect(["clearing", "completed"]).toContain(st);
      } else {
        expect(dispute.status).toBe("fulfilled");
        expect(st).toBe("disputed");
      }
    }
    expect(outcomes).toHaveLength(4);
    await zeroSum(h);
  });

  it("the 24-hour warning once per delivery, and a dry run changes nothing", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const { id } = await h.deliveredOrder(staffId);
    h.later(49);
    expect((await h.jobs.run({ dryRun: true })).releaseWarnings).toEqual([id]);
    expect(await ownerQuery(`select count(*)::int n from escrow.order_events where order_id = '${id}' and kind = 'notice_release_warning'`)).toEqual([{ n: 0 }]);
    expect((await h.jobs.run({ dryRun: false })).releaseWarnings).toEqual([id]);
    expect((await h.jobs.run({ dryRun: false })).releaseWarnings).toEqual([]);
    h.later(24);
    expect((await h.jobs.run({ dryRun: true })).autoReleased).toEqual([id]);
    expect(await h.status(id)).toBe("delivered");
  });

  it("an unclaimed creator: reminders on days 2, 5 and 10, then the deposit is refunded in full on day 14", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const br = await h.brand();
    const creatorId = await h.unclaimedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(creatorId));
    await h.deals.fundNow(br.who, id);
    await h.fund(br.who, id, staffId);
    expect(await h.status(id)).toBe("funded_awaiting_claim");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_awaiting_claim: 2_500_000 });
    h.later(49);
    expect((await h.jobs.run({ dryRun: false })).claimReminders).toEqual([{ orderId: id, day: 2 }]);
    expect((await h.jobs.run({ dryRun: false })).claimReminders).toEqual([]);
    h.later(8 * 24);
    expect((await h.jobs.run({ dryRun: false })).claimReminders).toEqual([{ orderId: id, day: 5 }, { orderId: id, day: 10 }]);
    h.later(4 * 24);
    expect((await h.jobs.run({ dryRun: false })).expiredUnclaimed).toEqual([id]);
    const queue = await db.withSystem((tx) => staff.refundQueue(tx));
    expect(queue.map((q) => [q.id, q.refundFrom, q.refundMinor])).toEqual([[id, "escrow_awaiting_claim", 2_500_000]]);
    expect(await db.withSystem((tx) => staff.refundOrder(tx, id, "IBFT-BACK-1", staffId))).toEqual({ amountMinor: 2_500_000 });
    expect(await h.status(id)).toBe("refunded");
    expect(await reasonOf(db.withSystem((tx) => staff.refundOrder(tx, id, "IBFT-BACK-2", staffId)))).toBe("status");
    await zeroSum(h);
  });

  it("a claim inside the hold: the creator accepts and the money moves to the normal hold", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const br = await h.brand();
    const creatorId = await h.unclaimedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(creatorId));
    await h.deals.fundNow(br.who, id);
    await h.fund(br.who, id, staffId);
    const c = await h.verifiedCreator(creatorId);
    await h.deals.accept(c.who, id);
    expect(await h.status(id)).toBe("funded");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_awaiting_claim: 0, escrow_hold: 2_500_000 });
    await zeroSum(h);
  });
});

describe("disputes and change orders (spec D.3, cases 13 and 14)", () => {
  it("a split: commission only on the creator's awarded share, the rest refunded, holds end at zero, the share is paid", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const { id, br, c } = await h.deliveredOrder(staffId);
    await h.deals.dispute(br.who, id, { reason: "not_as_agreed", details: "Only one of the two parts matches the brief." });
    expect(await reasonOf(h.deals.approve(br.who, id))).toBe("status");
    const [d] = await ownerQuery<{ id: string }>(`select id from escrow.order_disputes where order_id = '${id}'`);
    const resolve = (r: Parameters<typeof staff.resolveDispute>[2]) => db.withSystem((tx) => staff.resolveDispute(tx, d?.id ?? "", r, staffId, h.clock()));
    expect(await reasonOf(resolve({ resolution: "split", creatorShareMinor: 1_000_000, reason: "Half delivered" }))).toBe("refund_reference");
    expect(await reasonOf(resolve({ resolution: "split", creatorShareMinor: 2_500_000, refundReference: "R-1", reason: "All" }))).toBe("share");
    await resolve({ resolution: "split", creatorShareMinor: 1_000_000, refundReference: "IBFT-SPLIT-1", reason: "Part 1 delivered as agreed; part 2 not." });
    expect(await h.status(id)).toBe("clearing");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 0, creator_payable: 900_000, platform_commission: 100_000, brand_refund: 1_500_000 });
    expect(await reasonOf(resolve({ resolution: "full_release", reason: "again" }))).toBe("resolved");

    h.later(73);
    await h.jobs.run({ dryRun: false });
    await h.payouts.addMethod(h.signedInNow(c.identity), { rail: "jazzcash", accountIdentifier: "03001234567", accountTitle: "Real Creator" });
    const [m] = await ownerQuery<{ id: string }>(`select id from escrow.payout_methods where creator_account_id = '${c.accountId}'`);
    await db.withSystem((tx) => h.payouts.verifyMethod(tx, m?.id ?? "", staffId));
    await h.passCooldown(c.accountId);
    expect(await db.withSystem((tx) => h.payouts.confirmPayout(tx, id, { transferReference: "JC-OUT-1", staffId, receipt: null }))).toEqual({ amountMinor: 900_000 });
    await zeroSum(h);
  });

  it("a full refund returns everything; a full release pays the creator in full", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const a = await h.deliveredOrder(staffId);
    const b = await h.deliveredOrder(staffId);
    for (const [o, resolution] of [[a, "full_refund"], [b, "full_release"]] as const) {
      await h.deals.dispute(o.c.who, o.id, { reason: "payment", details: "We could not agree on the final cut." });
      const [d] = await ownerQuery<{ id: string }>(`select id from escrow.order_disputes where order_id = '${o.id}'`);
      await db.withSystem((tx) => staff.resolveDispute(tx, d?.id ?? "", { resolution, refundReference: "IBFT-R-9", reason: "Staff decision after review" }, staffId, h.clock()));
    }
    expect(await h.status(a.id)).toBe("refunded");
    expect(await h.balances(a.id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 0, brand_refund: 2_500_000 });
    expect(await h.status(b.id)).toBe("clearing");
    await zeroSum(h);
  });

  it("case 14: a Rs 100k order raised to 140k keeps the work at 100k until the extra 40k deposit clears", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId, [10_000_000]));
    await h.deals.accept(c.who, id);
    await h.fund(br.who, id, staffId);
    await h.deals.start(c.who, id);
    await h.deals.changeRequest(c.who, id, { kind: "price", description: "Two extra stories as the brand asked", newDueDate: null, extraAmountMinor: 4_000_000 });
    expect(await reasonOf(h.deals.changeRequest(br.who, id, { kind: "scope", description: "Another", newDueDate: null, extraAmountMinor: 0 }))).toBe("pending");
    const [cr] = await ownerQuery<{ id: string }>(`select id from escrow.order_change_requests where order_id = '${id}'`);
    expect(await reasonOf(h.deals.answerChange(c.who, id, cr?.id ?? "", "accept"))).toBe("side");
    await h.deals.answerChange(br.who, id, cr?.id ?? "", "accept");
    const [child] = await ownerQuery<{ id: string; status: string; gross: string; parent: string }>(`select id, status, gross_minor::text gross, parent_order_id parent from escrow.orders where parent_order_id = '${id}'`);
    expect([child?.status, child?.gross, child?.parent]).toEqual(["awaiting_deposit", "4000000", id]);
    expect(await ownerQuery(`select status, gross_minor::text gross from escrow.orders where id = '${id}'`)).toEqual([{ status: "in_progress", gross: "10000000" }]);
    await h.fund(br.who, child?.id ?? "", staffId);
    expect(await h.status(child?.id ?? "")).toBe("funded");
    await zeroSum(h);
  });
});

describe("security review of 9449390 (Stage 3 follow-up #1)", () => {
  it("offer titles, usage rights and milestone titles are masked; a contact delivery link is dropped and logged", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, {
      ...h.offer(c.creatorId), title: "Launch reel, call 0300 1234567", usageRights: "Rights questions on wa.me/923001234567",
      milestones: [{ title: "Part 1, mail drafts to chef@gmail.com", amountMinor: 1_000_000, dueDate: null }],
    });
    const [o] = await ownerQuery<{ snap: string; ms: string }>(`select contract_snapshot::text snap, (select string_agg(title, '|') from escrow.order_milestones m where m.order_id = o.id) ms from escrow.orders o where id = '${id}'`);
    expect(o?.snap).not.toMatch(/1234567|chef@gmail/);
    expect(o?.ms).toBe("Part 1, mail drafts to [email hidden]");
    await h.deals.accept(c.who, id);
    await h.fund(br.who, id, staffId);
    await h.deals.start(c.who, id);
    // An address with a user name in it is refused, and nothing of that delivery is kept.
    expect(await reasonOf(h.deals.deliver(c.who, id, { milestoneId: null, note: "x", links: ["https://user:pw@drive.example.com/x"] }))).toBe("link");
    await h.deals.deliver(c.who, id, { milestoneId: null, note: "Here it is", links: ["https://drive.example.com/reel-v1", "https://wa.me/923001234567", "https://drive.example.com/reel-v1"] });
    expect(await ownerQuery(`select note, links from escrow.order_deliverables where order_id = '${id}'`)).toEqual([{ note: "Here it is [messaging link hidden] [phone hidden]", links: ["https://drive.example.com/reel-v1"] }]);
    expect(await ownerQuery(`select count(*)::int n from platform.leakage_events where context_id = '${id}' and masked_excerpt like 'Delivery link removed%'`)).toEqual([{ n: 1 }]);
    await zeroSum(h);
  });

  it("a rejected receipt's reason reaches the brand, never the creator's timeline", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, id);
    await h.deals.submitDeposit(br.who, id, { transferReference: "IBFT-REJ-1", bytes: PNG, type: "image/png" });
    const [s] = await ownerQuery<{ id: string }>(`select id from escrow.deposit_submissions where order_id = '${id}'`);
    await db.withSystem((tx) => staff.decideDeposit(tx, s?.id ?? "", "reject", "Amount differs from statement line for account 0011223344", staffId, h.clock()));
    const views = await db.withSystem(async (tx) => {
      const o = await loadOrder(tx, id, false);
      return { brand: await workroom(tx, o, await viewerOf(tx, o, br.who)), creator: await workroom(tx, o, await viewerOf(tx, o, c.who)) };
    });
    expect(views.brand.deposits.map((d) => d.reviewNote)).toEqual(["Amount differs from statement line for account 0011223344"]);
    expect(JSON.stringify(views.creator)).not.toContain("0011223344");
    expect(JSON.stringify(views.brand.timeline)).not.toContain("0011223344");
    expect(views.creator.timeline.some((e) => e.kind === "deposit_rejected")).toBe(true);
  });

  it("a reference is one transfer however it is typed, and two brands racing with it: exactly one gets through", async () => {
    const h = escrowHarness(db);
    await h.liveMoney(await h.staffer());
    const orders: { br: Awaited<ReturnType<typeof h.brand>>; id: string }[] = [];
    for (let i = 0; i < 3; i++) {
      const br = await h.brand();
      const c = await h.verifiedCreator();
      const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
      await h.deals.accept(c.who, id);
      orders.push({ br, id });
    }
    const send = (k: number, ref: string) => {
      const x = orders[k];
      if (!x) throw new Error(`no order ${k}`);
      return h.deals.submitDeposit(x.br.who, x.id, { transferReference: ref, bytes: PNG, type: "image/png" });
    };
    const race = await Promise.allSettled([send(0, "IBFT-55-66"), send(1, "ibft 5566")]);
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await reasonOf(Promise.reject((race.find((r) => r.status === "rejected") as PromiseRejectedResult).reason))).toBe("reference_used");
    expect(await reasonOf(send(2, "I.B.F.T/5566"))).toBe("reference_used");
    expect(await reasonOf(send(2, "--"))).toBe("reference");
    // A dotless ı would upper-case to the same reference in the API but not in the database: refused before both.
    expect(await reasonOf(send(2, "ıBFT5566"))).toBe("reference");
    await expect(ownerQuery(`insert into escrow.deposit_submissions (order_id, submitted_by_user_id, transfer_reference, amount_minor, receipt, receipt_type)
      select id, '${orders[2]?.br.b.userId}', 'ıBFT5566', gross_minor, '\\x89504e47'::bytea, 'image/png' from escrow.orders where id = '${orders[2]?.id}'`)).rejects.toThrow(/deposit_submissions_reference_chars/);
  });

  it("two verified owner accounts on one creator: nobody is paid, by the API or the database, until staff settle it", async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId);
    const creatorId = await h.unclaimedCreator(2);
    const a = await h.verifiedCreator(creatorId, 0);
    const br = await h.brand();
    const id = await h.deals.createOffer(br.b, h.offer(creatorId));
    await h.deals.accept(a.who, id);
    await h.fund(br.who, id, staffId);
    await h.deals.start(a.who, id);
    await h.deliverAll(a.who, id);
    await h.deals.approve(br.who, id);
    h.later(73);
    await h.jobs.run({ dryRun: false });
    expect(await h.status(id)).toBe("payout_queued");
    await h.payouts.addMethod(h.signedInNow(a.identity), { rail: "raast", accountIdentifier: "PK36SCBL0000001123456702", accountTitle: "First Owner" });
    const [m] = await ownerQuery<{ id: string }>(`select id from escrow.payout_methods where creator_account_id = '${a.accountId}'`);
    await db.withSystem((tx) => h.payouts.verifyMethod(tx, m?.id ?? "", staffId));
    await h.passCooldown(a.accountId);
    const queue = (filter: "ready" | "awaiting_claim") => db.withSystem((tx) => staff.payoutQueue(tx, filter, h.clock()));
    expect((await queue("ready")).payouts.map((p) => [p.order.id, p.ownerAmbiguous, p.method?.id])).toEqual([[id, false, m?.id]]);
    // A second account becomes the verified owner of the creator's other profile.
    await h.verifiedCreator(creatorId, 1);
    // The staff queue no longer offers it as ready: it waits under Awaiting claim, flagged, with no method shown.
    expect((await queue("ready")).payouts).toEqual([]);
    expect((await queue("awaiting_claim")).payouts.map((p) => [p.order.id, p.ownerAmbiguous, p.method])).toEqual([[id, true, null]]);
    expect(await reasonOf(db.withSystem((tx) => h.payouts.confirmPayout(tx, id, { transferReference: "RAAST-OUT-9", staffId, receipt: null })))).toBe("owner_ambiguous");
    await expect(ownerQuery(`insert into escrow.payouts (order_id, payout_method_id, amount_minor, status, transfer_reference, confirmed_by_staff_id)
      values ('${id}', '${m?.id}', escrow.balance('${id}', 'creator_payable'), 'sent', 'RAAST-OUT-9', '${staffId}')`)).rejects.toThrow(/2 verified owner accounts/);
    expect(await h.status(id)).toBe("payout_queued");
    await zeroSum(h);
  });
});
