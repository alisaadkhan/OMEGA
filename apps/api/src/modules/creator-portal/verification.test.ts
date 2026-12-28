import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { creatorProfileFieldsSchema, startClaimSchema } from "@mushin/contracts";
import { sha256Hex } from "@mushin/core";
import { facebookMatchKey, normalizeCatalogProfileUrl, normalizeFacebookUrl, profileMatchKey, urlHash } from "../creators/index";
import { findContactLeaks, foldConfusables, maskLeaks } from "./contact-leakage";
import { followerBand, handleSkeleton, isLookalike, newVerificationCode } from "./handles";
import { isPublicAddress, safeFetchText, type Resolver, type Transport } from "./safe-fetch";
import { bioHasCode, hashCode, oauthState, profileDescriptions, readOAuthState, readScreenshot, scanAnchor, urlsIn, youtubeOAuth, pendingReviewAdapter } from "./verification";

const okTransport = (seen: { address?: string } = {}): Transport => async (o) => {
  seen.address = o.address;
  return { status: 200, location: null, contentType: "text/html; charset=utf-8", body: Buffer.from("<a href='https://instagram.com/sana.bridal'>me</a>"), truncated: false };
};
const resolveTo = (...addresses: string[]): Resolver => async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
const hub = (host: string) => host === "linktr.ee";

describe("SSRF-safe fetcher (Stage 2)", () => {
  it("knows private, loopback, link-local/metadata, CGNAT, multicast and mapped addresses are not public", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2001:db8::1"]) {
      expect({ ip, public: isPublicAddress(ip) }).toEqual({ ip, public: false });
    }
    for (const ip of ["8.8.8.8", "104.18.2.1", "2606:4700::6810:84e5"]) expect(isPublicAddress(ip)).toBe(true);
  });

  it("refuses other schemes, credentials, odd ports, raw IPs and hosts off the allowlist before any lookup", async () => {
    let looked = 0;
    const resolve: Resolver = async () => { looked++; return [{ address: "8.8.8.8", family: 4 }]; };
    for (const url of ["http://linktr.ee/x", "file:///etc/passwd", "gopher://linktr.ee/", "https://user:pw@linktr.ee/x", "https://linktr.ee:8443/x", "https://169.254.169.254/latest/meta-data/", "https://evil.example/x"]) {
      const r = await safeFetchText(url, { allowHost: hub, resolve, transport: okTransport() });
      expect(r.ok).toBe(false);
    }
    expect(looked).toBe(0);
  });

  it("refuses a name whose answers include any private address, and pins the connection to the checked address (no DNS rebinding)", async () => {
    expect(await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("8.8.8.8", "10.0.0.5"), transport: okTransport() })).toEqual({ ok: false, reason: "private_address" });
    expect(await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("169.254.169.254"), transport: okTransport() })).toEqual({ ok: false, reason: "private_address" });
    const seen: { address?: string } = {};
    const r = await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("104.18.2.1"), transport: okTransport(seen) });
    expect(r.ok).toBe(true);
    expect(seen.address).toBe("104.18.2.1");
  });

  it("checks every redirect hop the same way and stops after three", async () => {
    const toInternal: Transport = async (o) => (o.url.hostname === "linktr.ee" ? { status: 302, location: "https://169.254.169.254/", contentType: "", body: Buffer.alloc(0), truncated: false } : okTransport()(o));
    expect(await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("104.18.2.1"), transport: toInternal })).toEqual({ ok: false, reason: "host_not_allowed" });
    const loop: Transport = async () => ({ status: 301, location: "https://linktr.ee/again", contentType: "", body: Buffer.alloc(0), truncated: false });
    expect(await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("104.18.2.1"), transport: loop })).toEqual({ ok: false, reason: "too_many_redirects" });
  });

  it("refuses oversized and non-text answers", async () => {
    const big: Transport = async () => ({ status: 200, location: null, contentType: "text/html", body: Buffer.alloc(10), truncated: true });
    expect(await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("104.18.2.1"), transport: big })).toEqual({ ok: false, reason: "too_large" });
    const pdf: Transport = async () => ({ status: 200, location: null, contentType: "application/pdf", body: Buffer.alloc(10), truncated: false });
    expect(await safeFetchText("https://linktr.ee/x", { allowHost: hub, resolve: resolveTo("104.18.2.1"), transport: pdf })).toEqual({ ok: false, reason: "bad_type" });
  });
});

describe("homoglyph-aware contact scanner (Stage 2)", () => {
  it("finds emails and numbers written with look-alike letters, other digit scripts, zero-width characters or spelled-out domains", () => {
    expect(findContactLeaks("mail sana@gmаil.com").map((l) => l.kind)).toEqual(["email"]); // Cyrillic а
    expect(findContactLeaks("call ۰۳۰۰۱۲۳۴۵۶۷").map((l) => l.kind)).toEqual(["phone"]); // Urdu digits
    expect(findContactLeaks("call 0300\u200B1234567").map((l) => l.kind)).toEqual(["phone"]);
    expect(findContactLeaks("write to sana at gmail dot com").map((l) => l.kind)).toEqual(["email"]);
    expect(findContactLeaks("ｓａｎａ＠ｇｍａｉｌ．ｃｏｍ").map((l) => l.kind)).toEqual(["email"]);
  });

  it("masks exactly what the person wrote and keeps ordinary text", () => {
    const text = "Rates on request. Mail sana@gmаil.com today";
    const m = maskLeaks(text);
    expect(m.text).toBe("Rates on request. Mail [email hidden] today");
    expect(m.kinds).toEqual(["email"]);
    expect(maskLeaks("Posting at 7:30, 25k followers, Rs 40,000 per reel").kinds).toEqual([]);
    expect(foldConfusables("Ali").text).toBe("Ali");
  });
});

describe("look-alike handles, Facebook links and small helpers", () => {
  it("reads parody and look-alike handles as the same name, never identical handles", () => {
    expect(handleSkeleton("A1i_Khan.Official")).toBe(handleSkeleton("ali.khan"));
    expect(isLookalike("a1i_khan_official", "ali.khan")).toBe(true);
    expect(isLookalike("аli.khan", "ali.khan")).toBe(true); // Cyrillic а
    expect(isLookalike("ali.khan", "ali.khan")).toBe(false);
    expect(isLookalike("sara.bakes", "ali.khan")).toBe(false);
  });

  it("canonicalises Facebook pages and numeric profiles and refuses app pages", () => {
    expect(normalizeFacebookUrl("https://www.facebook.com/SanaBridal/")).toEqual({ canonicalUrl: "https://facebook.com/sanabridal", platformAccountId: null });
    expect(normalizeFacebookUrl("m.facebook.com/profile.php?id=100012345678")).toEqual({ canonicalUrl: "https://facebook.com/profile.php?id=100012345678", platformAccountId: "100012345678" });
    expect(normalizeFacebookUrl("https://facebook.com/people/Sana-Bridal/100012345678/")?.platformAccountId).toBe("100012345678");
    for (const u of ["https://facebook.com/groups/abc", "https://facebook.com/watch", "https://facebook.com/sharer.php?u=x", "https://notfacebook.com/x", "https://facebook.com/abc"]) expect(normalizeFacebookUrl(u)).toBeNull();
    expect(normalizeCatalogProfileUrl("https://instagram.com/sana.bridal")?.platform).toBe("instagram");
    expect(normalizeCatalogProfileUrl("https://fb.com/sanabridal")?.platform).toBe("facebook");
  });

  it("SEC-011: every spelling of one Facebook username has one comparison key; other platforms are untouched", async () => {
    const spellings = ["https://facebook.com/john.smith55", "https://www.facebook.com/johnsmith55/", "https://m.facebook.com/John.Smith.55?ref=bookmarks",
      "mbasic.facebook.com/JOHN.SMITH.55", "https://web.facebook.com/johnsmith55?fbclid=abc&__tn__=R", "fb.com/john.smith.55/"];
    expect(new Set(spellings.map((u) => facebookMatchKey(u)))).toEqual(new Set(["https://facebook.com/johnsmith55"]));
    expect(new Set(spellings.map((u) => urlHash(normalizeFacebookUrl(u)?.canonicalUrl ?? "")))).toEqual(new Set([urlHash("https://facebook.com/johnsmith55")]));
    // The stored link keeps its dots (people see it); only the comparison drops them.
    expect(normalizeFacebookUrl("https://facebook.com/John.Smith.55")?.canonicalUrl).toBe("https://facebook.com/john.smith.55");
    // profile.php?id= keeps its id whatever tracking parameters come with it, however short the id (old accounts).
    for (const u of ["https://facebook.com/profile.php?id=123", "https://m.facebook.com/profile.php?id=123&fbclid=x&ref=y", "https://www.facebook.com/profile.php?__tn__=R&id=00123"]) {
      expect(facebookMatchKey(u)).toBe("https://facebook.com/profile.php?id=123");
    }
    expect(normalizeFacebookUrl("https://facebook.com/profile.php?id=0")).toBeNull();
    // The limit: a numeric id and a username of one page stay two keys (MUSHIN never asks Facebook which id a name has).
    expect(facebookMatchKey("https://facebook.com/profile.php?id=100012345678")).not.toBe(facebookMatchKey("https://facebook.com/johnsmith55"));
    // Instagram, TikTok and YouTube: the link is its own key and the hash is the one stored before 0163.
    for (const u of ["https://instagram.com/ali.khan", "https://tiktok.com/@ali.khan", "https://youtube.com/@Ali.Khan"]) {
      expect(profileMatchKey(u)).toBe(u);
      expect(urlHash(u)).toBe(sha256Hex(u.toLowerCase()));
    }
    expect(urlHash("https://instagram.com/ali.khan")).not.toBe(urlHash("https://instagram.com/alikhan"));
    // The anchor check compares by key: a bio link with dots points at the page stored without them.
    const scan = await scanAnchor({ anchorUrl: "https://instagram.com/john", anchorBio: "Also https://www.facebook.com/John.Smith.55", anchorLinks: [], target: "https://facebook.com/johnsmith55", bioFetch: false });
    expect(scan.result).toBe("passed");
  });

  it("shows follower bands, never exact counts, and makes unambiguous codes", () => {
    expect(followerBand(23_400)).toBe("10K–50K");
    expect(followerBand(null)).toBeNull();
    expect(newVerificationCode(new Uint8Array([0, 1, 2, 3, 4, 31]))).toMatch(/^MUSHIN-[A-HJ-NP-Z2-9]{6}$/);
    expect(hashCode(" mushin-abc234 ").equals(hashCode("MUSHIN-ABC234"))).toBe(true);
  });

  it("the creator profile schema rejects every locked field", () => {
    for (const field of ["followers", "engagement_rate", "verified", "is_minor", "completed_deals", "reviews"]) {
      expect(creatorProfileFieldsSchema.safeParse({ bio: "hi", [field]: 1 }).success).toBe(false);
    }
    expect(startClaimSchema.safeParse({ url: "https://instagram.com/x" }).success).toBe(true);
  });
});

describe("verification methods", () => {
  it("screenshots: the bytes must be the claimed PNG/JPEG/WebP type and within the size cap", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(readScreenshot(`data:image/png;base64,${png.toString("base64")}`, 1000)).toMatchObject({ contentType: "image/png", ext: "png" });
    expect(readScreenshot(`data:image/jpeg;base64,${png.toString("base64")}`, 1000)).toEqual({ error: "That file is not a PNG, JPEG or WebP image." });
    expect(readScreenshot(`data:image/png;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}`, 1000)).toHaveProperty("error");
    expect(readScreenshot(`data:image/png;base64,${png.toString("base64")}`, 5)).toHaveProperty("error");
    expect(readScreenshot("data:image/svg+xml;base64,PHN2Zz4=", 1000)).toHaveProperty("error");
  });

  it("OAuth state is bound to the claim and account, signed and short-lived; platform sign-in fails closed", () => {
    const key = Buffer.alloc(32, 7);
    const s = oauthState(key, "c1", "a1", 1_000);
    expect(readOAuthState(key, s, 2_000)).toEqual({ claimId: "c1", accountId: "a1" });
    expect(readOAuthState(key, s, 1_000 + 601_000)).toBeNull();
    expect(readOAuthState(key, s.replace("c1", "c2"), 2_000)).toBeNull();
    expect(readOAuthState(Buffer.alloc(32, 8), s, 2_000)).toBeNull();
    expect(youtubeOAuth(null).unavailable()).toMatch(/not switched on/);
    expect(() => youtubeOAuth(null).authorizeUrl("x", "https://app/cb")).toThrow();
    expect(pendingReviewAdapter("instagram").unavailable()).toMatch(/Meta's app review/);
    expect(youtubeOAuth({ clientId: "1.apps.googleusercontent.com", clientSecret: "secret-123" }).authorizeUrl("st", "https://app/cb")).toContain("youtube.readonly");
  });

  it("anchor-and-link: the anchor's own bio or known links prove it; a hub page is read only when switched on; agency hubs go to staff", async () => {
    const target = "https://tiktok.com/@sana.bridal";
    expect(urlsIn("New reels! tiktok.com/@sana.bridal, and more")).toEqual(["https://tiktok.com/@sana.bridal"]);
    expect(await scanAnchor({ anchorUrl: "https://instagram.com/sana", anchorBio: "TikTok: https://www.tiktok.com/@Sana.Bridal", anchorLinks: [], target, bioFetch: false })).toMatchObject({ result: "passed", via: "bio" });
    expect(await scanAnchor({ anchorUrl: "https://instagram.com/sana", anchorBio: "no links", anchorLinks: [], target, bioFetch: false })).toMatchObject({ result: "failed" });
    expect(await scanAnchor({ anchorUrl: "https://instagram.com/sana", anchorBio: "linktr.ee/sana", anchorLinks: [], target, bioFetch: false })).toMatchObject({ result: "unavailable" });
    const many = Array.from({ length: 12 }, (_, i) => `https://instagram.com/creator${i}`).join(" ");
    expect(await scanAnchor({ anchorUrl: "https://instagram.com/sana", anchorBio: "linktr.ee/agency", anchorLinks: [], target, bioFetch: true, fetchText: async () => ({ ok: true, text: many, finalUrl: "https://linktr.ee/agency" }) })).toMatchObject({ result: "shared_link_hub", profiles: 12 });
    expect(await scanAnchor({ anchorUrl: "https://instagram.com/sana", anchorBio: "linktr.ee/sana", anchorLinks: [], target, bioFetch: true, fetchText: async () => ({ ok: true, text: "https://www.tiktok.com/@sana.bridal", finalUrl: "https://linktr.ee/sana" }) })).toMatchObject({ result: "passed", via: "hub" });
  });
});

describe("bio code (security review, 26 Dec)", () => {
  const url = "https://www.instagram.com/sana.bridal/";
  const hash = hashCode("MUSHIN-ABC234");
  const page = (head: string, body = "", finalUrl = url) => async () => ({ ok: true as const, text: `<html><head>${head}</head><body>${body}</body></html>`, finalUrl });
  it("counts only the profile's own description on the claimed page", async () => {
    expect(await bioHasCode(url, hash, page(`<meta property="og:description" content="Bridal looks. MUSHIN-ABC234">`))).toBe("found");
    expect(await bioHasCode(url, hash, page(`<meta content='Code mushin-abc234' name='description'>`))).toBe("found");
    // Encoded in the tag (the platform escapes the bio): still the owner's text.
    expect(await bioHasCode(url, hash, page(`<meta name="twitter:description" content="MUSHIN&#45;ABC234 &amp; more">`))).toBe("found");
    expect(await bioHasCode(url, hash, page(`<meta name="description" content="Bridal looks">`))).toBe("not_found");
  });
  it("a code anywhere else on the page, or on another account's page, goes to staff, never verifies", async () => {
    // A comment, visitor post or caption by someone else.
    expect(await bioHasCode(url, hash, page(`<meta name="description" content="Bridal looks">`, `<p>nice! MUSHIN-ABC234</p>`))).toBe("needs_review");
    // Text that only looks like a description tag, outside the head.
    expect(await bioHasCode(url, hash, page("", `<meta name="description" content="MUSHIN-ABC234">`))).toBe("needs_review");
    expect(await bioHasCode(url, hash, page(`<meta name="keywords" content="MUSHIN-ABC234">`))).toBe("needs_review");
    // Redirected to a different account: never that account's proof.
    expect(await bioHasCode(url, hash, page(`<meta name="description" content="MUSHIN-ABC234">`, "", "https://www.instagram.com/someone.else/"))).toBe("needs_review");
    expect(await bioHasCode(url, hash, page(`<meta name="description" content="hi">`, "", "https://www.instagram.com/accounts/login/"))).toBe("unreadable");
    expect(await bioHasCode(url, hash, async () => ({ ok: false as const, reason: "host_not_allowed" as const }))).toBe("unreadable");
    expect(profileDescriptions(`<html><body><meta name="description" content="x"></body></html>`)).toEqual([]);
  });
});

describe("migration 0158", () => {
  it("has a byte-identical Supabase mirror", () => {
    const a = readFileSync(new URL("../../../../../packages/db/migrations/0158_creator_portal_completion.sql", import.meta.url));
    const b = readFileSync(new URL("../../../../../supabase/migrations/20261001000158_creator_portal_completion.sql", import.meta.url));
    expect(a.equals(b)).toBe(true);
  });
});
