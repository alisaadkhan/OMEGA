import type { Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { EmailProvider } from "@mushin/integrations";
import { z } from "zod";
import { parseInput, sendOk } from "../../http/validate";
import type { HumanCheck } from "../../http/turnstile";
import { sql } from "drizzle-orm";
import { staffPasswordChangedEmail } from "../../email/templates/staff-password-changed";
import { createStaffPasswordReset } from "./forgot-password";
import type { AppModule } from "../../http/types";
import type { StaffAction } from "./permissions";
import { createRequireStaff, metaOf, registerStaffRoutes } from "./routes";
import { registerSecurityRoutes } from "./security-routes";
import { createStaffService } from "./service";
import type { StaffRole, StaffTokens } from "./tokens";
import { createWebAuthn, type WebAuthnConfig } from "./webauthn";

export { createStaffTokens } from "./tokens";
export type { StaffAction, StaffRole };
export { APPROVAL_RULES, can, type ApprovalAction } from "./permissions";

/** `webauthn`: relying party id, name and the exact origins the admin console is served from (from APP_URL). */
export function createStaffModule(o: { db: Db; tokens: StaffTokens; encryptionKey: Buffer; webauthn: WebAuthnConfig; mail?: { provider: EmailProvider | null; from: string; appUrl: string }; logger?: Logger; now?: () => Date; humanCheck?: HumanCheck }) {
  const service = createStaffService(o);
  const reset = createStaffPasswordReset({ db: o.db, encryptionKey: o.encryptionKey, mail: o.mail ?? null, ...(o.logger ? { logger: o.logger } : {}), ...(o.now ? { now: o.now } : {}) });
  const webauthn = createWebAuthn({ db: o.db, config: o.webauthn, ...(o.now ? { now: o.now } : {}) });
  const requireStaff = createRequireStaff(o.tokens, service.isActive, service.hasStepUp);
  const module: AppModule = {
    name: "staff",
    register: (app) => {
      // Owner's staff email designs (6 Dec): the person whose password was reset hears about it (never the password itself).
      registerStaffRoutes(app, service, requireStaff, {
        ...(o.humanCheck ? { humanCheck: o.humanCheck } : {}),
        afterPasswordReset: (target, actorId) => {
          const mail = o.mail;
          const provider = mail?.provider;
          if (!mail || !provider) return;
          void (async () => {
            const [actor] = await o.db.withSystem((tx) => tx.execute<{ name: string; role: string }>(sql`select name, role from staff.staff_users where id = ${actorId}`));
            const by = actor ? `${actor.name} (${actor.role === "super_admin" ? "CEO" : "Admin"})` : "An Admin";
            const m = { ...staffPasswordChangedEmail.render({ name: target.name, by }, mail.appUrl), unsubscribeUrl: `${mail.appUrl}/_omega_#settings` };
            const r = await provider.send({ sendId: `staff-password-changed:${actorId}:${Date.now()}`, from: mail.from, to: target.email, subject: m.subject, text: m.text, html: m.html, unsubscribeUrl: m.unsubscribeUrl });
            if (!r.ok) o.logger?.warn({ reason: r.reason }, "staff password changed email not sent");
          })().catch((err: unknown) => o.logger?.warn({ err }, "staff password changed email not sent"));
        },
      });
      registerSecurityRoutes(app, { webauthn, tokens: o.tokens, service, requireStaff, fakeKeySecret: o.encryptionKey });
      // Forgot password (owner, 6 Dec). Under /admin/v1/auth/, so the strict sign-in rate limit applies.
      const token = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, "This reset link is not valid.");
      app.post("/admin/v1/auth/password/forgot", async (req, reply) => {
        const body = parseInput(z.object({ email: z.string().trim().toLowerCase().min(3).max(254) }), o.humanCheck ? await o.humanCheck(req.body, req.ip ?? null, "staff_password_reset") : req.body);
        await reset.request(body.email, metaOf(req));
        return sendOk(reply, z.object({ ok: z.literal(true) }), { ok: true }, 202);
      });
      app.post("/admin/v1/auth/password/reset/check", async (req, reply) => {
        const body = parseInput(z.object({ token }), req.body);
        return sendOk(reply, z.object({ valid: z.boolean(), needsCode: z.boolean() }), await reset.check(body.token));
      });
      app.post("/admin/v1/auth/password/reset", async (req, reply) => {
        const body = parseInput(z.object({ token, newPassword: z.string().min(12, "Use at least 12 characters.").max(200), code: z.string().trim().regex(/^\d{6}$/).optional() }), req.body);
        await reset.complete(body, metaOf(req));
        return reply.status(204).send();
      });
    },
  };
  return { module, requireStaff, createStaffAccount: service.createStaffAccount, bootstrapSuperAdmin: service.bootstrapSuperAdmin.bind(service), issueEnrolmentCode: service.issueEnrolmentCode };
}
export { audit as recordStaffAudit } from "./repository";
export { cookiePathFor } from "./routes";
export type { StaffPrincipal } from "./tokens";
