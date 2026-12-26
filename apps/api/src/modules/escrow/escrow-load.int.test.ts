import { performance } from "node:perf_hooks";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import * as staff from "./staff-service";
import { escrowHarness, reasonOf } from "./test-fixtures";

// Stage 4 (CP-7, scope 19.2 / 19.3): the marketplace money path under concurrency, on the disposable cluster only.
// ORDERS orders run offer → payout, CONCURRENCY at a time, then the same action is sent twice at the same moment.
// Timings are service + database (no HTTP, no provider, no email) and are printed as one JSON line per test.
const ORDERS = Number(process.env.ESCROW_LOAD_ORDERS ?? 40);
const CONCURRENCY = Number(process.env.ESCROW_LOAD_CONCURRENCY ?? 10);
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] ?? 0;

describe("escrow under concurrency (Stage 4)", () => {
  it(`${ORDERS} orders from offer to payout, ${CONCURRENCY} at a time: every order paid once and the ledger whole`, { timeout: 600_000 }, async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const brands = await Promise.all(Array.from({ length: 5 }, () => h.brand()));
    const creators = await Promise.all(Array.from({ length: 5 }, () => h.verifiedCreator()));
    const steps: Record<string, number[]> = {};
    const timed = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
      const t0 = performance.now();
      const r = await run();
      (steps[name] ??= []).push(performance.now() - t0);
      return r;
    };
    const ids: string[] = [];
    const t0 = performance.now();
    for (let start = 0; start < ORDERS; start += CONCURRENCY) {
      ids.push(...(await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ORDERS - start) }, async (_, k) => {
        const i = start + k;
        const br = brands[i % brands.length] ?? brands[0];
        const c = creators[i % creators.length] ?? creators[0];
        if (!br || !c) throw new Error("fixtures missing");
        const id = await timed("offer", () => h.deals.createOffer(br.b, h.offer(c.creatorId)));
        await timed("accept", () => h.deals.accept(c.who, id));
        await timed("deposit+verify", () => h.fund(br.who, id, staffId));
        await timed("start", () => h.deals.start(c.who, id));
        await timed("deliver (2 milestones)", () => h.deliverAll(c.who, id));
        await timed("approve", () => h.deals.approve(br.who, id));
        return id;
      }))));
    }
    h.later(73);
    // A timer run moves at most 500 orders of each kind (oldest first); the next run, 5 minutes later, takes the rest.
    const queued: string[] = [];
    let timerRuns = 0;
    for (let more = true; more; timerRuns++) {
      const r = await timed("timers (one run)", () => h.jobs.run({ dryRun: false }));
      queued.push(...r.toPayoutQueue);
      more = r.toPayoutQueue.length > 0;
    }
    expect([...queued].sort()).toEqual([...ids].sort());
    for (const c of creators) {
      await h.payouts.addMethod(h.signedInNow(c.identity), { rail: "raast", accountIdentifier: "PK36SCBL0000001123456702", accountTitle: "Load Creator" });
      const [m] = await ownerQuery<{ id: string }>(`select id from escrow.payout_methods where creator_account_id = '${c.accountId}' and revoked_at is null`);
      await db.withSystem((tx) => h.payouts.verifyMethod(tx, m?.id ?? "", staffId));
      await h.passCooldown(c.accountId);
    }
    await Promise.all(ids.map((id, i) => timed("payout confirm", () => db.withSystem((tx) => h.payouts.confirmPayout(tx, id, { transferReference: `RAAST-LOAD-${i + 1}`, staffId, receipt: null })))));
    const wall = (performance.now() - t0) / 1000;
    const queue = await timed("staff payout queue (paid)", () => db.withSystem((tx) => staff.payoutQueue(tx, "paid", h.clock())));

    expect(await ownerQuery(`select status, count(*)::int n from escrow.orders group by status`)).toEqual([{ status: "paid", n: ORDERS }]);
    expect(await ownerQuery(`select count(*)::int payouts, count(distinct order_id)::int orders from escrow.payouts`)).toEqual([{ payouts: ORDERS, orders: ORDERS }]);
    // Every order has the same postings once: deposit, release, payout (no duplicate from any concurrent step).
    expect(await ownerQuery(`select n, count(*)::int orders from (select order_id, count(*)::int n from escrow.ledger_postings group by order_id) x group by n`)).toEqual([{ n: 3, orders: ORDERS }]);
    const r = await h.reconcile();
    expect({ unbalanced: r.unbalanced, negativeHolds: r.negativeHolds }).toEqual({ unbalanced: [], negativeHolds: [] });
    expect(r.totals).toMatchObject({ brand_deposit: -2_500_000 * ORDERS, payout_disbursed: 2_250_000 * ORDERS, escrow_hold: 0, creator_payable: 0 });
    // The Paid tab lists the newest PAID_HISTORY orders; its count is the whole table.
    expect([queue.counts.paid, queue.counts.ready, queue.payouts.length]).toEqual([ORDERS, 0, Math.min(ORDERS, staff.PAID_HISTORY)]);
    process.stdout.write(`${JSON.stringify({
      escrowLoad: { orders: ORDERS, concurrency: CONCURRENCY, wallSeconds: +wall.toFixed(1), ordersPerSecond: +(ORDERS / wall).toFixed(2), timerRuns },
      stepsMs: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, { n: v.length, p50: Math.round(pct(v, 50)), p95: Math.round(pct(v, 95)), max: Math.round(Math.max(...v)) }])),
    })}\n`);
  });

  it("the same step sent twice at the same moment happens once: verify, approve, payout, and cancel against accept", { timeout: 120_000 }, async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const both = async (a: () => Promise<unknown>, b: () => Promise<unknown>) => (await Promise.all([reasonOf(a()), reasonOf(b())])).sort();

    // Two staff members verify one receipt at once: one posting, one "already reviewed".
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    await h.deals.accept(c.who, id);
    await h.deals.submitDeposit(br.who, id, { transferReference: "IBFT-RACE-1", bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]), type: "image/png" });
    const [s] = await ownerQuery<{ id: string }>(`select id from escrow.deposit_submissions where order_id = '${id}'`);
    const verify = () => db.withSystem((tx) => staff.decideDeposit(tx, s?.id ?? "", "verify", "Matched on the statement", staffId, h.clock()));
    const verified = await both(verify, verify);
    expect(verified[0]).toBe("ok");
    expect(verified[1]).not.toBe("ok");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 2_500_000 });

    // The brand approves twice at once (double click, two tabs): one release.
    await h.deals.start(c.who, id);
    await h.deliverAll(c.who, id);
    const approved = await both(() => h.deals.approve(br.who, id), () => h.deals.approve(br.who, id));
    expect(approved[0]).toBe("ok");
    expect(approved[1]).not.toBe("ok");
    expect(await h.balances(id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 0, creator_payable: 2_250_000, platform_commission: 250_000 });

    // Two staff members confirm the same payout at once: one payout row and one disbursement.
    h.later(73);
    await h.jobs.run({ dryRun: false });
    await h.payouts.addMethod(h.signedInNow(c.identity), { rail: "raast", accountIdentifier: "PK36SCBL0000001123456702", accountTitle: "Race Creator" });
    const [m] = await ownerQuery<{ id: string }>(`select id from escrow.payout_methods where creator_account_id = '${c.accountId}'`);
    await db.withSystem((tx) => h.payouts.verifyMethod(tx, m?.id ?? "", staffId));
    await h.passCooldown(c.accountId);
    const pay = (ref: string) => () => db.withSystem((tx) => h.payouts.confirmPayout(tx, id, { transferReference: ref, staffId, receipt: null }));
    const paid = await both(pay("RAAST-RACE-1"), pay("RAAST-RACE-2"));
    expect(paid[0]).toBe("ok");
    expect(paid[1]).not.toBe("ok");
    expect(await ownerQuery(`select count(*)::int n from escrow.payouts where order_id = '${id}'`)).toEqual([{ n: 1 }]);

    // The brand withdraws an offer while the creator accepts it. The order row is locked, so the two run one after the
    // other: withdraw first (accept refused), or accept first and then withdraw (allowed until the order is funded).
    const second = await h.deals.createOffer(br.b, h.offer(c.creatorId));
    const raced = await both(() => h.deals.cancel(br.who, second), () => h.deals.accept(c.who, second));
    const events = (await ownerQuery<{ kind: string }>(`select kind from escrow.order_events where order_id = '${second}' and kind in ('accepted', 'cancelled') order by id`)).map((e) => e.kind);
    expect(await h.status(second)).toBe("cancelled");
    expect(events).toEqual(raced.every((x) => x === "ok") ? ["accepted", "cancelled"] : ["cancelled"]);
    const r = await h.reconcile();
    expect({ unbalanced: r.unbalanced, negativeHolds: r.negativeHolds }).toEqual({ unbalanced: [], negativeHolds: [] });
  });

  it("10 disputes opened at once and each split by two staff members at the same moment: one decision each, the ledger whole", { timeout: 300_000 }, async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    const second = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const orders = await Promise.all(Array.from({ length: 10 }, () => h.deliveredOrder(staffId)));
    const t0 = performance.now();
    await Promise.all(orders.map((o) => h.deals.dispute(o.br.who, o.id, { reason: "not_as_agreed", details: "Only one of the two parts matches the brief." })));
    const disputes = await ownerQuery<{ id: string; order_id: string }>(`select id, order_id from escrow.order_disputes where status = 'open'`);
    expect(disputes).toHaveLength(10);
    const split = (d: { id: string }, who: string, ref: string) => reasonOf(db.withSystem((tx) =>
      staff.resolveDispute(tx, d.id, { resolution: "split", creatorShareMinor: 1_000_000, refundReference: ref, reason: "Part 1 delivered as agreed; part 2 not." }, who, h.clock())));
    const outcomes = (await Promise.all(disputes.flatMap((d, i) => [split(d, staffId, `IBFT-SPLIT-A${i}`), split(d, second, `IBFT-SPLIT-B${i}`)]))).sort();
    const ms = Math.round(performance.now() - t0);
    expect(outcomes.filter((x) => x === "ok")).toHaveLength(10);
    expect(await ownerQuery(`select status, count(*)::int n from escrow.orders group by status`)).toEqual([{ status: "clearing", n: 10 }]);
    for (const o of orders) expect(await h.balances(o.id)).toEqual({ brand_deposit: -2_500_000, escrow_hold: 0, creator_payable: 900_000, platform_commission: 100_000, brand_refund: 1_500_000 });
    const r = await h.reconcile();
    expect({ unbalanced: r.unbalanced, negativeHolds: r.negativeHolds }).toEqual({ unbalanced: [], negativeHolds: [] });
    process.stdout.write(`${JSON.stringify({ escrowDisputes: { disputes: 10, concurrentDecisions: 20, ms, refusals: [...new Set(outcomes.filter((x) => x !== "ok"))] } })}\n`);
  });

  it("an old payout ready to send and the oldest receipts stay in their queues however many orders came after them", { timeout: 120_000 }, async () => {
    const h = escrowHarness(db);
    const staffId = await h.staffer();
    await h.liveMoney(staffId, 1000, 0);
    const br = await h.brand();
    const c = await h.verifiedCreator();
    const order = async () => {
      const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
      await h.deals.accept(c.who, id);
      await h.fund(br.who, id, staffId);
      await h.deals.start(c.who, id);
      await h.deliverAll(c.who, id);
      await h.deals.approve(br.who, id);
      return id;
    };
    const ids = [await order(), await order(), await order()];
    h.later(73);
    await h.jobs.run({ dryRun: false });
    await h.payouts.addMethod(h.signedInNow(c.identity), { rail: "raast", accountIdentifier: "PK36SCBL0000001123456702", accountTitle: "Queue Creator" });
    const [m] = await ownerQuery<{ id: string }>(`select id from escrow.payout_methods where creator_account_id = '${c.accountId}'`);
    await db.withSystem((tx) => h.payouts.verifyMethod(tx, m?.id ?? "", staffId));
    await h.passCooldown(c.accountId);
    // The first order waits; the two after it are paid (each newer than it).
    for (const [i, id] of ids.slice(1).entries()) await db.withSystem((tx) => h.payouts.confirmPayout(tx, id, { transferReference: `RAAST-Q-${i + 1}`, staffId, receipt: null }));
    // A Paid history of one row (the console keeps 300) cannot push the waiting payout out or cap the counts.
    const ready = await db.withSystem((tx) => staff.payoutQueue(tx, "ready", h.clock(), 1));
    expect([ready.counts, ready.payouts.map((p) => p.order.id)]).toEqual([{ ready: 1, awaiting_claim: 0, cooldown: 0, paid: 2 }, [ids[0]]]);
    const paid = await db.withSystem((tx) => staff.payoutQueue(tx, "paid", h.clock(), 1));
    expect(paid.payouts.map((p) => p.order.id)).toEqual([ids[2]]);

    // Receipts waiting for a check are listed oldest first, so the 100-row page never hides the longest wait.
    const waiting = [];
    for (let i = 0; i < 2; i++) {
      const id = await h.deals.createOffer(br.b, h.offer(c.creatorId));
      await h.deals.accept(c.who, id);
      await h.deals.submitDeposit(br.who, id, { transferReference: `IBFT-Q-${i + 1}`, bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]), type: "image/png" });
      waiting.push(id);
    }
    expect((await db.withSystem((tx) => staff.listDeposits(tx, "submitted"))).map((d) => d.order.id)).toEqual(waiting);
  });
});
