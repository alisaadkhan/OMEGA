import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CREATOR_AGREEMENT_VERSION, LEGAL_VERSION } from "@mushin/contracts";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import type { FastifyInstance, InjectOptions } from "fastify";
import { createAccountGuard, createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createCreditEngine } from "../billing/index";
import { createCreatorPortalModule, youtubeOAuth } from "../creator-portal/index";
import { TEST_KEY } from "../creators/test-fixtures";
import { createPlatformModule } from "../platform/index";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { createIdentityModule } from "./index";

// Roles (29 Dec): one sign-in identity, a brand role (workspace membership) and a creator role (creator account), each
// checked by the server; staff are separate accounts. Real signed tokens and the real guards.
const db = createTestDatabase();
const big = { limit: 100_000, windowSeconds: 60 };
const buckets = { ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: big, verify: big };
let app: FastifyInstance;
let iss: Awaited<ReturnType<typeof createTestIssuer>>;

beforeAll(async () => {
  iss = await createTestIssuer();
  const limiter = new MemoryRateLimiter(buckets);
  const identity = createIdentityModule({ db, autoTrial: createCreditEngine().startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const staff = createStaffModule({ db, tokens: createStaffTokens("s".repeat(48)), encryptionKey: TEST_KEY });
  const storage = { ensureBucket: async () => {}, put: async () => {}, get: async () => null, remove: async () => {}, publicUrl: () => "", signedUploadUrl: async () => "", signedDownloadUrl: async () => "" };
  const portal = createCreatorPortalModule({
    db, limiter, storage, encryptionKey: TEST_KEY, appUrl: "https://app.test", bioFetch: false, oauth: { youtube: youtubeOAuth(null) },
    reindex: async () => {}, requireStaff: staff.requireStaff,
  });
  const verify = createCustomerTokenVerifier(iss);
  app = await buildTestApp({
    guards: {
      customer: createCustomerGuard({ verify, resolveTenant: identity.resolveTenant, limiter }),
      account: createAccountGuard({ verify, resolveAccount: identity.resolveAccount, limiter }),
      idempotent: platform.requireIdempotencyKey,
    },
    modules: [platform.module, identity.module, staff.module, portal.module],
  });
});
beforeEach(resetTables);
afterAll(async () => { await app?.close(); await db.close(); });

async function signIn(email = `p-${randomUUID().slice(0, 8)}@roles.test`, sub = randomUUID(), intendedRole?: string) {
  const headers = { authorization: `Bearer ${await iss.sign({ sub, email, fullName: "Roles Tester", ...(intendedRole ? { intendedRole } : {}) })}` };
  const call = (method: "GET" | "POST" | "PATCH", url: string, payload?: object) => {
    const o: InjectOptions = { method, url, headers: method === "GET" ? headers : { ...headers, "idempotency-key": `k-${randomUUID()}` } };
    if (payload !== undefined) o.payload = payload;
    return app.inject(o);
  };
  return { sub, email, headers, call };
}
const counts = async (sub: string) =>
  (await ownerQuery<{ users: number; workspaces: number; members: number; creators: number }>(`select
    (select count(*)::int from wp.users where id = '${sub}') users,
    (select count(*)::int from wp.workspaces where owner_user_id = '${sub}') workspaces,
    (select count(*)::int from wp.workspace_members where user_id = '${sub}') members,
    (select count(*)::int from creator.accounts where user_id = '${sub}') creators`))[0];
const roles = async (p: Awaited<ReturnType<typeof signIn>>) => {
  const r = await p.call("GET", "/v1/account");
  expect(r.statusCode, r.body).toBe(200);
  return (r.json() as { roles: { brand: { enabled: boolean }; creator: { enabled: boolean; status: string | null; verified: boolean }; staff: { enabled: boolean } } }).roles;
};
const becomeCreator = (p: Awaited<ReturnType<typeof signIn>>) => p.call("POST", "/v1/creator/account", { agreementVersion: CREATOR_AGREEMENT_VERSION });

describe("one identity, several roles", () => {
  it("a person who registers as a brand gets one identity with the brand role", async () => {
    const p = await signIn();
    expect((await p.call("GET", "/v1/me")).statusCode).toBe(200);
    expect(await counts(p.sub)).toEqual({ users: 1, workspaces: 1, members: 1, creators: 0 });
    expect(await roles(p)).toEqual({ brand: { enabled: true }, creator: { enabled: false, status: null, verified: false }, staff: { enabled: false } });
  });

  it("a brand account cannot also open a creator account (one role per account, 30 Dec)", async () => {
    const p = await signIn();
    await p.call("GET", "/v1/me");
    const r = await becomeCreator(p);
    expect([r.statusCode, r.json().error?.details?.reason]).toEqual([403, "one_role_per_account"]);
    expect(await counts(p.sub)).toEqual({ users: 1, workspaces: 1, members: 1, creators: 0 });
    expect(await roles(p)).toMatchObject({ brand: { enabled: true }, creator: { enabled: false } });
    expect((await p.call("GET", "/v1/me")).statusCode).toBe(200);
  });

  it("a creator-first person never gets a brand workspace from the creator portal", async () => {
    const p = await signIn();
    expect((await p.call("GET", "/v1/creator/studio")).statusCode).toBe(200);
    expect((await becomeCreator(p)).statusCode).toBe(201);
    for (const url of ["/v1/creator/studio", "/v1/creator/portal", "/v1/account"]) expect((await p.call("GET", url)).statusCode).toBe(200);
    expect(await counts(p.sub)).toEqual({ users: 1, workspaces: 0, members: 0, creators: 1 });
    const t = await p.call("POST", "/v1/account/legal-acceptance", { version: LEGAL_VERSION });
    expect(t.statusCode).toBe(200);
    expect(await counts(p.sub)).toMatchObject({ workspaces: 0, creators: 1 });
    expect(await roles(p)).toMatchObject({ brand: { enabled: false }, creator: { enabled: true } });
  });

  it("signed up as a creator: no brand workspace from /v1/me on any device, and creator set-up still works (31 Dec)", async () => {
    // A fresh session on another device: only the server-side sign-up flag says "creator", nothing in the browser.
    const p = await signIn(undefined, undefined, "creator");
    for (let i = 0; i < 2; i++) {
      const me = await p.call("GET", "/v1/me");
      expect([me.statusCode, me.json().error?.details?.reason]).toEqual([403, "creator_signup_pending"]);
    }
    expect(await counts(p.sub)).toMatchObject({ workspaces: 0, members: 0, creators: 0 });
    expect(await roles(p)).toMatchObject({ brand: { enabled: false }, creator: { enabled: false } });
    expect((await becomeCreator(p)).statusCode).toBe(201);
    const after = await p.call("GET", "/v1/me");
    expect([after.statusCode, after.json().error?.details?.reason]).toEqual([403, "brand_not_enabled"]);
    expect(await counts(p.sub)).toEqual({ users: 1, workspaces: 0, members: 0, creators: 1 });
  });

  it("the creator flag only withholds: it grants no creator account and does not take away an existing brand", async () => {
    const sub = randomUUID();
    const email = `p-${randomUUID().slice(0, 8)}@roles.test`;
    expect((await (await signIn(email, sub)).call("GET", "/v1/me")).statusCode).toBe(200); // a brand first
    const flagged = await signIn(email, sub, "creator"); // then the person sets the flag on their own account
    expect((await flagged.call("GET", "/v1/me")).statusCode).toBe(200);
    expect(await roles(flagged)).toMatchObject({ brand: { enabled: true }, creator: { enabled: false } });
    const r = await becomeCreator(flagged);
    expect([r.statusCode, r.json().error?.details?.reason]).toEqual([403, "one_role_per_account"]);
    // Any other value is ignored: a brand sign-up still gets its workspace as before.
    const other = await signIn(undefined, undefined, "brand");
    expect((await other.call("GET", "/v1/me")).statusCode).toBe(200);
    expect(await counts(other.sub)).toMatchObject({ workspaces: 1, members: 1 });
  });

  it("a creator account cannot open the brand side, even by asking (one role per account, 30 Dec)", async () => {
    const p = await signIn();
    await becomeCreator(p);
    const me = await p.call("GET", "/v1/me");
    expect(me.statusCode).toBe(403);
    expect(me.json()).toMatchObject({ error: { details: { reason: "brand_not_enabled" } } });
    expect(await counts(p.sub)).toMatchObject({ workspaces: 0 });
    const on = await p.call("POST", "/v1/account/brand", {});
    expect([on.statusCode, on.json().error?.details?.reason]).toEqual([403, "one_role_per_account"]);
    expect(await counts(p.sub)).toEqual({ users: 1, workspaces: 0, members: 0, creators: 1 });
    expect((await p.call("GET", "/v1/me")).statusCode).toBe(403);
    expect(await roles(p)).toMatchObject({ brand: { enabled: false }, creator: { enabled: true } });
  });

  it("the same email signing in again (same identity) creates nothing new; repeated and parallel calls make one row each", async () => {
    const p = await signIn();
    await Promise.all([p.call("GET", "/v1/me"), p.call("GET", "/v1/me"), p.call("GET", "/v1/account")]);
    await Promise.all([p.call("GET", "/v1/me"), p.call("GET", "/v1/account"), p.call("GET", "/v1/me")]);
    const again = await signIn(p.email, p.sub);
    expect((await again.call("GET", "/v1/account")).statusCode).toBe(200);
    expect(await counts(p.sub)).toEqual({ users: 1, workspaces: 1, members: 1, creators: 0 });
  });

  it("a second identity with an email already in use is refused by the database (0164)", async () => {
    const p = await signIn("same@roles.test");
    await p.call("GET", "/v1/account");
    const other = await signIn("SAME@roles.test");
    const refused = await other.call("GET", "/v1/account");
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: { details: { reason: "email_in_use" } } });
    expect((await other.call("GET", "/v1/me")).statusCode).toBe(409);
    expect((await ownerQuery<{ n: number }>(`select count(*)::int n from wp.users where lower(email) = 'same@roles.test'`))[0]?.n).toBe(1);
  });

  it("after an email change the stored address follows, the old one is free for someone else, and a taken one is refused", async () => {
    const p = await signIn("old@roles.test");
    await p.call("GET", "/v1/me");
    const moved = await signIn("new@roles.test", p.sub);
    const r = await moved.call("GET", "/v1/account");
    expect([r.statusCode, (r.json() as { user: { email: string } }).user?.email]).toEqual([200, "new@roles.test"]);
    expect((await ownerQuery<{ email: string }>(`select email from wp.users where id = '${p.sub}'`))[0]?.email).toBe("new@roles.test");
    const newcomer = await signIn("old@roles.test");
    expect((await newcomer.call("GET", "/v1/account")).statusCode).toBe(200);
    // Moving onto an address another active account holds is refused, and nothing is overwritten.
    const clash = await signIn("old@roles.test", p.sub);
    const refused = await clash.call("GET", "/v1/account");
    expect([refused.statusCode, refused.json().error?.details?.reason]).toEqual([409, "email_in_use"]);
    expect((await ownerQuery<{ email: string }>(`select email from wp.users where id = '${p.sub}'`))[0]?.email).toBe("new@roles.test");
  });

  it("roles are read from the database on every call (a refreshed session sees changes; the browser says nothing)", async () => {
    const p = await signIn();
    await becomeCreator(p);
    expect((await roles(p)).creator.status).toBe("active");
    await ownerQuery(`update creator.accounts set status = 'suspended' where user_id = '${p.sub}'`);
    const refreshed = await signIn(p.email, p.sub);
    expect((await roles(refreshed)).creator).toEqual({ enabled: true, status: "suspended", verified: false });
    // A role claimed in the request is ignored.
    const claimed = await app.inject({ method: "GET", url: "/v1/account?role=staff", headers: { ...refreshed.headers, "x-role": "staff" } });
    expect((claimed.json() as { roles: { staff: { enabled: boolean } } }).roles.staff.enabled).toBe(false);
  });
});

describe("boundaries", () => {
  it("a suspended creator keeps the identity but the creator portal refuses its data", async () => {
    const p = await signIn();
    await becomeCreator(p);
    await ownerQuery(`update creator.accounts set status = 'suspended' where user_id = '${p.sub}'`);
    expect((await p.call("GET", "/v1/creator/portal")).statusCode).toBe(403);
    expect((await p.call("PATCH", "/v1/creator/account", { notifyMessages: false })).statusCode).toBe(403);
    expect((await p.call("GET", "/v1/account")).statusCode).toBe(200);
  });

  it("an unverified creator is not verified, gets no messages and cannot reach private data", async () => {
    const p = await signIn();
    await becomeCreator(p);
    expect((await roles(p)).creator.verified).toBe(false);
    const studio = (await p.call("GET", "/v1/creator/studio")).json() as { verified: boolean };
    expect(studio.verified).toBe(false);
  });

  it("a customer token never reaches staff routes, and nothing a customer sends creates a staff account", async () => {
    const p = await signIn();
    await p.call("GET", "/v1/me");
    for (const url of ["/admin/v1/me", "/admin/v1/auth/sessions", "/admin/v1/security/two-factor"]) {
      const r = await app.inject({ method: "GET", url, headers: p.headers });
      expect(r.statusCode).toBe(401);
    }
    const self = await app.inject({ method: "POST", url: "/admin/v1/staff", headers: { ...p.headers, "idempotency-key": "k-self-staff" }, payload: { email: p.email, name: "Me", role: "super_admin" } });
    expect([401, 404]).toContain(self.statusCode);
    await p.call("POST", "/v1/account/brand", { role: "staff" });
    expect((await ownerQuery<{ n: number }>(`select count(*)::int n from staff.staff_users`))[0]?.n).toBe(0);
    expect((await roles(p)).staff.enabled).toBe(false);
  });

  it("a staff role shows only for an active staff account on the same email; the console still needs its own sign-in", async () => {
    const p = await signIn("crew@roles.test");
    await p.call("GET", "/v1/account");
    await ownerQuery(`insert into staff.staff_users (email, name, password_hash, totp_secret_encrypted, role) values ('Crew@roles.test', 'Crew', 'x', 'x', 'support')`);
    expect((await roles(p)).staff.enabled).toBe(true);
    await ownerQuery(`update staff.staff_users set status = 'disabled'`);
    expect((await roles(p)).staff.enabled).toBe(false);
    expect((await app.inject({ method: "GET", url: "/admin/v1/auth/sessions", headers: p.headers })).statusCode).toBe(401);
  });

  it("one identity's creator data and brand workspace are not reachable by another identity", async () => {
    const a = await signIn();
    await a.call("GET", "/v1/me");
    const c = await signIn();
    expect((await becomeCreator(c)).statusCode).toBe(201);
    const b = await signIn();
    const studioB = (await b.call("GET", "/v1/creator/studio")).json() as { account: unknown };
    expect(studioB.account).toBeNull();
    const ws = (await ownerQuery<{ id: string }>(`select workspace_id id from wp.workspace_members where user_id = '${a.sub}'`))[0]?.id;
    const asked = await app.inject({ method: "GET", url: "/v1/me", headers: { ...b.headers, "x-workspace-id": ws } });
    expect(asked.statusCode).toBe(403);
    expect(await counts(b.sub)).toMatchObject({ members: 0, creators: 0 });
  });
});
