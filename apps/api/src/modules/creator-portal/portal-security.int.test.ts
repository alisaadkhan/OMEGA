import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables, testDatabaseUrl } from "@mushin/db/testing";
import type { ObjectStorage } from "@mushin/integrations";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { PostgresRateLimiter } from "../../rate-limit/postgres";
import type { RateLimiter } from "../../rate-limit/types";
import { buildTestApp } from "../../test-support/app";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { staffToken } from "../staff/test-fixtures";
import { sha256Hex } from "./claim-state";
import { createClaimCore, createClaimService, type ClaimDeps, type Identity } from "./claims";
import { createCreatorPortalModule } from "./index";
import * as data from "./portal-data";
import * as repo from "./repository";
import { youtubeOAuth } from "./verification";

// Second security review of 5026a1c (26 Dec): an impersonator's published data and self-added accounts do not survive
// being marked, and portfolio links are parsed before they are shown to brands.
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

const big = { limit: 100_000, windowSeconds: 60 };
const buckets = { ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: big, verify: big };
const storage: ObjectStorage = {
  ensureBucket: async () => {}, put: async () => {}, get: async () => null, remove: async () => {}, publicUrl: () => "", signedUploadUrl: async () => "", signedDownloadUrl: async () => "",
};

async function app(o: { postgresLimiter?: boolean; limiter?: RateLimiter } = {}) {
  const reindexed: string[] = [];
  const deps: ClaimDeps = { db, limiter: o.limiter ?? (o.postgresLimiter ? new PostgresRateLimiter(db, buckets) : new MemoryRateLimiter(buckets)), storage, encryptionKey: TEST_KEY, appUrl: "https://app.test", bioFetch: false, oauth: { youtube: youtubeOAuth(null) }, reindex: async (ids) => { reindexed.push(...ids); } };
  const core = createClaimCore(deps);
  const claims = createClaimService(deps, core);
  const tokens = createStaffTokens("s".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
  const portal = createCreatorPortalModule({ ...deps, requireStaff: staff.requireStaff });
  const noop = async () => {};
  const api = await buildTestApp({ guards: { customer: noop, idempotent: noop }, modules: [staff.module, portal.module] });
  const acct = await staff.createStaffAccount({ email: `admin-${randomUUID().slice(0, 6)}@mushin.pk`, name: "admin", role: "admin" });
  const admin = { authorization: `Bearer ${await staffToken(tokens, acct.id, "admin")}` };
  const decide = (claimId: string, decision: "approve" | "mark_impersonator", reason: string) =>
    api.inject({ method: "POST", url: `/admin/v1/creator-claims/${claimId}/decision`, headers: admin, payload: { decision, reason } });
  return { core, claims, decide, reindexed, staffId: acct.id };
}

async function person(email: string): Promise<Identity> {
  const { userId } = await createTestWorkspace();
  await ownerQuery(`update wp.users set email = '${email}', email_confirmed_at = now(), email_confirmed_for = '${email}' where id = '${userId}'`);
  await db.withSystem((tx) => repo.acceptAgreement(tx, userId, "creator-2026-12-26-draft"));
  return { userId, email };
}

async function listed(email: string) {
  const creatorId = await addCreator(db, { displayName: "Real Creator", primaryHandle: "real.creator", primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "real.creator", followers: 40_000, bio: "Food" }], contacts: [{ kind: "email", value: email, trust: "unverified", source: "bio" }] });
  const [p] = await ownerQuery<{ id: string; canonical_url: string }>(`select id, canonical_url from gcp.creator_profiles where creator_id = '${creatorId}'`);
  return { creatorId, profileId: p?.id ?? "", url: p?.canonical_url ?? "" };
}

/** The impersonator gets the contacted address's link (a forwarded email), verifies, and publishes. */
async function impersonated(s: Awaited<ReturnType<typeof app>>) {
  const c = await listed("real@creator.pk");
  const imp = await person("real@creator.pk");
  const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, c.creatorId, sha256Hex("real@creator.pk")));
  const anchor = await s.claims.startFromToken(imp, new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "", "owner", "1.1.1.1");
  expect(anchor.outcome).toBe("verified");
  return { c, imp, anchor };
}

describe("an impersonator keeps nothing (second security review)", () => {
  it("what the impersonator published never shows to, or merges into, the real owner's profile", async () => {
    const s = await app();
    const { c, imp, anchor } = await impersonated(s);
    await db.withSystem(async (tx) => {
      const ctx = await s.core.ctxFor(tx, await s.core.requireAccount(tx, imp.userId));
      await data.saveProfile(tx, ctx, { bio: "Impersonator bio", languages: ["Urdu"], niches: ["Food"] });
      await data.saveRates(tx, ctx, [{ service: "Reel", amount: 50_000, amountLabel: null, currency: "PKR", turnaroundDays: null, revisions: null, usageRights: "", exclusivityFee: null, terms: "" }]);
      await data.saveDemographics(tx, ctx, c.profileId, { countries: [{ label: "Pakistan", pct: 90 }], cities: [], ages: [], gender: [] });
    });
    await ownerQuery(`update creator.demographics set status = 'verified', reviewed_by_staff_id = '${s.staffId}', reviewed_at = now() where profile_id = '${c.profileId}'`);
    expect((await s.decide(anchor.claimId, "mark_impersonator", "Forwarded email, not the creator")).statusCode).toBe(200);

    // The real owner proves the account by screenshot and staff approve it.
    const owner = await person("owner@real.pk");
    const claim = await s.claims.startFromUrl(owner, c.url, "owner", "2.2.2.2");
    await db.withSystem(async (tx) => s.core.verify(tx, (await repo.claimById(tx, claim.claimId)) as repo.ClaimRow, "tier3d_screenshot", { reviewedBy: s.staffId, evidenceUrl: null }));
    const before = await db.withSystem(async (tx) => data.readPortal(tx, await s.core.ctxFor(tx, await s.core.requireAccount(tx, owner.userId))));
    expect([before.profile.fields.bio, before.profile.fields.niches, before.rates.tiers, before.demographics[0]?.breakdown ?? null]).toEqual([null, [], [], null]);

    // Saving one field starts from nothing, not from the impersonator's row; the audience numbers are the owner's, unverified.
    await db.withSystem(async (tx) => {
      const ctx = await s.core.ctxFor(tx, await s.core.requireAccount(tx, owner.userId));
      await data.saveProfile(tx, ctx, { city: "Lahore" });
      await data.saveDemographics(tx, ctx, c.profileId, { countries: [{ label: "Pakistan", pct: 90 }], cities: [], ages: [], gender: [] });
    });
    const shown = await db.withSystem((tx) => data.marketplaceFor(tx, c.creatorId));
    expect([shown.creatorProvided?.bio ?? null, shown.creatorProvided?.city, shown.creatorProvided?.niches, shown.demographics.map((d) => d.status)]).toEqual([null, "Lahore", [], ["self_reported"]]);
    expect(await ownerQuery(`select count(*)::int n from creator.demographics where profile_id = '${c.profileId}'`)).toEqual([{ n: 1 }]);
  });

  it("an account the impersonator added and verified leaves the real creator and is hidden again", async () => {
    const s = await app();
    const { c, imp } = await impersonated(s);
    const added = await s.claims.startFromUrl(imp, "https://www.tiktok.com/@not.the.real.one", "owner", "1.1.1.1");
    await db.withSystem(async (tx) => s.core.verify(tx, (await repo.claimById(tx, added.claimId)) as repo.ClaimRow, "tier3d_screenshot", { reviewedBy: s.staffId, evidenceUrl: null }));
    const [merged] = await ownerQuery<{ id: string; creator_id: string; merged_from_creator_id: string }>(`select p.id, p.creator_id, p.merged_from_creator_id from gcp.creator_profiles p join creator.claims k on k.profile_id = p.id where k.id = '${added.claimId}'`);
    expect(merged?.creator_id).toBe(c.creatorId);

    expect((await s.decide(added.claimId, "mark_impersonator", "Not the creator")).statusCode).toBe(200);
    expect(await ownerQuery(`select creator_id, pending_creator_verification pending from gcp.creator_profiles where id = '${merged?.id}'`)).toEqual([{ creator_id: merged?.merged_from_creator_id, pending: true }]);
    expect(await ownerQuery(`select status, merged_into_id from gcp.creators where id = '${merged?.merged_from_creator_id}'`)).toEqual([{ status: "hidden", merged_into_id: null }]);
    expect(await ownerQuery(`select count(*)::int n from gcp.creator_profiles where creator_id = '${c.creatorId}'`)).toEqual([{ n: 1 }]);
    expect(s.reindexed).toEqual(expect.arrayContaining([c.creatorId, merged?.merged_from_creator_id]));
  });

  it("a portfolio link that is a contact or payment link in disguise is removed and logged; a normal link is stored canonical", async () => {
    const s = await app();
    const c = await listed("links@creator.pk");
    const p = await person("links@creator.pk");
    const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, c.creatorId, sha256Hex("links@creator.pk")));
    await s.claims.startFromToken(p, new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "", "owner", "1.1.1.1");
    const links = ["https://wa%2Eme/923001234567", "https://WA.ME/923001234567", "https://example.com/go?to=wa.me%2F923001234567", "https://pay.example.com/03001234567", "https://www.Instagram.com/p/Cx9/"];
    await db.withSystem(async (tx) => data.savePortfolio(tx, await s.core.ctxFor(tx, await s.core.requireAccount(tx, p.userId)), links.map((u, i) => ({ title: `Item ${i}`, url: u, platform: "website" as const, description: "", position: i }))));
    expect(await ownerQuery(`select url from creator.portfolio_items where creator_id = '${c.creatorId}' order by position`)).toEqual([{ url: null }, { url: null }, { url: null }, { url: null }, { url: "https://www.instagram.com/p/Cx9/" }]);
    expect(await ownerQuery(`select count(*)::int n from platform.leakage_events where user_id = '${p.userId}' and context = 'portfolio'`)).toEqual([{ n: 4 }]);
  });
});

describe("third security review (26 Dec)", () => {
  const added = async (s: Awaited<ReturnType<typeof app>>, who: Identity, url: string, relationship: "owner" | "authorized_manager" = "owner") => {
    const claim = await s.claims.startFromUrl(who, url, relationship, "1.1.1.1");
    await db.withSystem(async (tx) => s.core.verify(tx, (await repo.claimById(tx, claim.claimId)) as repo.ClaimRow, "tier3d_screenshot", { reviewedBy: s.staffId, evidenceUrl: null }));
    const [p] = await ownerQuery<{ id: string; creator_id: string; merged_from_creator_id: string | null }>(`select p.id, p.creator_id, p.merged_from_creator_id from gcp.creator_profiles p join creator.claims k on k.profile_id = p.id where k.id = '${claim.claimId}'`);
    return { claimId: claim.claimId, profile: p as { id: string; creator_id: string; merged_from_creator_id: string | null } };
  };

  it("a self-added anchor and a second self-added account both leave the catalogue, whatever the row order", async () => {
    const s = await app();
    const imp = await person("fake@example.pk");
    const first = await added(s, imp, "https://www.instagram.com/brand.new.fake");
    const second = await added(s, imp, "https://www.tiktok.com/@brand.new.fake");
    expect([second.profile.creator_id, second.profile.merged_from_creator_id]).toEqual([first.profile.creator_id, expect.any(String)]);

    expect((await s.decide(first.claimId, "mark_impersonator", "Not a real creator")).statusCode).toBe(200);
    expect(await ownerQuery(`select count(*)::int n from gcp.creator_profiles where id in ('${first.profile.id}', '${second.profile.id}') and pending_creator_verification`)).toEqual([{ n: 2 }]);
    expect(await ownerQuery(`select status from gcp.creators where id in ('${first.profile.creator_id}', '${second.profile.merged_from_creator_id}') order by status`)).toEqual([{ status: "hidden" }, { status: "hidden" }]);
  });

  it("marking an impersonator never unmerges an account another person proved, even while that claim is frozen", async () => {
    const s = await app();
    const owner = await person("owner@example.pk");
    const mine = await added(s, owner, "https://www.instagram.com/proved.by.owner");
    await ownerQuery(`update creator.claims set state = 'suspended' where id = '${mine.claimId}'`);
    const imp = await person("imp@example.pk");
    const theirs = await s.claims.startFromUrl(imp, "https://www.instagram.com/proved.by.owner", "owner", "3.3.3.3");

    expect((await s.decide(theirs.claimId, "mark_impersonator", "Claimed someone else's account")).statusCode).toBe(200);
    expect(await ownerQuery(`select pending_creator_verification pending from gcp.creator_profiles where id = '${mine.profile.id}'`)).toEqual([{ pending: false }]);
    expect(await ownerQuery(`select status from gcp.creators where id = '${mine.profile.creator_id}'`)).toEqual([{ status: "active" }]);
  });

  it("only the verified owner publishes a profile's audience numbers; a verified manager cannot replace them", async () => {
    const s = await app();
    const c = await listed("aud@creator.pk");
    const owner = await person("aud@creator.pk");
    const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, c.creatorId, sha256Hex("aud@creator.pk")));
    await s.claims.startFromToken(owner, new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "", "owner", "1.1.1.1");
    const breakdown = (pct: number) => ({ countries: [{ label: "Pakistan", pct }], cities: [], ages: [], gender: [] });
    await db.withSystem(async (tx) => data.saveDemographics(tx, await s.core.ctxFor(tx, await s.core.requireAccount(tx, owner.userId)), c.profileId, breakdown(90)));

    // The manager also owns a creator of their own, so their edits publish rather than wait as drafts.
    const manager = await person("agency@example.pk");
    await added(s, manager, "https://www.instagram.com/agency.own.page");
    await added(s, manager, c.url, "authorized_manager");
    const saved = await db.withSystem(async (tx) => {
      const ctx = await s.core.ctxFor(tx, await s.core.requireAccount(tx, manager.userId));
      expect(ctx.profiles.find((p) => p.profileId === c.profileId)).toMatchObject({ verified: true, owner: false });
      return data.saveDemographics(tx, ctx, c.profileId, breakdown(10));
    });
    expect(saved).toBe(false);
    const [row] = await ownerQuery<{ account_id: string; breakdown: { countries: { pct: number }[] } }>(`select account_id, breakdown from creator.demographics where profile_id = '${c.profileId}'`);
    expect(row?.breakdown.countries[0]?.pct).toBe(90);
    expect(await ownerQuery(`select a.user_id from creator.accounts a where a.id = '${row?.account_id}'`)).toEqual([{ user_id: owner.userId }]);
  });
});

describe("fourth security review (26 Dec)", () => {
  const state = async (claimId: string) => (await ownerQuery<{ state: string; state_reason: string | null }>(`select state, state_reason from creator.claims where id = '${claimId}'`))[0];
  const proofs = async (claimId: string) => (await ownerQuery<{ n: number }>(`select count(*)::int n from creator.verification_proofs where claim_id = '${claimId}'`))[0]?.n;
  const auto = (s: Awaited<ReturnType<typeof app>>, claimId: string, method: "tier3c_bio_code" | "tier2_oauth") =>
    db.withSystem(async (tx) => s.core.verify(tx, (await repo.claimById(tx, claimId)) as repo.ClaimRow, method, { evidenceUrl: null }));

  it("an account managed for a creator never verifies by a bio code or sign-in; only a staff decision verifies it", async () => {
    const s = await app();
    const c = await listed("real@creator.pk");
    const manager = await person("agency@example.pk");
    const claim = await s.claims.startFromUrl(manager, c.url, "authorized_manager", "1.1.1.1");
    for (const method of ["tier3c_bio_code", "tier2_oauth"] as const) expect((await auto(s, claim.claimId, method)).outcome).toBe("pending_review");
    expect(await state(claim.claimId)).toEqual({ state: "pending_review", state_reason: "manager_request" });
    expect(await proofs(claim.claimId)).toBe(0);
    await db.withSystem(async (tx) => s.core.verify(tx, (await repo.claimById(tx, claim.claimId)) as repo.ClaimRow, "tier3d_screenshot", { reviewedBy: s.staffId, evidenceUrl: null }));
    expect((await state(claim.claimId))?.state).toBe("verified_anchor");
  });

  it("a look-alike handle is recorded for managers too, and no automatic method verifies a look-alike", async () => {
    const s = await app();
    await addCreator(db, { displayName: "Zara Bakes", primaryHandle: "zara.bakes", primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "zara.bakes", followers: 60_000, bio: "Cakes" }] });
    const manager = await person("agency2@example.pk");
    const managed = await s.claims.startFromUrl(manager, "https://instagram.com/zara_bakes_official", "authorized_manager", "1.1.1.1");
    expect(await state(managed.claimId)).toEqual({ state: "pending_review", state_reason: "lookalike_handle" });
    expect(await ownerQuery(`select kind from creator.security_events where claim_id = '${managed.claimId}'`)).toEqual([{ kind: "manager_request" }]);
    const fan = await person("fan@example.pk");
    const owner = await s.claims.startFromUrl(fan, "https://instagram.com/zara.bakes1", "owner", "2.2.2.2");
    expect(await state(owner.claimId)).toEqual({ state: "pending_review", state_reason: "lookalike_handle" });
    expect((await auto(s, owner.claimId, "tier2_oauth")).outcome).toBe("pending_review");
    expect(await proofs(owner.claimId)).toBe(0);
    // The flag is checked fresh on every automatic path: overwriting the stored reason does not clear it.
    await ownerQuery(`update creator.claims set state_reason = 'bio_code_check' where id = '${owner.claimId}'`);
    expect((await auto(s, owner.claimId, "tier3c_bio_code")).outcome).toBe("pending_review");
    expect(await proofs(owner.claimId)).toBe(0);
  });

  it("look-alikes of listed handles with decoration words, leet digits or repeated letters are all found", async () => {
    const s = await app();
    await listed("real@creator.pk"); // real.creator: starts with the decoration word "real"
    for (const handle of ["s4na.bridal", "zaraa.bakes"]) await addCreator(db, { displayName: handle, primaryHandle: handle, primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle, followers: 30_000, bio: "x" }] });
    let n = 0;
    for (const claimed of ["realcreator.official", "sana_bridal", "zara.bakes"]) {
      const who = await person(`fan${n++}@example.pk`);
      const claim = await s.claims.startFromUrl(who, `https://www.instagram.com/${claimed}`, "owner", `4.4.4.${n}`);
      expect(await state(claim.claimId)).toEqual({ state: "pending_review", state_reason: "lookalike_handle" });
      expect((await auto(s, claim.claimId, "tier3c_bio_code")).outcome).toBe("pending_review");
      expect(await proofs(claim.claimId)).toBe(0);
    }
  });

  it("a claim link for a listed look-alike never verifies instantly, even from the contacted address", async () => {
    const s = await app();
    await addCreator(db, { displayName: "Zara Bakes", primaryHandle: "zara.bakes", primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "zara.bakes", followers: 60_000, bio: "Cakes" }] });
    const parody = await addCreator(db, { displayName: "Zara Bakes Fan", primaryHandle: "zara_bakes_official", primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "zara_bakes_official", followers: 12_000, bio: "Cakes" }], contacts: [{ kind: "email", value: "parody@example.pk", trust: "unverified", source: "bio" }] });
    const who = await person("parody@example.pk");
    const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, parody, sha256Hex("parody@example.pk")));
    const r = await s.claims.startFromToken(who, new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "", "owner", "1.1.1.1");
    expect(r.outcome).toBe("unverified");
    expect(await state(r.claimId)).toEqual({ state: "pending_review", state_reason: "lookalike_handle" });
    expect(await proofs(r.claimId)).toBe(0);
  });
});

describe("simultaneous claim starts with the shared PostgreSQL limiter (load test, 29 Dec)", () => {
  // The per-profile claim budget was counted on a second pooled connection while the claim's transaction held one: with
  // as many simultaneous starts as the pool has connections (4 here, 10 in the API) none could finish, and every other
  // request waited too. Eight at once, on both start paths, must all answer.
  const profileHits = async (profileId: string) => (await ownerQuery<{ n: number }>(`select coalesce(sum(hits), 0)::int n from platform.rate_limit_counters
    where bucket = 'claim' and key_hash = '${sha256Hex(`profile:${profileId}`)}'`))[0]?.n;
  const settle = async <T>(work: Promise<T>[]) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hung = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("claim starts did not finish (pool deadlock)")), 15_000); });
    try { return await Promise.race([Promise.allSettled(work), hung]); } finally { clearTimeout(timer); }
  };

  it("eight starts from one link by one person finish as one claim", { timeout: 30_000 }, async () => {
    const s = await app({ postgresLimiter: true });
    const c = await listed("owner@pool.pk");
    const p = await person("someone@pool.pk");
    const out = await settle(Array.from({ length: 8 }, () => s.claims.startFromUrl(p, c.url, "owner", "7.7.7.7")));
    expect(out.map((r) => r.status)).toEqual(Array(8).fill("fulfilled"));
    expect(new Set(out.map((r) => (r.status === "fulfilled" ? r.value : null)).map((v) => (v && "claimId" in v ? v.claimId : null))).size).toBe(1);
    expect(await ownerQuery(`select count(*)::int n from creator.claims where profile_id = '${c.profileId}'`)).toEqual([{ n: 1 }]);
    // One person counts once against the profile's claim budget, however many starts arrive together (security review).
    expect(await profileHits(c.profileId)).toBe(1);
  });

  it("one person's starts arriving together count once against the profile's claim budget (security review, 29 Dec)", { timeout: 30_000 }, async () => {
    // The per-person and per-IP checks run in memory here, so the starts are not spaced out by them; the counter table is
    // held until all eight are inside their transactions, so every one has passed "no claim yet" unless they are serialised.
    const mem = new MemoryRateLimiter(buckets);
    const pg = new PostgresRateLimiter(db, buckets);
    const split: RateLimiter = { limit: (b, k) => mem.limit(b, k), limitIn: (tx, b, k) => pg.limitIn(tx, b, k) };
    const s = await app({ limiter: split });
    const c = await listed("owner@pool.pk");
    const p = await person("eager@pool.pk");
    const owner = postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
    let release = () => {};
    let taken = () => {};
    const held = new Promise<void>((r) => { release = r; });
    const lockTaken = new Promise<void>((r) => { taken = r; });
    const locked = owner.begin(async (t) => { await t`lock table platform.rate_limit_counters in exclusive mode`; taken(); await held; });
    await lockTaken;
    const starts = Array.from({ length: 8 }, () => s.claims.startFromUrl(p, c.url, "owner", "9.9.9.9"));
    await new Promise((r) => setTimeout(r, 1500));
    release();
    await locked;
    await owner.end();
    const out = await settle(starts);
    expect(out.map((r) => r.status)).toEqual(Array(8).fill("fulfilled"));
    expect(await profileHits(c.profileId)).toBe(1);
  });

  it("eight starts from one claim link by a different email all answer (none hangs)", { timeout: 30_000 }, async () => {
    const s = await app({ postgresLimiter: true });
    const c = await listed("owner@pool.pk");
    const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, c.creatorId, sha256Hex("owner@pool.pk")));
    const token = new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "";
    const p = await person("forwarded@pool.pk");
    const out = await settle(Array.from({ length: 8 }, () => s.claims.startFromToken(p, token, "owner", "8.8.8.8")));
    // Each answers: a claim or a refusal the person can read; nothing is left waiting.
    for (const r of out) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(AppError);
    expect(out.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await profileHits(c.profileId)).toBe(1);
  });
});
