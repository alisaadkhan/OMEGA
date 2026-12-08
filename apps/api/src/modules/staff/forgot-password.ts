import { sql } from "drizzle-orm";
import { AppError, decryptSecret, randomToken, sha256Hex, type Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { EmailProvider } from "@mushin/integrations";
import { staffPasswordResetEmail } from "../../email/templates/staff-password-reset";
import { hashPassword } from "./passwords";
import * as repo from "./repository";
import { LOCK_MINUTES, MAX_FAILURES } from "./service";
import { matchTotp } from "./totp";

type Meta = { ip: string | null; requestId: string };
const VALID_MINUTES = 30;
const PER_HOUR = 3;

/**
 * Staff "Forgot password" (owner, 6 Dec). Anyone can ask; the answer is the same whether or not the email belongs to a
 * staff member, so nothing is revealed. An active staff member gets a single-use link valid 30 minutes (stored only as a
 * hash, at most 3 an hour). Setting a new password with it always needs the current two-factor code; without two-factor
 * the email carries no link (security review: a mailbox alone must not take over a staff account). Every session of that person ends; older links stop working.
 */
/** The fixed time a reset request answers in (ms): longer than a normal email send, which finishes within it. */
export const ANSWER_MS = 4_000;

export function createStaffPasswordReset(o: { db: Db; encryptionKey: Buffer; mail: { provider: EmailProvider | null; from: string; appUrl: string } | null; logger?: Logger; now?: () => Date }) {
  const now = o.now ?? (() => new Date());
  return {
    async request(emailInput: string, meta: Meta): Promise<void> {
      // Every answer takes the same time whether or not an email is sent (no address probing), and the email is awaited
      // within it, so Vercel cannot stop the function before it is sent (audit 7 Dec).
      const until = Date.now() + ANSWER_MS;
      // The answer always comes at exactly ANSWER_MS: a slow email never makes it later (security review 7 Dec).
      const sending = this.send(emailInput, meta).catch((err: unknown) => o.logger?.warn({ err }, "staff password reset request failed"));
      await Promise.race([sending, new Promise((r) => setTimeout(r, ANSWER_MS))]);
      await new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())));
    },

    async send(emailInput: string, meta: Meta): Promise<void> {
      const email = emailInput.trim().toLowerCase();
      const token = randomToken(32);
      const target = await o.db.withSystem(async (tx) => {
        const staff = await repo.findStaffByEmail(tx, email);
        if (!staff || staff.status !== "active") {
          await repo.audit(tx, { staffId: staff?.id ?? null, action: "staff.password.reset_requested", metadata: { sent: false, reason: staff ? "disabled" : "unknown_email" }, ip: meta.ip, requestId: meta.requestId });
          return null;
        }
        const [recent] = await tx.execute<{ n: number }>(sql`select count(*)::int n from staff.staff_password_resets where staff_id = ${staff.id} and created_at > now() - interval '1 hour'`);
        if ((recent?.n ?? 0) >= PER_HOUR) {
          await repo.audit(tx, { staffId: staff.id, action: "staff.password.reset_requested", metadata: { sent: false, reason: "too_many" }, ip: meta.ip, requestId: meta.requestId });
          return null;
        }
        await tx.execute(sql`insert into staff.staff_password_resets (staff_id, token_hash, expires_at, ip) values (${staff.id}, ${sha256Hex(token)}, ${new Date(now().getTime() + VALID_MINUTES * 60_000).toISOString()}, ${meta.ip})`);
        // Security review: a mailbox alone must never reset a staff password. Without two-factor the email carries no link
        // (the row still counts towards the hourly limit, and complete() refuses it).
        await repo.audit(tx, { staffId: staff.id, action: "staff.password.reset_requested", metadata: { sent: !!o.mail?.provider, ...(staff.totpEnabled ? {} : { reason: "no_two_factor" }) }, ip: meta.ip, requestId: meta.requestId });
        return { email: staff.email, name: staff.name, link: staff.totpEnabled };
      });
      if (!target || !o.mail?.provider) {
        if (target) o.logger?.warn("staff password reset requested but email is off (NOTIFY_EMAIL_MODE)");
        return;
      }
      const mail = { ...staffPasswordResetEmail.render({ name: target.name, link: target.link ? `${o.mail.appUrl}/_omega_#reset?token=${token}` : null }, o.mail.appUrl), unsubscribeUrl: `${o.mail.appUrl}/_omega_#settings` };
      await o.mail.provider
        .send({
          sendId: `staff-password-reset:${sha256Hex(token).slice(0, 32)}`,
          from: o.mail.from,
          to: target.email,
          subject: mail.subject,
          unsubscribeUrl: mail.unsubscribeUrl,
          text: mail.text,
          html: mail.html,
        })
        .then((r) => { if (!r.ok) o.logger?.warn({ reason: r.reason }, "staff password reset email not sent"); })
        .catch((err: unknown) => o.logger?.warn({ err }, "staff password reset email not sent"));
    },

    /** Whether a link is still usable, and whether it will ask for a two-factor code (the reset page shows the field). */
    async check(token: string): Promise<{ valid: boolean; needsCode: boolean }> {
      const rows = await o.db.withSystem((tx) =>
        tx.execute<{ totp_enabled: boolean }>(sql`select u.totp_enabled from staff.staff_password_resets r join staff.staff_users u on u.id = r.staff_id
          where r.token_hash = ${sha256Hex(token)} and r.used_at is null and r.expires_at > ${now().toISOString()} and u.status = 'active'`),
      );
      return rows[0]?.totp_enabled ? { valid: true, needsCode: true } : { valid: false, needsCode: false };
    },

    async complete(input: { token: string; newPassword: string; code?: string | undefined }, meta: Meta): Promise<void> {
      const hash = await hashPassword(input.newPassword);
      const expired = () => new AppError("VALIDATION_FAILED", "This reset link has expired or was already used. Ask for a new one.", { reason: "reset_link_invalid" });
      const result = await o.db.withSystem(async (tx) => {
        const [r] = await tx.execute<{ id: string; staff_id: string }>(sql`select id, staff_id from staff.staff_password_resets
          where token_hash = ${sha256Hex(input.token)} and used_at is null and expires_at > ${now().toISOString()} for update`);
        if (!r) throw expired();
        const staff = await repo.findStaffByIdForUpdate(tx, r.staff_id);
        if (!staff || staff.status !== "active") throw expired();
        if (staff.lockedUntil && staff.lockedUntil > now()) throw new AppError("UNAUTHENTICATED", "Too many attempts. Try again in 15 minutes.");
        if (!staff.totpEnabled) throw expired();
        {
          const step = await matchTotp(decryptSecret(staff.totpSecretEncrypted, o.encryptionKey), input.code ?? "", staff.lastTotpStep);
          if (step === null || !(await repo.claimTotpStep(tx, staff.id, step))) {
            // Counts towards the sign-in lock, committed with this transaction (the error is returned, not thrown).
            await repo.registerFailure(tx, staff.id, MAX_FAILURES, LOCK_MINUTES);
            await repo.audit(tx, { staffId: staff.id, action: "staff.login.failed", metadata: { reason: "bad_totp_reset" }, ip: meta.ip, requestId: meta.requestId });
            return "bad_code" as const;
          }
        }
        await repo.setPassword(tx, staff.id, hash);
        await tx.execute(sql`update staff.staff_password_resets set used_at = now() where staff_id = ${staff.id} and used_at is null`);
        await tx.execute(sql`update staff.staff_users set failed_login_count = 0, locked_until = null where id = ${staff.id}`);
        await repo.revokeOtherSessions(tx, staff.id, null);
        await repo.audit(tx, { staffId: staff.id, action: "staff.password.reset_by_email", ip: meta.ip, requestId: meta.requestId });
        return "ok" as const;
      });
      if (result === "bad_code") throw new AppError("VALIDATION_FAILED", "The two-factor code did not match. Enter the newest 6 digits from your app.", { reason: "bad_code" });
    },
  };
}
export type StaffPasswordReset = ReturnType<typeof createStaffPasswordReset>;
