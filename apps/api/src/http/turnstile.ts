import { AppError } from "@mushin/core";

/**
 * Cloudflare Turnstile check for the public forms (owner, 7 Dec: free trial and remove-my-data; sign-up and sign-in are
 * checked by Supabase Auth itself). The browser sends `captchaToken` with the form; this verifies it once with
 * Cloudflare and hands back the form without it. Without TURNSTILE_SECRET_KEY (local, tests) it only strips the token.
 */
export type HumanCheck = (body: unknown, ip: string | null, action?: string) => Promise<unknown>;

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const failed = () => new AppError("VALIDATION_FAILED", "The security check did not pass. Please try again.", { field: "captchaToken" });

/**
 * Audit 7 Dec: a token is accepted only for the form it was made for (`action`), and, when `hostnames` is given
 * (TURNSTILE_HOSTNAMES), only from those sites. Cloudflare's test keys answer for any site and action, so neither is
 * checked for them.
 */
export function createHumanCheck(secret: string | null, fetchImpl: typeof fetch = fetch, opts: { hostnames?: readonly string[] } = {}): HumanCheck {
  return async (body, ip, action) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return body;
    const { captchaToken, ...rest } = body as Record<string, unknown>;
    if (!secret) return rest;
    if (typeof captchaToken !== "string" || captchaToken.length < 10 || captchaToken.length > 2048) throw failed();
    const form = new URLSearchParams({ secret, response: captchaToken, ...(ip ? { remoteip: ip } : {}) });
    let ok: boolean;
    try {
      const res = await fetchImpl(VERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(8_000) });
      const r = res.ok ? ((await res.json()) as { success?: unknown; action?: unknown; hostname?: unknown; metadata?: { result_with_testing_key?: unknown } }) : null;
      const testing = r?.metadata?.result_with_testing_key === true;
      ok =
        r?.success === true &&
        (testing || action === undefined || r.action === action) &&
        (testing || !opts.hostnames?.length || (typeof r.hostname === "string" && opts.hostnames.includes(r.hostname.toLowerCase())));
    } catch (err) {
      throw new AppError("PROVIDER_UNAVAILABLE", "The security check is not reachable right now. Please try again in a minute.", undefined, { cause: err });
    }
    if (!ok) throw failed();
    return rest;
  };
}
