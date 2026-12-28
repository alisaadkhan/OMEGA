import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { normalizeCatalogProfileUrl, profileMatchKey } from "../creators/index";
import { imageTypeOf } from "../identity/index";
import { newVerificationCode } from "./handles";
import { isLinkHub, isProfileHost, safeFetchText, type SafeFetchResult } from "./safe-fetch";

/**
 * Verification methods (Stage 2, spec B.1.3). Each returns a result for the attempts log; none can mark a claim verified
 * by itself: the claim service writes the proof receipt and the database checks it (0156 claims_guard).
 */

// ── Tier 2: signing in with the platform ──────────────────────────────────────────────────────────────────────────
export type OAuthIdentity = { platformAccountId: string; subjectHash: string; handles: string[]; urls: string[] };
export interface SocialVerificationAdapter {
  readonly platform: "instagram" | "tiktok" | "youtube" | "facebook";
  /** null when the method can be used; otherwise why not, in plain words. */
  unavailable(): string | null;
  authorizeUrl(state: string, redirectUri: string): string;
  complete(code: string, redirectUri: string): Promise<OAuthIdentity>;
}

type Fetch = typeof fetch;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * Google sign-in with the read-only YouTube scope: proves the person controls the channel. Off (fails closed) without a
 * client id and secret or while YOUTUBE_API_CALLS is off. The access token is used once and never stored.
 */
export function youtubeOAuth(o: { clientId: string; clientSecret: string } | null, f: Fetch = fetch): SocialVerificationAdapter {
  return {
    platform: "youtube",
    unavailable: () => (o ? null : "Google sign-in for YouTube is not switched on yet. Use another method."),
    authorizeUrl(state, redirectUri) {
      if (!o) throw new Error("YouTube sign-in is not configured");
      const q = new URLSearchParams({ client_id: o.clientId, redirect_uri: redirectUri, response_type: "code", scope: "https://www.googleapis.com/auth/youtube.readonly", state, prompt: "select_account", access_type: "online" });
      return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
    },
    async complete(code, redirectUri) {
      if (!o) throw new Error("YouTube sign-in is not configured");
      const token = await f("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: o.clientId, client_secret: o.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
        signal: AbortSignal.timeout(8000),
      });
      if (!token.ok) throw new Error(`token exchange failed (${token.status})`);
      const { access_token } = (await token.json()) as { access_token?: string };
      if (!access_token) throw new Error("token exchange returned no access token");
      const res = await f("https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true", { headers: { authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`channel lookup failed (${res.status})`);
      const body = (await res.json()) as { items?: { id: string; snippet?: { customUrl?: string } }[] };
      const ch = body.items?.[0];
      if (!ch) throw new Error("this Google account has no YouTube channel");
      const handle = ch.snippet?.customUrl?.replace(/^@/, "") ?? null;
      return {
        platformAccountId: ch.id, subjectHash: sha(`youtube:${ch.id}`), handles: handle ? [handle.toLowerCase()] : [],
        urls: [`https://youtube.com/channel/${ch.id}`, ...(handle ? [`https://youtube.com/@${handle.toLowerCase()}`] : [])],
      };
    },
  };
}

/** Meta (Instagram, Facebook) and TikTok sign-in need those platforms' app review first: unavailable until then. */
export function pendingReviewAdapter(platform: "instagram" | "tiktok" | "facebook"): SocialVerificationAdapter {
  const name = platform === "tiktok" ? "TikTok" : "Meta";
  const no = () => { throw new Error(`${name} sign-in is not available`); };
  return { platform, unavailable: () => `${name} sign-in needs ${name}'s app review before MUSHIN can offer it. Use another method.`, authorizeUrl: no, complete: no };
}

/** OAuth state: claim and account bound, 10-minute expiry, HMAC-signed (no server-side storage). */
export function oauthState(key: Buffer, claimId: string, accountId: string, now = Date.now()): string {
  const body = `${claimId}.${accountId}.${now + 600_000}.${randomBytes(8).toString("hex")}`;
  return `${body}.${createHmac("sha256", key).update(body).digest("hex").slice(0, 32)}`;
}
export function readOAuthState(key: Buffer, state: string, now = Date.now()): { claimId: string; accountId: string } | null {
  const parts = state.split(".");
  if (parts.length !== 5) return null;
  const [claimId, accountId, exp, nonce, sig] = parts as [string, string, string, string, string];
  const want = Buffer.from(createHmac("sha256", key).update(`${claimId}.${accountId}.${exp}.${nonce}`).digest("hex").slice(0, 32));
  const got = Buffer.from(sig);
  if (got.length !== want.length || !timingSafeEqual(got, want) || Number(exp) < now) return null;
  return { claimId, accountId };
}

// ── Tier 3A: Anchor-and-Link ────────────────────────────────────────────────────────────────────────────────────
const URLS = /\bhttps?:\/\/[^\s<>"')]+|\b(?:www\.)?(?:instagram\.com|tiktok\.com|youtube\.com|youtu\.be|facebook\.com|fb\.com|linktr\.ee|beacons\.ai|bio\.link|lnk\.bio|linkin\.bio|taplink\.cc|campsite\.bio|solo\.to|msha\.ke|hoo\.be|komi\.io|stan\.store)\/[^\s<>"')]+/gi;
export const urlsIn = (text: string | null): string[] => [...new Set([...(text ?? "").matchAll(URLS)].map((m) => (/^https?:/i.test(m[0]) ? m[0] : `https://${m[0]}`).replace(/[.,;:!?]+$/, "")))];

export type AnchorScan =
  | { result: "passed"; evidenceUrl: string; via: "bio" | "link" | "hub" }
  | { result: "shared_link_hub"; evidenceUrl: string; profiles: number }
  | { result: "failed" | "unavailable"; detail: string };

/**
 * Does the verified anchor point at the new account? Its own bio text and the links MUSHIN already holds for it are
 * read first (no network). A link-in-bio hub is opened only with CREATOR_BIO_FETCH on, through the SSRF-safe fetcher;
 * a hub listing many different creators' accounts (an agency page) proves nothing and goes to staff.
 */
export async function scanAnchor(o: { anchorUrl: string; anchorBio: string | null; anchorLinks: string[]; target: string; bioFetch: boolean; fetchText?: (url: string) => Promise<SafeFetchResult> }): Promise<AnchorScan> {
  // Compared by key: a bio link to facebook.com/john.smith55 points at facebook.com/johnsmith55 (SEC-011).
  const keyOf = (u: string) => { const n = normalizeCatalogProfileUrl(u); return n ? profileMatchKey(n.canonicalUrl) : null; };
  const target = profileMatchKey(o.target);
  const same = (u: string) => keyOf(u) === target;
  const bioUrls = urlsIn(o.anchorBio);
  if (bioUrls.some(same)) return { result: "passed", evidenceUrl: o.anchorUrl, via: "bio" };
  if (o.anchorLinks.some(same)) return { result: "passed", evidenceUrl: o.anchorUrl, via: "link" };
  const hubs = [...bioUrls, ...o.anchorLinks].filter((u) => { try { return isLinkHub(new URL(u).hostname.toLowerCase()); } catch { return false; } });
  if (hubs.length === 0) return { result: "failed", detail: "The verified account's bio does not link to this account." };
  if (!o.bioFetch) return { result: "unavailable", detail: "The link-in-bio page will be checked by MUSHIN staff." };
  const read = o.fetchText ?? ((u: string) => safeFetchText(u, { allowHost: isLinkHub }));
  for (const hub of hubs.slice(0, 2)) {
    const page = await read(hub);
    if (!page.ok) continue;
    const linked = urlsIn(page.text).map(keyOf).filter((u): u is string => Boolean(u));
    const distinct = new Set(linked);
    if (distinct.size > 8) return { result: "shared_link_hub", evidenceUrl: hub.startsWith("https://") ? hub : o.anchorUrl, profiles: distinct.size };
    if (distinct.has(target)) return { result: "passed", evidenceUrl: hub.startsWith("https://") ? hub : o.anchorUrl, via: "hub" };
  }
  return { result: "failed", detail: "No link to this account was found on the verified account's pages." };
}

// ── Tier 3B / 3C: one-time codes ────────────────────────────────────────────────────────────────────────────────
export function newCode(): { code: string; hash: Buffer } {
  const code = newVerificationCode(randomBytes(6));
  return { code, hash: hashCode(code) };
}
export const hashCode = (code: string) => createHash("sha256").update(code.trim().toUpperCase()).digest();

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decodeEntities = (v: string) => v.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (all, e: string) => {
  if (e[0] !== "#") return ENTITY[e.toLowerCase()] ?? all;
  const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
/**
 * The account's own description as the platform puts it in the page head (description, og:description and
 * twitter:description). Comments, visitor posts and other people's text are in the body, never here.
 */
export function profileDescriptions(html: string): string[] {
  const end = html.search(/<\/head\s*>/i);
  const head = end >= 0 ? html.slice(0, end) : "";
  const out: string[] = [];
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (key !== "description" && key !== "og:description" && key !== "twitter:description") continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (value) out.push(decodeEntities(value));
  }
  return out;
}
const hasCode = (text: string, codeHash: Buffer) => [...text.matchAll(/MUSHIN-[A-Z0-9]{6}/gi)].some((m) => hashCode(m[0]).equals(codeHash));

/**
 * Is the code in the account's own bio? Only the platforms' own hosts, only with CREATOR_BIO_FETCH on. The page must be
 * the claimed profile (no redirect to another account) and the code must be in the profile's own description: a code
 * anywhere else on the page may have been posted by someone else, so a person checks it ("needs_review"; security
 * review, 26 Dec).
 */
export async function bioHasCode(url: string, codeHash: Buffer, fetchText: (url: string) => Promise<SafeFetchResult> = (u) => safeFetchText(u, { allowHost: isProfileHost })): Promise<"found" | "needs_review" | "not_found" | "unreadable"> {
  const page = await fetchText(url);
  if (!page.ok) return "unreadable";
  const anywhere = hasCode(page.text, codeHash);
  const keyOf = (u: string) => { const n = normalizeCatalogProfileUrl(u); return n ? profileMatchKey(n.canonicalUrl) : null; };
  const target = keyOf(url);
  if (!target || keyOf(page.finalUrl) !== target) return anywhere ? "needs_review" : "unreadable";
  if (profileDescriptions(page.text).some((d) => hasCode(d, codeHash))) return "found";
  return anywhere ? "needs_review" : "not_found";
}

// ── Tier 3D: screenshots ────────────────────────────────────────────────────────────────────────────────────────
export type Screenshot = { bytes: Buffer; contentType: "image/png" | "image/jpeg" | "image/webp"; ext: "png" | "jpg" | "webp" };

/** A data URL whose bytes really are a PNG, JPEG or WebP of at most `maxBytes`. The claimed type must match the bytes. */
export function readScreenshot(dataUrl: string, maxBytes: number): Screenshot | { error: string } {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!m) return { error: "Choose a PNG, JPEG or WebP image." };
  const bytes = Buffer.from(m[2] ?? "", "base64");
  if (bytes.length === 0 || bytes.length > maxBytes) return { error: `The image must be under ${Math.floor(maxBytes / 1_000_000)} MB.` };
  const kind = imageTypeOf(bytes);
  if (kind !== m[1]) return { error: "That file is not a PNG, JPEG or WebP image." };
  return { bytes, contentType: `image/${kind}`, ext: kind === "jpeg" ? "jpg" : kind };
}
