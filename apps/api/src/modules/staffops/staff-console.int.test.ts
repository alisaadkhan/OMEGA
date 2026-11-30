import { randomUUID } from "node:crypto";
import { generate } from "otplib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@mushin/core";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { MemoryStorage, MockPayments } from "@mushin/integrations";
import { createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { addCreator } from "../creators/test-fixtures";
import { createIdentityModule } from "../identity/index";
import { createInsightsModule } from "../insights/index";
import { createOpsModule } from "../ops/index";
import { createPlatformModule } from "../platform/index";
import { createStaffModule, createStaffTokens, type StaffRole } from "../staff/index";
import { softwareKey, TEST_WEBAUTHN } from "../staff/test-fixtures";
import { ATTACHMENT_BUCKET, createAttachments } from "../support";
import { createSupportModule, createSupportService } from "../support/index";
import { createTrialService } from "../trials";
import { createTrialsModule } from "../trials/index";
import { createStaffOpsModule } from "./index";

/**
 * Every staff console button whose endpoint had no HTTP test (owner, 29 Nov: "several buttons in the admin panel are
 * missing backend functionality: complete them all and fully test each"). Each case calls the route exactly as the
 * console does and checks what changed.
 */
const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
beforeEach(resetTables);
afterAll(() => db.close());

type H = Record<string, string>;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const reason = "Checked by hand against the profile today.";

async function setup() {
  const payments = new MockPayments({ webhookSecret: "h".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
  const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
  const identity = createIdentityModule({ db, autoTrial: billing.startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const big = { limit: 1000, windowSeconds: 60 };
  const limiter = new MemoryRateLimiter({ ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big });
  const staff = createStaffModule({ db, tokens: createStaffTokens("c".repeat(48)), encryptionKey: Buffer.alloc(32, 4), webauthn: TEST_WEBAUTHN });
  const storage = new MemoryStorage();
  const attachments = createAttachments({ db, storage });
  const reindexed: string[][] = [];
  const iss = await createTestIssuer();
  const app = await buildTestApp({
    guards: { customer: createCustomerGuard({ verify: createCustomerTokenVerifier(iss), resolveTenant: identity.resolveTenant, limiter }), idempotent: platform.requireIdempotencyKey },
    modules: [
      platform.module,
      identity.module,
      staff.module,
      createSupportModule({ service: createSupportService({ db }), attachments }),
      createOpsModule({ db, requireStaff: staff.requireStaff }),
      createInsightsModule({ db, requireStaff: staff.requireStaff }),
      createTrialsModule({ service: createTrialService({ db, startTrial: billing.startTrial }), limiter, requireStaff: staff.requireStaff }),
      createStaffOpsModule({
        db,
        billing,
        attachments,
        requireStaff: staff.requireStaff,
        createStaffAccount: staff.createStaffAccount,
        creators: { reindex: async (ids) => void reindexed.push(ids), remove: async () => undefined },
      }),
    ],
  });
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, headers: H, payload?: object) =>
    app.inject(payload === undefined ? { method, url, headers } : { method, url, headers, payload });
  const customer = async (email: string) => {
    const h = { authorization: `Bearer ${await iss.sign({ sub: randomUUID(), email, fullName: "Hira Owner" })}` };
    const me = (await call("GET", "/v1/me", h)).json() as { workspace: { id: string }; user: { id: string } };
    return { h, workspaceId: me.workspace.id, userId: me.user.id };
  };
  const signIn = async (role: StaffRole, name = `${role} person`) => {
    const email = `${role}-${randomUUID().slice(0, 6)}@mushin.pk`;
    const acct = await staff.createStaffAccount({ email, name, role });
    const { challengeToken } = (await call("POST", "/admin/v1/auth/login", {}, { email, password: acct.password })).json();
    const totp = { authorization: `Bearer ${(await call("POST", "/admin/v1/auth/totp", {}, { challengeToken, code: await generate({ secret: acct.totpSecret }) })).json().accessToken}` };
    if (role === "support") return { id: acct.id, h: totp, totp };
    const key = softwareKey();
    const reg = (await call("POST", "/admin/v1/security/keys/options", totp)).json().options;
    await call("POST", "/admin/v1/security/keys", totp, { response: key.register(reg), nickname: "Key", enrolmentCode: acct.enrolmentCode });
    const auth = (await call("POST", "/admin/v1/security/step-up/options", totp)).json().options;
    const strong = { authorization: `Bearer ${(await call("POST", "/admin/v1/security/step-up", totp, { response: key.assert(auth) })).json().accessToken}` };
    return { id: acct.id, h: strong, totp };
  };
  return { call, customer, signIn, storage, reindexed };
}

describe("staff console buttons, end to end (owner, 29 Nov)", () => {
  it("Creator Checks: Trash, Trash and Ban, and Restore change the creator, audit it and update search; Support cannot erase", async () => {
    const { call, signIn, reindexed } = await setup();
    const admin = await signIn("admin");
    const support = await signIn("support");
    const id = await addCreator(db, { displayName: "Lahore Shoes Official" });
    const status = async () => (await ownerQuery<{ status: string; trash_banned: boolean | null }>(`select status, trash_banned from gcp.creators where id = '${id}'`))[0];

    // Owner, 30 Nov: Support does creator checks too, but erasing a creator for good stays with Admins and the CEO.
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/remove`, support.h, { reason })).statusCode).toBe(403);
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/trash`, admin.totp, { reason: "short", ban: false })).statusCode).toBe(400);
    // Two-factor sign-in is enough here (no security key since 26 Nov).
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/trash`, admin.totp, { reason, ban: false })).json()).toEqual({ ok: true });
    expect((await status())?.status).toBe("trashed");
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/restore`, admin.totp, { reason })).json()).toEqual({ ok: true });
    expect((await status())?.status).toBe("active");
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/trash`, admin.totp, { reason, ban: true })).statusCode).toBe(200);
    expect(await status()).toEqual({ status: "trashed", trash_banned: true });
    expect(reindexed.flat().filter((x) => x === id)).toHaveLength(3);
    const actions = (await ownerQuery<{ action: string }>(`select action from staff.audit_log where action like 'catalogue.creator_%' order by created_at`)).map((a) => a.action);
    expect(actions).toEqual(["catalogue.creator_trashed", "catalogue.creator_restored", "catalogue.creator_banned"]);
  });

  it("Tickets: staff attach a file to a customer's ticket, list it, and download it; the customer sees it too", async () => {
    const { call, customer, signIn, storage } = await setup();
    const c = await customer("hira@brand.pk");
    const ticket = (await call("POST", "/v1/support/tickets", c.h, { subject: "Export is empty", category: "other", body: "Nothing in the file." })).json() as { id: string };
    const s = await signIn("support");
    const up = await call("POST", `/admin/v1/support/tickets/${ticket.id}/attachments`, s.h, { fileName: "steps.png", contentType: "image/png", sizeBytes: PNG.length });
    expect(up.statusCode).toBe(201);
    const { attachment, uploadUrl } = up.json() as { attachment: { id: string }; uploadUrl: string };
    await storage.put(ATTACHMENT_BUCKET, uploadUrl.split(`${ATTACHMENT_BUCKET}/`)[1] as string, PNG, "image/png");
    expect((await call("POST", `/admin/v1/support/tickets/${ticket.id}/attachments/${attachment.id}/complete`, s.h, {})).json()).toMatchObject({ status: "clean", uploadedBy: "staff" });
    const list = (await call("GET", `/admin/v1/support/tickets/${ticket.id}/attachments`, s.h)).json() as { attachments: { id: string }[] };
    expect(list.attachments.map((a) => a.id)).toEqual([attachment.id]);
    expect((await call("GET", `/admin/v1/support/tickets/${ticket.id}/attachments/${attachment.id}/download`, s.h)).json()).toMatchObject({ expiresInSeconds: 60 });
    const seen = (await call("GET", `/v1/support/tickets/${ticket.id}/attachments`, c.h)).json() as { attachments: { id: string }[] };
    expect(seen.attachments.map((a) => a.id)).toEqual([attachment.id]);
  });

  it("Tickets: the assign list names every active staff member who can take tickets", async () => {
    const { call, signIn } = await setup();
    const s = await signIn("support", "Sana Support");
    await signIn("admin", "Ali Admin");
    const out = (await call("GET", "/admin/v1/staff/assignable", s.h)).json() as { staff: { id: string; name: string }[] };
    expect(out.staff.map((x) => x.name).sort()).toEqual(["Ali Admin", "Sana Support"]);
  });

  it("Customer Access: staff end a granted access early, and the view closes at once", async () => {
    const { call, customer, signIn } = await setup();
    const c = await customer("owner@brand.pk");
    const s = await signIn("support");
    const req = (await call("POST", "/admin/v1/access-requests", s.h, { workspaceId: c.workspaceId, purpose: "Customer asked us to check their empty list." })).json() as { id: string };
    await call("POST", `/v1/support/access-requests/${req.id}/grant`, c.h, { minutes: 30 });
    expect((await call("GET", `/admin/v1/access-requests/${req.id}/view`, s.h)).statusCode).toBe(200);
    expect((await call("POST", `/admin/v1/access-requests/${req.id}/end`, s.h, {})).json()).toMatchObject({ status: "ended" });
    expect((await call("GET", `/admin/v1/access-requests/${req.id}/view`, s.h)).statusCode).toBeGreaterThanOrEqual(400);
  });

  it("Trials: staff look up an account by email before approving; unknown emails say so", async () => {
    const { call, customer, signIn } = await setup();
    const c = await customer("trial@brand.pk");
    const ceo = await signIn("super_admin");
    const found = await call("GET", "/admin/v1/trial-candidates?email=trial%40brand.pk", ceo.h);
    expect(found.statusCode).toBe(200);
    expect((found.json() as { workspaces: { id: string }[] }).workspaces.map((w) => w.id)).toEqual([c.workspaceId]);
    expect((await call("GET", "/admin/v1/trial-candidates?email=nobody%40brand.pk", ceo.h)).statusCode).toBe(404);
    // Owner, 30 Nov: Support and Admins approve trials too.
    expect((await call("GET", "/admin/v1/trial-candidates?email=trial%40brand.pk", (await signIn("support")).h)).statusCode).toBe(200);
  });

  it("Stats: counts the creators customers open, list, add to campaigns and reach out to, and what they search for", async () => {
    const { call, customer, signIn } = await setup();
    const c = await customer("stats@brand.pk");
    const a = await addCreator(db, { displayName: "Sana Cooks" });
    const b = await addCreator(db, { displayName: "Ali Travels" });
    const ws = c.workspaceId;
    await ownerQuery(`insert into wp.creator_profile_views (workspace_id, user_id, creator_id, platform) values ('${ws}', '${c.userId}', '${a}', 'instagram'), ('${ws}', '${c.userId}', '${a}', 'instagram'), ('${ws}', '${c.userId}', '${b}', 'instagram')`);
    const [list] = await ownerQuery<{ id: string }>(`insert into wp.lists (workspace_id, name, created_by) values ('${ws}', 'Food', '${c.userId}') returning id`);
    await ownerQuery(`insert into wp.list_members (list_id, workspace_id, creator_id, added_by) values ('${list?.id}', '${ws}', '${b}', '${c.userId}')`);
    await ownerQuery(`insert into wp.search_events (workspace_id, user_id, backend, results, complete, charged, has_text, filter_count, niches, platform, min_followers) values
      ('${ws}', '${c.userId}', 'postgres', 5, true, true, false, 2, array['Food & Cooking'], 'instagram', 100000),
      ('${ws}', '${c.userId}', 'postgres', 3, true, true, true, 0, null, null, null)`);
    const admin = await signIn("admin");
    const s = (await call("GET", "/admin/v1/analytics/creator-stats?days=30&limit=10", admin.h)).json();
    expect(s.totals).toEqual({ searches: 2, opened: 3, listed: 1, campaigned: 0, reached: 0 });
    expect(s.mostOpened.map((x: { name: string; count: number }) => [x.name, x.count])).toEqual([["Sana Cooks", 2], ["Ali Travels", 1]]);
    expect(s.mostListed.map((x: { name: string }) => x.name)).toEqual(["Ali Travels"]);
    expect(s.byNiche).toEqual(expect.arrayContaining([{ label: "Food & Cooking", count: 1 }, { label: "Any niche", count: 1 }]));
    expect(s.byPlatform).toEqual(expect.arrayContaining([{ label: "instagram", count: 1 }, { label: "any", count: 1 }]));
    expect(s.byTier).toEqual(expect.arrayContaining([{ label: "100k–1M", count: 1 }, { label: "Any size", count: 1 }]));
    // Owner, 30 Nov: Support sees Stats & Usage too (viewing only).
    expect((await call("GET", "/admin/v1/analytics/creator-stats?days=30&limit=10", (await signIn("support")).h)).statusCode).toBe(200);
    // Stats & Usage (owner design, 29 Nov): the creators acted on most with their saves, and niches searched per platform.
    const c2 = (await call("GET", "/admin/v1/analytics/catalogue-stats?days=30", admin.h)).json();
    // Opened or saved creators first; the rest of the searchable catalogue follows with 0 (owner, 30 Nov: never empty).
    expect(c2.topCreators.slice(0, 2).map((x: { name: string; views: number; saves: number }) => [x.name, x.views, x.saves])).toEqual([["Sana Cooks", 2, 0], ["Ali Travels", 1, 1]]);
    expect(c2.topCreators.slice(2).every((x: { views: number; saves: number }) => x.views === 0 && x.saves === 0)).toBe(true);
    expect(c2.topCreators.every((x: object) => "avatarUrl" in x && "city" in x)).toBe(true);
    expect(c2.nichesByPlatform).toEqual([{ platform: "instagram", niche: "Food & Cooking", count: 1 }]);
    expect(c2.catalogue).toMatchObject({ total: expect.any(Number), platforms: expect.any(Array) });
    expect((await call("GET", "/admin/v1/analytics/catalogue-stats?days=30", (await signIn("support")).h)).statusCode).toBe(200);
  });

  it("Settings: alert preferences mute a kind of alert in the bell (owner design, 25 Nov)", async () => {
    const { call, signIn } = await setup();
    const a = await signIn("admin");
    await ownerQuery(`select platform.staff_notify('ticket', 'all', 'New ticket', '', '#tickets', 'pref-test-ticket'), platform.staff_notify('trial_request', 'all', 'New trial request', '', '#trials', 'pref-test-trial')`);
    const kinds = async () => { const r = await call("GET", "/admin/v1/notifications", a.h); expect(r.statusCode, r.body).toBe(200); return (r.json() as { notifications: { kind: string }[] }).notifications.map((n) => n.kind).sort(); };
    expect(await kinds()).toEqual(["ticket", "trial_request"]);
    expect((await call("PUT", "/admin/v1/notifications/preferences", a.h, { muted: ["ticket"] })).json()).toEqual({ muted: ["ticket"] });
    expect((await call("GET", "/admin/v1/notifications/preferences", a.h)).json()).toEqual({ muted: ["ticket"] });
    expect(await kinds()).toEqual(["trial_request"]);
    expect((await call("PUT", "/admin/v1/notifications/preferences", a.h, { muted: ["not_a_kind"] })).statusCode).toBe(400);
  });

  it("Settings: upload, show and remove a profile photo; a fake image is refused", async () => {
    const { call, signIn } = await setup();
    const s = await signIn("support");
    const photo = `data:image/png;base64,${PNG.toString("base64")}`;
    expect((await call("GET", "/admin/v1/me/avatar", s.h)).json()).toEqual({ avatar: null });
    expect((await call("PUT", "/admin/v1/me/avatar", s.h, { avatar: photo })).statusCode).toBe(204);
    expect((await call("GET", "/admin/v1/me/avatar", s.h)).json()).toEqual({ avatar: photo });
    expect((await call("PUT", "/admin/v1/me/avatar", s.h, { avatar: `data:image/png;base64,${Buffer.from("<svg/>").toString("base64")}` })).statusCode).toBe(400);
    expect((await call("DELETE", "/admin/v1/me/avatar", s.h)).statusCode).toBe(204);
    expect((await call("GET", "/admin/v1/me/avatar", s.h)).json()).toEqual({ avatar: null });
  });

  it("System Health: every outside service is listed with whether it is set, never the key itself", async () => {
    const { call, signIn } = await setup();
    const res = await call("GET", "/admin/v1/ops/integrations", (await signIn("admin")).h);
    expect(res.statusCode).toBe(200);
    const list = (res.json() as { integrations: { key: string; configured: boolean; name: string }[] }).integrations;
    expect(list.length).toBeGreaterThan(5);
    expect(list.every((i) => typeof i.configured === "boolean" && i.name.length > 0)).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/sk-|re_[A-Za-z0-9]{8}|AIza/);
  });
});
