/**
 * Trusted email verification (audit SEC-03). Supabase puts `user_metadata` in the access token, and users can edit it
 * themselves, so `user_metadata.email_verified` proves nothing. The Auth server's own record (`email_confirmed_at`,
 * read with the service key) is the evidence. Used where it matters: accepting a workspace invitation.
 */
export type VerifiedEmail = { email: string; confirmed: boolean };
/** null: the user does not exist in the identity provider. Throws when the check could not be made (fail closed). */
export type VerifyEmail = (userId: string) => Promise<VerifiedEmail | null>;

export class EmailCheckUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailCheckUnavailable";
  }
}

export function createSupabaseEmailVerification(o: { url: string; serviceKey: string; timeoutMs?: number; fetch?: typeof fetch }): VerifyEmail {
  const base = o.url.replace(/\/+$/, "");
  return async (userId) => {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
    let res: Response;
    try {
      res = await (o.fetch ?? fetch)(`${base}/auth/v1/admin/users/${userId}`, {
        headers: { apikey: o.serviceKey, authorization: `Bearer ${o.serviceKey}` },
        signal: AbortSignal.timeout(o.timeoutMs ?? 5_000),
      });
    } catch {
      throw new EmailCheckUnavailable("The sign-in service could not be reached to check the email address.");
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new EmailCheckUnavailable(`The sign-in service refused the email check (${res.status}).`);
    const body = (await res.json().catch(() => null)) as { email?: unknown; email_confirmed_at?: unknown } | null;
    if (typeof body?.email !== "string") return null;
    return { email: body.email.toLowerCase(), confirmed: typeof body.email_confirmed_at === "string" && body.email_confirmed_at.length > 0 };
  };
}

/**
 * Removes the person from Supabase Auth (audit SEC-13), so a deleted account leaves no sign-in identity behind and the
 * email address can be used again. Resolves true when the user is gone (also when it was already gone), false when the
 * Auth server could not be reached or refused; it never throws, because the database deletion has already happened.
 */
export type DeleteIdentity = (userId: string) => Promise<boolean>;

export function createSupabaseIdentityDeletion(o: { url: string; serviceKey: string; timeoutMs?: number; fetch?: typeof fetch }): DeleteIdentity {
  const base = o.url.replace(/\/+$/, "");
  return async (userId) => {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
    try {
      const res = await (o.fetch ?? fetch)(`${base}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: { apikey: o.serviceKey, authorization: `Bearer ${o.serviceKey}` },
        signal: AbortSignal.timeout(o.timeoutMs ?? 5_000),
      });
      return res.ok || res.status === 404;
    } catch {
      return false;
    }
  };
}

/**
 * Whether the person has a verified authenticator (two-step sign-in, 0091), from the Auth server's own record. Throws
 * when the check could not be made, so the caller never changes the stored state on a guess.
 */
export type TwoStepStatus = (userId: string) => Promise<boolean>;

export function createSupabaseTwoStepStatus(o: { url: string; serviceKey: string; timeoutMs?: number; fetch?: typeof fetch }): TwoStepStatus {
  const base = o.url.replace(/\/+$/, "");
  return async (userId) => {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new EmailCheckUnavailable("Not a user id.");
    let res: Response;
    try {
      res = await (o.fetch ?? fetch)(`${base}/auth/v1/admin/users/${userId}`, {
        headers: { apikey: o.serviceKey, authorization: `Bearer ${o.serviceKey}` },
        signal: AbortSignal.timeout(o.timeoutMs ?? 5_000),
      });
    } catch {
      throw new EmailCheckUnavailable("The sign-in service could not be reached.");
    }
    if (!res.ok) throw new EmailCheckUnavailable(`The sign-in service refused the check (${res.status}).`);
    // Fail closed: only a well-formed user record for this person counts. A garbled or partial answer must never read as
    // "no authenticator" (that would switch two-step sign-in off); `factors` may be missing or null only on a real record.
    const body = (await res.json().catch(() => null)) as { id?: unknown; factors?: unknown } | null;
    if (!body || typeof body !== "object" || typeof body.id !== "string" || body.id.toLowerCase() !== userId.toLowerCase()) {
      throw new EmailCheckUnavailable("The sign-in service gave an unreadable answer.");
    }
    if (body.factors !== undefined && body.factors !== null && !Array.isArray(body.factors)) throw new EmailCheckUnavailable("The sign-in service gave an unreadable answer.");
    const factors = (body.factors ?? []) as { factor_type?: unknown; status?: unknown }[];
    return factors.some((f) => f?.factor_type === "totp" && f?.status === "verified");
  };
}

/**
 * Staff set a customer's password (owner, 6 Dec: "admin can change password for users in Users"). Resolves true when the
 * Auth server accepted it; throws when it could not be reached or refused, so the console never claims a reset.
 */
export type SetPassword = (userId: string, password: string) => Promise<void>;

export function createSupabasePasswordSet(o: { url: string; serviceKey: string; timeoutMs?: number; fetch?: typeof fetch }): SetPassword {
  const base = o.url.replace(/\/+$/, "");
  return async (userId, password) => {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new EmailCheckUnavailable("Not a user id.");
    let res: Response;
    try {
      res = await (o.fetch ?? fetch)(`${base}/auth/v1/admin/users/${userId}`, {
        method: "PUT",
        headers: { apikey: o.serviceKey, authorization: `Bearer ${o.serviceKey}`, "content-type": "application/json" },
        body: JSON.stringify({ password }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 8_000),
      });
    } catch {
      throw new EmailCheckUnavailable("The sign-in service could not be reached.");
    }
    if (!res.ok) throw new EmailCheckUnavailable(`The sign-in service refused the new password (${res.status}).`);
  };
}

/** A temporary password that meets the customer password rules (upper, lower, digit, symbol, 14 characters). */
export function temporaryCustomerPassword(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%?"];
  const all = sets.join("");
  const bytes = random(14);
  const chars = sets.map((s, i) => s[(bytes[i] ?? 0) % s.length] as string);
  for (let i = 4; i < 14; i++) chars.push(all[(bytes[i] ?? 0) % all.length] as string);
  // Shuffle so the four required kinds are not always first.
  const order = random(14);
  return chars.map((c, i) => ({ c, k: order[i] ?? i })).sort((a, b) => a.k - b.k).map((x) => x.c).join("");
}
