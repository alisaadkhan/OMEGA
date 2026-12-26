import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createLogger } from "@mushin/core";
import { createTestDatabase, dbError, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockPayments } from "@mushin/integrations";
import { createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createBillingModule, createBillingService, MemoryAccessCache } from "../billing/index";
import { TEST_KEY } from "../creators/test-fixtures";
import { createIdentityModule } from "../identity/index";
import { createPlatformModule } from "../platform/index";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { staffToken } from "../staff/test-fixtures";
import { createOpsModule } from "./index";

const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

// A 1x1 PNG, as the browser sends a (shrunk) receipt photo.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function setup() {
  const payments = new MockPayments({ webhookSecret: "h".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
  const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger: createLogger({ level: "silent" }) });
  const identity = createIdentityModule({ db, autoTrial: billing.startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const big = { limit: 1000, windowSeconds: 60 };
  const limiter = new MemoryRateLimiter({ ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: { limit: 1000, windowSeconds: 3600 }, verify: { limit: 1000, windowSeconds: 3600 } });
  const tokens = createStaffTokens("r".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
  const iss = await createTestIssuer();
  const app = await buildTestApp({
    guards: { customer: createCustomerGuard({ verify: createCustomerTokenVerifier(iss), resolveTenant: identity.resolveTenant, limiter }), idempotent: platform.requireIdempotencyKey },
    modules: [platform.module, identity.module, staff.module, createBillingModule({ service: billing, payments, appUrl: "http://localhost:5173", paymentsOpen: false }), createOpsModule({ db, requireStaff: staff.requireStaff, billing })],
  });
  const customer = async (email: string) => {
    const h = { authorization: `Bearer ${await iss.sign({ sub: randomUUID(), email, fullName: "Ayesha Owner" })}` };
    const ws = (await app.inject({ method: "GET", url: "/v1/me", headers: h })).json().workspace.id as string;
    return { h, ws };
  };
  const keyed = async (role: "admin" | "super_admin" | "support") => {
    const acct = await staff.createStaffAccount({ email: `${role}-${randomUUID().slice(0, 6)}@mushin.pk`, name: `${role} person`, role });
    return { id: acct.id, authorization: `Bearer ${await staffToken(tokens, acct.id, role)}` };
  };
  let n = 0;
  const send = (h: Record<string, string>, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url: "/v1/billing/bank-transfers", headers: { ...h, "idempotency-key": `bank-transfer-${++n}-${randomUUID()}` }, payload });
  return { app, customer, keyed, send, billing };
}

describe("pay by bank transfer (owner, 8 Dec)", () => {
  it("a receipt for a plan waits for the CEO; approving gives the plan, its credits and a payment, once", async () => {
    const { app, customer, keyed, send } = await setup();
    const { h, ws } = await customer("bank@brand.pk");
    // Not an image: refused before anything is stored.
    expect((await send(h, { kind: "subscription", planId: "growth", interval: "month", imageType: "image/png", imageBase64: Buffer.from("<html>not a photo</html>").toString("base64") })).statusCode).toBe(400);
    const sent = await send(h, { kind: "subscription", planId: "growth", interval: "month", imageType: "image/png", imageBase64: PNG, payerReference: "TRX-123456" });
    expect(sent.statusCode).toBe(201);
    const proof = sent.json() as { id: string; amountMinor: number; currency: string; status: string };
    const [growth] = await ownerQuery<{ m: string; c: string }>(`select display_monthly_minor m, display_currency c from platform.plans where id = 'growth'`);
    // The amount is the server's shown price, whatever the browser says.
    expect(proof).toMatchObject({ status: "pending", amountMinor: Number(growth?.m), currency: growth?.c.trim() });
    // One receipt waits at a time.
    expect((await send(h, { kind: "subscription", planId: "growth", interval: "month", imageType: "image/png", imageBase64: PNG })).statusCode).toBe(409);
    // The account sees its receipts; a plain team member does not (billing data, like the ledger).
    expect((await app.inject({ method: "GET", url: "/v1/billing/bank-transfers", headers: h })).json().proofs).toHaveLength(1);
    await ownerQuery(`update wp.workspace_members set role = 'member' where workspace_id = '${ws}'`);
    expect((await app.inject({ method: "GET", url: "/v1/billing/bank-transfers", headers: h })).statusCode).toBe(403);
    await ownerQuery(`update wp.workspace_members set role = 'owner' where workspace_id = '${ws}'`);
    // Admins and the CEO are told.
    const alerts = await ownerQuery<{ body: string }>(`select body from staff.notifications where kind = 'payment_proof'`);
    expect(alerts).toHaveLength(1);
    // The alert says who sent it (their email) and what for.
    expect(alerts[0]?.body).toMatch(/bank@brand.pk.*Growth plan, 1 month/);

    const admin = await keyed("admin");
    const list = (await app.inject({ method: "GET", url: "/admin/v1/ops/bank-transfers", headers: admin })).json();
    expect(list.proofs).toEqual([expect.objectContaining({ id: proof.id, workspaceId: ws, submittedByEmail: "bank@brand.pk", planName: expect.any(String), payerReference: "TRX-123456" })]);
    const img = await app.inject({ method: "GET", url: `/admin/v1/ops/bank-transfers/${proof.id}/image`, headers: admin });
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toBe("no-store");
    // An Admin sees it; only the CEO decides.
    expect((await app.inject({ method: "POST", url: `/admin/v1/ops/bank-transfers/${proof.id}/decision`, headers: admin, payload: { decision: "approve" } })).statusCode).toBe(403);
    const ceo = await keyed("super_admin");
    const ok = await app.inject({ method: "POST", url: `/admin/v1/ops/bank-transfers/${proof.id}/decision`, headers: ceo, payload: { decision: "approve" } });
    expect(ok.json()).toEqual({ status: "approved" });
    expect((await app.inject({ method: "POST", url: `/admin/v1/ops/bank-transfers/${proof.id}/decision`, headers: ceo, payload: { decision: "approve" } })).statusCode).toBe(409);

    const summary = (await app.inject({ method: "GET", url: "/v1/billing/summary", headers: h })).json();
    expect(summary).toMatchObject({ status: "active", plan: { id: "growth" }, bankTransfer: true, complimentary: false });
    // The customer is told: payment received and plan active (emailed with the account notifications).
    const told = await ownerQuery<{ kind: string }>(`select kind from wp.notifications where workspace_id = '${ws}' order by kind`);
    expect(told.map((n) => n.kind)).toEqual(expect.arrayContaining(["payment_received", "plan_purchased"]));
    const payments = await ownerQuery<{ kind: string; status: string; amount_minor: string }>(`select kind, status, amount_minor from wp.payments where workspace_id = '${ws}'`);
    expect(payments).toEqual([expect.objectContaining({ kind: "subscription", status: "completed" })]);
    // Counted as paying on the Subscriptions page, not as complimentary.
    const totals = (await app.inject({ method: "GET", url: "/admin/v1/ops/subscriptions", headers: admin })).json();
    expect(totals.plans.find((p: { id: string }) => p.id === "growth")).toMatchObject({ paying: 1, complimentary: 0 });
    // Never sent to the payment provider: changing or cancelling says to pay by bank again.
    expect((await app.inject({ method: "POST", url: "/v1/billing/subscription/cancel", headers: { ...h, "idempotency-key": `cancel-${randomUUID()}` } })).json()).toMatchObject({ error: { code: "CONFLICT" } });
    expect((await app.inject({ method: "GET", url: "/v1/billing/bank-transfers", headers: h })).json().proofs).toEqual([expect.objectContaining({ id: proof.id, status: "approved" })]);
  });

  it("paying again for the same plan extends it; a rejected receipt tells the customer why; a top-up adds credits", async () => {
    const { app, customer, keyed, send } = await setup();
    const { h, ws } = await customer("again@brand.pk");
    const ceo = await keyed("super_admin");
    const decide = async (id: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url: `/admin/v1/ops/bank-transfers/${id}/decision`, headers: ceo, payload });

    const first = (await send(h, { kind: "subscription", planId: "explorer", interval: "month", imageType: "image/png", imageBase64: PNG })).json() as { id: string };
    await decide(first.id, { decision: "approve" });
    const end1 = (await app.inject({ method: "GET", url: "/v1/billing/summary", headers: h })).json().currentPeriodEnd as string;
    const credits1 = (await app.inject({ method: "GET", url: "/v1/billing/summary", headers: h })).json().balance.available as number;

    const bad = (await send(h, { kind: "subscription", planId: "explorer", interval: "month", imageType: "image/png", imageBase64: PNG })).json() as { id: string };
    expect((await decide(bad.id, { decision: "reject" })).statusCode).toBe(400); // a reason is required
    expect((await decide(bad.id, { decision: "reject", note: "The amount on the receipt does not match." })).json()).toEqual({ status: "rejected" });
    expect(await ownerQuery(`select title from wp.notifications where workspace_id = '${ws}' and kind = 'bank_transfer_rejected'`)).toHaveLength(1);

    const second = (await send(h, { kind: "subscription", planId: "explorer", interval: "month", imageType: "image/png", imageBase64: PNG })).json() as { id: string };
    await decide(second.id, { decision: "approve" });
    const after = (await app.inject({ method: "GET", url: "/v1/billing/summary", headers: h })).json();
    // One month later, and this month's credits are kept (not granted twice, not taken away).
    expect(new Date(after.currentPeriodEnd).getTime()).toBeGreaterThan(new Date(end1).getTime() + 27 * 86_400_000);
    expect(after.balance.available).toBe(credits1);

    const [pack] = await ownerQuery<{ id: string; credits: number }>(`select id, credits from platform.topup_packs where active order by credits limit 1`);
    const topup = (await send(h, { kind: "topup", packId: pack?.id, imageType: "image/png", imageBase64: PNG })).json() as { id: string };
    await decide(topup.id, { decision: "approve" });
    expect((await app.inject({ method: "GET", url: "/v1/billing/summary", headers: h })).json().balance.available).toBe(credits1 + (pack?.credits ?? 0));
  });

  it("an account on a staff-given plan switches plan by bank transfer; a card-paid plan cannot be doubled", async () => {
    const { app, customer, keyed, send, billing } = await setup();
    const { h, ws } = await customer("switch@brand.pk");
    await billing.grantComplimentaryPlan({ workspaceId: ws, planId: "explorer", months: 1 });
    const ceo = await keyed("super_admin");
    const sent = await send(h, { kind: "subscription", planId: "growth", interval: "month", imageType: "image/png", imageBase64: PNG });
    expect(sent.statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: `/admin/v1/ops/bank-transfers/${(sent.json() as { id: string }).id}/decision`, headers: ceo, payload: { decision: "approve" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/v1/billing/summary", headers: h })).json()).toMatchObject({ plan: { id: "growth" }, bankTransfer: true });

    // A plan paid by card (provider subscription) is changed there; a bank receipt on top is refused before paying.
    const card = await customer("card@brand.pk");
    await ownerQuery(`update wp.subscriptions set plan_id = 'explorer', status = 'active', billing_interval = 'month', paddle_subscription_id = 'sub_card_1', current_period_end = now() + interval '20 days' where workspace_id = '${card.ws}'`);
    const refused = await send(card.h, { kind: "subscription", planId: "growth", interval: "month", imageType: "image/png", imageBase64: PNG });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.details.reason).toBe("card_plan_active");
  });
});

describe("outreach log (owner, 8 Dec)", () => {
  it("shows metadata to Admins but message contents only to the explicitly designated CEO", async () => {
    const { app, customer, keyed } = await setup();
    const { ws } = await customer("outreach@brand.pk");
    const [u] = await ownerQuery<{ id: string }>(`select user_id id from wp.workspace_members where workspace_id = '${ws}'`);
    const creatorId = randomUUID();
    const [a] = await ownerQuery<{ id: string }>(
      `insert into wp.approaches (workspace_id, creator_id, requested_by, reply_token, subject) values ('${ws}', '${creatorId}', '${u?.id}', 'abcdefghijklmnopqrstu', 'Collaboration for our summer launch') returning id`,
    );
    await ownerQuery(`insert into wp.approach_messages (approach_id, workspace_id, direction, sent_by, body, status) values ('${a?.id}', '${ws}', 'out', '${u?.id}', 'Hello, we would love to work with you.', 'sent')`);
    await ownerQuery(`insert into wp.approach_messages (approach_id, workspace_id, direction, body, status, provider_message_id) values ('${a?.id}', '${ws}', 'in', 'Sounds great, send details.', 'received', 'm-1')`);

    const admin = await keyed("admin");
    const deniedList = (await app.inject({ method: "GET", url: "/admin/v1/ops/outreach", headers: admin })).json();
    expect(deniedList.canReadContent).toBe(false);
    expect(deniedList.items).toEqual([
      expect.objectContaining({ id: a?.id, source: "customer", workspaceId: ws, senderEmail: null, subject: null, sent: 1, replies: 1, firstMessage: null }),
    ]);
    expect((await app.inject({ method: "GET", url: `/admin/v1/ops/outreach/${a?.id}`, headers: admin })).statusCode).toBe(403);
    const support = await keyed("support");
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/outreach", headers: support })).statusCode).toBe(403);

    const ceo = await keyed("super_admin");
    await ownerQuery(`update staff.staff_users set email = 'alisaad75878@gmail.com', can_read_creator_conversations = true where id = '${ceo.id}'`);
    const list = (await app.inject({ method: "GET", url: "/admin/v1/ops/outreach", headers: ceo })).json();
    expect(list.canReadContent).toBe(true);
    expect(list.items).toEqual([
      expect.objectContaining({ id: a?.id, source: "customer", workspaceId: ws, senderEmail: "outreach@brand.pk", subject: "Collaboration for our summer launch", sent: 1, replies: 1, firstMessage: "Hello, we would love to work with you." }),
    ]);
    const thread = (await app.inject({ method: "GET", url: `/admin/v1/ops/outreach/${a?.id}`, headers: ceo })).json();
    expect(thread.messages.map((m: { direction: string }) => m.direction)).toEqual(["out", "in"]);
    expect(await ownerQuery(`select action from staff.audit_log where action = 'ops.outreach.viewed'`)).toHaveLength(1);
  });

  it("enforces the conversation flag inside the inbox content function", async () => {
    const { keyed } = await setup();
    const admin = await keyed("super_admin");
    const ceo = await keyed("super_admin");
    await ownerQuery(`update staff.staff_users set email = 'alisaad75878@gmail.com', can_read_creator_conversations = true where id = '${ceo.id}'`);
    const [message] = await ownerQuery<{ id: string }>(`insert into platform.inbox_messages (message_id, direction, kind, address_encrypted, address_hash, subject, body)
      values ('ceo-boundary-test', 'in', 'other', 'sealed', repeat('a',64), 'Private subject', 'Private body') returning id`);
    await expect(db.withStaff(admin.id, async (tx) => tx.execute(sql`select * from platform.staff_inbox_message(${message?.id}, ${admin.id})`)))
      .rejects.toSatisfy(dbError(/conversation content access denied/));
    const opened = await db.withStaff(ceo.id, (tx) => tx.execute<{ body: string }>(sql`select * from platform.staff_inbox_message(${message?.id}, ${ceo.id})`));
    expect(opened[0]?.body).toBe("Private body");
  });
});
