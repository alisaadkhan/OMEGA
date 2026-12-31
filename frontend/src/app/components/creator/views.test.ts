import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAIM_STATE_COPY, METHOD_COPY } from "./copy";
import { clearClaimToken, creatorPath, creatorRoute, intendsCreator, pendingClaimToken, readRole, saveRole, takeClaimTokenFromAddress, wantsCreatorHere, CREATOR_VIEWS } from "./views";
import { appliedFilterLabels, toCreator, toFilters, type UiFilters } from "../../api/search-mapping";

function storage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
}

describe("creator portal routes", () => {
  it("maps every portal address and nothing else", () => {
    expect(creatorRoute("creator")).toEqual({ kind: "portal", view: "home" });
    for (const v of CREATOR_VIEWS) expect(creatorRoute(`creator/${v}`)).toEqual({ kind: "portal", view: v });
    expect(creatorRoute("creator/claim")).toEqual({ kind: "claim" });
    expect(creatorRoute("creator/oauth/callback")).toEqual({ kind: "oauth" });
    expect(creatorRoute("creator/onboarding")).toEqual({ kind: "onboarding" });
    // Stage 3: escrow orders and payouts are portal pages.
    expect(creatorRoute("creator/payouts")).toEqual({ kind: "portal", view: "payouts" });
    expect(creatorRoute("creator/orders")).toEqual({ kind: "portal", view: "orders" });
    expect(creatorRoute("creator/payouts/extra")).toBeNull();
    // Redesign (31 Dec): one order or one conversation by its id; anything else after them is refused.
    const id = "0b7d7c3e-5d1a-4f7e-8c2b-9a1e3f4d5c6b";
    expect(creatorRoute(`creator/orders/${id}`)).toEqual({ kind: "portal", view: "orders", id });
    expect(creatorRoute(`creator/messages/${id}`)).toEqual({ kind: "portal", view: "messages", id });
    expect(creatorRoute("creator/orders/not-an-id")).toBeNull();
    expect(creatorRoute(`creator/orders/${id}/x`)).toBeNull();
    expect(creatorRoute(`creator/rates/${id}`)).toBeNull();
    expect(creatorRoute("creatorx")).toBeNull();
    expect(creatorRoute("dashboard")).toBeNull();
    expect(creatorRoute("_omega_/claims")).toBeNull();
  });
  it("builds the address back", () => {
    expect(creatorPath("home")).toBe("creator");
    expect(creatorPath("rates")).toBe("creator/rates");
    expect(creatorPath("orders", "abc")).toBe("creator/orders/abc");
  });
  it("has words for every claim state and method", () => {
    for (const c of Object.values(CLAIM_STATE_COPY)) expect(c.label.length).toBeGreaterThan(2);
    for (const c of Object.values(METHOD_COPY)) expect(c.title.length).toBeGreaterThan(2);
  });
});

describe("claim link token", () => {
  let replaced: string | null;
  beforeEach(() => {
    replaced = null;
    vi.stubGlobal("sessionStorage", storage());
    vi.stubGlobal("localStorage", storage());
  });
  afterEach(() => vi.unstubAllGlobals());
  const at = (search: string) =>
    vi.stubGlobal("window", { location: { search, pathname: "/creator/claim" }, history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced = url; } } });

  it("the creator path here: a pending claim link or the creator choice; the sign-up flag reads only \"creator\" (31 Dec)", () => {
    expect(wantsCreatorHere()).toBe(false);
    saveRole("creator");
    expect(wantsCreatorHere()).toBe(true);
    saveRole("brand");
    at("?t=AbCdEfGhIjKlMnOpQrStUvWxYz_-0123456789");
    takeClaimTokenFromAddress();
    expect(wantsCreatorHere()).toBe(true);
    expect(intendsCreator({ user_metadata: { intended_role: "creator" } })).toBe(true);
    for (const m of [{}, { intended_role: "brand" }, { intended_role: "Creator" }]) expect(intendsCreator({ user_metadata: m })).toBe(false);
    expect(intendsCreator(null)).toBe(false);
  });

  it("takes a well-formed token out of the address and keeps it for this tab", () => {
    at("?t=AbCdEfGhIjKlMnOpQrStUvWxYz_-0123456789");
    expect(takeClaimTokenFromAddress()).toBe("AbCdEfGhIjKlMnOpQrStUvWxYz_-0123456789");
    expect(replaced).toBe("/creator/claim");
    expect(pendingClaimToken()).toBe("AbCdEfGhIjKlMnOpQrStUvWxYz_-0123456789");
    clearClaimToken();
    expect(pendingClaimToken()).toBeNull();
  });
  it("ignores a malformed token and leaves the address alone", () => {
    at("?t=short");
    expect(takeClaimTokenFromAddress()).toBeNull();
    at("?t=" + encodeURIComponent("<script>alert(1)</script>aaaaaaaaaaaaaaaa"));
    expect(takeClaimTokenFromAddress()).toBeNull();
    expect(replaced).toBeNull();
  });
  it("remembers the chosen side, brand by default", () => {
    expect(readRole()).toBe("brand");
    saveRole("creator");
    expect(readRole()).toBe("creator");
    saveRole("brand");
    expect(readRole()).toBe("brand");
  });
});

describe("claimed filter and badge (brand side)", () => {
  const ui: UiFilters = { platform: "all", city: null, niche: null, followerBand: null, minEng: null, minScore: null, verifiedOnly: false, contactOnly: false, freshOnly: false, extra: {} };
  it("sends claimedOnly only when chosen, and labels it", () => {
    expect(toFilters(ui).claimedOnly).toBeUndefined();
    const f = toFilters({ ...ui, claimedOnly: true });
    expect(f.claimedOnly).toBe(true);
    expect(appliedFilterLabels(f)).toContain("claimed by the creator");
  });
  it("carries the claimed flag onto cards; older responses read as not claimed", () => {
    const card = { id: "00000000-0000-4000-8000-000000000001", handle: "a", displayName: "A", platform: "instagram", avatarUrl: null, city: null, country: null, niches: [], followers: 10_000, engagementRate: null, authenticityScore: null, fakeFollowerPct: null, fitScore: null, fitLabel: null, verified: false } as unknown as Parameters<typeof toCreator>[0];
    expect(toCreator({ ...card, claimed: true }).claimed).toBe(true);
    expect(toCreator(card).claimed).toBe(false);
  });
});
