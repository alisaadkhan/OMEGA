import { createHmac } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import {
  staffSecuritySchema,
  staffPasskeyLoginRequestSchema,
  staffPasskeyOptionsRequestSchema,
  staffPasskeyOptionsResponseSchema,
  staffSessionResponseSchema,
  webauthnOptionsRequestSchema,
  webauthnOptionsResponseSchema,
  webauthnRegisterRequestSchema,
  webauthnStepUpRequestSchema,
} from "@mushin/contracts";
import { AppError } from "@mushin/core";
import { parseInput, sendOk } from "../../http/validate";
import { HARDWARE_KEY_ACTIONS, STAFF_PERMISSIONS, type StaffAction } from "./permissions";
import { metaOf, setRefreshCookie, type createRequireStaff } from "./routes";
import { ACCESS_TTL_SECONDS, type StaffPrincipal, type StaffTokens } from "./tokens";
import type { StaffService } from "./service";
import type { WebAuthn } from "./webauthn";

const needsKey = (role: StaffPrincipal["role"]) =>
  (Object.keys(STAFF_PERMISSIONS) as StaffAction[]).some((a) => HARDWARE_KEY_ACTIONS.has(a) && (STAFF_PERMISSIONS[a] as readonly string[]).includes(role));

/** Hardware-key enrolment and step-up. The step-up returns an access token that also carries the "hwk" factor. */
export function registerSecurityRoutes(app: FastifyInstance, o: { webauthn: WebAuthn; tokens: StaffTokens; service: StaffService; requireStaff: ReturnType<typeof createRequireStaff>; fakeKeySecret: Buffer }) {
  const me = (p: StaffPrincipal | null): StaffPrincipal => {
    if (!p) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
    return p;
  };

  // Passkey sign-in (owner, 1 Dec): email, then the passkey. Every email gets the same shape of answer; the challenge
  // goes to the browser signed (nothing stored for an unauthenticated caller); a failure counts towards the lockout.
  const fakeKeyId = (email: string) => createHmac("sha256", o.fakeKeySecret).update(`passkey-decoy:${email}`).digest("base64url");
  app.post("/admin/v1/auth/passkey/options", async (req, reply) => {
    const { email } = parseInput(staffPasskeyOptionsRequestSchema, req.body);
    const options = await o.webauthn.signInOptions(await o.service.passkeyAccount(email), email, fakeKeyId);
    return sendOk(reply, staffPasskeyOptionsResponseSchema, { options: options as unknown as Record<string, unknown>, challengeToken: await o.tokens.signPasskeyChallenge(email, options.challenge) });
  });

  app.post("/admin/v1/auth/passkey", async (req, reply) => {
    const body = parseInput(staffPasskeyLoginRequestSchema, req.body);
    const signed = await o.tokens.verifyPasskeyChallenge(body.challengeToken);
    const refused = () => new AppError("UNAUTHENTICATED", "That passkey could not sign you in. Use your password instead.", { reason: "passkey_invalid" });
    const staffId = await o.service.passkeyAccount(signed.email);
    if (!staffId) throw refused();
    let stepUpId: string;
    try {
      ({ stepUpId } = await o.webauthn.authenticate(staffId, body.response as unknown as AuthenticationResponseJSON, metaOf(req), { challenge: signed.challenge }));
    } catch (err) {
      await o.service.passkeyFailed(staffId, metaOf(req));
      throw err instanceof AppError && err.code === "UNAUTHENTICATED" ? refused() : err;
    }
    const session = await o.service.completePasskey(staffId, stepUpId, metaOf(req));
    setRefreshCookie(reply, session.refreshToken);
    return sendOk(reply, staffSessionResponseSchema, { accessToken: session.accessToken, expiresInSeconds: session.expiresInSeconds, staff: session.staff });
  });

  app.get("/admin/v1/security", { preHandler: o.requireStaff("staff.security.read") }, async (req, reply) => {
    const p = me(req.staff);
    return sendOk(reply, staffSecuritySchema, { factors: p.factors, keys: await o.webauthn.keys(p.staffId), hardwareKeyRequired: needsKey(p.role) });
  });

  // The password is checked before the device prompt (owner, 9 Dec); the challenge issued here works once, for five
  // minutes, so saving the key below proves the password was given.
  app.post("/admin/v1/security/keys/options", { preHandler: o.requireStaff("staff.webauthn.manage") }, async (req, reply) => {
    const p = me(req.staff);
    await o.service.confirmPassword(p.staffId, parseInput(webauthnOptionsRequestSchema, req.body).password, metaOf(req));
    return sendOk(reply, webauthnOptionsResponseSchema, { options: (await o.webauthn.registrationOptions(p)) as unknown as Record<string, unknown> });
  });

  app.post("/admin/v1/security/keys", { preHandler: o.requireStaff("staff.webauthn.manage") }, async (req, reply) => {
    const body = parseInput(webauthnRegisterRequestSchema, req.body);
    const out = await o.webauthn.register(me(req.staff), body.response as unknown as RegistrationResponseJSON, body.nickname, metaOf(req));
    return sendOk(reply, z.object({ id: z.uuid() }), out, 201);
  });

  app.delete("/admin/v1/security/keys/:id", { preHandler: o.requireStaff("staff.webauthn.manage") }, async (req, reply) => {
    const { id } = parseInput(z.object({ id: z.uuid() }), req.params);
    await o.webauthn.revoke(me(req.staff), id, metaOf(req));
    return reply.status(204).send();
  });

  app.post("/admin/v1/security/step-up/options", { preHandler: o.requireStaff("staff.security.read") }, async (req, reply) =>
    sendOk(reply, webauthnOptionsResponseSchema, { options: (await o.webauthn.authenticationOptions(me(req.staff).staffId)) as unknown as Record<string, unknown> }),
  );

  app.post("/admin/v1/security/step-up", { preHandler: o.requireStaff("staff.security.read") }, async (req, reply) => {
    const p = me(req.staff);
    const body = parseInput(webauthnStepUpRequestSchema, req.body);
    const { stepUpId } = await o.webauthn.authenticate(p.staffId, body.response as unknown as AuthenticationResponseJSON, metaOf(req));
    // The token names the server-side step-up row; it lasts one access-token lifetime and is not refreshed.
    const factors = [...new Set([...p.factors, "hwk" as const])];
    return sendOk(reply, staffSessionResponseSchema, {
      accessToken: await o.tokens.signAccess({ staffId: p.staffId, role: p.role, factors, stepUpId }),
      expiresInSeconds: ACCESS_TTL_SECONDS,
      staff: await o.service.getProfile(p.staffId),
    });
  });
}
