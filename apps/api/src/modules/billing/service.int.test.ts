import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockPayments } from "@mushin/integrations";
import { MemoryAccessCache } from "./access-cache";
import { createActivityService } from "../activity/index";
import { createBillingService } from "./service";

const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

const SECRET = "w".repeat(40);
let clock = new Date("2026-10-07T10:00:00Z");
const sent: { raw: string; sig: string }[] = [];
const payments = new MockPayments({ webhookSecret: SECRET, publicApiUrl: "http://api.test", now: () => clock, deliver: async (raw, sig) => void sent.push({ raw, sig }) });
const cache = new MemoryAccessCache();
const billing = createBillingService({ db, payments, cache, logger: createLogger({ level: "silent" }), now: () => clock });

beforeEach(() => {
  clock = new Date("2026-10-07T10:00:00Z");
  sent.length = 0;
  cache.entries.clear();
});

const days = (n: number) => new Date(clock.getTime() + n * 86_400_000);
const allowAnnual = () => ownerQuery(`update platform.billing_settings set annual_billing_enabled = true`);
// A platform setting survives resetTables: always switch annual billing back off.
afterEach(() => ownerQuery(`update platform.billing_settings set annual_billing_enabled = false`));

/** Applies every webhook the mock has "sent", in order, the way the worker would. */
async function flush() {
  for (const s of sent.splice(0)) await billing.applyEvent(payments.verifyWebhook(s.raw, s.sig));
}

async function trialCustomer(role: TenantContext["role"] = "owner") {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, requestId: "req", role, email: "owner@test.mushin.pk" };
}

async function subscribe(c: Awaited<ReturnType<typeof trialCustomer>>, planId: "explorer" | "growth" | "scale", interval: "month" | "year" = "month") {
  const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId, interval });
  await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
  await flush();
  return checkoutId;
}

describe("summary and plans", () => {
  it("shows a fresh trial", async () => {
    const c = await trialCustomer();
    expect(await billing.summary(c)).toMatchObject({
      plan: null,
      status: "trialing",
      trialDaysLeft: 14,
      balance: { available: 200, reserved: 0, base: 200, meter: "normal" },
      canPurchase: true,
      lostAccess: [],
    });
    expect((await billing.summary({ ...c, role: "member" })).canPurchase).toBe(false);
  });

  it("counts current-cycle debit ledger entries and ignores top-ups and prior-period spend", async () => {
    const c = await trialCustomer();
    await ownerQuery(`insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note, created_at)
      select '${c.workspaceId}', -125, 'spend', id, 'test-cycle-spend', 'test debit', '${clock.toISOString()}'::timestamptz
      from wp.credit_lots where workspace_id='${c.workspaceId}' limit 1`);
    await ownerQuery(`insert into wp.credit_ledger (workspace_id, amount, kind, source_ref, note, created_at)
      values ('${c.workspaceId}', 500, 'adjust', 'test-topup', 'manual top-up', '${clock.toISOString()}'::timestamptz)`);
    await ownerQuery(`insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note, created_at)
      select '${c.workspaceId}', -300, 'spend', id, 'test-prior-spend', 'prior period debit', '${new Date(clock.getTime() - 40 * 86400000).toISOString()}'::timestamptz
      from wp.credit_lots where workspace_id='${c.workspaceId}' limit 1`);
    expect((await billing.summary(c)).creditsUsedThisPeriod).toBe(125);
  });

  it("shows a trial past its end as expired before the trial-end job runs", async () => {
    const c = await trialCustomer();
    clock = days(15);
    const s = await billing.summary(c);
    expect(s).toMatchObject({ status: "expired", trialDaysLeft: null, balance: { available: 0 } });
    expect(s.lostAccess).toContain("find_new");
    expect((await billing.getAccess(c)).spend).toBe("topup_only");
  });

  it("lists plans with USD prices, packs and action costs (owner's plan table, 7 Dec)", async () => {
    const c = await trialCustomer();
    const p = await billing.plans(c);
    expect(p.plans.map((x) => x.id)).toEqual(["explorer", "growth", "scale"]);
    expect(p.plans[1]).toMatchObject({
      monthlyCredits: 15_000,
      display: { monthly: { amountMinor: 3_000, currency: "USD" }, yearlyPerMonth: { amountMinor: 2_400, currency: "USD" } },
      charge: { monthly: { amountMinor: 3_000, currency: "USD" }, yearly: { amountMinor: 28_800 } },
    });
    expect(p.topupPacks.map((x) => x.credits)).toEqual([2500, 8000, 20000]);
    // Owner pricing (migrations 0027, 0123: live search 500 a run); audience estimates have no approved price and stay disabled.
    expect(p.actionCosts).toEqual({ search_existing: 50, find_new: 500, live_creator: 10, reveal_contact: 5, refresh_data: 50, refresh_tiktok: 50, audience_estimate: 5, upload_creator: 200, open_account_small: 100, open_account_medium: 200, open_account_large: 300, approach_small: 100, approach_medium: 250, approach_large: 500, approach_xlarge: 750 });
  });
});

describe("checkout (Review Focus 3)", () => {
  it("lets only owners and admins buy, and blocks top-ups during the trial", async () => {
    const member = await trialCustomer("member");
    await expect(billing.startCheckout(member, { kind: "subscription", planId: "growth", interval: "month" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const owner = await trialCustomer();
    await expect(billing.startCheckout(owner, { kind: "topup", packId: "boost" })).rejects.toMatchObject({
      code: "ENTITLEMENT_REQUIRED",
      details: { reason: "trial_topup_blocked" },
    });
  });

  it("subscribes through the hosted mock checkout and grants the plan's monthly credits", async () => {
    const c = await trialCustomer();
    const { checkoutId, url } = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    expect(url).toBe(`http://api.test/mock-paddle/checkout/${c.workspaceId}/${checkoutId}`);
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    await flush();
    const s = await billing.summary(c);
    expect(s).toMatchObject({ plan: { id: "growth" }, interval: "month", status: "active", balance: { available: 15_200, base: 15_000 } });
    expect(s.currentPeriodEnd).toBe("2026-11-07T10:00:00.000Z");
    const checkout = await ownerQuery<{ status: string }>(`select status from wp.checkouts where id = '${checkoutId}'`);
    expect(checkout[0]?.status).toBe("paid");
    expect((await billing.invoices(c)).invoices).toEqual([expect.objectContaining({ kind: "subscription", amount: { amountMinor: 3000, currency: "USD" } })]);
    await expect(billing.startCheckout(c, { kind: "subscription", planId: "scale", interval: "month" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("hands out the same unpaid checkout for a repeated click on the same plan, never a second transaction (owner, 7 Dec)", async () => {
    const c = await trialCustomer();
    const first = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    const again = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    expect(again).toEqual(first);
    const other = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "year" }).catch(() => null);
    if (other) expect(other.checkoutId).not.toBe(first.checkoutId);
    const rows = await ownerQuery<{ n: number }>(`select count(*)::int n from wp.checkouts where workspace_id = '${c.workspaceId}' and billing_interval = 'month'`);
    expect(rows[0]?.n).toBe(1);
  });

  it("two clicks at the same moment share one checkout (audit 7 Dec: the second waits for the first)", async () => {
    const c = await trialCustomer();
    const [x, y] = await Promise.all([
      billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" }),
      billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" }),
    ]);
    expect(y).toEqual(x);
    const rows = await ownerQuery<{ n: number }>(`select count(*)::int n from wp.checkouts where workspace_id = '${c.workspaceId}'`);
    expect(rows[0]?.n).toBe(1);
  });

  it("charges the configured price on the test-mode page, not what the checkout row says", async () => {
    const c = await trialCustomer();
    const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    await ownerQuery(`update wp.checkouts set amount_minor = 1, price_id = 'pri_mock_scale_month' where id = '${checkoutId}'`);
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    await flush();
    expect((await billing.summary(c)).plan?.id).toBe("growth");
    expect((await billing.invoices(c)).invoices[0]?.amount).toEqual({ amountMinor: 3000, currency: "USD" });
  });

  it("marks a failed payment and notifies, granting nothing", async () => {
    const c = await trialCustomer();
    const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "failed");
    await flush();
    expect((await billing.summary(c)).status).toBe("trialing");
    const rows = await ownerQuery<{ status: string; n: number }>(`
      select (select status from wp.checkouts) status, (select count(*)::int from platform.outbox where event_type = 'notify.payment_failed') n`);
    expect(rows[0]).toEqual({ status: "failed", n: 1 });
  });
});

describe("webhook safety (Review Focus 2)", () => {
  it("duplicate events grant once", async () => {
    const c = await trialCustomer();
    const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    const copies = [...sent];
    await flush();
    for (const s of copies) await billing.applyEvent(payments.verifyWebhook(s.raw, s.sig));
    const lots = await ownerQuery<{ n: number }>(`select count(*)::int n from wp.credit_lots where source = 'monthly'`);
    const pays = await ownerQuery<{ n: number }>(`select count(*)::int n from wp.payments`);
    expect([lots[0]?.n, pays[0]?.n]).toEqual([1, 1]);
  });

  it("ignores an older event that arrives after a newer one", async () => {
    const c = await trialCustomer();
    const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    // Verify while the clock is still at day 0 (signatures are only valid for 5 minutes).
    const [payment, created] = sent.splice(0).map((s) => payments.verifyWebhook(s.raw, s.sig));
    if (!payment || !created) throw new Error("expected a payment and a subscription event");
    await billing.applyEvent(payment);
    await billing.applyEvent(created); // subscription.created, stamped day 0
    clock = days(1);
    await billing.requestPlanChange(c, { planId: "scale", interval: "month" }); // mock sends subscription.updated, stamped day 1
    await flush();
    await billing.applyEvent(created); // the day-0 event delivered late
    expect((await billing.summary(c)).plan?.id).toBe("scale");
  });

  it("records each delivery once and processes it from storage", async () => {
    const c = await trialCustomer();
    const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    for (const s of sent) {
      const event = payments.verifyWebhook(s.raw, s.sig);
      await billing.recordWebhook(event, s.raw, "req-1");
      await billing.recordWebhook(event, s.raw, "req-2");
    }
    const stored = await ownerQuery<{ id: string }>(`select id from platform.webhook_events order by received_at`);
    const outbox = await ownerQuery<{ n: number }>(`select count(*)::int n from platform.outbox where event_type = 'billing.webhook_received'`);
    expect([stored.length, outbox[0]?.n]).toEqual([2, 2]);
    for (const row of stored) await billing.processStoredWebhook(row.id);
    expect((await billing.summary(c)).status).toBe("active");
    const processed = await ownerQuery<{ n: number }>(`select count(*)::int n from platform.webhook_events where processed_at is not null`);
    expect(processed[0]?.n).toBe(2);
  });
});

describe("plan changes", () => {
  it("upgrades to a new interval now: the period restarts and the new plan's full allowance replaces the old", async () => {
    await allowAnnual(); // yearly billing is preserved but off until the owner approves annual prices (OD-002)
    const c = await trialCustomer();
    await subscribe(c, "growth");
    clock = days(15);
    expect(await billing.requestPlanChange(c, { planId: "scale", interval: "year" })).toEqual({ change: "upgrade", effective: "now" });
    await flush();
    const lots = await ownerQuery<{ amount: number; remaining: number }>(`select amount, remaining from wp.credit_lots where source = 'monthly' order by amount`);
    expect(lots).toEqual([
      { amount: 15_000, remaining: 0 },
      { amount: 45_000, remaining: 45_000 },
    ]);
    expect((await billing.summary(c)).interval).toBe("year");
  });

  it("prorates both the charge and the extra credits for an upgrade that keeps the billing period", async () => {
    const c = await trialCustomer();
    await subscribe(c, "growth");
    clock = days(15); // 16 of the period's 31 days remain; the provider keeps the period, as Paddle does
    await billing.requestPlanChange(c, { planId: "scale", interval: "month" });
    await flush();
    const lots = await ownerQuery<{ amount: number; remaining: number }>(`select amount, remaining from wp.credit_lots where source = 'monthly' order by amount`);
    expect(lots).toEqual([
      { amount: 15_000, remaining: 15_000 },
      { amount: 15_483, remaining: 15_483 }, // 30,000 more per month × 16/31 of the month left
    ]);
    expect((await billing.summary(c)).balance.available).toBe(30_483); // the trial lot has ended
    expect((await billing.invoices(c)).invoices.map((i) => i.amount.amountMinor)).toEqual([1032, 3000]); // 2,000 × 16/31, then the Growth price (owner, 9 Dec: $30)
  });

  it("gives almost nothing for an upgrade made just before the period ends (SRS §4.8: impossible to game)", async () => {
    const c = await trialCustomer();
    await subscribe(c, "growth");
    clock = new Date("2026-11-07T09:00:00Z"); // one hour of the 744-hour period left
    await billing.requestPlanChange(c, { planId: "scale", interval: "month" });
    await flush();
    const extra = await ownerQuery<{ amount: number }>(`select amount from wp.credit_lots where source = 'monthly' and amount <> 15000`);
    expect(extra).toEqual([{ amount: 40 }]); // 30,000 × 1/744, rounded down
  });

  it("gives a mid-year upgrade's extra credits until the end of the current credit month", async () => {
    await allowAnnual(); // yearly billing is preserved but off until the owner approves annual prices (OD-002)
    const c = await trialCustomer();
    await subscribe(c, "explorer", "year");
    clock = new Date("2026-11-07T10:00:01Z");
    await billing.runJob("monthly_grants"); // the second month's 5,000 credits, valid until Dec 7
    clock = new Date("2026-11-20T10:00:00Z");
    await billing.requestPlanChange(c, { planId: "growth", interval: "year" });
    await flush();
    const extra = await ownerQuery<{ amount: number; expires: string }>(`
      select amount, to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD') expires from wp.credit_lots
      where source = 'monthly' and amount not in (5000)`);
    expect(extra).toEqual([{ amount: 5666, expires: "2026-12-07" }]); // 10,000 × 17/30 of the credit month left
    expect((await billing.summary(c)).balance.available).toBe(10_666);
  });

  it("ignores a second subscription for a workspace that already has one", async () => {
    const c = await trialCustomer();
    const first = await billing.startCheckout(c, { kind: "subscription", planId: "growth", interval: "month" });
    const second = await billing.startCheckout(c, { kind: "subscription", planId: "scale", interval: "month" });
    await billing.completeMockCheckout(c.workspaceId, first.checkoutId, "paid");
    await flush();
    await billing.completeMockCheckout(c.workspaceId, second.checkoutId, "paid");
    await flush();
    expect((await billing.summary(c)).plan?.id).toBe("growth");
    const lots = await ownerQuery<{ n: number }>(`select count(*)::int n from wp.credit_lots where source = 'monthly'`);
    expect(lots[0]?.n).toBe(1);
  });

  it("applies a downgrade just before the period ends, so the renewal bills the lower plan", async () => {
    const c = await trialCustomer();
    await subscribe(c, "scale");
    expect(await billing.requestPlanChange(c, { planId: "explorer", interval: "month" })).toEqual({ change: "downgrade", effective: "period_end" });
    expect((await billing.summary(c)).scheduledChange).toEqual({ planId: "explorer", interval: "month" });
    clock = days(29);
    await billing.runJob("scheduled_changes");
    expect(sent).toHaveLength(0); // too early
    clock = new Date("2026-11-07T09:00:00Z"); // an hour before the period ends
    await billing.runJob("scheduled_changes");
    expect(sent.map((x) => (JSON.parse(x.raw) as { event_type: string }).event_type)).toEqual(["subscription.updated"]); // nothing billed now
    await flush();
    const before = await billing.summary(c);
    expect(before).toMatchObject({ plan: { id: "explorer" }, scheduledChange: null, balance: { available: 45_000 } }); // this period's allowance stays
    clock = new Date("2026-11-07T10:00:01Z");
    await billing.runJob("mock_renewals");
    await flush();
    expect((await billing.invoices(c)).invoices[0]?.amount).toEqual({ amountMinor: 1700, currency: "USD" });
    expect((await billing.summary(c)).balance.available).toBe(5_000);
  });

  it("keeps a cancellation made while a downgrade is scheduled", async () => {
    const c = await trialCustomer();
    await subscribe(c, "scale");
    await billing.requestPlanChange(c, { planId: "explorer", interval: "month" });
    await billing.requestCancel(c);
    await flush();
    expect(await billing.summary(c)).toMatchObject({ scheduledChange: null, cancelAtPeriodEnd: true });
    clock = new Date("2026-11-07T09:00:00Z");
    await billing.runJob("scheduled_changes");
    expect(sent).toHaveLength(0);
    clock = new Date("2026-11-07T10:00:01Z");
    await billing.runJob("mock_renewals");
    await flush();
    expect((await billing.summary(c)).status).toBe("canceled");
  });

  it("cancels at period end; afterwards only paid top-ups remain spendable", async () => {
    const c = await trialCustomer();
    await subscribe(c, "growth");
    const { checkoutId } = await billing.startCheckout(c, { kind: "topup", packId: "boost" });
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    await flush();
    expect(await billing.requestCancel(c)).toEqual({ change: "cancel", effective: "period_end" });
    await flush();
    expect((await billing.summary(c)).cancelAtPeriodEnd).toBe(true);
    clock = days(31);
    await billing.runJob("mock_renewals");
    await flush();
    const s = await billing.summary(c);
    expect(s).toMatchObject({ status: "canceled", plan: null, balance: { available: 2500 } });
    expect(s.lostAccess).toEqual(["monthly_credits", "outreach", "audience_details"]);
    await expect(billing.reserve(c, { action: "find_new", confirmedCost: 500, refType: "test", refId: "1" })).resolves.toMatchObject({ amount: 500 });
  });
});

describe("credit lots (owner decision 2026-10-14)", () => {
  it("top-up credits never expire, monthly credits end at renewal without rolling over, and monthly credits are spent first", async () => {
    const c = await trialCustomer();
    await subscribe(c, "growth");
    const { checkoutId } = await billing.startCheckout(c, { kind: "topup", packId: "boost" });
    await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
    await flush();
    const lots = () => ownerQuery<{ source: string; remaining: number; expires_at: Date | null }>(`select source, remaining, expires_at from wp.credit_lots where workspace_id = '${c.workspaceId}' and remaining > 0 order by source`);
    expect((await lots()).find((l) => l.source === "topup")).toMatchObject({ remaining: 2500, expires_at: null });
    const held = await billing.reserve(c, { action: "find_new", confirmedCost: 500, refType: "test", refId: "lots" });
    await billing.commit(c, held.reservationId);
    expect((await lots()).find((l) => l.source === "topup")).toMatchObject({ remaining: 2500 }); // monthly spent first
    const monthlyBefore = (await lots()).find((l) => l.source === "monthly")?.remaining ?? 0;
    clock = days(31);
    await billing.runJob("mock_renewals");
    await flush();
    await billing.runJob("expire_lots");
    const after = await lots();
    expect(after.filter((l) => l.source === "monthly")).toHaveLength(1);
    expect(after.find((l) => l.source === "monthly")?.remaining).toBeLessThanOrEqual(monthlyBefore + 500); // a fresh allowance, nothing carried over
    expect(after.find((l) => l.source === "topup")).toMatchObject({ remaining: 2500, expires_at: null });
    clock = days(3650);
    await billing.runJob("expire_lots");
    expect((await lots()).find((l) => l.source === "topup")).toMatchObject({ remaining: 2500, expires_at: null });
  });

  it("the database refuses a never-expiring lot for anything but a top-up", async () => {
    const c = await trialCustomer();
    await expect(ownerQuery(`insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${c.workspaceId}', 'monthly', 10, 10, null)`)).rejects.toThrow(/credit_lots_expiry_rule/);
  });

  it("the database refuses an expiry on a top-up that still holds credits (audit BIL-04)", async () => {
    const c = await trialCustomer();
    const insert = (remaining: number) => ownerQuery(`insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${c.workspaceId}', 'topup', 10, ${remaining}, now() + interval '1 year')`);
    await expect(insert(10)).rejects.toThrow(/credit_lots_topup_never_expires/);
    const [lot] = await ownerQuery<{ id: string }>(`insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${c.workspaceId}', 'topup', 10, 10, null) returning id`);
    await expect(ownerQuery(`update wp.credit_lots set expires_at = now() where id = '${lot?.id}'`)).rejects.toThrow(/credit_lots_topup_never_expires/);
    // A spent lot from before the rule (dated under the old 12-month expiry) can still be zeroed by the expiry job.
    await expect(insert(0)).resolves.toBeDefined();
  });
});

describe("jobs", () => {
  it("warns before the trial ends, then expires it", async () => {
    const c = await trialCustomer();
    clock = days(12);
    await billing.runJob("trial_notices");
    await billing.runJob("trial_notices");
    clock = days(3);
    await billing.runJob("end_trials");
    const s = await billing.summary(c);
    expect(s).toMatchObject({ status: "expired", balance: { available: 0 } });
    expect(s.lostAccess).toContain("find_new");
    const events = await ownerQuery<{ event_type: string }>(`select event_type from platform.outbox where event_type like 'notify.trial%' order by created_at`);
    expect(events.map((e) => e.event_type)).toEqual(["notify.trial_ending", "notify.trial_expired"]);
  });

  it("grants a yearly plan's credits month by month", async () => {
    await allowAnnual(); // yearly billing is preserved but off until the owner approves annual prices (OD-002)
    const c = await trialCustomer();
    await subscribe(c, "explorer", "year");
    const first = await ownerQuery<{ expires: string }>(`select to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD') expires from wp.credit_lots where source = 'monthly'`);
    expect(first[0]?.expires).toBe("2026-11-07");
    clock = new Date("2026-11-07T10:00:01Z");
    await billing.runJob("monthly_grants");
    const lots = await ownerQuery<{ remaining: number; expires: string }>(`
      select remaining, to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD') expires from wp.credit_lots where source = 'monthly' order by expires_at`);
    expect(lots).toEqual([
      { remaining: 0, expires: "2026-11-07" },
      { remaining: 5000, expires: "2026-12-07" },
    ]);
  });

  it("releases abandoned reservations and expires lots", async () => {
    const c = await trialCustomer();
    await billing.reserve(c, { action: "search_existing", confirmedCost: 50, refType: "test", refId: "1" });
    clock = new Date(clock.getTime() + 16 * 60_000);
    expect(await billing.runJob("release_abandoned")).toEqual({ processed: 1 });
    expect((await billing.summary(c)).balance.reserved).toBe(0);
    expect(await billing.runJob("reconcile")).toEqual({ processed: 0 }); // first reconcile is due a day after the grant
    clock = days(2);
    expect(await billing.runJob("reconcile")).toEqual({ processed: 1 });
  });
});

describe("history", () => {
  it("pages through the ledger without skipping rows written in one transaction", async () => {
    const c = await trialCustomer();
    await billing.spendInstant(c, { action: "search_existing", confirmedCost: 50, refType: "test", refId: "1" }); // reserve + spend share a timestamp
    const kinds: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await billing.ledger(c, { cursor, limit: 1 });
      kinds.push(...page.entries.map((e) => e.kind));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(kinds.sort()).toEqual(["grant", "reserve", "spend"]);
  });
});

describe("access cache", () => {
  it("caches access and invalidates it when billing changes", async () => {
    const c = await trialCustomer();
    expect(await billing.getAccess(c)).toMatchObject({ status: "trialing", spend: "all", entitlements: { campaignLimit: 1 } }); // the trial's own limits
    expect(cache.entries.has(c.workspaceId)).toBe(true);
    await subscribe(c, "scale");
    expect(cache.entries.has(c.workspaceId)).toBe(false);
    expect(await billing.getAccess(c)).toMatchObject({ status: "active", planId: "scale", entitlements: { export: true } });
  });
});

describe("complimentary plans (owner grant, scripts/grant-comp-plan.ts)", () => {
  const sub = async (ws: string) =>
    (await ownerQuery<{ plan_id: string; status: string; cancel_at_period_end: boolean; paddle_subscription_id: string; current_period_end: string }>(
      `select plan_id, status, cancel_at_period_end, paddle_subscription_id, current_period_end from wp.subscriptions where workspace_id = '${ws}'`,
    ))[0];
  const monthlyLots = async (ws: string) =>
    ownerQuery<{ amount: number; remaining: number; expires_at: string }>(`select amount, remaining, expires_at from wp.credit_lots where workspace_id = '${ws}' and source = 'monthly' order by created_at`);

  it("gives the plan for the period: active, ends at period end, this month's credits now, the rest monthly", async () => {
    const c = await trialCustomer();
    const r = await billing.grantComplimentaryPlan({ workspaceId: c.workspaceId, planId: "scale", months: 12 });
    expect(r).toMatchObject({ planId: "scale", monthlyCredits: 45_000 });
    expect(r.ref).toMatch(/^comp:/);
    expect(await sub(c.workspaceId)).toMatchObject({ plan_id: "scale", status: "active", cancel_at_period_end: true });
    expect(new Date((await sub(c.workspaceId))?.current_period_end ?? "").toISOString().slice(0, 10)).toBe("2027-10-07");
    expect((await monthlyLots(c.workspaceId)).map((l) => l.amount)).toEqual([45_000]);
    // A month later the ordinary monthly_grants job grants the next month and ends the last month's credits.
    clock = days(31);
    await billing.runJob("monthly_grants");
    const lots = await monthlyLots(c.workspaceId);
    expect(lots.map((l) => l.amount)).toEqual([45_000, 45_000]);
    expect(lots[0]?.remaining).toBe(0);
  });

  it("refuses plan changes and cancellation, so the comp reference never reaches the payment provider", async () => {
    const c = await trialCustomer();
    await billing.grantComplimentaryPlan({ workspaceId: c.workspaceId, planId: "scale", months: 12 });
    await expect(billing.requestPlanChange(c, { planId: "growth", interval: "month" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(billing.requestCancel(c)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(sent).toEqual([]);
  });

  it("ends the plan when its period is over (no provider sends that event)", async () => {
    const c = await trialCustomer();
    await billing.grantComplimentaryPlan({ workspaceId: c.workspaceId, planId: "scale", months: 1 });
    await billing.runJob("comp_period_end");
    expect((await sub(c.workspaceId))?.status).toBe("active");
    clock = days(32);
    await billing.runJob("comp_period_end");
    expect((await sub(c.workspaceId))?.status).toBe("canceled");
    expect((await monthlyLots(c.workspaceId)).every((l) => l.remaining === 0)).toBe(true);
  });

  // Owner instruction 2026-11-02: complimentary access is an entitlement, not a payment.
  it("COMP-01 creates no payment, invoice or checkout and calls no provider; reads as complimentary and is announced once", async () => {
    const c = await trialCustomer();
    const r = await billing.grantComplimentaryPlan({ workspaceId: c.workspaceId, planId: "scale", months: 12 });
    const count = async (t: string) => (await ownerQuery<{ n: number }>(`select count(*)::int n from wp.${t} where workspace_id = '${c.workspaceId}'`))[0]?.n;
    expect({ payments: await count("payments"), checkouts: await count("checkouts"), adjustments: await count("payment_adjustments") }).toEqual({ payments: 0, checkouts: 0, adjustments: 0 });
    expect((await billing.invoices(c)).invoices).toEqual([]);
    expect(sent).toEqual([]);
    const s = await billing.summary(c);
    expect(s).toMatchObject({ plan: { id: "scale" }, interval: null, complimentary: true, status: "active" });
    // Credits come as a grant marked complimentary, never as a purchase.
    const kinds = await ownerQuery<{ kind: string; note: string | null }>(`select kind, note from wp.credit_ledger where workspace_id = '${c.workspaceId}' and source_ref like 'monthly:comp:%'`);
    expect(kinds).toEqual([{ kind: "grant", note: "Agency monthly credits (complimentary)" }]);
    const feed = await createActivityService({ db }).feed(c, { limit: 20 });
    const gift = feed.events.filter((e) => e.kind === "complimentary_plan");
    expect(gift).toHaveLength(1);
    expect(gift[0]?.text).toBe(`Congratulations! You've received complimentary Agency access until ${new Date(r.periodEnd).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" })}. Enjoy your Agency benefits!`);
    expect(gift[0]?.actor).toBeNull();
  });

  it("COMP-02 a genuine paid plan still shows its interval, is not complimentary, and records its payment", async () => {
    const c = await trialCustomer();
    await subscribe(c, "growth");
    const s = await billing.summary(c);
    expect(s).toMatchObject({ plan: { id: "growth" }, complimentary: false });
    expect(s.interval).not.toBeNull();
    expect((await ownerQuery<{ n: number }>(`select count(*)::int n from wp.payments where workspace_id = '${c.workspaceId}'`))[0]?.n).toBeGreaterThan(0);
  });

  it("refuses a workspace that already pays through the provider, and an invalid period", async () => {
    const c = await trialCustomer();
    await subscribe(c, "growth");
    await expect(billing.grantComplimentaryPlan({ workspaceId: c.workspaceId, planId: "scale", months: 12 })).rejects.toMatchObject({ code: "CONFLICT" });
    const d = await trialCustomer();
    await expect(billing.grantComplimentaryPlan({ workspaceId: d.workspaceId, planId: "scale", months: 0 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
