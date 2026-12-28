import { randomUUID } from "node:crypto";
import { generate } from "otplib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@mushin/core";
import { providerPaused } from "@mushin/db";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockPayments, MockEmailProvider } from "@mushin/integrations";
import { createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createIdentityModule } from "../identity/index";
import { createOpsModule } from "../ops/index";
import { createPlatformModule } from "../platform/index";
import { createStaffModule, createStaffTokens, type StaffRole } from "../staff/index";
import { createSupportModule, createSupportService } from "../support/index";
import { createStaffOpsModule } from "./index";
import { withEmailLog } from "../../email/log";
import { addCreator } from "../creators/test-fixtures";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
let clock = Date.now();
const now = () => new Date(clock);
beforeEach(async () => {
  await resetTables();
  clock = Date.now();
});
afterAll(() => db.close());

type H = Record<string, string>;
let testAlerts = 0;
/** Fake YouTube refresher for staff "Refresh now": records the channel and, unless told to fail, marks it read now. */
const ytRefreshes: string[] = [];
let ytRefreshFails = false;
const testMail = new MockEmailProvider();
async function setup() {
  testAlerts = 0;
  testMail.sent.length = 0;
  const payments = new MockPayments({ webhookSecret: "h".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
  const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
  const identity = createIdentityModule({ db, autoTrial: billing.startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const big = { limit: 1000, windowSeconds: 60 };
  const limiter = new MemoryRateLimiter({ ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: { limit: 1000, windowSeconds: 3600 }, verify: { limit: 1000, windowSeconds: 3600 } });
  const tokens = createStaffTokens("s".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: Buffer.alloc(32, 9) });
  const iss = await createTestIssuer();
  const app = await buildTestApp({
    guards: { customer: createCustomerGuard({ verify: createCustomerTokenVerifier(iss), resolveTenant: identity.resolveTenant, limiter }), idempotent: platform.requireIdempotencyKey },
    modules: [
      platform.module,
      identity.module,
      staff.module,
      createSupportModule({ service: createSupportService({ db }) }),
      createOpsModule({ db, billing, requireStaff: staff.requireStaff }),
      createStaffOpsModule({ db, billing, requireStaff: staff.requireStaff, createStaffAccount: staff.createStaffAccount, now, alerts: { notifier: { sendTest: async () => void testAlerts++ }, channel: "webhook" },
        emailPreview: { provider: withEmailLog(testMail, db, logger), from: "MUSHIN <team@mushin.pk>", appUrl: "http://app.test" },
        youtubeRefresher: async () => async (t) => {
          ytRefreshes.push(t.canonicalUrl);
          if (ytRefreshFails) throw new Error("YouTube quota used up for today");
          const [row] = await ownerQuery<{ creator_id: string }>(`update gcp.creator_profiles set last_scraped_at = now() where canonical_url = '${t.canonicalUrl}' returning creator_id`);
          return { kind: "saved", creatorId: row?.creator_id ?? "" } as never;
        } }),
    ],
  });
  const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, headers: H, payload?: object) => app.inject(payload === undefined ? { method, url, headers } : { method, url, headers, payload });
  const customer = async (email: string) => {
    const h = { authorization: `Bearer ${await iss.sign({ sub: randomUUID(), email, fullName: "Ayesha Owner" })}` };
    const me = (await call("GET", "/v1/me", h)).json() as { workspace: { id: string } };
    return { h, workspaceId: me.workspace.id };
  };
  /** Password + TOTP sign-in, exactly as in the console (passkeys removed, owner 9 Dec). */
  const signIn = async (role: StaffRole) => {
    const email = `${role}-${randomUUID().slice(0, 6)}@mushin.pk`;
    const acct = await staff.createStaffAccount({ email, name: `${role} ${email.slice(-10, -9)}`, role });
    const { challengeToken } = (await call("POST", "/admin/v1/auth/login", {}, { email, password: acct.password })).json();
    const totp = { authorization: `Bearer ${(await call("POST", "/admin/v1/auth/totp", {}, { challengeToken, code: await generate({ secret: acct.totpSecret }) })).json().accessToken}` };
    return { id: acct.id, email, h: totp, totp };
  };
  /** A staff account with two-factor off (0094): the password alone starts the session, with no "otp" factor. */
  const signInPasswordOnly = async (role: StaffRole) => {
    const email = `${role}-nofa-${randomUUID().slice(0, 6)}@mushin.pk`;
    const acct = await staff.createStaffAccount({ email, name: `${role} no 2FA`, role, twoFactor: false });
    const r = (await call("POST", "/admin/v1/auth/login", {}, { email, password: acct.password })).json() as { accessToken?: string };
    expect(r.accessToken).toBeTruthy();
    return { id: acct.id, email, h: { authorization: `Bearer ${r.accessToken}` } };
  };
  return { app, call, customer, signIn, signInPasswordOnly, billing };
}
const reason = "Customer reported a failed run; verified in the job inspector.";
const audit = async (action: string) => ownerQuery<{ staff_id: string; workspace_id: string | null; metadata: Record<string, unknown> }>(`select staff_id, workspace_id, metadata from staff.audit_log where action = '${action}' order by created_at`);

describe("two-person approvals", () => {
  it("credit grants are the CEO's alone: Admins and Support are refused, the grant runs once as an adjustment, audited", async () => {
    const { call, customer, signIn } = await setup();
    const { workspaceId } = await customer("ayesha@brand.pk");
    const available = async () => Number((await ownerQuery<{ n: string }>(`select coalesce(sum(remaining), 0) n from wp.credit_lots where workspace_id = '${workspaceId}'`))[0]?.n ?? 0);
    const [ceo, admin, support] = [await signIn("super_admin"), await signIn("admin"), await signIn("support")];
    const body = { action: "credits.grant", payload: { workspaceId, amount: 150, expiresInDays: 90 }, reason };
    // Audit, 28 Dec: an Admin's request had no page to be approved from, so Admins cannot request or decide at all.
    for (const who of [admin, support]) {
      const r = await call("POST", "/admin/v1/approvals", who.h, body);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.details?.reason).not.toBe("two_factor_required");
    }
    expect((await call("POST", "/admin/v1/approvals", ceo.h, { ...body, reason: "too short" })).statusCode).toBe(400);
    const req = (await call("POST", "/admin/v1/approvals", ceo.h, body)).json() as { id: string; status: string };
    expect(req.status).toBe("pending");
    expect((await call("POST", "/admin/v1/approvals", ceo.h, body)).json().id).toBe(req.id); // same request, not a second one
    expect((await call("POST", `/admin/v1/approvals/${req.id}/decision`, admin.h, { decision: "approve" })).statusCode).toBe(403);
    expect((await call("POST", `/admin/v1/approvals/${req.id}/decision`, support.h, { decision: "approve" })).statusCode).toBe(403);
    const before = await available();
    const done = (await call("POST", `/admin/v1/approvals/${req.id}/decision`, ceo.h, { decision: "approve", note: "Matches the incident." })).json();
    expect(done).toMatchObject({ status: "executed", decidedBy: { id: ceo.id }, result: { amount: 150 } });
    expect(await available()).toBe(before + 150);
    expect((await call("POST", `/admin/v1/approvals/${req.id}/decision`, ceo.h, { decision: "approve" })).statusCode).toBe(409);
    const ledger = await ownerQuery<{ kind: string; amount: number; source_ref: string }>(`select kind, amount, source_ref from wp.credit_ledger where source_ref like 'approval:%'`);
    expect(ledger).toEqual([{ kind: "grant", amount: 150, source_ref: `approval:${req.id}` }]);
    expect((await audit("approvals.executed"))[0]).toMatchObject({ staff_id: ceo.id });
  });

  // Audit, 28 Dec: money and staff changes need a sign-in with two-factor, like Creator Checks and escrow decisions.
  it("money and staff changes are refused without a two-factor sign-in and pass the gate with one", async () => {
    const { call, customer, signIn, signInPasswordOnly } = await setup();
    const { workspaceId } = await customer("sara@brand.pk");
    const [ceoNoFa, ceo, target] = [await signInPasswordOnly("super_admin"), await signIn("super_admin"), await signIn("support")];
    const zero = "00000000-0000-0000-0000-000000000000";
    const changes: [ "POST" | "PUT", string, object][] = [
      ["POST", `/admin/v1/ops/bank-transfers/${zero}/decision`, { decision: "reject", note: "Receipt does not match the statement." }],
      ["POST", `/admin/v1/ops/workspaces/${workspaceId}/plan`, { planId: "growth", months: 1, reason }],
      ["PUT", "/admin/v1/ops/pricing/plans/growth", { monthlyCredits: 15000 }],
      ["PUT", "/admin/v1/ops/pricing/actions/search_existing", { credits: 200 }],
      ["POST", "/admin/v1/staff", { email: `new-${randomUUID().slice(0, 6)}@mushin.pk`, name: "New Support" }],
      ["POST", `/admin/v1/staff/${target.id}/password-reset`, { reason }],
      ["POST", `/admin/v1/ops/workspaces/${workspaceId}/suspend`, { reason }],
      ["POST", `/admin/v1/ops/workspaces/${workspaceId}/restore`, { reason }],
      ["POST", "/admin/v1/approvals", { action: "credits.grant", payload: { workspaceId, amount: 10, expiresInDays: 30 }, reason }],
      ["POST", `/admin/v1/approvals/${zero}/decision`, { decision: "reject", note: "Not needed." }],
    ];
    for (const [method, url, body] of changes) {
      const refused = await call(method, url, ceoNoFa.h, body);
      expect(refused.statusCode, `${method} ${url} without two-factor`).toBe(403);
      expect(refused.json().error.details, `${method} ${url} without two-factor`).toMatchObject({ reason: "two_factor_required" });
      const passed = await call(method, url, ceo.h, body);
      expect(passed.json().error?.details?.reason ?? null, `${method} ${url} with two-factor`).not.toBe("two_factor_required");
      expect(passed.statusCode, `${method} ${url} with two-factor`).toBeLessThan(500);
    }
    // Nothing changed for the password-only session; reading still works without two-factor.
    expect((await ownerQuery<{ n: string }>(`select count(*) n from staff.audit_log where staff_id = '${ceoNoFa.id}' and action not like 'staff.login%'`))[0]?.n).toBe("0");
    expect((await call("GET", "/admin/v1/ops/overview", ceoNoFa.h)).statusCode).toBe(200);
  });

  // Owner directive 2026-11-03 (0071): the owner can grant or refund credits in one step; nothing else loses its second person.
  it("a Super Admin may approve their own credit grant (flagged and audited); nobody else self-approves, and nothing else is", async () => {
    const { call, customer, signIn } = await setup();
    const { workspaceId } = await customer("bilal@brand.pk");
    const [sa, admin] = [await signIn("super_admin"), await signIn("admin")];
    const grant = (await call("POST", "/admin/v1/approvals", sa.h, { action: "credits.grant", payload: { workspaceId, amount: 50, expiresInDays: 30 }, reason })).json() as { id: string };
    const done = (await call("POST", `/admin/v1/approvals/${grant.id}/decision`, sa.h, { decision: "approve", note: "Ticket refund." })).json();
    expect(done).toMatchObject({ status: "executed", decidedBy: { id: sa.id }, requestedBy: { id: sa.id }, result: { amount: 50 } });
    expect((await ownerQuery<{ self_approved: boolean }>(`select self_approved from staff.approvals where id = '${grant.id}'`))[0]?.self_approved).toBe(true);
    expect((await audit("approvals.approved")).find((r) => (r.metadata as { approvalId?: string }).approvalId === grant.id)?.metadata).toMatchObject({ selfApproved: true });
    // An Admin can no longer request a grant at all (audit, 28 Dec).
    expect((await call("POST", "/admin/v1/approvals", admin.h, { action: "credits.grant", payload: { workspaceId, amount: 50, expiresInDays: 30 }, reason })).statusCode).toBe(403);
    // A pending request from an Admin (written before 28 Dec) still cannot be flagged self-approved by the database.
    const [own] = await ownerQuery<{ id: string }>(`insert into staff.approvals (action_type, target_type, target_id, payload, reason, requires_super_admin, requested_by, idempotency_key, expires_at)
      values ('credits.grant', 'workspace', '${workspaceId}', '{"workspaceId":"${workspaceId}","amount":50,"expiresInDays":30}', '${reason}', false, '${admin.id}', 'legacy-${randomUUID()}', now() + interval '1 day') returning id`);
    // No Approvals page (owner, 29 Nov; 0108): the CEO suspends a staff member in one step too, flagged and audited.
    const suspend = (await call("POST", "/admin/v1/approvals", sa.h, { action: "staff.suspend", payload: { staffId: admin.id, suspended: true }, reason })).json() as { id: string };
    expect((await call("POST", `/admin/v1/approvals/${suspend.id}/decision`, sa.h, { decision: "approve" })).json()).toMatchObject({ status: "executed" });
    expect((await ownerQuery<{ self_approved: boolean }>(`select self_approved from staff.approvals where id = '${suspend.id}'`))[0]?.self_approved).toBe(true);
    // The database refuses a self-approval flag for anyone but an active Super Admin.
    await expect(ownerQuery(`update staff.approvals set status = 'approved', decided_by = requested_by, decided_at = now(), self_approved = true where id = '${own?.id ?? ""}'`)).rejects.toThrow(/Super Admin/);
  });

  it("staff role changes need a Super Admin request and a different Super Admin's approval; Super Admins are untouchable", async () => {
    const { call, signIn } = await setup();
    const [s1, s2, admin, support] = [await signIn("super_admin"), await signIn("super_admin"), await signIn("admin"), await signIn("support")];
    const promote = { action: "staff.role.change", payload: { staffId: support.id, role: "admin" }, reason };
    expect((await call("POST", "/admin/v1/approvals", admin.h, promote)).statusCode).toBe(403); // Admins cannot request escalation
    expect((await call("POST", "/admin/v1/approvals", s1.h, { ...promote, payload: { staffId: support.id, role: "super_admin" } })).statusCode).toBe(400);
    expect((await call("POST", "/admin/v1/approvals", s1.h, { ...promote, payload: { staffId: s2.id, role: "admin" } })).json().error.details).toMatchObject({ reason: "super_admin_protected" });
    expect((await call("POST", "/admin/v1/approvals", s1.h, { ...promote, payload: { staffId: s1.id, role: "admin" } })).json().error.details).toMatchObject({ reason: "self_target" });
    const req = (await call("POST", "/admin/v1/approvals", s1.h, promote)).json() as { id: string; requiresSuperAdmin: boolean };
    expect(req.requiresSuperAdmin).toBe(true);
    // Admins cannot decide approvals at all since 28 Dec (audit): refused by the role check before the co-sign rule.
    const byAdmin = await call("POST", `/admin/v1/approvals/${req.id}/decision`, admin.h, { decision: "approve" });
    expect(byAdmin.statusCode).toBe(403);
    expect(byAdmin.json().error.code).toBe("FORBIDDEN");
    expect((await call("POST", `/admin/v1/approvals/${req.id}/decision`, s2.h, { decision: "approve" })).json()).toMatchObject({ status: "executed" });
    expect((await ownerQuery<{ role: string }>(`select role from staff.staff_users where id = '${support.id}'`))[0]?.role).toBe("admin");
    // The promoted person's old token stops working (role checked per request) and their sessions are revoked.
    expect((await call("GET", "/admin/v1/me", support.h)).statusCode).toBe(401);
  });

  it("suspending staff is co-signed and takes effect at once; rejected and expired requests do nothing", async () => {
    const { call, signIn } = await setup();
    const [s1, s2, admin] = [await signIn("super_admin"), await signIn("super_admin"), await signIn("admin")];
    const rejected = (await call("POST", "/admin/v1/approvals", s1.h, { action: "staff.suspend", payload: { staffId: admin.id, suspended: true }, reason })).json() as { id: string };
    expect((await call("POST", `/admin/v1/approvals/${rejected.id}/decision`, s2.h, { decision: "reject", note: "Not needed" })).json()).toMatchObject({ status: "rejected" });
    expect((await call("GET", "/admin/v1/me", admin.h)).statusCode).toBe(200);
    clock += 25 * 3_600_000; // next day: a new request, which then expires unanswered
    const late = (await call("POST", "/admin/v1/approvals", s1.h, { action: "staff.suspend", payload: { staffId: admin.id, suspended: true }, reason })).json() as { id: string };
    clock += 25 * 3_600_000;
    expect((await call("POST", `/admin/v1/approvals/${late.id}/decision`, s2.h, { decision: "approve" })).json().error.details).toMatchObject({ reason: "expired" });
    clock += 25 * 3_600_000;
    const req = (await call("POST", "/admin/v1/approvals", s1.h, { action: "staff.suspend", payload: { staffId: admin.id, suspended: true }, reason })).json() as { id: string };
    expect((await call("POST", `/admin/v1/approvals/${req.id}/decision`, s2.h, { decision: "approve" })).json()).toMatchObject({ status: "executed" });
    expect((await call("GET", "/admin/v1/me", admin.h)).statusCode).toBe(401);
  });
});

// Owner directive 2026-11-03 (addendum item 4): staff review creators whose country is unknown and possible minors.
describe("catalogue review", () => {
  it("lists unknown countries; Support can look but not decide; an Admin's evidence-backed country re-decides the profiles and is audited", async () => {
    const { call, signIn } = await setup();
    const id = await addCreator(db, { displayName: "Unknown Country", confirmedCountry: null, country: null, profiles: [{ followers: 40_000, bio: "Bridal looks" }] });
    const small = await addCreator(db, { displayName: "Too Small", confirmedCountry: null, country: null, profiles: [{ followers: 900, bio: "hi" }] });
    await ownerQuery(`update gcp.creator_profiles set country_status = 'unknown', country = null, country_source = null where creator_id in ('${id}', '${small}')`);
    const [support, admin] = [await signIn("support"), await signIn("admin")];
    const list = (await call("GET", "/admin/v1/catalogue/review?kind=country", support.h)).json() as { items: { id: string; profiles: { countryStatus: string }[] }[]; counts: { country: number } };
    expect(list.items.map((i) => i.id)).toEqual([id]);
    expect(list.counts.country).toBe(1);
    const body = { country: "pk", evidence: "Wikipedia: Lahore-based bridal artist (https://en.wikipedia.org/wiki/Example)" };
    // Owner, 30 Nov: Support decides creator checks too.
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/country`, admin.h, { ...body, evidence: "trust me" })).statusCode).toBe(400);
    const done = (await call("POST", `/admin/v1/catalogue/creators/${id}/country`, admin.h, body)).json() as { changed: { to: string }[] };
    expect(done.changed).toEqual([expect.objectContaining({ to: "pakistan" })]);
    const [row] = await ownerQuery<{ public_country: string; public_country_source: string; country_status: string; country_source: string }>(`select c.public_country, c.public_country_source, p.country_status, p.country_source from gcp.creators c join gcp.creator_profiles p on p.creator_id = c.id where c.id = '${id}'`);
    expect(row).toMatchObject({ public_country: "PK", country_status: "pakistan", country_source: "public_record" });
    expect(row?.public_country_source).toMatch(/^Staff review: Wikipedia/);
    expect((await ownerQuery<{ n: number }>(`select count(*)::int n from platform.outbox where event_type = 'creator.changed' and aggregate_id = '${id}'`))[0]?.n).toBeGreaterThan(0);
    expect((await audit("catalogue.country_set"))[0]).toMatchObject({ staff_id: admin.id, metadata: { creatorId: id, country: "PK" } });
    expect(((await call("GET", "/admin/v1/catalogue/review?kind=country", admin.h)).json() as { items: unknown[] }).items).toEqual([]);
    expect((await call("POST", `/admin/v1/catalogue/creators/${randomUUID()}/country`, admin.h, body)).statusCode).toBe(404);
  });

  it("searches the whole catalogue by name or handle, largest first, saying whether customers can find each creator (owner, 22 Nov)", async () => {
    const { call, signIn } = await setup();
    const big = await addCreator(db, { displayName: "Ayesha Bakes", profiles: [{ followers: 90_000, bio: "Cakes in Lahore" }] });
    const small = await addCreator(db, { displayName: "Ayesha Small", profiles: [{ followers: 12_000, bio: "Home baking" }] });
    await addCreator(db, { displayName: "Someone Else", profiles: [{ followers: 50_000, bio: "Cars" }] });
    const support = await signIn("support");
    const r = (await call("GET", "/admin/v1/catalogue/creators?q=ayesha", support.h)).json() as { items: { id: string; eligible: boolean; hiddenBecause: string[] }[]; total: number };
    expect(r.items.map((i) => i.id)).toEqual([big, small]);
    expect(r.total).toBe(2);
    expect(r.items[0]).toMatchObject({ eligible: expect.any(Boolean), hiddenBecause: expect.any(Array) });
    expect(((await call("GET", "/admin/v1/catalogue/creators?q=%25", support.h)).json() as { total: number }).total).toBe(0);
    expect(((await call("GET", "/admin/v1/catalogue/creators", support.h)).json() as { total: number }).total).toBe(3);
  });

  it("restores a person wrongly marked as an organisation (0072), audited", async () => {
    const { call, signIn } = await setup();
    const id = await addCreator(db, { displayName: "Marked Organisation" });
    await ownerQuery(`update gcp.creators set organisation_category = 'Restaurant' where id = '${id}'`);
    const admin = await signIn("admin");
    expect(((await call("GET", "/admin/v1/catalogue/review?kind=organisation", admin.h)).json() as { items: { id: string; organisationCategory: string }[] }).items).toEqual([expect.objectContaining({ id, organisationCategory: "Restaurant" })]);
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/organisation-override`, admin.h, { reason: "Chef and food creator; the account is personal." })).json()).toEqual({ cleared: true });
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/organisation-override`, admin.h, { reason: "Chef and food creator; the account is personal." })).statusCode).toBe(409);
    expect((await audit("catalogue.organisation_cleared"))[0]).toMatchObject({ staff_id: admin.id, metadata: { creatorId: id } });
  });

  it("clears a possible-minor flag once, with who and why", async () => {
    const { call, signIn } = await setup();
    const id = await addCreator(db, { displayName: "Flagged Minor", isMinor: true });
    const admin = await signIn("admin");
    expect(((await call("GET", "/admin/v1/catalogue/review?kind=minor", admin.h)).json() as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([id]);
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/minor-override`, admin.h, { reason: "Verified adult: graduated university in 2019 (LinkedIn)." })).json()).toEqual({ cleared: true });
    expect((await ownerQuery<{ by: string }>(`select minor_override_by_staff_id by from gcp.creators where id = '${id}'`))[0]?.by).toBe(admin.id);
    expect((await call("POST", `/admin/v1/catalogue/creators/${id}/minor-override`, admin.h, { reason: "Verified adult: graduated university in 2019 (LinkedIn)." })).statusCode).toBe(409);
    expect((await audit("catalogue.minor_cleared"))[0]).toMatchObject({ staff_id: admin.id });
  });
});

describe("operations controls", () => {
  it("pausing a provider needs an Admin with a key and a reason, is idempotent and audited; the worker reads it", async () => {
    const { call, signIn } = await setup();
    const [admin, support] = [await signIn("admin"), await signIn("support")];
    expect((await call("PUT", "/admin/v1/ops/provider-controls/apify", support.h, { paused: true, reason })).statusCode).toBe(403);
    expect((await call("PUT", "/admin/v1/ops/provider-controls/apify", admin.h, { paused: true, reason: "short" })).statusCode).toBe(400);
    expect((await call("PUT", "/admin/v1/ops/provider-controls/youtube", admin.h, { paused: true, reason })).statusCode).toBe(400); // not pausable from here
    const res = (await call("PUT", "/admin/v1/ops/provider-controls/apify", admin.h, { paused: true, reason })).json() as { providers: { provider: string; paused: boolean; changedBy: string | null }[] };
    expect(res.providers.find((p) => p.provider === "apify")).toMatchObject({ paused: true, changedBy: expect.any(String) });
    await call("PUT", "/admin/v1/ops/provider-controls/apify", admin.h, { paused: true, reason });
    expect(await audit("ops.provider.paused")).toHaveLength(1);
    expect(await providerPaused(db, "apify")).toBe(true);
    await call("PUT", "/admin/v1/ops/provider-controls/apify", admin.h, { paused: false, reason: "Provider confirmed the incident is over." });
    expect(await providerPaused(db, "apify")).toBe(false);
  });

  it("cancels a live run once, refuses add-by-link cancels, and re-dispatches only a stuck job", async () => {
    const { call, customer, signIn } = await setup();
    const admin = await signIn("admin");
    let workspaceId = "";
    const job = async (kind: "live" | "add_by_url", ageMinutes: number) => {
      workspaceId = (await customer(`jobs-${randomUUID().slice(0, 6)}@brand.pk`)).workspaceId;
      const [m] = await ownerQuery<{ user_id: string }>(`select user_id from wp.workspace_members where workspace_id = '${workspaceId}'`);
      const id = randomUUID();
      const live = kind === "live";
      await ownerQuery(`insert into wp.discovery_jobs (id, workspace_id, kind, requested_by, platform, handle, canonical_url, status, attempts, cost, credits_charged, created_at${live ? ", search, max_new, search_hash, prices" : ""})
        values ('${id}', '${workspaceId}', '${kind}', '${m?.user_id}', ${live ? "null, null, null" : "'instagram', 'a', 'https://instagram.com/a'"}, 'running', 1, 100, 0, now() - interval '${ageMinutes} minutes'${live ? `, '{"text":"food","filters":{}}', 5, '${"a".repeat(64)}', '{}'` : ""})`);
      return id;
    };
    const live = await job("live", 2);
    expect((await call("POST", `/admin/v1/ops/jobs/${live}/cancel`, admin.h, { reason })).json()).toEqual({ status: "cancel_requested" });
    expect((await call("POST", `/admin/v1/ops/jobs/${live}/cancel`, admin.h, { reason })).json()).toEqual({ status: "already_requested" });
    expect((await call("POST", `/admin/v1/ops/jobs/${await job("add_by_url", 2)}/cancel`, admin.h, { reason })).statusCode).toBe(409);
    expect((await call("POST", `/admin/v1/ops/jobs/${await job("add_by_url", 2)}/retry`, admin.h, { reason })).json().error.details).toMatchObject({ reason: "not_stuck" });
    const stuck = await job("add_by_url", 45);
    expect((await call("POST", `/admin/v1/ops/jobs/${stuck}/retry`, admin.h, { reason })).json()).toEqual({ status: "requeued" });
    expect(await ownerQuery(`select 1 from platform.outbox where event_type = 'discovery.requested' and payload->>'jobId' = '${stuck}'`)).toHaveLength(1);
    expect((await audit("ops.job.retried"))[0]).toMatchObject({ workspace_id: workspaceId });
  });

  it("internal notes never reach the customer; Support takes tickets for themselves, Admins assign anyone", async () => {
    const { call, customer, signIn } = await setup();
    const { h: owner } = await customer("tickets@brand.pk");
    const [support, other, admin] = [await signIn("support"), await signIn("support"), await signIn("admin")];
    const t = (await call("POST", "/v1/support/tickets", owner, { subject: "Charged twice?", category: "billing", body: "I see two charges." })).json() as { id: string };
    expect((await call("POST", `/admin/v1/support/tickets/${t.id}/notes`, support.h, { body: "Ledger shows one charge and one release; explain." })).json().messages.at(-1)).toMatchObject({ authorKind: "internal" });
    const seen = (await call("GET", `/v1/support/tickets/${t.id}`, owner)).json() as { thread: { body: string }[]; messages: number };
    expect(seen.thread.map((m) => m.body)).toEqual(["I see two charges."]);
    expect(seen.messages).toBe(1);
    expect(JSON.stringify((await call("GET", "/v1/support/tickets", owner)).json())).not.toContain("Ledger shows");
    expect((await call("PUT", `/admin/v1/support/tickets/${t.id}/assignee`, support.h, { assigneeId: other.id })).statusCode).toBe(403);
    expect((await call("PUT", `/admin/v1/support/tickets/${t.id}/assignee`, support.h, { assigneeId: support.id })).json()).toMatchObject({ assignedStaffId: support.id });
    expect((await call("PUT", `/admin/v1/support/tickets/${t.id}/assignee`, admin.h, { assigneeId: other.id })).json()).toMatchObject({ assignedStaffId: other.id });
    expect((await call("PUT", `/admin/v1/support/tickets/${t.id}/assignee`, admin.h, { assigneeId: randomUUID() })).statusCode).toBe(400);
    expect((await audit("support.ticket.noted"))[0]?.metadata).toEqual({ ticketId: t.id }); // the note text is not copied into the audit
  });

  // 0073/0083: the customer chooses a priority (default medium); staff can change it; the queue lists urgent first.
  it("staff set a ticket's priority; the queue lists urgent first; the customer sees the current priority", async () => {
    const { call, customer, signIn } = await setup();
    const { h: owner } = await customer("priority@brand.pk");
    const support = await signIn("support");
    const a = (await call("POST", "/v1/support/tickets", owner, { subject: "First", category: "other", body: "One." })).json() as { id: string };
    const b = (await call("POST", "/v1/support/tickets", owner, { subject: "Second", category: "billing", body: "Two." })).json() as { id: string };
    expect((await call("GET", `/admin/v1/support/tickets/${a.id}`, support.h)).json()).toMatchObject({ priority: "medium" });
    expect((await call("PUT", `/admin/v1/support/tickets/${a.id}/priority`, support.h, { priority: "urgent" })).json()).toMatchObject({ priority: "urgent" });
    expect((await call("PUT", `/admin/v1/support/tickets/${a.id}/priority`, support.h, { priority: "critical" })).statusCode).toBe(400);
    expect((await call("PUT", `/admin/v1/support/tickets/${randomUUID()}/priority`, support.h, { priority: "high" })).statusCode).toBe(404);
    const queue = (await call("GET", "/admin/v1/support/tickets", support.h)).json() as { tickets: { id: string; priority: string }[] };
    expect(queue.tickets.map((t) => t.id).slice(0, 2)).toEqual([a.id, b.id]);
    expect((await call("GET", `/v1/support/tickets/${a.id}`, owner)).json()).toMatchObject({ priority: "urgent" });
    expect((await audit("support.ticket.priority_set"))[0]).toMatchObject({ staff_id: support.id, metadata: { ticketId: a.id, priority: "urgent" } });
  });

  it("staff directory for Admins; only a Super Admin creates staff, always as Support; audit search filters", async () => {
    const { call, signIn } = await setup();
    const [sa, admin, support] = [await signIn("super_admin"), await signIn("admin"), await signIn("support")];
    expect((await call("GET", "/admin/v1/staff", support.h)).statusCode).toBe(403);
    expect(((await call("GET", "/admin/v1/staff", admin.h)).json().staff as { keys: number }[]).length).toBe(3);
    const body = { email: "new.person@mushin.pk", name: "New Person", reason: "New support hire starting Monday." };
    expect((await call("POST", "/admin/v1/staff", admin.h, body)).statusCode).toBe(403);
    const created = (await call("POST", "/admin/v1/staff", sa.h, body)).json() as { id: string; temporaryPassword: string };
    expect(created.temporaryPassword.length).toBeGreaterThan(10);
    expect((await ownerQuery<{ role: string }>(`select role from staff.staff_users where id = '${created.id}'`))[0]?.role).toBe("support");
    expect((await call("POST", "/admin/v1/staff", sa.h, body)).statusCode).toBe(409);
    const events = (await call("GET", "/admin/v1/audit/search?action=staff.created", admin.h)).json().events as { action: string; metadata: Record<string, unknown> }[];
    expect(events).toEqual([expect.objectContaining({ action: "staff.created" })]);
    expect(JSON.stringify(events)).not.toContain(created.temporaryPassword);
    expect(((await call("GET", `/admin/v1/audit/search?staffId=${support.id}`, admin.h)).json().events as unknown[]).length).toBeGreaterThan(0);
  });

  it("staff passwords are reset by the CEO (Admins, Support) or an Admin (Support): shown once, old sessions end, audited (owner, 6 Dec)", async () => {
    const { call, signIn } = await setup();
    const [sa, admin, support] = [await signIn("super_admin"), await signIn("admin"), await signIn("support")];
    const why = { reason: "Forgot their password; asked on the team call." };
    expect((await call("POST", `/admin/v1/staff/${admin.id}/password-reset`, admin.h, why)).statusCode).toBe(400); // own: Settings
    expect((await call("POST", `/admin/v1/staff/${sa.id}/password-reset`, admin.h, why)).statusCode).toBe(403);
    const otherAdmin = await signIn("admin");
    expect((await call("POST", `/admin/v1/staff/${otherAdmin.id}/password-reset`, admin.h, why)).statusCode).toBe(403); // CEO only
    expect((await call("POST", `/admin/v1/staff/${admin.id}/password-reset`, support.h, why)).statusCode).toBe(403);
    expect((await call("POST", `/admin/v1/staff/${sa.id}/password-reset`, sa.h, why)).statusCode).toBe(400); // own password: Settings
    const out = (await call("POST", `/admin/v1/staff/${support.id}/password-reset`, sa.h, why)).json() as { temporaryPassword: string };
    expect(out.temporaryPassword.length).toBeGreaterThan(10);
    expect((await call("GET", "/admin/v1/support/tickets", support.h)).statusCode).toBe(200); // access tokens live 15 min…
    const [row] = await ownerQuery<{ email: string; open: number }>(`select u.email, (select count(*)::int from staff.staff_sessions s where s.staff_id = u.id and s.revoked_at is null) open from staff.staff_users u where u.id = '${support.id}'`);
    expect(row?.open).toBe(0); // …but every session is ended, so nothing refreshes
    const login = (await call("POST", "/admin/v1/auth/login", {}, { email: row?.email, password: out.temporaryPassword })).json();
    expect(login.challengeToken).toEqual(expect.any(String));
    const [ev] = await audit("staff.password.reset");
    expect(ev).toMatchObject({ staff_id: sa.id });
    expect(JSON.stringify(ev)).not.toContain(out.temporaryPassword);
    const otherSa = await signIn("super_admin");
    expect((await call("POST", `/admin/v1/staff/${otherSa.id}/password-reset`, sa.h, why)).statusCode).toBe(403);
    expect((await call("POST", `/admin/v1/staff/${support.id}/password-reset`, admin.h, why)).statusCode).toBe(200); // an Admin resets Support
  });

  it("YouTube Creators shows each channel on the 30-day clock, who refreshed it and why it failed (owner, 6 Dec)", async () => {
    const { call, customer, signIn } = await setup();
    const yt = (handle: string) => addCreator(db, { displayName: handle, primaryPlatform: "youtube", profiles: [{ platform: "youtube", handle, followers: 50_000 }] });
    const [fresh, due, near, failing] = [await yt("yt_fresh"), await yt("yt_due"), await yt("yt_near"), await yt("yt_failing")];
    const age = (id: string, days: number) => ownerQuery(`update gcp.creator_profiles set last_scraped_at = now() - interval '${days} days' where creator_id = '${id}'`);
    await age(fresh, 2); await age(due, 21); await age(near, 28); await age(failing, 10);
    const { workspaceId } = await customer("yt@brand.pk");
    const [m] = await ownerQuery<{ user_id: string }>(`select user_id from wp.workspace_members where workspace_id = '${workspaceId}'`);
    await ownerQuery(`insert into wp.discovery_jobs (id, workspace_id, kind, requested_by, platform, handle, canonical_url, creator_id, status, attempts, cost, credits_charged, error_code, error_message, finished_at)
      values ('${randomUUID()}', '${workspaceId}', 'refresh', '${m?.user_id}', 'youtube', 'yt_failing', 'https://youtube.com/@yt_failing', '${failing}', 'failed', 1, 50, 0, 'PROVIDER_UNAVAILABLE', 'YouTube quota used up for today', now())`);
    // Admin-only, like its menu entry (security review): Support is refused.
    expect((await call("GET", "/admin/v1/youtube/channels", (await signIn("support")).h)).statusCode).toBe(403);
    const support = await signIn("admin");
    const res = (await call("GET", "/admin/v1/youtube/channels", support.h)).json();
    const by = Object.fromEntries((res.channels as { handle: string; state: string; day: number; lastRefresh: { by: string; reason: string | null } | null }[]).map((c) => [c.handle, c]));
    expect([by["yt_fresh"]?.state, by["yt_due"]?.state, by["yt_near"]?.state, by["yt_failing"]?.state]).toEqual(["fresh", "due", "approaching", "failing"]);
    expect(by["yt_near"]?.day).toBe(28);
    expect(by["yt_failing"]?.lastRefresh).toMatchObject({ by: "yt@brand.pk", reason: "YouTube quota used up for today" });
    expect(res.counts).toMatchObject({ fresh: 1, due: 1, approaching: 1, failing: 1 });
    expect((await call("GET", "/admin/v1/youtube/channels?state=due", support.h)).json().channels.map((c: { handle: string }) => c.handle)).toEqual(["yt_due"]);
    const hist = (await call("GET", `/admin/v1/youtube/channels/${failing}/history`, support.h)).json();
    expect(hist.events[0]).toMatchObject({ kind: "refresh", status: "failed", by: "yt@brand.pk", reason: "YouTube quota used up for today" });
    expect(res.canRefresh).toBe(true);
    // In / not in customer search (owner's design): none of these test channels is projected into search.
    expect((await call("GET", "/admin/v1/youtube/channels?inSearch=yes", support.h)).json().total).toBe(0);
    expect((await call("GET", "/admin/v1/youtube/channels?inSearch=no", support.h)).json().total).toBe(4);
    // Owner, 7 Dec: creators customers can find are listed first, whatever the sort.
    await ownerQuery(`insert into gcp.creator_search_documents (creator_id, display_name, primary_handle, updated_epoch, search_text, search_vector, eligible, search_eligible)
      values ('${failing}', 'yt failing', 'yt_failing', 1, 'yt failing', to_tsvector('simple', 'yt failing'), true, true)`);
    for (const sort of ["limit", "subscribers", "recent"]) {
      const first = (await call("GET", `/admin/v1/youtube/channels?sort=${sort}`, support.h)).json().channels[0];
      expect(first).toMatchObject({ handle: "yt_failing", inSearch: true });
    }
  });

  it("lets an Admin refresh a YouTube channel now (YouTube API only), audited, shown as a staff refresh; Support cannot (owner, 6 Dec)", async () => {
    const { call, signIn } = await setup();
    ytRefreshes.length = 0;
    ytRefreshFails = false;
    const id = await addCreator(db, { displayName: "yt_now", primaryPlatform: "youtube", profiles: [{ platform: "youtube", handle: "yt_now", followers: 40_000 }] });
    await ownerQuery(`update gcp.creator_profiles set last_scraped_at = now() - interval '25 days' where creator_id = '${id}'`);
    const admin = await signIn("admin");
    expect((await call("POST", `/admin/v1/youtube/channels/${id}/refresh`, (await signIn("support")).h, {})).statusCode).toBe(403);
    const res = await call("POST", `/admin/v1/youtube/channels/${id}/refresh`, admin.h, {});
    expect(res.json()).toEqual({ refreshed: true, reason: null });
    expect(ytRefreshes).toHaveLength(1);
    expect(await audit("youtube.channel.refreshed")).toEqual([expect.objectContaining({ staff_id: admin.id, metadata: { ok: true, reason: null } })]);
    const list = (await call("GET", "/admin/v1/youtube/channels?q=yt_now", admin.h)).json();
    expect(list.channels[0]).toMatchObject({ state: "fresh", day: 0, lastRefresh: { status: "completed", staff: true } });
    expect(list.refreshedToday.staff).toBe(1);
    const hist = (await call("GET", `/admin/v1/youtube/channels/${id}/history`, admin.h)).json();
    expect(hist.events[0]).toMatchObject({ kind: "staff_refresh", status: "completed" });
    // A failed refresh is recorded with its reason and moves nothing.
    ytRefreshFails = true;
    expect((await call("POST", `/admin/v1/youtube/channels/${id}/refresh`, admin.h, {})).json()).toEqual({ refreshed: false, reason: "YouTube quota used up for today" });
    expect((await call("GET", `/admin/v1/youtube/channels/${id}/history`, admin.h)).json().events[0]).toMatchObject({ kind: "staff_refresh", status: "failed", reason: "YouTube quota used up for today" });
    ytRefreshFails = false;
    // The daily cap holds under parallel requests: with one refresh left, three at once give exactly one refresh.
    const [{ n } = { n: 0 }] = await ownerQuery<{ n: number }>(`select count(*)::int n from staff.audit_log where staff_id = '${admin.id}' and action = 'youtube.channel.refreshed' and created_at >= date_trunc('day', now())`);
    await ownerQuery(`insert into staff.audit_log (staff_id, action, target_type, target_id, metadata) select '${admin.id}', 'youtube.channel.refreshed', 'creator', '${id}', '{"ok":true}'::jsonb from generate_series(1, ${49 - n})`);
    ytRefreshes.length = 0;
    const codes = (await Promise.all([1, 2, 3].map(() => call("POST", `/admin/v1/youtube/channels/${id}/refresh`, admin.h, {})))).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 429, 429]);
    expect(ytRefreshes).toHaveLength(1);
  });

  it("alerts report measured values and crossed thresholds, never a default 'healthy'", async () => {
    const { call, customer, signIn } = await setup();
    const { workspaceId } = await customer("alerts@brand.pk");
    const support = await signIn("support");
    const quiet = (await call("GET", "/admin/v1/ops/alerts", support.h)).json();
    expect(quiet).toMatchObject({ stuckJobs: 0, alerts: expect.any(Array) });
    expect(quiet.alerts.some((a: { key: string }) => a.key === "stuck_jobs")).toBe(false);
    const [m] = await ownerQuery<{ user_id: string }>(`select user_id from wp.workspace_members where workspace_id = '${workspaceId}'`);
    await ownerQuery(`insert into wp.discovery_jobs (id, workspace_id, kind, requested_by, platform, handle, canonical_url, status, attempts, cost, credits_charged, created_at)
      values ('${randomUUID()}', '${workspaceId}', 'add_by_url', '${m?.user_id}', 'instagram', 'a', 'https://instagram.com/a', 'queued', 0, 50, 0, now() - interval '2 hours')`);
    expect((await call("GET", "/admin/v1/ops/alerts", support.h)).json().alerts).toEqual(expect.arrayContaining([expect.objectContaining({ key: "stuck_jobs", severity: "warning" })]));
  });

  it("lets an Admin send a test alert, audited; Support cannot (audit OPS-03)", async () => {
    const { call, signIn } = await setup();
    const [support, admin] = [await signIn("support"), await signIn("admin")];
    expect((await call("POST", "/admin/v1/ops/alerts/test", support.h, {})).statusCode).toBe(403);
    const res = await call("POST", "/admin/v1/ops/alerts/test", admin.h, {});
    expect(res.json()).toEqual({ sent: true, channel: "webhook" });
    expect(testAlerts).toBe(1);
    expect(await audit("ops.alerts.test_sent")).toEqual([expect.objectContaining({ staff_id: admin.id, metadata: { channel: "webhook" } })]);
  });
});

describe("email preview (owner, 8 Dec)", () => {
  it("lists and renders every email for Admins, and test-sends only to the signed-in staff member, audited", async () => {
    const { call, signIn } = await setup();
    const [support, admin] = [await signIn("support"), await signIn("admin")];
    expect((await call("GET", "/admin/v1/emails", support.h)).statusCode).toBe(403);
    const list = (await call("GET", "/admin/v1/emails", admin.h)).json().templates as { id: string; sentBy: string }[];
    expect(list.length).toBeGreaterThan(30);
    expect(list.map((t) => t.id)).toEqual(expect.arrayContaining(["trial_started", "plan_purchased", "payment_failed", "creator_approach", "auth_recovery", "staff_ticket"]));
    for (const t of list) {
      const p = (await call("GET", `/admin/v1/emails/${t.id}`, admin.h)).json();
      expect(p.html).toContain("<!DOCTYPE html>");
      expect(p.subject.length).toBeGreaterThan(0);
    }
    expect((await call("GET", "/admin/v1/emails/no_such_email", admin.h)).statusCode).toBe(404);
    expect((await call("POST", "/admin/v1/emails/payment_failed/test", support.h, {})).statusCode).toBe(403);
    const res = await call("POST", "/admin/v1/emails/payment_failed/test", admin.h, {});
    expect(res.json()).toEqual({ sent: true, to: admin.email });
    expect(testMail.sent).toEqual([expect.objectContaining({ to: admin.email, subject: "Your payment did not go through" })]);
    expect(await audit("emails.test_sent")).toEqual([expect.objectContaining({ staff_id: admin.id, metadata: { template: "payment_failed" } })]);

    // Every send is in the log (0132): sent with the provider id, failed with the reason; staff search it.
    testMail.failNext = "domain not verified";
    expect((await call("POST", "/admin/v1/emails/trial_started/test", admin.h, {})).statusCode).toBe(503);
    expect((await call("GET", "/admin/v1/email-log", support.h)).statusCode).toBe(403);
    const log = (await call("GET", `/admin/v1/email-log?q=${encodeURIComponent(admin.email)}`, admin.h)).json().entries as Record<string, unknown>[];
    expect(log).toEqual([
      expect.objectContaining({ template: "trial_started", recipient: admin.email, sender: "MUSHIN <team@mushin.pk>", status: "failed", provider: "test", providerMessageId: null, error: "domain not verified" }),
      expect.objectContaining({ template: "payment_failed", subject: "Your payment did not go through", status: "sent", providerMessageId: expect.stringMatching(/^mock_/), error: null }),
    ]);
    expect((await call("GET", "/admin/v1/email-log?status=failed&q=nobody%25", admin.h)).json().entries).toEqual([]);
  });
});

// Audit, 28 Dec: consented workspace access was removed (staff had no page to ask, so the customer card stayed empty).
describe("workspace access requests", () => {
  it("are gone: every staff and customer route answers 404", async () => {
    const { call, customer, signIn } = await setup();
    const { h: owner, workspaceId } = await customer("access@brand.pk");
    const support = await signIn("support");
    const zero = "00000000-0000-0000-0000-000000000000";
    const gone: [string, string, Record<string, string>][] = [
      ["GET", "/admin/v1/access-requests", support.h], ["POST", "/admin/v1/access-requests", support.h],
      ["POST", `/admin/v1/access-requests/${zero}/end`, support.h], ["GET", `/admin/v1/access-requests/${zero}/view`, support.h],
      ["GET", "/v1/support/access-requests", owner], ["POST", `/v1/support/access-requests/${zero}/grant`, owner],
      ["POST", `/v1/support/access-requests/${zero}/decline`, owner], ["POST", `/v1/support/access-requests/${zero}/end`, owner],
    ];
    for (const [method, url, h] of gone) expect((await call(method as "GET" | "POST", url, h, method === "GET" ? undefined : { workspaceId, purpose: "Customer asked us to check their list." })).statusCode, `${method} ${url}`).toBe(404);
  });
});
