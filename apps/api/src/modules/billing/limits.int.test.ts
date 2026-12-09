import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockPayments, type PaymentEvent } from "@mushin/integrations";
import { createListsService } from "../lists/index";
import { addIndexedCreator as addCreator } from "../creators/test-fixtures";
import { MemoryAccessCache } from "./access-cache";
import { assertWithinLimit, resolveLimits, takeAllowance } from "./limits";
import { createBillingService } from "./service";

/** Owner's plan table, 7 Dec (migration 0123): each plan's and the trial's limits are enforced on the server. */
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

let clock = new Date("2026-10-07T10:00:00Z");
const sent: { raw: string; sig: string }[] = [];
const payments = new MockPayments({ webhookSecret: "w".repeat(40), publicApiUrl: "http://api.test", now: () => clock, deliver: async (raw, sig) => void sent.push({ raw, sig }) });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger: createLogger({ level: "silent" }), now: () => clock });
const lists = createListsService({ db, now: () => clock });

beforeEach(() => {
  clock = new Date("2026-10-07T10:00:00Z");
  sent.length = 0;
});

async function flush() {
  for (const s of sent.splice(0)) await billing.applyEvent(payments.verifyWebhook(s.raw, s.sig));
}
async function trial(): Promise<TenantContext & { email: string }> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, requestId: "req", role: "owner", email: "owner@test.mushin.pk" };
}
async function subscribe(c: Awaited<ReturnType<typeof trial>>, planId: "explorer" | "growth" | "scale") {
  const { checkoutId } = await billing.startCheckout(c, { kind: "subscription", planId, interval: "month" });
  await billing.completeMockCheckout(c.workspaceId, checkoutId, "paid");
  await flush();
}
const take = (c: TenantContext, key: Parameters<typeof takeAllowance>[2]) => db.withTenant(c, (tx) => takeAllowance(tx, c.workspaceId, key, clock));
const limitError = (key: string, limit: number) => ({ code: "ENTITLEMENT_REQUIRED", details: { reason: "plan_limit", key, limit } });

describe("plan limits", () => {
  it("a trial uses its own limits: 1 live run and 2 uploads over the whole trial, and no Approach emails", async () => {
    const c = await trial();
    expect((await db.withTenant(c, (tx) => resolveLimits(tx, c.workspaceId, clock))).entitlements).toMatchObject({ campaignLimit: 1, listLimit: 2, listMemberLimit: 15, liveRunLimit: 1, uploadLimit: 2, outreachEmailsPerMonth: 0 });
    await take(c, "liveRunLimit");
    await expect(take(c, "liveRunLimit")).rejects.toMatchObject(limitError("liveRunLimit", 1));
    await take(c, "uploadLimit");
    await take(c, "uploadLimit");
    await expect(take(c, "uploadLimit")).rejects.toMatchObject(limitError("uploadLimit", 2));
    await expect(take(c, "outreachEmailsPerMonth")).rejects.toMatchObject(limitError("outreachEmailsPerMonth", 0)); // owner, 7 Dec
    clock = new Date(clock.getTime() + 5 * 86_400_000); // still the same trial: the count does not reset
    await expect(take(c, "uploadLimit")).rejects.toMatchObject(limitError("uploadLimit", 2));
  });

  it("two requests at the same moment cannot both take the last allowance", async () => {
    const c = await trial();
    const results = await Promise.allSettled([take(c, "liveRunLimit"), take(c, "liveRunLimit"), take(c, "liveRunLimit")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("a refused allowance is not counted, because it rolls back with the caller's transaction", async () => {
    const c = await trial();
    await expect(db.withTenant(c, async (tx) => { await takeAllowance(tx, c.workspaceId, "liveRunLimit", clock); throw new Error("the run failed"); })).rejects.toThrow("the run failed");
    await take(c, "liveRunLimit");
  });

  it("a paid plan's Approach emails reset each billing period; live runs and uploads are unlimited", async () => {
    const c = await trial();
    await subscribe(c, "explorer");
    for (let i = 0; i < 40; i++) await take(c, "outreachEmailsPerMonth");
    await expect(take(c, "outreachEmailsPerMonth")).rejects.toMatchObject(limitError("outreachEmailsPerMonth", 40));
    for (let i = 0; i < 5; i++) await take(c, "liveRunLimit");
    clock = new Date("2026-11-07T10:00:01Z");
    await billing.runJob("mock_renewals");
    await flush();
    await take(c, "outreachEmailsPerMonth");
  });

  it("caps lists and creators per list (Starter: 5 lists of 50; trial: 2 lists of 15)", async () => {
    const c = await trial();
    await lists.create(c, { name: "One", description: "" });
    const two = await lists.create(c, { name: "Two", description: "" });
    await expect(lists.create(c, { name: "Three", description: "" })).rejects.toMatchObject(limitError("listLimit", 2));
    const ids = await Promise.all(Array.from({ length: 16 }, (_, i) => addCreator(db, { displayName: `Creator ${i}` })));
    await expect(lists.addMembers(c, two.id, ids)).rejects.toMatchObject(limitError("listMemberLimit", 15));
    expect(await lists.addMembers(c, two.id, ids.slice(0, 15))).toEqual({ added: 15, alreadyOnList: 0 });
    // Creators already on the list do not count again.
    expect(await lists.addMembers(c, two.id, ids.slice(0, 3))).toEqual({ added: 0, alreadyOnList: 3 });
    await expect(lists.addMembers(c, two.id, ids.slice(15))).rejects.toMatchObject(limitError("listMemberLimit", 15));

    await subscribe(c, "explorer");
    for (const n of ["Three", "Four", "Five"]) await lists.create(c, { name: n, description: "" });
    await expect(lists.create(c, { name: "Six", description: "" })).rejects.toMatchObject(limitError("listLimit", 5));
    await lists.addMembers(c, two.id, ids.slice(15));
  });

  it("campaigns use the same check: Growth allows 15", async () => {
    const c = await trial();
    await subscribe(c, "growth");
    await db.withTenant(c, (tx) => assertWithinLimit(tx, c.workspaceId, "campaignLimit", 14, 1, clock));
    await expect(db.withTenant(c, (tx) => assertWithinLimit(tx, c.workspaceId, "campaignLimit", 15, 1, clock))).rejects.toMatchObject(limitError("campaignLimit", 15));
  });

  it("a workspace without a trial or plan gets nothing", async () => {
    const ws = await createTestWorkspace();
    const c: TenantContext = { ...ws, requestId: "r", role: "owner" };
    await expect(take(c, "uploadLimit")).rejects.toMatchObject(limitError("uploadLimit", 0));
  });
});

describe("full refund of a subscription payment (provisioning spec)", () => {
  const refund = (transactionId: string, full: boolean, amountMinor: number): PaymentEvent => ({
    kind: "adjustment.approved", eventId: `evt_${transactionId}_${String(full)}`, occurredAt: clock, adjustmentId: `adj_${String(full)}`, action: "refund", transactionId, amountMinor, full,
  });
  const txn = async (ws: string) => (await ownerQuery<{ t: string }>(`select paddle_transaction_id t from wp.payments where workspace_id = '${ws}' and kind = 'subscription'`))[0]?.t ?? "";

  it("revokes the plan and its monthly credits; a duplicate delivery changes nothing", async () => {
    const c = await trial();
    await subscribe(c, "growth");
    const t = await txn(c.workspaceId);
    await billing.applyEvent(refund(t, true, 9900));
    await billing.applyEvent(refund(t, true, 9900));
    const s = await billing.summary(c);
    expect(s).toMatchObject({ status: "canceled", plan: null });
    expect((await ownerQuery<{ n: number }>(`select coalesce(sum(remaining), 0)::int n from wp.credit_lots where workspace_id = '${c.workspaceId}' and source = 'monthly'`))[0]?.n).toBe(0);
    expect(await ownerQuery(`select 1 from wp.payment_adjustments where workspace_id = '${c.workspaceId}'`)).toHaveLength(1);
  });

  it("a partial refund keeps the plan", async () => {
    const c = await trial();
    await subscribe(c, "growth");
    await billing.applyEvent(refund(await txn(c.workspaceId), false, 1500));
    expect(await billing.summary(c)).toMatchObject({ status: "active", plan: { id: "growth" } });
  });

  it("a full refund of an earlier period's payment keeps the current plan and its credits (audit 7 Dec)", async () => {
    const c = await trial();
    await subscribe(c, "growth");
    const old = await txn(c.workspaceId);
    await ownerQuery(`update wp.payments set created_at = now() - interval '35 days' where workspace_id = '${c.workspaceId}'`);
    await ownerQuery(`insert into wp.payments (workspace_id, paddle_transaction_id, kind, amount_minor, currency, status) values ('${c.workspaceId}', 'txn_newer_period', 'subscription', 9900, 'USD', 'completed')`);
    const credits = async () => (await ownerQuery<{ n: number }>(`select coalesce(sum(remaining), 0)::int n from wp.credit_lots where workspace_id = '${c.workspaceId}' and source = 'monthly'`))[0]?.n;
    const before = await credits();
    await billing.applyEvent(refund(old, true, 9900));
    expect(await billing.summary(c)).toMatchObject({ status: "active", plan: { id: "growth" } });
    expect(await credits()).toBe(before);
  });

  it("a newer payment that was itself refunded does not protect the plan from refunding the older one (security review 7 Dec)", async () => {
    const c = await trial();
    await subscribe(c, "growth");
    const old = await txn(c.workspaceId);
    await ownerQuery(`update wp.payments set created_at = now() - interval '35 days' where workspace_id = '${c.workspaceId}'`);
    await ownerQuery(`insert into wp.payments (workspace_id, paddle_transaction_id, kind, amount_minor, currency, status) values ('${c.workspaceId}', 'txn_newer_refunded', 'subscription', 9900, 'USD', 'refunded')`);
    await billing.applyEvent(refund(old, true, 9900));
    expect(await billing.summary(c)).toMatchObject({ status: "canceled", plan: null });
  });

  it("a smaller later payment (a prorated plan change) does not count as a renewal (security review 7 Dec)", async () => {
    const c = await trial();
    await subscribe(c, "growth");
    const old = await txn(c.workspaceId);
    await ownerQuery(`update wp.payments set created_at = now() - interval '35 days' where workspace_id = '${c.workspaceId}'`);
    await ownerQuery(`insert into wp.payments (workspace_id, paddle_transaction_id, kind, amount_minor, currency, status) values ('${c.workspaceId}', 'txn_proration', 'subscription', 1200, 'USD', 'completed')`);
    await billing.applyEvent(refund(old, true, 9900));
    expect(await billing.summary(c)).toMatchObject({ status: "canceled", plan: null });
  });
});
