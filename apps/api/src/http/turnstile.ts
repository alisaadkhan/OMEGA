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
/**
 * One site address as Cloudflare reports it ("www.mushiniq.com"). The setting may be typed as a URL, with a slash or
 * without "www." (9 Dec: a re-saved TURNSTILE_HOSTNAMES refused every staff sign-in), so entries are reduced to the bare
 * host and a site matches itself or its "www." form.
 */
export function siteHost(entry: string): string {
  return entry.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\./, "");
}

export function createHumanCheck(secret: string | null, fetchImpl: typeof fetch = fetch, opts: { hostnames?: readonly string[]; onRefused?: (why: Record<string, unknown>) => void } = {}): HumanCheck {
  const sites = new Set((opts.hostnames ?? []).map(siteHost).filter(Boolean));
  return async (body, ip, action) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return body;
    const { captchaToken, ...rest } = body as Record<string, unknown>;
    if (!secret) return rest;
    if (typeof captchaToken !== "string" || captchaToken.length < 10 || captchaToken.length > 2048) throw failed();
    const form = new URLSearchParams({ secret, response: captchaToken, ...(ip ? { remoteip: ip } : {}) });
    let ok: boolean;
    try {
      const res = await fetchImpl(VERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(8_000) });
      const r = res.ok ? ((await res.json()) as { success?: unknown; action?: unknown; hostname?: unknown; "error-codes"?: unknown; metadata?: { result_with_testing_key?: unknown } }) : null;
      const testing = r?.metadata?.result_with_testing_key === true;
      ok =
        r?.success === true &&
        (testing || action === undefined || r.action === action) &&
        (testing || sites.size === 0 || (typeof r.hostname === "string" && sites.has(siteHost(r.hostname))));
      // Why it was refused, for the API log (Cloudflare's codes, the form and the site; never the token).
      if (!ok) opts.onRefused?.({ http: res.status, success: r?.success, errorCodes: r?.["error-codes"], action, gotAction: r?.action, hostname: r?.hostname, sites: [...sites] });
    } catch (err) {
      throw new AppError("PROVIDER_UNAVAILABLE", "The security check is not reachable right now. Please try again in a minute.", undefined, { cause: err });
    }
    if (!ok) throw failed();
    return rest;
  };
}
