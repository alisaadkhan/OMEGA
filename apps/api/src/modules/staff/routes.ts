import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { HumanCheck } from "../../http/turnstile";
import {
  staffLoginRequestSchema,
  staffLoginResponseSchema,
  staffTwoFactorCodeSchema,
  staffTwoFactorSetupSchema,
  staffTwoFactorStatusSchema,
  staffMeResponseSchema,
  staffPasswordChangeSchema,
  staffPasswordResetResultSchema,
  staffPasswordResetSchema,
  staffSessionListSchema,
  staffSessionResponseSchema,
  staffTotpRequestSchema,
} from "@mushin/contracts";
import { z } from "zod";
import { AppError, sha256Hex } from "@mushin/core";
import { bearerToken } from "../../http/bearer";
import type { PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { can, HARDWARE_KEY_ACTIONS, NO_KEY_ACTIONS, type StaffAction } from "./permissions";
import { SESSION_DAYS, type RequestMeta, type StaffService } from "./service";
import type { StaffPrincipal, StaffTokens } from "./tokens";

declare module "fastify" {
  interface FastifyRequest {
    staff: StaffPrincipal | null;
  }
}

export const REFRESH_COOKIE = "mushin_staff_rt";
export const COOKIE_PATH = "/admin/v1/auth";

export function metaOf(req: FastifyRequest): RequestMeta {
  const ua = req.headers["user-agent"];
  return { ip: req.ip ?? null, userAgent: typeof ua === "string" ? ua.slice(0, 300) : null, requestId: req.id };
}

/**
 * The refresh cookie's path as the browser sees it: when the host mounts the API under a prefix (/api on Vercel), the
 * part of the original URL that was stripped before routing is put back, so the cookie is sent to /api/admin/v1/auth.
 */
export function cookiePathFor(req: FastifyRequest): string {
  const original = req.originalUrl ?? req.url;
  const mount = original.length > req.url.length && original.endsWith(req.url) ? original.slice(0, original.length - req.url.length) : "";
  return `${mount}${COOKIE_PATH}`;
}

export function setRefreshCookie(reply: FastifyReply, token: string): void {
  void reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: cookiePathFor(reply.request),
    maxAge: SESSION_DAYS * 86_400,
  });
}

/**
 * Staff authorization chain (staff spec §3): valid token → active staff account with the token's role (checked on every
 * request, so a suspension or role change applies at once) → role permits the action → hardware-key step-up when the
 * action needs it. Customer workspace roles never reach here.
 */
export function createRequireStaff(
  tokens: StaffTokens,
  isActive: (staffId: string, role: StaffPrincipal["role"]) => Promise<boolean>,
  hasStepUp: (staffId: string, stepUpId: string) => Promise<boolean>,
) {
  return (action: StaffAction): PreHandler =>
    async (req) => {
      const token = bearerToken(req);
      if (!token) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
      const principal = await tokens.verifyAccess(token);
      // Both checks run at once (one round trip instead of two on every staff request, 22 Nov).
      const [active, stepped] = await Promise.all([isActive(principal.staffId, principal.role), principal.stepUpId ? hasStepUp(principal.staffId, principal.stepUpId) : Promise.resolve(false)]);
      if (!active) throw new AppError("UNAUTHENTICATED", "Your staff access has changed. Please sign in again.");
      // The hardware-key factor comes only from a live step-up row on the server (audit SEC-02), never from the token.
      if (stepped) principal.factors = [...principal.factors, "hwk"];
      if (!can(principal.role, action)) throw new AppError("FORBIDDEN", "You do not have permission to do this");
      if (HARDWARE_KEY_ACTIONS.has(action) && !principal.factors.includes("hwk")) {
        throw new AppError("FORBIDDEN", "This action needs your passkey. Confirm with it, then try again.", { reason: "hardware_key_required" });
      }
      // Without the key, Creator Checks changes still need a two-factor sign-in, never a password alone (security review).
      if (NO_KEY_ACTIONS.has(action) && !principal.factors.includes("otp") && !principal.factors.includes("hwk")) {
        throw new AppError("FORBIDDEN", "Turn on two-factor sign-in in Settings to change creators.", { reason: "two_factor_required" });
      }
      req.staff = principal;
    };
}

export function registerStaffRoutes(app: FastifyInstance, service: StaffService, requireStaff: ReturnType<typeof createRequireStaff>, hooks: { afterPasswordReset?: (target: { name: string; email: string }, actorId: string) => void; humanCheck?: HumanCheck } = {}) {
  app.decorateRequest("staff", null);

  app.post("/admin/v1/auth/login", async (req, reply) => {
    // Cloudflare Turnstile on the staff sign-in (owner, 7 Dec), when the key is set.
    const body = parseInput(staffLoginRequestSchema, hooks.humanCheck ? await hooks.humanCheck(req.body, req.ip ?? null, "staff_sign_in") : req.body);
    const r = await service.login(body, metaOf(req));
    if (r.kind === "challenge") return sendOk(reply, staffLoginResponseSchema, { challengeToken: r.challengeToken });
    // Two-factor off for this person (0094): the password alone starts the session.
    setRefreshCookie(reply, r.session.refreshToken);
    return sendOk(reply, staffLoginResponseSchema, { accessToken: r.session.accessToken, expiresInSeconds: r.session.expiresInSeconds, staff: r.session.staff });
  });

  app.post("/admin/v1/auth/totp", async (req, reply) => {
    const body = parseInput(staffTotpRequestSchema, req.body);
    const session = await service.completeTotp(body, metaOf(req));
    setRefreshCookie(reply, session.refreshToken);
    return sendOk(reply, staffSessionResponseSchema, {
      accessToken: session.accessToken,
      expiresInSeconds: session.expiresInSeconds,
      staff: session.staff,
    });
  });

  app.post("/admin/v1/auth/refresh", async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (!token) throw new AppError("UNAUTHENTICATED", "Your admin session has ended. Please sign in again.");
    const session = await service.refresh(token, metaOf(req));
    setRefreshCookie(reply, session.refreshToken);
    return sendOk(reply, staffSessionResponseSchema, {
      accessToken: session.accessToken,
      expiresInSeconds: session.expiresInSeconds,
      staff: session.staff,
    });
  });

  app.post("/admin/v1/auth/logout", async (req, reply) => {
    await service.logout(req.cookies[REFRESH_COOKIE], metaOf(req));
    void reply.clearCookie(REFRESH_COOKIE, { path: cookiePathFor(reply.request), httpOnly: true, secure: true, sameSite: "strict" });
    return reply.status(204).send();
  });

  // Two-factor sign-in in Settings (owner, 22 Nov): each person sees, sets up, turns on or off their own.
  const keepHash = (req: FastifyRequest) => {
    const t = req.cookies[REFRESH_COOKIE];
    return t ? sha256Hex(t) : undefined;
  };
  const self = (req: FastifyRequest) => {
    if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
    return req.staff.staffId;
  };
  app.get("/admin/v1/security/two-factor", { preHandler: requireStaff("staff.two_factor.manage") }, async (req, reply) =>
    sendOk(reply, staffTwoFactorStatusSchema, await service.twoFactorStatus(self(req))),
  );
  app.post("/admin/v1/security/two-factor/setup", { preHandler: requireStaff("staff.two_factor.manage") }, async (req, reply) =>
    sendOk(reply, staffTwoFactorSetupSchema, await service.startTwoFactorSetup(self(req), metaOf(req))),
  );
  // Turning two-factor on or off signs out the person's other devices but keeps this one. The browser sends the refresh
  // cookie only under /admin/v1/auth, so these are served there (audit 2026-11-30, F-05: under /admin/v1/security the
  // cookie never arrived and this device was signed out too, minutes later). The old paths stay for older pages.
  for (const base of ["/admin/v1/auth/two-factor", "/admin/v1/security/two-factor"]) {
    app.post(`${base}/enable`, { preHandler: requireStaff("staff.two_factor.manage") }, async (req, reply) => {
      const body = parseInput(staffTwoFactorCodeSchema.extend({ currentCode: z.string().max(6).optional() }), req.body);
      await service.enableTwoFactor(self(req), { ...body, keepSessionHash: keepHash(req) }, metaOf(req));
      return sendOk(reply, staffTwoFactorStatusSchema, await service.twoFactorStatus(self(req)));
    });
    app.post(`${base}/disable`, { preHandler: requireStaff("staff.two_factor.manage") }, async (req, reply) => {
      const { code } = parseInput(z.object({ code: z.string().max(6).default("") }), req.body);
      await service.disableTwoFactor(self(req), code, metaOf(req), keepHash(req));
      return sendOk(reply, staffTwoFactorStatusSchema, await service.twoFactorStatus(self(req)));
    });
  }

  // Settings (owner design, 25 Nov): password and signed-in devices. They live under /admin/v1/auth so the browser sends
  // the refresh cookie, which tells which session is this one (it stays signed in; the others are signed out).
  app.post("/admin/v1/staff/:id/password-reset", { preHandler: requireStaff("staff.password.reset") }, async (req, reply) => {
    const { id } = parseInput(z.object({ id: z.uuid() }), req.params);
    const { reason } = parseInput(staffPasswordResetSchema, req.body);
    const out = await service.resetStaffPassword(self(req), req.staff?.role ?? "support", id, reason, metaOf(req));
    hooks.afterPasswordReset?.({ name: out.name, email: out.email }, self(req));
    return sendOk(reply, staffPasswordResetResultSchema, { temporaryPassword: out.temporaryPassword });
  });

  app.post("/admin/v1/auth/password", { preHandler: requireStaff("staff.me.read") }, async (req, reply) => {
    await service.changePassword(self(req), parseInput(staffPasswordChangeSchema, req.body), metaOf(req), keepHash(req));
    return reply.status(204).send();
  });
  app.get("/admin/v1/auth/sessions", { preHandler: requireStaff("staff.me.read") }, async (req, reply) =>
    sendOk(reply, staffSessionListSchema, { sessions: await service.sessions(self(req), keepHash(req)) }),
  );
  app.post("/admin/v1/auth/sessions/sign-out-others", { preHandler: requireStaff("staff.me.read") }, async (req, reply) => {
    await service.signOutOthers(self(req), metaOf(req), keepHash(req));
    return reply.status(204).send();
  });

  app.get("/admin/v1/me", { preHandler: requireStaff("staff.me.read") }, async (req, reply) => {
    if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
    return sendOk(reply, staffMeResponseSchema, { staff: await service.getProfile(req.staff.staffId) });
  });
}
