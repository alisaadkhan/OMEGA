import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";

/**
 * SSRF-safe page fetcher for creator verification (Stage 2: Anchor-and-Link hubs, temporary bio codes). Only https;
 * only allowlisted hosts; every DNS answer must be a public address (no private, loopback, link-local/metadata,
 * carrier-grade NAT, multicast, reserved or mapped ranges); the connection is pinned to the address that was checked,
 * so a second DNS answer cannot rebind it; at most 3 redirects, each checked the same way; 5 s timeout; 512 KB cap;
 * text content types only. Live fetching is off unless CREATOR_BIO_FETCH=on (owner approval): the checks then fall
 * back to a person (pending review).
 */
export type FetchRefusal = "not_https" | "host_not_allowed" | "private_address" | "dns_failed" | "too_many_redirects" | "timeout" | "too_large" | "bad_status" | "bad_type" | "network" | "disabled";
export type SafeFetchResult = { ok: true; text: string; finalUrl: string } | { ok: false; reason: FetchRefusal };

export type Transport = (o: { url: URL; address: string; family: 4 | 6; timeoutMs: number; maxBytes: number }) => Promise<{ status: number; location: string | null; contentType: string; body: Buffer; truncated: boolean }>;
export type Resolver = (host: string) => Promise<{ address: string; family: 4 | 6 }[]>;

export type SafeFetchOptions = {
  allowHost: (host: string) => boolean;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  resolve?: Resolver;
  transport?: Transport;
};

const v4 = (ip: string) => ip.split(".").map(Number) as [number, number, number, number];

/** True only for a globally routable unicast address. */
export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b, c] = v4(ip);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
    if (a === 169 && b === 254) return false; // link-local, cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (kind === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x)?.[1];
    if (mapped) return isPublicAddress(mapped);
    if (/^::ffff:/.test(x) || /^64:ff9b:/.test(x) || /^2002:/.test(x) || /^2001:0?db8:/.test(x) || /^2001:0{0,4}:/.test(x)) return false; // mapped, NAT64, 6to4, docs, Teredo
    const first = parseInt(x.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return false; // unique local fc00::/7
    if ((first & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
    if ((first & 0xff00) === 0xff00) return false; // multicast
    return true;
  }
  return false;
}

const defaultResolve: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));

const defaultTransport: Transport = (o) =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        protocol: "https:", hostname: o.url.hostname, port: o.url.port || 443, path: `${o.url.pathname}${o.url.search}`, method: "GET",
        headers: { "user-agent": "MUSHIN-verification/1.0", accept: "text/html,text/plain;q=0.9,application/json;q=0.8" },
        // Pinned: the socket connects to the checked address; TLS still verifies the certificate for the hostname.
        lookup: (_h: string, _opts: unknown, cb: (err: Error | null, address: string, family: number) => void) => cb(null, o.address, o.family),
        timeout: o.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        res.on("data", (c: Buffer) => {
          if (truncated) return;
          size += c.length;
          if (size > o.maxBytes) { truncated = true; res.destroy(); return; }
          chunks.push(c);
        });
        const done = () => resolve({ status: res.statusCode ?? 0, location: typeof res.headers.location === "string" ? res.headers.location : null, contentType: String(res.headers["content-type"] ?? ""), body: Buffer.concat(chunks), truncated });
        res.on("end", done);
        res.on("close", done);
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });

export async function safeFetchText(input: string, o: SafeFetchOptions): Promise<SafeFetchResult> {
  const resolve = o.resolve ?? defaultResolve;
  const transport = o.transport ?? defaultTransport;
  const timeoutMs = o.timeoutMs ?? 5000;
  const maxBytes = o.maxBytes ?? 512_000;
  const maxRedirects = o.maxRedirects ?? 3;
  let current = input;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let url: URL;
    try { url = new URL(current); } catch { return { ok: false, reason: "not_https" }; }
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return { ok: false, reason: "not_https" };
    const host = url.hostname.toLowerCase();
    if (isIP(host) || !o.allowHost(host)) return { ok: false, reason: "host_not_allowed" };
    let addresses: { address: string; family: 4 | 6 }[];
    try { addresses = await resolve(host); } catch { return { ok: false, reason: "dns_failed" }; }
    if (addresses.length === 0) return { ok: false, reason: "dns_failed" };
    // Every answer must be public: one private answer means the name can point inside.
    if (addresses.some((a) => !isPublicAddress(a.address))) return { ok: false, reason: "private_address" };
    const pinned = addresses[0];
    if (!pinned) return { ok: false, reason: "dns_failed" };
    let res: Awaited<ReturnType<Transport>>;
    try {
      res = await transport({ url, address: pinned.address, family: pinned.family, timeoutMs, maxBytes });
    } catch (err) {
      return { ok: false, reason: err instanceof Error && /timeout/i.test(err.message) ? "timeout" : "network" };
    }
    if (res.status >= 300 && res.status < 400 && res.location) {
      current = new URL(res.location, url).toString();
      continue;
    }
    if (res.truncated) return { ok: false, reason: "too_large" };
    if (res.status !== 200) return { ok: false, reason: "bad_status" };
    if (!/^(text\/html|text\/plain|application\/json)/i.test(res.contentType)) return { ok: false, reason: "bad_type" };
    return { ok: true, text: res.body.toString("utf8"), finalUrl: url.toString() };
  }
  return { ok: false, reason: "too_many_redirects" };
}

/** Link-in-bio hubs (Anchor-and-Link) and the platforms' own profile pages (temporary bio codes). */
export const LINK_HUB_HOSTS = ["linktr.ee", "beacons.ai", "bio.link", "lnk.bio", "linkin.bio", "taplink.cc", "campsite.bio", "solo.to", "msha.ke", "hoo.be", "komi.io", "stan.store"];
export const PROFILE_HOSTS = ["instagram.com", "www.instagram.com", "tiktok.com", "www.tiktok.com", "youtube.com", "www.youtube.com", "m.youtube.com", "facebook.com", "www.facebook.com", "m.facebook.com"];
export const isLinkHub = (host: string) => LINK_HUB_HOSTS.some((h) => host === h || host === `www.${h}`);
export const isProfileHost = (host: string) => PROFILE_HOSTS.includes(host);
