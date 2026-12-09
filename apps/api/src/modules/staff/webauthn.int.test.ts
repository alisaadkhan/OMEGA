import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { generateKeyPairSync } from "node:crypto";
import { generate } from "otplib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { buildTestApp } from "../../test-support/app";
import { createOpsModule } from "../ops/index";
import { createStaffModule } from "./index";
import { softwareKey, TEST_WEBAUTHN } from "./test-fixtures";
import { createStaffTokens, type StaffRole } from "./tokens";

const db = createTestDatabase();
const tokens = createStaffTokens("w".repeat(48));
const staff = createStaffModule({ db, tokens, encryptionKey: Buffer.alloc(32, 7), webauthn: TEST_WEBAUTHN });
// A stand-in for any change that needs the hardware key (viewing pages no longer does, owner 23 Nov).
const keyProbe = { name: "key-probe", register: (a: FastifyInstance) => {
  a.get("/admin/v1/key-probe", { preHandler: staff.requireStaff("ops.jobs.retry") }, async () => ({ ok: true }));
  // Creator Checks changes (owner decision, 26 Nov): no hardware key, still Admin or CEO only.
  a.get("/admin/v1/creator-probe", { preHandler: staff.requireStaff("catalogue.review.decide") }, async () => ({ ok: true }));
  a.get("/admin/v1/suspend-probe", { preHandler: staff.requireStaff("ops.account.suspend") }, async () => ({ ok: true }));
  a.get("/admin/v1/removals-probe", { preHandler: staff.requireStaff("creators.removal.read") }, async () => ({ ok: true }));
} };
const app = await buildTestApp({ modules: [staff.module, createOpsModule({ db, requireStaff: staff.requireStaff }), keyProbe] });
beforeEach(resetTables);
afterAll(async () => {
  await app.close();
  await db.close();
});

/** Each session's sign-in password: adding a passkey asks for it again (owner, 9 Dec). */
const passwords = new Map<string, string>();
/** Signs a staff member in with password + TOTP, exactly as the console does. */
async function signIn(role: StaffRole) {
  const email = `${role}-${randomUUID().slice(0, 6)}@mushin.pk`;
  const acct = await staff.createStaffAccount({ email, name: `${role} person`, role });
  const { challengeToken } = (await app.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email, password: acct.password } })).json();
  const res = await app.inject({ method: "POST", url: "/admin/v1/auth/totp", payload: { challengeToken, code: await generate({ secret: acct.totpSecret }) } });
  const auth = { authorization: `Bearer ${(res.json() as { accessToken: string }).accessToken}` };
  passwords.set(auth.authorization, acct.password);
  return { id: acct.id, auth, password: acct.password, email };
}
const call = (method: "GET" | "POST" | "DELETE", url: string, headers: Record<string, string>, payload?: object) =>
  app.inject(payload === undefined ? { method, url, headers } : { method, url, headers, payload });

async function enrol(auth: Record<string, string>, key: ReturnType<typeof softwareKey>, nickname = "YubiKey") {
  const { options } = (await call("POST", "/admin/v1/security/keys/options", auth, { password: passwords.get(auth["authorization"] ?? "") })).json() as { options: { challenge: string } };
  return call("POST", "/admin/v1/security/keys", auth, { response: key.register(options), nickname });
}
async function stepUp(auth: Record<string, string>, key: ReturnType<typeof softwareKey>, over: Parameters<ReturnType<typeof softwareKey>["assert"]>[1] = {}) {
  const { options } = (await call("POST", "/admin/v1/security/step-up/options", auth)).json() as { options: { challenge: string } };
  return call("POST", "/admin/v1/security/step-up", auth, { response: key.assert(options, over) });
}
const bearer = (res: { json(): unknown }) => ({ authorization: `Bearer ${(res.json() as { accessToken: string }).accessToken}` });
const auditActions = async (staffId: string) => (await ownerQuery<{ action: string }>(`select action from staff.audit_log where staff_id = '${staffId}' order by created_at`)).map((r) => r.action);

describe("hardware-key (WebAuthn) step-up for privileged staff actions", () => {
  it("an Admin on TOTP alone is refused; after enrolling a key and stepping up, the admin action works", async () => {
    const admin = await signIn("admin");
    const refused = await call("GET", "/admin/v1/key-probe", admin.auth);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.details).toMatchObject({ reason: "hardware_key_required" });

    const key = softwareKey();
    expect((await enrol(admin.auth, key)).statusCode).toBe(201);
    expect((await call("GET", "/admin/v1/security", admin.auth)).json()).toMatchObject({ factors: ["otp"], hardwareKeyRequired: true, keys: [{ nickname: "YubiKey" }] });

    const up = await stepUp(admin.auth, key);
    expect(up.statusCode).toBe(200);
    const strong = bearer(up);
    expect((await call("GET", "/admin/v1/security", strong)).json()).toMatchObject({ factors: ["otp", "hwk"] });
    expect((await call("GET", "/admin/v1/key-probe", strong)).statusCode).toBe(200);
    expect(await auditActions(admin.id)).toEqual(expect.arrayContaining(["staff.login.succeeded", "staff.webauthn.registered", "staff.webauthn.step_up"]));
  });

  it("a passkey signs an Admin in on its own (owner, 1 Dec); a wrong one counts as a failed sign-in; unknown emails look the same", async () => {
    const admin = await signIn("admin");
    const key = softwareKey();
    expect((await enrol(admin.auth, key)).statusCode).toBe(201);
    type Opts = { options: { challenge: string; allowCredentials?: { id: string }[] }; challengeToken: string };
    const options = async (email: string) => (await app.inject({ method: "POST", url: "/admin/v1/auth/passkey/options", payload: { email } })).json() as Opts;
    const passkeyIn = (o: Opts, over: Parameters<typeof key.assert>[1] = {}) => app.inject({ method: "POST", url: "/admin/v1/auth/passkey", payload: { challengeToken: o.challengeToken, response: key.assert(o.options, over) } });

    const o = await options(admin.email);
    expect(o.options.allowCredentials).toHaveLength(1);
    const res = await passkeyIn(o);
    expect(res.statusCode).toBe(200);
    expect(String(res.headers["set-cookie"])).toContain("mushin_staff_rt=");
    const session = bearer(res);
    // A passkey is possession plus PIN or fingerprint: two-factor, and the key itself for five minutes.
    expect((await call("GET", "/admin/v1/security", session)).json()).toMatchObject({ factors: ["otp", "hwk"] });
    expect((await call("GET", "/admin/v1/key-probe", session)).statusCode).toBe(200);
    expect(await auditActions(admin.id)).toEqual(expect.arrayContaining(["staff.login.succeeded", "staff.webauthn.step_up"]));

    // The same answer once more is refused (a challenge works once) and counts as a failed attempt.
    expect((await passkeyIn(o)).statusCode).toBe(401);
    // An unknown email gets the same shape (one made-up key, stable per email), and nothing is stored for it.
    const nobody = await options("nobody@mushin.pk");
    expect(nobody.options.allowCredentials).toHaveLength(1);
    expect(nobody.options.allowCredentials?.[0]?.id).toBe((await options("nobody@mushin.pk")).options.allowCredentials?.[0]?.id);
    expect((await passkeyIn(nobody)).statusCode).toBe(401);
    // Asking for sign-in options for someone does not disturb their pending key confirmation.
    const { options: stepOpts } = (await call("POST", "/admin/v1/security/step-up/options", admin.auth)).json() as { options: { challenge: string } };
    await options(admin.email);
    expect((await call("POST", "/admin/v1/security/step-up", admin.auth, { response: key.assert(stepOpts) })).statusCode).toBe(200);
    // The right email with a forged answer is refused, audited and counted towards the lockout.
    const bad = await passkeyIn(await options(admin.email), { key: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey });
    expect(bad.statusCode).toBe(401);
    const [row] = await ownerQuery<{ n: number }>(`select failed_login_count n from staff.staff_users where id = '${admin.id}'`);
    expect(Number(row?.n)).toBe(2); // the replay and the forged answer
  });

  it("refuses replayed, wrong-origin, unverified-user and wrongly signed assertions, and audits each failure", async () => {
    const admin = await signIn("admin");
    const key = softwareKey();
    await enrol(admin.auth, key);
    // Replay: the same assertion against a fresh challenge carries the wrong challenge; reusing a challenge is impossible.
    const { options } = (await call("POST", "/admin/v1/security/step-up/options", admin.auth)).json() as { options: { challenge: string } };
    const once = key.assert(options);
    expect((await call("POST", "/admin/v1/security/step-up", admin.auth, { response: once })).statusCode).toBe(200);
    expect((await call("POST", "/admin/v1/security/step-up", admin.auth, { response: once })).statusCode).toBe(401);
    // Same counter as the last accepted assertion: a cloned key; refused.
    expect((await stepUp(admin.auth, key, { counterStep: 0 })).statusCode).toBe(401);
    expect((await stepUp(admin.auth, key, { origin: "https://evil.example" })).statusCode).toBe(401);
    expect((await stepUp(admin.auth, key, { uv: false })).statusCode).toBe(401);
    expect((await stepUp(admin.auth, key, { key: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey })).statusCode).toBe(401);
    expect((await auditActions(admin.id)).filter((a) => a === "staff.webauthn.failed")).toHaveLength(4);
    expect((await stepUp(admin.auth, key)).statusCode).toBe(200); // the real key still works
  });

  it("a second key needs the password and a key-proven session; the last key cannot be removed; another origin is refused", async () => {
    const admin = await signIn("admin");
    const first = softwareKey();
    await enrol(admin.auth, first);
    expect((await call("POST", "/admin/v1/security/keys/options", admin.auth, {})).statusCode).toBe(400);
    expect((await call("POST", "/admin/v1/security/keys/options", admin.auth, { password: admin.password })).json().error.details).toMatchObject({ reason: "hardware_key_required" });
    const strong = bearer(await stepUp(admin.auth, first));
    passwords.set(strong.authorization, admin.password);
    const second = softwareKey();
    expect((await enrol(strong, second, "Backup key")).statusCode).toBe(201);
    const keys = (await call("GET", "/admin/v1/security", strong)).json().keys as { id: string; nickname: string }[];
    const backup = keys.find((k) => k.nickname === "Backup key")?.id;
    expect((await call("DELETE", `/admin/v1/security/keys/${backup}`, admin.auth)).statusCode).toBe(403); // TOTP-only session
    // Removing the backup key keeps the step-up (made with the first key); removing the step-up's own key would end it.
    expect((await call("DELETE", `/admin/v1/security/keys/${backup}`, strong)).statusCode).toBe(204);
    const last = (await call("GET", "/admin/v1/security", strong)).json().keys[0].id as string;
    expect((await call("DELETE", `/admin/v1/security/keys/${last}`, strong)).json().error.details).toMatchObject({ reason: "last_key" });

    const other = await signIn("admin");
    const phish = softwareKey({ origin: "https://mushin-login.example" });
    const { options } = (await call("POST", "/admin/v1/security/keys/options", other.auth, { password: other.password })).json() as { options: { challenge: string } };
    expect((await call("POST", "/admin/v1/security/keys", other.auth, { response: phish.register(options), nickname: "x" })).statusCode).toBe(400);
  });

  it("Support keeps TOTP-only access to support actions and cannot enrol keys or reach admin actions", async () => {
    const support = await signIn("support");
    expect((await call("GET", "/admin/v1/security", support.auth)).json()).toMatchObject({ hardwareKeyRequired: false });
    expect((await call("POST", "/admin/v1/security/keys/options", support.auth, { password: support.password })).statusCode).toBe(403);
    expect((await call("GET", "/admin/v1/key-probe", support.auth)).statusCode).toBe(403);
    // A forged token claiming a hardware key does not lift a Support role's limits.
    const forged = { authorization: `Bearer ${await tokens.signAccess({ staffId: support.id, role: "support", factors: ["otp", "hwk"] })}` };
    expect((await call("GET", "/admin/v1/key-probe", forged)).statusCode).toBe(403);
  });

  it("a suspended account or a changed role stops working at once, even with an unexpired token", async () => {
    const admin = await signIn("admin");
    const key = softwareKey();
    await enrol(admin.auth, key);
    const strong = bearer(await stepUp(admin.auth, key));
    expect((await call("GET", "/admin/v1/key-probe", strong)).statusCode).toBe(200);
    await ownerQuery(`update staff.staff_users set role = 'support' where id = '${admin.id}'`);
    expect((await call("GET", "/admin/v1/key-probe", strong)).statusCode).toBe(401);
    await ownerQuery(`update staff.staff_users set role = 'admin', status = 'suspended' where id = '${admin.id}'`);
    expect((await call("GET", "/admin/v1/me", strong)).statusCode).toBe(401);
  });
});

describe("adding a passkey asks for the current password, then the device prompt (owner, 9 Dec)", () => {
  const options = (auth: Record<string, string>, password: string) => call("POST", "/admin/v1/security/keys/options", auth, { password });

  it("a wrong password gets no prompt and counts towards the sign-in lock; the right one adds the key, audited and alerted", async () => {
    const admin = await signIn("admin");
    const wrong = await options(admin.auth, "not-my-password");
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.details).toMatchObject({ reason: "bad_password" });
    expect(await ownerQuery<{ n: number }>(`select failed_login_count::int n from staff.staff_users where id = '${admin.id}'`)).toEqual([{ n: 1 }]);
    expect(await ownerQuery(`select 1 from staff.webauthn_challenges where staff_id = '${admin.id}'`)).toEqual([]);
    // Without a challenge from a password check, a key cannot be saved.
    const key = softwareKey();
    const noChallenge = await call("POST", "/admin/v1/security/keys", admin.auth, { response: key.register({ challenge: "AAAAAAAAAAAAAAAAAAAAAA" }), nickname: "Laptop" });
    expect(noChallenge.statusCode).toBe(401);

    expect((await enrol(admin.auth, key, "Laptop")).statusCode).toBe(201);
    expect((await call("GET", "/admin/v1/security", admin.auth)).json().keys).toMatchObject([{ nickname: "Laptop" }]);
    expect(await auditActions(admin.id)).toContain("staff.webauthn.registered");
    expect(await ownerQuery(`select key, severity from platform.alert_events where key = 'staff_key_enrolled'`)).toEqual([{ key: "staff_key_enrolled", severity: "warning" }]);
  });

  it("five wrong passwords lock the account like five failed sign-ins", async () => {
    const admin = await signIn("admin");
    for (let i = 0; i < 5; i++) await options(admin.auth, `wrong-${i}`);
    const locked = await options(admin.auth, admin.password);
    expect(locked.statusCode).toBe(401);
  });
});
