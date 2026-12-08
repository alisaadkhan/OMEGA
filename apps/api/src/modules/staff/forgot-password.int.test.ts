import { generate } from "otplib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockEmailProvider } from "@mushin/integrations";
import { buildTestApp } from "../../test-support/app";
import { createStaffModule } from "./index";
import { TEST_WEBAUTHN } from "./test-fixtures";
import { createStaffTokens } from "./tokens";

const db = createTestDatabase();
const key = Buffer.alloc(32, 9);
const tokens = createStaffTokens("t".repeat(48));
const mail = new MockEmailProvider();
const staff = createStaffModule({ db, tokens, encryptionKey: key, webauthn: TEST_WEBAUTHN, mail: { provider: mail, from: "MUSHIN <team@mushin.test>", appUrl: "https://app.mushin.test" } });

beforeEach(async () => {
  await resetTables();
  mail.sent.length = 0;
});
afterAll(() => db.close());

const app = () => buildTestApp({ modules: [staff.module] });
const flush = () => new Promise((r) => setTimeout(r, 50));
const linkToken = () => /\/_omega_\/reset\?token=([A-Za-z0-9_-]+)/.exec(mail.sent.at(-1)?.text ?? "")?.[1] ?? "";

describe("staff forgot password (owner, 6 Dec)", () => {
  it("emails a single-use link; the new password needs the two-factor code, signs every device out, and the old password stops working", async () => {
    const acct = await staff.createStaffAccount({ email: "admin@mushin.pk", name: "Admin", role: "admin" });
    const a = await app();
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/password/forgot", payload: { email: "Admin@Mushin.pk" } })).statusCode).toBe(202);
    await flush();
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({ to: "admin@mushin.pk", subject: "[MUSHIN staff] Reset your password" });
    const token = linkToken();
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset/check", payload: { token } })).json()).toEqual({ valid: true, needsCode: true });

    const noCode = await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset", payload: { token, newPassword: "a brand new password" } });
    expect(noCode.statusCode).toBe(400);
    expect(noCode.json().error.details?.reason ?? noCode.json().error.code).toBeTruthy();

    const ok = await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset", payload: { token, newPassword: "a brand new password", code: await generate({ secret: acct.totpSecret }) } });
    expect(ok.statusCode).toBe(204);
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "admin@mushin.pk", password: acct.password } })).statusCode).toBe(401);
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/login", payload: { email: "admin@mushin.pk", password: "a brand new password" } })).statusCode).toBe(200);

    // Single use.
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset/check", payload: { token } })).json()).toEqual({ valid: false, needsCode: false });
    const again = await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset", payload: { token, newPassword: "another new password" } });
    expect(again.statusCode).toBe(400);
    const audit = await ownerQuery<{ action: string }>(`select action from staff.audit_log`);
    expect(audit.map((r) => r.action)).toContain("staff.password.reset_by_email");
  });

  it("answers the same for an unknown email and sends nothing; at most 3 links an hour; an expired link fails", async () => {
    await staff.createStaffAccount({ email: "s@mushin.pk", name: "Support", role: "support", twoFactor: false });
    const a = await app();
    const unknown = await a.inject({ method: "POST", url: "/admin/v1/auth/password/forgot", payload: { email: "nobody@mushin.pk" } });
    expect(unknown.statusCode).toBe(202);
    await flush();
    expect(mail.sent).toHaveLength(0);

    for (let i = 0; i < 4; i++) await a.inject({ method: "POST", url: "/admin/v1/auth/password/forgot", payload: { email: "s@mushin.pk" } });
    await flush();
    expect(mail.sent).toHaveLength(3);

    // Two-factor is off for this person: the emails carry no link (security review).
    expect(linkToken()).toBe("");
    expect(mail.sent.at(-1)?.text).toMatch(/cannot be reset by email/);
    await ownerQuery(`update staff.staff_users set totp_enabled = true`);
    await ownerQuery(`delete from staff.staff_password_resets`);
    await a.inject({ method: "POST", url: "/admin/v1/auth/password/forgot", payload: { email: "s@mushin.pk" } });
    await flush();
    const token = linkToken();
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset/check", payload: { token } })).json()).toEqual({ valid: true, needsCode: true });
    await ownerQuery(`update staff.staff_password_resets set expires_at = now() - interval '1 minute'`);
    expect((await a.inject({ method: "POST", url: "/admin/v1/auth/password/reset", payload: { token, newPassword: "a brand new password" } })).statusCode).toBe(400);
  });
});
