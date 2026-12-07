import { AppError } from "@mushin/core";

/**
 * Cloudflare Turnstile check for the public forms (owner, 7 Dec: free trial and remove-my-data; sign-up and sign-in are
 * checked by Supabase Auth itself). The browser sends `captchaToken` with the form; this verifies it once with
 * Cloudflare and hands back the form without it. Without TURNSTILE_SECRET_KEY (local, tests) it only strips the token.
 */
export type HumanCheck = (body: unknown, ip: string | null) => Promise<unknown>;

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const failed = () => new AppError("VALIDATION_FAILED", "The security check did not pass. Please try again.", { field: "captchaToken" });

export function createHumanCheck(secret: string | null, fetchImpl: typeof fetch = fetch): HumanCheck {
  return async (body, ip) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return body;
    const { captchaToken, ...rest } = body as Record<string, unknown>;
    if (!secret) return rest;
    if (typeof captchaToken !== "string" || captchaToken.length < 10 || captchaToken.length > 2048) throw failed();
    const form = new URLSearchParams({ secret, response: captchaToken, ...(ip ? { remoteip: ip } : {}) });
    let ok: boolean;
    try {
      const res = await fetchImpl(VERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(8_000) });
      ok = res.ok && ((await res.json()) as { success?: unknown }).success === true;
    } catch (err) {
      throw new AppError("PROVIDER_UNAVAILABLE", "The security check is not reachable right now. Please try again in a minute.", undefined, { cause: err });
    }
    if (!ok) throw failed();
    return rest;
  };
}
