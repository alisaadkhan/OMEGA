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
 * instead of Supabase's own verify address, and the token is checked with Supabase (verifyOtp), which works from any
 * browser (PKCE links worked only in the browser that asked). The check runs only when the person presses Continue on
 * that screen (security review, 8 Dec): opening someone else's link never signs this browser into their account
 * unnoticed, and mail scanners that open links do not spend the one-use token. On success the token leaves the address
 * and the screen for that link opens (confirmed, set a new password, or settings); a bad or used link is explained there.
 */
const OTP_TYPES = ["email", "signup", "magiclink", "recovery", "email_change", "invite"] as const;
type OtpType = (typeof OTP_TYPES)[number];
export type TokenLink = { tokenHash: string; type: OtpType; next: string | null };

/** The email link in the address, or null (none, or not a link this app makes). */
export function readTokenLink(): TokenLink | null {
  if (typeof window === "undefined") return null;
  const m = /^#\/auth\/confirm\?(.*)$/.exec(window.location.hash);
  if (!m) return null;
  const q = new URLSearchParams(m[1] ?? "");
  const tokenHash = q.get("token_hash");
  const type = q.get("type");
  if (!tokenHash || !type || !(OTP_TYPES as readonly string[]).includes(type)) return null;
  return { tokenHash, type: type as OtpType, next: q.get("next") };
}

let confirming: { tokenHash: string; result: Promise<{ error: string | null }> } | null = null;
/** Checks the link (once per link, however often it is pressed) and, when it works, opens its screen. */
export function confirmTokenLink(link: TokenLink): Promise<{ error: string | null }> {
  if (confirming?.tokenHash === link.tokenHash) return confirming.result;
  const result = (async () => {
    const { error } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    if (error) return { error: "This link has expired or was already used. Request a new link to continue." };
    const screen = link.type === "recovery" ? "/reset-password" : link.type === "email_change" ? "/dashboard/settings" : "/confirmed";
    // Only a page of this app (never another site) may follow.
    const route = link.next && /^\/[a-z0-9/_-]*$/i.test(link.next) ? link.next : screen;
    window.history.replaceState(null, "", `${window.location.pathname}#${route}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return { error: null };
  })();
  confirming = { tokenHash: link.tokenHash, result };
  return result;
}
