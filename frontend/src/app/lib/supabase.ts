import { AuthClient } from "@supabase/auth-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  throw new Error("VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set in the repo-root .env");
}

/**
 * The browser uses Supabase for sign-in only (no database, storage or realtime calls: all data goes through the MUSHIN
 * API), so it loads the auth client alone instead of the full supabase-js bundle (2026-11-15: about a quarter of the
 * main bundle's source). It is built exactly as supabase-js builds it, so existing sessions stay valid: the same auth URL,
 * the same `apikey`/Bearer headers and the same storage key `sb-<project ref>-auth-token`.
 *
 * PKCE flow (audit UX-02): email links (sign-up confirmation, password recovery) come back with `?code=` in the query
 * string, which the client exchanges for a session. The implicit flow put tokens in the URL fragment, which collided with
 * the `#/` router and left recovery links on a broken page.
 */
const base = new URL(url.endsWith("/") ? url : `${url}/`);
export const supabase = {
  auth: new AuthClient({
    url: new URL("auth/v1", base).href,
    headers: { Authorization: `Bearer ${key}`, apikey: key },
    storageKey: `sb-${base.hostname.split(".")[0]}-auth-token`,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce",
  }),
};

/**
 * Which kind of email link this browser asked for last (gap UX-08). A failed link comes back with only an error in the
 * address, so this picks the screen that explains it: sign-up confirmation or password reset (the default).
 */
const LINK_KIND_KEY = "mushin.emailLink";
export function rememberEmailLink(kind: "signup" | "recovery") {
  try {
    localStorage.setItem(LINK_KIND_KEY, kind);
  } catch {
    // storage blocked: failed links fall back to the password-reset screen
  }
}
function emailLinkRoute(): string {
  try {
    return localStorage.getItem(LINK_KIND_KEY) === "signup" ? "#/confirmed" : "#/reset-password";
  } catch {
    return "#/reset-password";
  }
}

/**
 * Removes the one-time code or error from the address bar once the client has read it, keeping the `#/` route. A link
 * that failed (expired, already used) comes back with the error in the fragment instead (`#error=…`), which replaces the
 * route; that case is sent to the screen that explains it and offers a new link.
 */
export function linkResultFromUrl(): { error: string | null } {
  if (typeof window === "undefined") return { error: null };
  const message = (e: string | null) => (e ? `${e}. Request a new link to continue.` : "This link has expired or was already used. Request a new link to continue.");
  const fragment = window.location.hash.replace(/^#/, "");
  if (/^(error|error_code|error_description)=/.test(fragment)) {
    const error = new URLSearchParams(fragment).get("error_description");
    // No reload (the error is in the query string too): rewrite the address, then tell the router.
    window.history.replaceState(null, "", `${window.location.pathname}${emailLinkRoute()}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return { error: message(error) };
  }
  const q = new URLSearchParams(window.location.search);
  if (!q.has("code") && !q.has("error") && !q.has("error_description")) return { error: null };
  const error = q.has("error") || q.has("error_description") ? message(q.get("error_description")) : null;
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
  return { error };
}

/**
 * Email links on MUSHIN's own address (owner, 8 Dec): the Supabase templates link to `#/auth/confirm?token_hash=…&type=…`
 * instead of Supabase's own verify address. This checks the token with Supabase (verifyOtp), which signs the person in
 * from any browser (PKCE links worked only in the browser that asked), removes the token from the address, then opens
 * the screen for that link: confirmed, set a new password, or settings. A bad or used link opens the screen that
 * explains it and offers a new one. Runs once per page load (React's double mount must not spend the one-use token twice).
 */
const OTP_TYPES = ["email", "signup", "magiclink", "recovery", "email_change", "invite"] as const;
type OtpType = (typeof OTP_TYPES)[number];
let confirming: { link: string; result: Promise<{ error: string | null } | null> } | null = null;
export function confirmTokenLink(): Promise<{ error: string | null } | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const m = /^#\/auth\/confirm\?(.*)$/.exec(window.location.hash);
  // No link in the address: either none was opened, or a double mount's second run after the address was cleaned.
  if (!m) return confirming?.result ?? Promise.resolve(null);
  const link = m[1] ?? "";
  if (confirming?.link === link) return confirming.result;
  const result = (async () => {
    const q = new URLSearchParams(link);
    const tokenHash = q.get("token_hash");
    const type = q.get("type") as OtpType | null;
    const next = q.get("next");
    const screen = type === "recovery" ? "/reset-password" : type === "email_change" ? "/dashboard/settings" : "/confirmed";
    const go = (route: string) => {
      window.history.replaceState(null, "", `${window.location.pathname}#${route}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    };
    const failed = "This link has expired or was already used. Request a new link to continue.";
    if (!tokenHash || !type || !(OTP_TYPES as readonly string[]).includes(type)) {
      go(screen === "/dashboard/settings" ? "/confirmed" : screen);
      return { error: failed };
    }
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) {
      go(type === "recovery" ? "/reset-password" : "/confirmed");
      return { error: failed };
    }
    // Only a page of this app (never another site) may follow.
    go(next && /^\/[a-z0-9/_-]*$/i.test(next) ? next : screen);
    return { error: null };
  })();
  confirming = { link, result };
  return result;
}
