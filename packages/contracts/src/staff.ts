import { z } from "zod";

export const staffRoleSchema = z.enum(["support", "admin", "super_admin"]);

export const staffLoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().min(3).max(254),
  password: z.string().min(1).max(200),
});

export const staffTotpRequestSchema = z.object({
  challengeToken: z.string().min(1).max(2000),
  code: z.string().regex(/^\d{6}$/, "must be a 6-digit code"),
});

export const staffProfileSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: staffRoleSchema,
});

export const staffSessionResponseSchema = z.object({
  accessToken: z.string(),
  expiresInSeconds: z.number().int().positive(),
  staff: staffProfileSchema,
});

export const staffMeResponseSchema = z.object({ staff: staffProfileSchema });

/** Sign-in answer (0094): a challenge for the authenticator code when two-factor is on, otherwise the session. */
export const staffLoginResponseSchema = z.union([z.object({ challengeToken: z.string() }), staffSessionResponseSchema]);

/** Two-factor sign-in, managed by each staff member in Settings (owner, 22 Nov). */
export const staffTwoFactorStatusSchema = z.object({ enabled: z.boolean(), pending: z.boolean() });
export const staffTwoFactorSetupSchema = z.object({ secret: z.string(), uri: z.string() });
export const staffTwoFactorCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/, "must be a 6-digit code") });

/** A Super Admin resets another staff member's password (owner, 6 Dec); the temporary password is returned once. */
export const staffPasswordResetSchema = z.object({ reason: z.string().trim().min(12).max(1000) });
export const staffPasswordResetResultSchema = z.object({ temporaryPassword: z.string() });
