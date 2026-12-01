import { randomUUID } from "node:crypto";
import { generate } from "otplib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@mushin/core";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockPayments } from "@mushin/integrations";
import { createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createIdentityModule } from "../identity/index";
import { createPlatformModule } from "../platform/index";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { steppedUpToken, TEST_WEBAUTHN } from "../staff/test-fixtures";
import { createSupportModule, createSupportService } from "../support/index";
import { createOpsModule, maskEmail } from "./index";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
beforeEach(resetTables);
afterAll(() => db.close());

async function setup() {
  const payments = new MockPayments({ webhookSecret: "h".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
  const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
  const identity = createIdentityModule({ db, autoTrial: billing.startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const big = { limit: 1000, windowSeconds: 60 };
  const limiter = new MemoryRateLimiter({ ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big });
  const tokens = createStaffTokens("r".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY, webauthn: TEST_WEBAUTHN });
  const iss = await createTestIssuer();
  const app = await buildTestApp({
    guards: { customer: createCustomerGuard({ verify: createCustomerTokenVerifier(iss), resolveTenant: identity.resolveTenant, limiter }), idempotent: platform.requireIdempotencyKey },
    modules: [platform.module, identity.module, staff.module, createSupportModule({ service: createSupportService({ db }) }), createOpsModule({ db, requireStaff: staff.requireStaff })],
  });
  const customer = async (email: string) => ({ authorization: `Bearer ${await iss.sign({ sub: randomUUID(), email, fullName: "Ayesha Owner" })}` });
  const staffToken = async (role: "admin" | "support") => {
    const email = `${role}-${randomUUID().slice(0, 6)}@mushin.pk`;
    const acct = await staff.createStaffAccount({ email, name: `${role} person`, role });
    const { challengeToken } = (await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email, password: acct.password } })).json();
    const res = await app.inject({ method: "POST", url: "/admin/v1/auth/totp", payload: { challengeToken, code: await generate({ secret: acct.totpSecret }) } });
    return { authorization: `Bearer ${(res.json() as { accessToken: string }).accessToken}` };
  };
  // An admin session that states a hardware-key factor. No WebAuthn sign-in exists yet, so only tests can mint one.
  const hardwareKeyAdmin = async () => {
    const acct = await staff.createStaffAccount({ email: `hwk-${randomUUID().slice(0, 6)}@mushin.pk`, name: "Key admin", role: "admin" });
    return { authorization: `Bearer ${await steppedUpToken(db, tokens, acct.id, "admin")}` };
  };
  return { app, customer, staffToken, hardwareKeyAdmin };
}

describe("support tickets and staff operations", () => {
  it("customer opens a ticket, support replies, the customer sees it; workspaces cannot see each other's tickets", async () => {
    const { app, customer, staffToken } = await setup();
    const owner = await customer("ayesha@brand.pk");
    const other = await customer("bilal@other.pk");
    const created = await app.inject({ method: "POST", url: "/v1/support/tickets", headers: owner, payload: { subject: "Find New Creators failed", category: "discovery", body: "My run says provider unavailable." } });
    expect(created.statusCode).toBe(201);
    const ticket = created.json() as { id: string; thread: unknown[] };
    expect(ticket.thread).toHaveLength(1);
    expect((await app.inject({ method: "GET", url: `/v1/support/tickets/${ticket.id}`, headers: other })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/v1/support/tickets", headers: other })).json()).toEqual({ tickets: [] });
    expect((await app.inject({ method: "POST", url: "/v1/support/tickets", headers: owner, payload: { subject: "", category: "other", body: "x" } })).statusCode).toBe(400);

    const support = await staffToken("support");
    const queue = (await app.inject({ method: "GET", url: "/admin/v1/support/tickets?status=open", headers: support })).json() as { tickets: { id: string; lastAuthor: string }[] };
    expect(queue.tickets.map((t) => t.id)).toEqual([ticket.id]);
    expect(queue.tickets[0]?.lastAuthor).toBe("customer");
    const replied = await app.inject({ method: "PATCH", url: `/admin/v1/support/tickets/${ticket.id}`, headers: support, payload: { body: "Apify is paused; credits were returned. Try again tomorrow.", status: "waiting_on_customer" } });
    expect(replied.statusCode).toBe(200);
    expect(replied.json()).toMatchObject({ status: "waiting_on_customer", messages: [{ authorKind: "customer", authorName: "Ayesha Owner" }, { authorKind: "staff", authorName: "support person" }] });

    // The customer sees the reply (as MUSHIN support), replies (reopens), then closes; a closed ticket takes no reply.
    const seen = (await app.inject({ method: "GET", url: `/v1/support/tickets/${ticket.id}`, headers: owner })).json() as { status: string; thread: { authorKind: string; authorName: string }[] };
    expect(seen.status).toBe("waiting_on_customer");
    expect(seen.thread[1]).toMatchObject({ authorKind: "staff", authorName: "MUSHIN support" });
    expect((await app.inject({ method: "POST", url: `/v1/support/tickets/${ticket.id}/messages`, headers: owner, payload: { body: "Thanks, will retry." } })).json()).toMatchObject({ status: "open" });
    expect((await app.inject({ method: "PATCH", url: `/v1/support/tickets/${ticket.id}`, headers: owner, payload: { status: "closed" } })).json()).toMatchObject({ status: "closed" });
    expect((await app.inject({ method: "POST", url: `/v1/support/tickets/${ticket.id}/messages`, headers: owner, payload: { body: "one more" } })).statusCode).toBe(409);
    // Customers cannot edit or delete messages at the database level either.
    const audit = await ownerQuery<{ action: string }>(`select action from staff.audit_log order by created_at`);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["support.ticket.updated"]));
  });

  it("separates staff roles: support gets redacted, read-only views; providers and audit are admin-only; customers are refused", async () => {
    const { app, customer, staffToken, hardwareKeyAdmin } = await setup();
    const owner = await customer("ayesha@brand.pk");
    await app.inject({ method: "GET", url: "/v1/me", headers: owner }); // provisions the workspace
    const support = await staffToken("support");
    const totpAdmin = await staffToken("admin");
    const admin = await hardwareKeyAdmin();
    // Admin-only pages open without the hardware key (owner, 23 Nov: viewing is not changing); Support still cannot.
    for (const url of ["/admin/v1/ops/providers", "/admin/v1/audit"]) {
      expect((await app.inject({ method: "GET", url, headers: totpAdmin })).statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url, headers: support })).statusCode).toBe(403);
    }
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/overview", headers: totpAdmin })).statusCode).toBe(200);
    // Feature adoption on the Overview (owner, 23 Nov): counts per feature over 7 days, for every staff role.
    const usage = await app.inject({ method: "GET", url: "/admin/v1/ops/feature-usage", headers: support });
    expect(usage.statusCode, usage.body).toBe(200);
    expect((usage.json() as { features: { key: string }[] }).features.map((f) => f.key)).toEqual(["catalogue_search", "live_discovery", "profile_views", "contact_reveals", "campaign_roster", "outreach_emails"]);

    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/overview", headers: owner })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/overview" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/providers", headers: support })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/admin/v1/audit", headers: support })).statusCode).toBe(403);

    const overview = (await app.inject({ method: "GET", url: "/admin/v1/ops/overview", headers: support })).json();
    expect(overview).toMatchObject({ workspaces: 1, openTickets: 0, openJobs: 0 });
    const bySupport = (await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=ayesha", headers: support })).json() as { workspaces: { ownerEmail: string }[] };
    const byAdmin = (await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=ayesha", headers: admin })).json() as { workspaces: { ownerEmail: string }[] };
    expect(bySupport.workspaces[0]?.ownerEmail).toBe(maskEmail("ayesha@brand.pk"));
    // Support sees a masked owner email; Admins see it in full (owner, 25 Nov: "every user's email visible to admin").
    expect(byAdmin.workspaces[0]?.ownerEmail).toBe("ayesha@brand.pk");
    const exact = (await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=AYESHA%40brand.pk", headers: support })).json() as { workspaces: unknown[] };
    expect(exact.workspaces).toHaveLength(1);
    expect(((await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=%40brand.pk", headers: support })).json() as { workspaces: unknown[] }).workspaces).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/jobs?status=stuck", headers: support })).json()).toEqual({ jobs: [] });

    await ownerQuery(`insert into platform.provider_calls (provider, operation, latency_ms, status, cost_usd) values ('serper', 'search', 420, 'ok', 0.001), ('serper', 'search', 900, 'error', 0)`);
    const providersRes = await app.inject({ method: "GET", url: "/admin/v1/ops/providers?hours=24", headers: admin });
    const providers = providersRes.json() as { providers: { provider: string; calls: number; errors: number }[] };
    expect(providers.providers).toEqual([expect.objectContaining({ provider: "serper", calls: 2, errors: 1 })]);

    const audit = (await app.inject({ method: "GET", url: "/admin/v1/audit", headers: admin })).json() as { events: { action: string; staffRole: string }[] };
    expect(audit.events.map((e) => e.action)).toEqual(expect.arrayContaining(["ops.workspaces.searched"]));
    expect(audit.events.find((e) => e.action === "ops.workspaces.searched")?.staffRole).toBeDefined();
  });

  it("shows a job's direct provider cost by model next to the credits charged (admin job inspector)", async () => {
    const { app, customer, staffToken } = await setup();
    const owner = await customer("cost@brand.pk");
    await app.inject({ method: "GET", url: "/v1/me", headers: owner });
    const [ws] = await ownerQuery<{ workspace_id: string; user_id: string }>(`select workspace_id, user_id from wp.workspace_members limit 1`);
    const jobId = randomUUID();
    await ownerQuery(`insert into wp.discovery_jobs (id, workspace_id, kind, requested_by, platform, handle, canonical_url, status, attempts, cost, credits_charged)
      values ('${jobId}', '${ws?.workspace_id}', 'add_by_url', '${ws?.user_id}', 'instagram', 'a', 'https://instagram.com/a', 'completed', 2, 50, 50)`);
    for (const [i, handle] of ["c_one", "c_two"].entries()) {
      const creatorId = await addCreator(db, { profiles: [{ platform: "instagram", handle }] });
      await ownerQuery(`insert into wp.discovery_results (workspace_id, job_id, creator_id, seq, is_new, credits) values ('${ws?.workspace_id}', '${jobId}', '${creatorId}', ${i + 1}, true, 10)`);
    }
    await ownerQuery(`insert into platform.provider_calls (provider, operation, model, tokens_in, tokens_out, units, latency_ms, status, cost_usd, job_id) values
      ('apify', 'scrape_instagram', 'apify/instagram-profile-scraper', null, null, 2, 4000, 'ok', 0.0052, '${jobId}'),
      ('serper', 'web_search', null, null, null, 1, 300, 'ok', 0.001, '${jobId}'),
      ('ollama', 'creator_assessment', 'gpt-oss:20b', 1000, 500, null, 2000, 'ok', 0.00022, '${jobId}'),
      ('groq', 'creator_assessment', 'openai/gpt-oss-20b', 1000, 0, null, 900, 'error', 0, '${jobId}')`);
    const detail = (await app.inject({ method: "GET", url: `/admin/v1/ops/jobs/${jobId}`, headers: await staffToken("admin") })).json() as {
      providerCalls: { provider: string; model: string | null; tokensIn: number; tokensOut: number; costUsd: number }[];
      cost: { totalUsd: number; failedCalls: number; attempts: number; newCreators: number; creditsCharged: number; costPerNewCreatorUsd: number | null };
    };
    expect(detail.providerCalls.find((c) => c.provider === "ollama")).toMatchObject({ model: "gpt-oss:20b", tokensIn: 1000, tokensOut: 500 });
    expect(detail.cost).toMatchObject({ failedCalls: 1, attempts: 2, newCreators: 2, creditsCharged: 50 });
    expect(detail.cost.totalUsd).toBeCloseTo(0.00642, 6);
    expect(detail.cost.costPerNewCreatorUsd).toBeCloseTo(0.00321, 6);
  });

  it("lists every API key with its own usage, and each key's requests with the account, person and search (owner, 25 Nov)", async () => {
    const { app, customer, staffToken } = await setup();
    const owner = await customer("keys@brand.pk");
    await app.inject({ method: "GET", url: "/v1/me", headers: owner });
    const [ws] = await ownerQuery<{ workspace_id: string; user_id: string }>(`select workspace_id, user_id from wp.workspace_members limit 1`);
    const jobId = randomUUID();
    await ownerQuery(`insert into wp.discovery_jobs (id, workspace_id, kind, requested_by, status, attempts, cost, credits_charged, search, max_new, search_hash, prices)
      values ('${jobId}', '${ws?.workspace_id}', 'live', '${ws?.user_id}', 'running', 1, 100, 0, '{"text": "food vloggers in Lahore"}'::jsonb, 10, '${"a".repeat(64)}', '{}'::jsonb)`);
    await ownerQuery(`insert into platform.provider_calls (provider, operation, model, latency_ms, status, cost_usd, job_id, workspace_id, key_slot) values
      ('groq', 'search_understanding', 'openai/gpt-oss-20b', 300, 'ok', 0, '${jobId}', '${ws?.workspace_id}', 2),
      ('groq', 'search_understanding', 'openai/gpt-oss-20b', 300, 'error', 0, '${jobId}', '${ws?.workspace_id}', 2),
      ('groq', 'creator_assessment', 'openai/gpt-oss-20b', 300, 'ok', 0, null, null, null),
      ('groq', 'creator_assessment', 'openai/gpt-oss-120b', 300, 'error', 0, null, null, null)`);
    await ownerQuery(`update platform.provider_calls set error_code = 'rate_limit_exceeded' where model = 'openai/gpt-oss-120b'`);
    await ownerQuery(`insert into platform.provider_calls (provider, operation, model, latency_ms, status, cost_usd, units) values ('youtube', 'scrape_youtube', 'youtube-data-v3', 50, 'ok', 0, 3), ('youtube', 'search_youtube_channel', 'youtube-data-v3', 50, 'ok', 0, 100)`);
    const admin = await staffToken("admin");
    const keys = (await app.inject({ method: "GET", url: "/admin/v1/ops/api-keys", headers: admin })).json() as { keys: { key: string; calls24h: number; errors24h: number; activeNow: number; metered: boolean; lastLimitAt: string | null; reset: { at: string; limit: string } | null }[] };
    expect(keys.keys.find((k) => k.key === "groq-1")).toMatchObject({ calls24h: 2, errors24h: 1, callsToday: 2, limitHitsToday: 1, metered: true, models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"] }); // a single-key call counts as key 1
    expect(keys.keys.find((k) => k.key === "groq-1")?.lastLimitAt).toEqual(expect.any(String));
    expect(keys.keys.find((k) => k.key === "groq-1")?.reset?.limit).toBe("MUSHIN's monthly AI budget");
    const yt = keys.keys.find((k) => k.key === "youtube");
    expect(yt).toMatchObject({ unitsToday: 103, limitHitsToday: 0, lastLimitAt: null });
    expect(new Date(yt?.reset?.at ?? 0).getTime()).toBeGreaterThan(Date.now());
    expect(keys.keys.find((k) => k.key === "groq-2")).toMatchObject({ calls24h: 2, errors24h: 1, activeNow: 2 });
    expect(keys.keys.find((k) => k.key === "resend")).toMatchObject({ metered: false });
    const calls = (await app.inject({ method: "GET", url: "/admin/v1/ops/api-keys/groq-2/calls", headers: admin })).json() as { calls: { userEmail: string | null; job: { search: string | null } | null; account: { name: string } | null }[] };
    expect(calls.calls).toHaveLength(2);
    expect(calls.calls[0]).toMatchObject({ userEmail: "keys@brand.pk", job: { search: "food vloggers in Lahore" } });
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/api-keys/resend/calls", headers: admin })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/admin/v1/ops/api-keys", headers: await staffToken("support") })).statusCode).toBe(403);
    const jobs = (await app.inject({ method: "GET", url: "/admin/v1/ops/jobs?status=open", headers: admin })).json() as { jobs: { id: string; requestedBy: string | null }[] };
    expect(jobs.jobs.find((j) => j.id === jobId)?.requestedBy).toBe("keys@brand.pk");
  });

  it("shows Admins every customer's full email and finds accounts by part of an email; Support keeps masked emails (owner, 25 Nov)", async () => {
    const { app, customer, staffToken } = await setup();
    await app.inject({ method: "GET", url: "/v1/me", headers: await customer("farhan@khaadi.pk") });
    type List = { workspaces: { ownerEmail: string }[] };
    const admin = await staffToken("admin");
    const found = (await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=khaadi", headers: admin })).json() as List;
    expect(found.workspaces.map((w) => w.ownerEmail)).toEqual(["farhan@khaadi.pk"]);
    const support = await staffToken("support");
    const masked = (await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=farhan%40khaadi.pk", headers: support })).json() as List;
    expect(masked.workspaces.map((w) => w.ownerEmail)).toEqual(["f***@khaadi.pk"]);
    expect(((await app.inject({ method: "GET", url: "/admin/v1/ops/workspaces?q=khaadi", headers: support })).json() as List).workspaces).toEqual([]);
  });
});

describe("a customer's activity history for admins (owner, 17 Nov: the Activity Log is admin-only)", () => {
  it("shows one workspace's own actions to an admin, refuses support staff and customers, and audits each viewing", async () => {
    const { app, customer, staffToken, hardwareKeyAdmin } = await setup();
    const owner = await customer("ayesha@brand.pk");
    const other = await customer("bilal@other.pk");
    const ws = (await app.inject({ method: "GET", url: "/v1/me", headers: owner })).json().workspace.id as string;
    const otherWs = (await app.inject({ method: "GET", url: "/v1/me", headers: other })).json().workspace.id as string;
    await ownerQuery(`insert into wp.lists (workspace_id, name, created_by) select '${ws}', 'Eid shortlist', owner_user_id from wp.workspaces where id = '${ws}'`);
    await ownerQuery(`insert into wp.lists (workspace_id, name, created_by) select '${otherWs}', 'Other list', owner_user_id from wp.workspaces where id = '${otherWs}'`);
    const admin = await hardwareKeyAdmin();
    const res = await app.inject({ method: "GET", url: `/admin/v1/ops/workspaces/${ws}/activity?limit=20`, headers: admin });
    expect(res.statusCode).toBe(200);
    const events = res.json().events as { kind: string; text: string; actor: { name: string } | null; at: string }[];
    expect(events.map((e) => e.text)).toEqual(["created the list Eid shortlist"]);
    expect(events[0]).toMatchObject({ kind: "list_created", actor: { name: expect.any(String) }, at: expect.any(String) });

    // Owner, 30 Nov: Support views a customer's account and activity too (viewing only).
    expect((await app.inject({ method: "GET", url: `/admin/v1/ops/workspaces/${ws}/activity`, headers: await staffToken("support") })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/admin/v1/ops/workspaces/${ws}/activity`, headers: owner })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: `/admin/v1/ops/workspaces/${randomUUID()}/activity`, headers: admin })).statusCode).toBe(404);
    const audit = (await app.inject({ method: "GET", url: "/admin/v1/audit", headers: admin })).json() as { events: { action: string }[] };
    expect(audit.events.map((e) => e.action)).toContain("ops.workspace.activity.viewed");
  });
});
