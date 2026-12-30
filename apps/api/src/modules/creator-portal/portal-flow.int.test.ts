import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { searchFiltersSchema } from "@mushin/contracts";
import { AppError, createLogger } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, dbError, ownerQuery, resetTables } from "@mushin/db/testing";
import type { ObjectStorage } from "@mushin/integrations";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createCreatorIndexer, rankCards } from "../creators/index";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { staffToken } from "../staff/test-fixtures";
import { hashClaimToken, sha256Hex } from "./claim-state";
import { createClaimCore, createClaimService, type ClaimDeps, type Identity } from "./claims";
import { createCreatorPortalModule } from "./index";
import { createMessages } from "./messages";
import { createMethods } from "./methods";
import * as data from "./portal-data";
import * as repo from "./repository";
import { youtubeOAuth } from "./verification";

// Stage 2 (CP-4): the creator portal against a real database (migrations 0156 + 0158).
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

const big = { limit: 100_000, windowSeconds: 60 };
const buckets = { ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: big, verify: big };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function memoryStorage(): ObjectStorage & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    ensureBucket: async () => {},
    put: async (b, k, body) => { files.set(`${b}/${k}`, typeof body === "string" ? Buffer.from(body) : body); },
    get: async (b, k) => files.get(`${b}/${k}`) ?? null,
    remove: async () => {},
    publicUrl: () => "",
    signedUploadUrl: async () => "",
    signedDownloadUrl: async () => "",
  };
}

function setup(o: { buckets?: typeof buckets } = {}) {
  const reindexed: string[] = [];
  const storage = memoryStorage();
  const deps: ClaimDeps = { db, limiter: new MemoryRateLimiter(o.buckets ?? buckets), storage, encryptionKey: TEST_KEY, appUrl: "https://app.test", bioFetch: false, oauth: { youtube: youtubeOAuth(null) }, reindex: async (ids) => { reindexed.push(...ids); } };
  const core = createClaimCore(deps);
  return { deps, core, claims: createClaimService(deps, core), methods: createMethods(deps, core), messages: createMessages({ db, core }), reindexed, storage };
}

/** A person with a confirmed (or unconfirmed) sign-in email who accepted the Creator Agreement. */
async function person(email: string, confirmed = true): Promise<Identity> {
  const { userId } = await createTestWorkspace();
  await ownerQuery(`update wp.users set email = '${email}'${confirmed ? `, email_confirmed_at = now(), email_confirmed_for = '${email}'` : ""} where id = '${userId}'`);
  await db.withSystem((tx) => repo.acceptAgreement(tx, userId, "creator-2026-12-26-draft"));
  return { userId, email };
}

async function listed(o: { name: string; handle: string; platform?: "instagram" | "tiktok" | "youtube"; email?: string; bio?: string; followers?: number }) {
  const creatorId = await addCreator(db, {
    displayName: o.name, primaryHandle: o.handle, primaryPlatform: o.platform ?? "instagram",
    profiles: [{ platform: o.platform ?? "instagram", handle: o.handle, followers: o.followers ?? 40_000, bio: o.bio ?? "Bridal makeup in Lahore" }],
    contacts: o.email ? [{ kind: "email", value: o.email, trust: "unverified", source: "bio" }] : [],
  });
  const [p] = await ownerQuery<{ id: string; canonical_url: string; followers: number }>(`select id, canonical_url, followers from gcp.creator_profiles where creator_id = '${creatorId}'`);
  if (!p) throw new Error("no profile");
  return { creatorId, profileId: p.id, url: p.canonical_url, followers: p.followers };
}

const linkFor = async (s: ReturnType<typeof setup>, creatorId: string, email: string) => {
  const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, creatorId, sha256Hex(email)));
  return new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "";
};
// A staff member, and their approval of a claim's proof (what the /_omega_ decision route does).
const staffer = async () => (await ownerQuery<{ id: string }>(`insert into staff.staff_users (email, name, password_hash, totp_secret_encrypted, role) values ('r-${randomUUID().slice(0, 6)}@mushin.pk', 'R', 'hash', 'enc', 'admin') returning id`))[0]?.id ?? "";
const staffApprove = (s: ReturnType<typeof setup>, claimId: string, method: "tier3a_anchor_link" | "tier3d_screenshot") => db.withSystem(async (tx) => {
  const c = (await repo.claimById(tx, claimId)) as repo.ClaimRow;
  return s.core.verify(tx, c, method, { reviewedBy: await staffer(), evidenceUrl: method === "tier3a_anchor_link" ? c.canonical_url : null }); });
const stateOf = async (claimId: string) => (await ownerQuery<{ state: string; state_reason: string | null }>(`select state, state_reason from creator.claims where id = '${claimId}'`))[0];

describe("claims: Tier 1, the forwarded-link trap and races", () => {
  it("a claim link opened by the contacted, confirmed address verifies at once; the link then cannot be used again", async () => {
    const s = setup();
    const c = await listed({ name: "Sana Bridal", handle: "sana.bridal", email: "sana@bridal.pk" });
    const sana = await person("sana@bridal.pk");
    const token = await linkFor(s, c.creatorId, "sana@bridal.pk");

    expect(await s.claims.previewLink(sana, token, "1.1.1.1")).toMatchObject({ handle: "sana.bridal", maskedEmail: "s***@b***.pk", emailMatch: "match", alreadyClaimed: false, followerBand: "10K–50K" });
    const r = await s.claims.startFromToken(sana, token, "owner", "1.1.1.1");
    expect(r.outcome).toBe("verified");
    expect(await stateOf(r.claimId)).toMatchObject({ state: "verified_anchor" });
    expect(await ownerQuery(`select method from creator.verification_proofs where claim_id = '${r.claimId}'`)).toEqual([{ method: "tier1_email" }]);
    expect((await ownerQuery<{ used: boolean }>(`select used_at is not null used from creator.claim_tokens`))[0]?.used).toBe(true);
    expect(await s.claims.studio(sana)).toMatchObject({ verified: true, creatorId: c.creatorId });
    await expect(s.claims.startFromToken(sana, token, "owner", "1.1.1.1")).rejects.toThrow(/expired or was already used/);
  });

  it("a claim link never moves a claim staff rejected, froze or found disputed; the link stays unused (security review, 26 Dec)", async () => {
    const s = setup();
    const c = await listed({ name: "Sana Bridal", handle: "sana.bridal", email: "sana@bridal.pk" });
    const sana = await person("sana@bridal.pk");
    const first = await s.claims.startFromUrl(sana, c.url, "owner", "1.1.1.1");
    // Only allowed moves (the database enforces them): unverified → rejected → (pending review) → disputed → suspended.
    for (const [state, error, via] of [["rejected", /rejected/, null], ["disputed_claim", /reviewing/, "pending_review"], ["suspended", /reviewing/, null]] as const) {
      if (via) await ownerQuery(`update creator.claims set state = '${via}' where id = '${first.claimId}'`);
      await ownerQuery(`update creator.claims set state = '${state}', state_reason = 'staff: test' where id = '${first.claimId}'`);
      const token = await linkFor(s, c.creatorId, "sana@bridal.pk");
      await expect(s.claims.startFromToken(sana, token, "owner", "1.1.1.1")).rejects.toThrow(error);
      expect(await stateOf(first.claimId)).toEqual({ state, state_reason: "staff: test" });
      expect(await ownerQuery(`select count(*)::int n from creator.claim_tokens where used_at is not null`)).toEqual([{ n: 0 }]);
      // Second layer: no proof path verifies such a claim without a staff reviewer.
      await expect(db.withSystem(async (tx) => s.core.verify(tx, (await repo.claimById(tx, first.claimId)) as repo.ClaimRow, "tier3c_bio_code", {}))).rejects.toThrow(/reviewing/);
    }
    expect(await ownerQuery(`select count(*)::int n from creator.verification_proofs`)).toEqual([{ n: 0 }]);
  });

  it("a forwarded link never verifies: each mismatch is counted, a logged-only notice is recorded, and the third revokes the link", async () => {
    const s = setup();
    const c = await listed({ name: "Sana Bridal", handle: "sana.bridal", email: "sana@bridal.pk" });
    const manager = await person("assistant@agency.pk");
    const token = await linkFor(s, c.creatorId, "sana@bridal.pk");
    for (let i = 0; i < 3; i++) expect((await s.claims.startFromToken(manager, token, "owner", "2.2.2.2")).outcome).toBe("email_mismatch");
    await expect(s.claims.startFromToken(manager, token, "owner", "2.2.2.2")).rejects.toThrow(/expired or was already used/);
    expect(await ownerQuery(`select attempt_count, revoke_reason, used_at from creator.claim_tokens`)).toEqual([{ attempt_count: 3, revoke_reason: "too_many_attempts", used_at: null }]);
    const events = await ownerQuery<{ kind: string; delivery: string; recipient_hash: string }>(`select kind, delivery, recipient_hash from creator.security_events`);
    expect(events).toHaveLength(3);
    expect(events.every((e) => e.kind === "claim_email_mismatch" && e.delivery === "logged_only" && e.recipient_hash === sha256Hex("sana@bridal.pk"))).toBe(true);
    expect((await ownerQuery<{ state: string }>(`select state from creator.claims`))[0]?.state).toBe("unverified");
    // An unconfirmed sign-in email, even the right one, is not proof either (and is not reported as a stranger).
    const unconfirmed = await person("sana2@bridal.pk", false);
    const c2 = await listed({ name: "Sana Two", handle: "sana.two", email: "sana2@bridal.pk" });
    expect((await s.claims.startFromToken(unconfirmed, await linkFor(s, c2.creatorId, "sana2@bridal.pk"), "owner", "3.3.3.3")).outcome).toBe("email_mismatch");
    expect(await ownerQuery(`select count(*)::int n from creator.security_events`)).toEqual([{ n: 3 }]);
  });

  it("two people verifying one account at the same moment: exactly one owner, the other a dispute; starting twice is one claim", async () => {
    const s = setup();
    const c = await listed({ name: "Race Creator", handle: "race.creator" });
    const a = await person("a@race.pk");
    const b = await person("b@race.pk");
    const ca = await s.claims.startFromUrl(a, c.url, "owner", "4.4.4.4");
    expect((await s.claims.startFromUrl(a, c.url, "owner", "4.4.4.4")).claimId).toBe(ca.claimId);
    const cb = await s.claims.startFromUrl(b, c.url, "owner", "5.5.5.5");
    const go = (claimId: string) => db.withSystem(async (tx) => {
      const row = await repo.claimById(tx, claimId);
      if (!row) throw new Error("no claim");
      return (await s.core.verify(tx, row, "tier3c_bio_code", { evidenceUrl: c.url })).outcome;
    });
    const outcomes = (await Promise.all([go(ca.claimId), go(cb.claimId)])).sort();
    expect(outcomes).toEqual(["disputed", "verified"]);
    expect(await ownerQuery(`select count(*)::int n from creator.claims where state = 'verified_anchor'`)).toEqual([{ n: 1 }]);
    expect(await ownerQuery(`select kind from creator.security_events`)).toEqual([{ kind: "claim_conflict" }]);
  });

  it("rate limits claim starts per person, per IP and per social account; repeats and the owner's own link use none of the account's share", async () => {
    const s = setup({ buckets: { ...buckets, claim: { limit: 2, windowSeconds: 3600 } } });
    const c = await listed({ name: "Limit Creator", handle: "limit.creator", email: "owner@limit.pk" });
    const p = await person("p@limit.pk");
    await s.claims.startFromUrl(p, c.url, "owner", "6.6.6.6");
    await s.claims.startFromUrl(p, c.url, "owner", "6.6.6.6"); // the same claim again: not counted for the social account
    await expect(s.claims.startFromUrl(p, c.url, "owner", "6.6.6.6")).rejects.toThrow(/Too many requests/);
    await s.claims.startFromUrl(await person("q@limit.pk"), c.url, "owner", "6.6.6.7");
    // A third stranger is stopped once that social account has had its share; the owner's own emailed link still works.
    await expect(s.claims.startFromUrl(await person("r@limit.pk"), c.url, "owner", "6.6.6.8")).rejects.toThrow(/Too many requests/);
    const owner = await person("owner@limit.pk");
    expect((await s.claims.startFromToken(owner, await linkFor(s, c.creatorId, "owner@limit.pk"), "owner", "6.6.6.9")).outcome).toBe("verified");
  });
});

describe("Anchor-and-Link, look-alikes, Facebook and protected minors", () => {
  it("an extra account is added hidden; a link either way only sends it to staff, who verify it; a managed account stays its client's (security reviews, 26 Dec)", async () => {
    const s = setup();
    const c = await listed({ name: "Sana Bridal", handle: "sana.bridal", email: "sana@bridal.pk", bio: "Bridal looks. TikTok: tiktok.com/@sana.tiktok" });
    const sana = await person("sana@bridal.pk");
    await s.claims.startFromToken(sana, await linkFor(s, c.creatorId, "sana@bridal.pk"), "owner", "1.1.1.1");
    const extra = await s.claims.startFromUrl(sana, "https://www.tiktok.com/@Sana.TikTok", "owner", "1.1.1.1");
    expect(extra.outcome).toBe("linked_pending");
    const [stub] = await ownerQuery<{ status: string; added_via: string; pending: boolean; creator_id: string }>(`
      select c.status, p.added_via, p.pending_creator_verification pending, p.creator_id from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id where p.platform = 'tiktok'`);
    expect(stub).toMatchObject({ status: "hidden", added_via: "creator", pending: true });

    // One-way: Sana's own verified bio links to the TikTok account. Anyone can put any link in their own bio, so a person checks.
    const oneWay = await s.methods.scan(sana, extra.claimId);
    expect(oneWay.result).toBe("pending_review");
    expect(await stateOf(extra.claimId)).toEqual({ state: "pending_review", state_reason: "anchor_link_one_way" });
    expect(await ownerQuery(`select pending_creator_verification pending, creator_id from gcp.creator_profiles where platform = 'tiktok'`)).toEqual([{ pending: true, creator_id: stub?.creator_id }]);
    // Accounts managed for someone else never verify by links.
    const managed = await s.claims.startFromUrl(sana, "https://www.tiktok.com/@another.creator", "authorized_manager", "1.1.1.1");
    await expect(s.methods.scan(sana, managed.claimId)).rejects.toThrow(/manage/);
    // A manager's verified client account is the client's own entry, never merged into the manager's creator.
    await staffApprove(s, managed.claimId, "tier3d_screenshot");
    expect((await ownerQuery<{ creator_id: string }>(`select creator_id from gcp.creator_profiles where handle = 'another.creator'`))[0]?.creator_id).not.toBe(c.creatorId);
    // A link back from the TikTok bio may be a mention of someone else's account, so it also goes to staff, with the evidence.
    await ownerQuery(`update gcp.creator_profiles set bio = 'Main account: instagram.com/sana.bridal' where platform = 'tiktok' and handle = 'sana.tiktok'`);
    expect((await s.methods.scan(sana, extra.claimId)).result).toBe("pending_review");
    expect(await stateOf(extra.claimId)).toEqual({ state: "pending_review", state_reason: "anchor_link_match" });
    expect(await ownerQuery(`select pending_creator_verification pending from gcp.creator_profiles where handle = 'sana.tiktok'`)).toEqual([{ pending: true }]);
    expect((await staffApprove(s, extra.claimId, "tier3a_anchor_link")).outcome).toBe("verified");
    expect(await stateOf(extra.claimId)).toMatchObject({ state: "verified_anchor" });
    const [moved] = await ownerQuery<{ creator_id: string; pending: boolean; merged_from: string }>(`select creator_id, pending_creator_verification pending, merged_from_creator_id merged_from from gcp.creator_profiles where platform = 'tiktok' and handle = 'sana.tiktok'`);
    expect(moved).toEqual({ creator_id: c.creatorId, pending: false, merged_from: stub?.creator_id });
    expect(await ownerQuery(`select status from gcp.creators where id = '${stub?.creator_id}'`)).toEqual([{ status: "merged" }]);
    expect(s.reindexed).toContain(c.creatorId);
  });

  it("a verified Facebook page joins the creator's entry; indexing and search cards still work (Facebook is not measured)", async () => {
    const s = setup();
    const c = await listed({ name: "Fb Creator", handle: "fb.creator", email: "f@fb.pk", bio: "Bridal. Also on facebook.com/profile.php?id=100099988877" });
    const f = await person("f@fb.pk");
    await s.claims.startFromToken(f, await linkFor(s, c.creatorId, "f@fb.pk"), "owner", "1.1.1.1");
    const fb = await s.claims.startFromUrl(f, "https://www.facebook.com/profile.php?id=100099988877", "owner", "1.1.1.1");
    // The page's own bio links back to the verified Instagram account: staff confirm it, and the page joins the creator.
    await ownerQuery(`update gcp.creator_profiles set bio = 'Same person as instagram.com/fb.creator' where platform = 'facebook'`);
    expect((await s.methods.scan(f, fb.claimId)).result).toBe("pending_review");
    await staffApprove(s, fb.claimId, "tier3a_anchor_link");
    expect(await stateOf(fb.claimId)).toMatchObject({ state: "verified_anchor" });
    expect(await ownerQuery(`select platform, followers from gcp.creator_profiles where creator_id = '${c.creatorId}' order by platform`)).toEqual([{ platform: "facebook", followers: null }, { platform: "instagram", followers: c.followers }]);
    await createCreatorIndexer({ db, index: null, logger: createLogger({ level: "silent" }) }).sync([c.creatorId]);
    const cards = await db.withSystem((tx) => rankCards(tx, [c.creatorId], searchFiltersSchema.parse({}), new Date()));
    expect(cards.map((x) => x.id)).toEqual([c.creatorId]);
    expect((await db.withSystem((tx) => data.marketplaceFor(tx, c.creatorId))).verifiedPlatforms.sort()).toEqual(["facebook", "instagram"]);
  });

  it("a different handle that reads like a listed creator goes to staff; a Facebook page is added as a hidden, unmeasured profile", async () => {
    const s = setup();
    await listed({ name: "Ali Khan", handle: "ali.khan", followers: 900_000 });
    const p = await person("fan@x.pk");
    const fake = await s.claims.startFromUrl(p, "https://instagram.com/a1i_khan_official", "owner", "7.7.7.7");
    expect(await stateOf(fake.claimId)).toEqual({ state: "pending_review", state_reason: "lookalike_handle" });

    const fb = await s.claims.startFromUrl(p, "https://www.facebook.com/profile.php?id=100012345678", "owner", "7.7.7.7");
    expect(fb.outcome).toBe("unverified");
    expect(await ownerQuery(`select platform, canonical_url, canonical_platform_id, followers from gcp.creator_profiles where platform = 'facebook'`)).toEqual([
      { platform: "facebook", canonical_url: "https://facebook.com/profile.php?id=100012345678", canonical_platform_id: "100012345678", followers: null },
    ]);
    // The same page by another link form is the same catalogue entry (dedup by canonical form and platform id).
    const again = await s.claims.startFromUrl(p, "https://m.facebook.com/profile.php?id=100012345678&ref=x", "owner", "7.7.7.7");
    expect(again.claimId).toBe(fb.claimId);
  });

  it("protected minors: no automatic path, messages closed, and the database refuses a verified state without a staff-reviewed proof", async () => {
    const s = setup();
    const c = await listed({ name: "Young Creator", handle: "young.creator", email: "young@x.pk" });
    // A link sent before the creator was found to be a minor must not verify either.
    const token = await linkFor(s, c.creatorId, "young@x.pk");
    await ownerQuery(`update gcp.creators set is_minor = true where id = '${c.creatorId}'`);
    const y = await person("young@x.pk");
    const r = await s.claims.startFromToken(y, token, "owner", "8.8.8.8");
    expect(r.outcome).toBe("unverified");
    expect(await stateOf(r.claimId)).toEqual({ state: "pending_review", state_reason: "protected_minor" });
    expect(await ownerQuery(`select result from creator.verification_attempts where result = 'blocked_minor'`)).toHaveLength(1);
    await ownerQuery(`insert into creator.verification_proofs (claim_id, method) values ('${r.claimId}', 'tier3c_bio_code')`);
    await expect(ownerQuery(`update creator.claims set state = 'verified_anchor', method = 'tier3c_bio_code' where id = '${r.claimId}'`)).rejects.toThrow(/minor/i);
    expect((await s.messages.threads(y)).closedReason).toMatch(/Verify your account/);
    // Claim links are never issued for a protected minor.
    expect(await db.withSystem((tx) => s.claims.issueClaimLink(tx, c.creatorId, sha256Hex("young@x.pk")))).toBeNull();
  });
});

describe("drafts, publishing and what brands read", () => {
  it("unverified edits stay drafts; verification publishes them with contacts masked; measured fields never change", async () => {
    const s = setup();
    const c = await listed({ name: "Draft Creator", handle: "draft.creator", email: "d@draft.pk" });
    const d = await person("d@draft.pk");
    const claim = await s.claims.startFromUrl(d, c.url, "owner", "9.9.9.9");
    const ctx = () => db.withSystem(async (tx) => s.core.ctxFor(tx, (await repo.accountOf(tx, d.userId)) ?? (() => { throw new Error("no account"); })()));
    await db.withSystem(async (tx) => {
      await data.saveProfile(tx, await ctx(), { bio: "Bridal artist. WhatsApp 0300 1234567", languages: ["Urdu", "English"], niches: ["Beauty"] });
      await data.saveRates(tx, await ctx(), [{ service: "Reel (WhatsApp 0300 1234567)", amount: 40_000, amountLabel: null, currency: "PKR", turnaroundDays: 5, revisions: 1, usageRights: "30 days", exclusivityFee: null, terms: "" }]);
    });
    expect(await ownerQuery(`select count(*)::int n from creator.public_profiles`)).toEqual([{ n: 0 }]);
    expect(await ownerQuery(`select field from creator.profile_drafts where status = 'draft' order by field`)).toEqual([{ field: "bio" }, { field: "brand_safety" }, { field: "city" }, { field: "country" }, { field: "languages" }, { field: "niches" }, { field: "rates" }].filter((f) => ["bio", "languages", "niches", "rates"].includes(f.field)));
    await expect(ownerQuery(`insert into creator.profile_drafts (claim_id, field, value) values ('${claim.claimId}', 'followers', '1000000')`)).rejects.toThrow(/check/i);
    const before = await ownerQuery(`select followers, engagement_rate, verified from gcp.creator_profiles where id = '${c.profileId}'`);

    await db.withSystem(async (tx) => {
      const row = await repo.claimById(tx, claim.claimId);
      if (!row) throw new Error("no claim");
      await s.core.verify(tx, row, "tier3c_bio_code", { evidenceUrl: c.url });
    });
    expect(await ownerQuery(`select bio, languages, niches from creator.public_profiles`)).toEqual([{ bio: "Bridal artist. WhatsApp [phone hidden]", languages: ["Urdu", "English"], niches: ["Beauty"] }]);
    expect(await ownerQuery(`select count(*)::int n from creator.profile_drafts where status = 'draft'`)).toEqual([{ n: 0 }]);
    // Every field brands read is masked, not only the bio (security review): the rate card too, and a WhatsApp link is dropped.
    expect(await ownerQuery(`select actor, context, kinds from platform.leakage_events`)).toEqual([1, 2].map(() => ({ actor: "creator", context: "creator_bio", kinds: ["phone"] })));
    await db.withSystem(async (tx) => data.savePortfolio(tx, await ctx(), [{ title: "Eid shoot", url: "https://wa.me/923001234567", platform: null, description: "", position: 0 }]));
    expect(await ownerQuery(`select followers, engagement_rate, verified from gcp.creator_profiles where id = '${c.profileId}'`)).toEqual(before);

    const m = await db.withSystem((tx) => data.marketplaceFor(tx, c.creatorId));
    expect(m).toMatchObject({ claimed: true, verifiedPlatforms: ["instagram"], creatorProvided: { bio: "Bridal artist. WhatsApp [phone hidden]", availability: "available" }, reviews: [] });
    expect([m.rateCard.map((r) => r.service), m.portfolio.map((i) => [i.title, i.url])]).toEqual([["Reel (WhatsApp [phone hidden])"], [["Eid shoot", null]]]);
    expect(await db.withSystem((tx) => tx.execute(sql`select id from creator.claimed_creator_ids(${`{${c.creatorId}}`}::uuid[]) id`))).toEqual([{ id: c.creatorId }]);
  });

  it("another account cannot read or act on someone's claim, and the app role reads only its own creator rows", async () => {
    const s = setup();
    const c = await listed({ name: "Owner Creator", handle: "owner.creator", email: "o@owner.pk" });
    const owner = await person("o@owner.pk");
    const other = await person("x@other.pk");
    const r = await s.claims.startFromToken(owner, await linkFor(s, c.creatorId, "o@owner.pk"), "owner", "1.2.3.4");
    await db.withSystem(async (tx) => data.saveProfile(tx, await s.core.ctxFor(tx, (await repo.accountOf(tx, owner.userId)) as repo.AccountRow), { bio: "Mine" }));
    await expect(s.claims.claimView(other, r.claimId)).rejects.toThrow(/not found/i);
    await expect(s.methods.code(other, r.claimId, "tier3c_bio_code")).rejects.toThrow(/not found/i);
    expect(await db.withUser(other.userId, (tx) => tx.execute(sql`select creator_id from creator.public_profiles`))).toEqual([]);
    expect(await db.withUser(owner.userId, (tx) => tx.execute(sql`select creator_id from creator.public_profiles`))).toEqual([{ creator_id: c.creatorId }]);
    await expect(db.withUser(owner.userId, (tx) => tx.execute(sql`select count(*) from creator.claim_tokens`))).rejects.toSatisfy(dbError(/permission denied/));
    await expect(db.withUser(owner.userId, (tx) => tx.execute(sql`update creator.public_profiles set bio = 'x'`))).rejects.toSatisfy(dbError(/permission denied/));
  });

  it("a creator's reply is masked, filed into the brand's conversation and logged; the brand sees the reply", async () => {
    const s = setup();
    const c = await listed({ name: "Msg Creator", handle: "msg.creator", email: "m@msg.pk" });
    const ws = await createTestWorkspace();
    const [a] = await ownerQuery<{ id: string }>(`insert into wp.approaches (workspace_id, creator_id, requested_by, reply_token, subject) values ('${ws.workspaceId}', '${c.creatorId}', '${ws.userId}', '${"t".repeat(24)}', 'Shan Foods wants to work with you') returning id`);
    await ownerQuery(`insert into wp.approach_messages (approach_id, workspace_id, direction, sent_by, body, status) values ('${a?.id}', '${ws.workspaceId}', 'out', '${ws.userId}', 'Hi! Interested in Eid?', 'sent')`);
    const m = await person("m@msg.pk");
    await s.claims.startFromToken(m, await linkFor(s, c.creatorId, "m@msg.pk"), "owner", "1.2.3.5");
    const threads = await s.messages.reply(m, a?.id ?? "", "Yes! Call me on 0300 1234567 or sana at gmail dot com");
    const last = threads.threads[0]?.messages.at(-1);
    expect(last).toMatchObject({ from: "creator", masked: true });
    expect(last?.body).not.toMatch(/1234567|gmail/);
    expect(await ownerQuery(`select actor, context from platform.leakage_events`)).toEqual([{ actor: "creator", context: "creator_reply" }]);
    expect(await ownerQuery(`select unread_replies from wp.approaches`)).toEqual([{ unread_replies: 1 }]);
    const stranger = await person("s@stranger.pk");
    await expect(s.messages.reply(stranger, a?.id ?? "", "hi")).rejects.toThrow(/Verify your account/);
  });
});

describe("0158 guards", () => {
  it("attempts, notices and warnings are append-only; tokens only count up and stay revoked; reviewed leakage events are final", async () => {
    const s = setup();
    const c = await listed({ name: "Guard Creator", handle: "guard.creator", email: "g@guard.pk" });
    const p = await person("other@guard.pk");
    const token = await linkFor(s, c.creatorId, "g@guard.pk");
    await s.claims.startFromToken(p, token, "owner", "1.1.1.9");
    await expect(ownerQuery(`update creator.verification_attempts set result = 'passed'`)).rejects.toThrow(/append-only/);
    await expect(ownerQuery(`delete from creator.security_events`)).rejects.toThrow(/append-only/);
    await expect(ownerQuery(`insert into creator.security_events (kind, delivery) values ('claim_conflict', 'email_sent')`)).rejects.toThrow(/check/i);
    await expect(ownerQuery(`update creator.claim_tokens set attempt_count = 0`)).rejects.toThrow();
    await ownerQuery(`update creator.claim_tokens set revoked_at = now(), revoke_reason = 'staff'`);
    await expect(ownerQuery(`update creator.claim_tokens set revoked_at = null, revoke_reason = null`)).rejects.toThrow();
    const [acc] = await ownerQuery<{ id: string }>(`select id from creator.accounts where user_id = '${p.userId}'`);
    expect(await ownerQuery(`select * from creator.consume_claim_token('\\x${hashClaimToken(token).toString("hex")}', '${acc?.id}')`)).toEqual([]);

    const [e] = await ownerQuery<{ id: string }>(`insert into platform.leakage_events (actor, user_id, context, kinds, masked_excerpt) values ('creator', '${p.userId}', 'creator_reply', '{phone}', 'x') returning id`);
    const [staffer] = await ownerQuery<{ id: string }>(`insert into staff.staff_users (email, name, password_hash, totp_secret_encrypted, role) values ('g-${randomUUID().slice(0, 6)}@mushin.pk', 'G', 'hash', 'enc', 'admin') returning id`);
    await ownerQuery(`update platform.leakage_events set status = 'dismissed', reviewed_by_staff_id = '${staffer?.id}', reviewed_at = now(), review_reason = 'ok' where id = '${e?.id}'`);
    await expect(ownerQuery(`update platform.leakage_events set status = 'warning_issued' where id = '${e?.id}'`)).rejects.toThrow();
    await expect(ownerQuery(`delete from platform.leakage_events`)).rejects.toThrow(/kept/);
  });
});

describe("/_omega_ queues over HTTP (server-side permissions and audit)", () => {
  async function app() {
    const s = setup();
    const tokens = createStaffTokens("s".repeat(48));
    const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
    const portal = createCreatorPortalModule({ ...s.deps, requireStaff: staff.requireStaff });
    const noop = async () => {};
    const built = await buildTestApp({ guards: { customer: noop, idempotent: noop }, modules: [staff.module, portal.module] });
    const as = async (role: "support" | "admin" | "super_admin", otp = true) => {
      const acct = await staff.createStaffAccount({ email: `${role}-${randomUUID().slice(0, 6)}@mushin.pk`, name: role, role });
      const t = otp ? await staffToken(tokens, acct.id, role) : await tokens.signAccess({ staffId: acct.id, role, factors: [] });
      return { headers: { authorization: `Bearer ${t}` }, id: acct.id };
    };
    return { s, app: built, as };
  }

  it("staff approve a screenshot claim (audited, proof receipt names the reviewer); without sign-in or two-factor nothing happens", async () => {
    const { s, app: api, as } = await app();
    const c = await listed({ name: "Shot Creator", handle: "shot.creator" });
    const p = await person("shot@x.pk");
    const claim = await s.claims.startFromUrl(p, c.url, "owner", "1.1.1.1");
    await s.methods.screenshot(p, claim.claimId, `data:image/png;base64,${PNG.toString("base64")}`);

    expect((await api.inject({ method: "GET", url: "/admin/v1/creator-claims" })).statusCode).toBe(401);
    const support = await as("support");
    const list = await api.inject({ method: "GET", url: "/admin/v1/creator-claims?filter=pending_review", headers: support.headers });
    expect(list.statusCode).toBe(200);
    const row = list.json().claims[0];
    expect(row).toMatchObject({ id: claim.claimId, state: "pending_review", claimant: { email: "shot@x.pk" } });
    const shot = row.attempts.find((a: { hasImage: boolean }) => a.hasImage);
    const img = await api.inject({ method: "GET", url: `/admin/v1/creator-claims/attempts/${shot.id}/image`, headers: support.headers });
    expect(img.statusCode).toBe(200);
    expect(img.headers["cache-control"]).toBe("no-store");
    expect(img.headers["content-type"]).toMatch(/image\/png/);

    const noOtp = await as("admin", false);
    expect((await api.inject({ method: "POST", url: `/admin/v1/creator-claims/${claim.claimId}/decision`, headers: noOtp.headers, payload: { decision: "approve", reason: "Matches settings page" } })).statusCode).toBe(403);
    expect(await stateOf(claim.claimId)).toMatchObject({ state: "pending_review" });

    const ok = await api.inject({ method: "POST", url: `/admin/v1/creator-claims/${claim.claimId}/decision`, headers: support.headers, payload: { decision: "approve", reason: "Matches settings page" } });
    expect(ok.statusCode).toBe(200);
    expect(await stateOf(claim.claimId)).toMatchObject({ state: "verified_anchor" });
    expect(await ownerQuery(`select method, reviewed_by_staff_id from creator.verification_proofs`)).toEqual([{ method: "tier3d_screenshot", reviewed_by_staff_id: support.id }]);
    expect(await ownerQuery(`select action, target_type from staff.audit_log where action like 'creator_claims.%' order by created_at`)).toEqual([
      { action: "creator_claims.proof.read", target_type: "creator_claim" }, { action: "creator_claims.approve", target_type: "creator_claim" },
    ]);
  });

  it("marking an impersonator freezes or rejects every claim of the account and hides what it published (security review)", async () => {
    const { s, app: api, as } = await app();
    const c = await listed({ name: "Imp Creator", handle: "imp.creator", email: "imp@x.pk" });
    const p = await person("imp@x.pk");
    const anchor = await s.claims.startFromToken(p, await linkFor(s, c.creatorId, "imp@x.pk"), "owner", "1.1.1.1");
    const open = await s.claims.startFromUrl(p, "https://www.tiktok.com/@imp.other", "owner", "1.1.1.1");
    expect((await api.inject({ method: "POST", url: `/admin/v1/creator-claims/${open.claimId}/decision`, headers: (await as("admin")).headers, payload: { decision: "mark_impersonator", reason: "Fake account" } })).statusCode).toBe(200);
    expect([await stateOf(anchor.claimId), await stateOf(open.claimId)].map((x) => x?.state)).toEqual(["suspended", "rejected"]);
    expect(await ownerQuery(`select status from creator.accounts where user_id = '${p.userId}'`)).toEqual([{ status: "suspended" }]);
    expect((await db.withSystem((tx) => data.marketplaceFor(tx, c.creatorId))).claimed).toBe(false);
    expect(s.reindexed).toContain(c.creatorId);
  });

  it("a DM claim needs the exact code; contact-sharing warnings are admin-only, numbered and flag the suspension step after two", async () => {
    const { s, app: api, as } = await app();
    const c = await listed({ name: "Dm Creator", handle: "dm.creator" });
    const p = await person("dm@x.pk");
    const claim = await s.claims.startFromUrl(p, c.url, "owner", "1.1.1.1");
    const { code } = await s.methods.code(p, claim.claimId, "tier3b_dm");
    const admin = await as("admin");
    expect((await api.inject({ method: "POST", url: `/admin/v1/creator-claims/${claim.claimId}/decision`, headers: admin.headers, payload: { decision: "approve", reason: "DM received", dmCode: "MUSHIN-AAAAAA" } })).statusCode).toBe(409);
    expect((await api.inject({ method: "POST", url: `/admin/v1/creator-claims/${claim.claimId}/decision`, headers: admin.headers, payload: { decision: "approve", reason: "DM received", dmCode: code.toLowerCase() } })).statusCode).toBe(200);
    expect(await stateOf(claim.claimId)).toMatchObject({ state: "verified_anchor" });

    const ids = [];
    for (let i = 0; i < 3; i++) {
      const [e] = await ownerQuery<{ id: string }>(`insert into platform.leakage_events (actor, user_id, context, kinds, masked_excerpt) values ('creator', '${p.userId}', 'creator_reply', '{phone}', 'call [phone hidden]') returning id`);
      ids.push(e?.id);
    }
    const support = await as("support");
    expect((await api.inject({ method: "POST", url: `/admin/v1/conduct/leakage/${ids[0]}/decision`, headers: support.headers, payload: { decision: "warn", reason: "Shared a phone number" } })).statusCode).toBe(403);
    const results = [];
    for (const id of ids) results.push((await api.inject({ method: "POST", url: `/admin/v1/conduct/leakage/${id}/decision`, headers: admin.headers, payload: { decision: "warn", reason: "Shared a phone number" } })).json());
    expect(results.map((r) => [r.warnings, r.suspensionDue])).toEqual([[1, false], [2, false], [3, true]]);
    expect((await api.inject({ method: "POST", url: `/admin/v1/conduct/leakage/${ids[0]}/decision`, headers: admin.headers, payload: { decision: "dismiss", reason: "again" } })).statusCode).toBe(409);
    expect(await ownerQuery(`select count(*)::int n from creator.accounts where status = 'suspended'`)).toEqual([{ n: 0 }]);
  });
});

describe("customer routes over HTTP (sign-in, ownership, brand visibility)", () => {
  async function api() {
    const s = setup();
    const tokens = createStaffTokens("s".repeat(48));
    const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
    const portal = createCreatorPortalModule({ ...s.deps, requireStaff: staff.requireStaff });
    // The signed-in person comes from a test header here; the real guard verifies the Supabase session.
    const people = new Map<string, { userId: string; workspaceId: string; email: string }>();
    const app = await buildTestApp({
      guards: {
        customer: async (req) => {
          const who = people.get(String(req.headers["x-test-user"] ?? ""));
          if (!who) throw new AppError("UNAUTHENTICATED", "Authentication required");
          req.customer = { userId: who.userId, email: who.email } as never;
          req.tenant = { userId: who.userId, workspaceId: who.workspaceId, requestId: "req-portal", role: "owner" };
        },
        idempotent: async () => {},
      },
      modules: [portal.module],
    });
    // A creator-only person has no brand membership (one role per account, 30 Dec); the fixture's workspace stays unused.
    const as = async (email: string, creator = false) => {
      const ws = await createTestWorkspace();
      await ownerQuery(`update wp.users set email = '${email}', email_confirmed_at = now(), email_confirmed_for = '${email}' where id = '${ws.userId}'`);
      if (creator) await ownerQuery(`delete from wp.workspace_members where user_id = '${ws.userId}'`);
      people.set(email, { ...ws, email });
      return { headers: { "x-test-user": email }, userId: ws.userId };
    };
    return { s, app, as };
  }

  it("needs sign-in; another account cannot open a claim; brands see the marketplace only for visible creators", async () => {
    const { s, app, as } = await api();
    expect((await app.inject({ method: "GET", url: "/v1/creator/studio" })).statusCode).toBe(401);
    const c = await listed({ name: "Route Creator", handle: "route.creator", email: "r@route.pk" });
    const owner = await as("r@route.pk", true);
    const stranger = await as("x@route.pk", true);
    expect((await app.inject({ method: "POST", url: "/v1/creator/account", headers: owner.headers, payload: { agreementVersion: "creator-2026-12-26-draft" } })).statusCode).toBe(201);
    const token = await linkFor(s, c.creatorId, "r@route.pk");
    const started = await app.inject({ method: "POST", url: "/v1/creator/claims", headers: owner.headers, payload: { token, relationship: "owner" } });
    expect(started.json()).toMatchObject({ outcome: "verified" });
    const claimId = started.json().claim.id;
    expect((await app.inject({ method: "GET", url: `/v1/creator/claims/${claimId}`, headers: owner.headers })).statusCode).toBe(200);
    // Without the Creator Agreement a person has no creator account yet; with one, someone else's claim does not exist.
    expect((await app.inject({ method: "GET", url: `/v1/creator/claims/${claimId}`, headers: stranger.headers })).statusCode).toBe(409);
    await app.inject({ method: "POST", url: "/v1/creator/account", headers: stranger.headers, payload: { agreementVersion: "creator-2026-12-26-draft" } });
    expect((await app.inject({ method: "GET", url: `/v1/creator/claims/${claimId}`, headers: stranger.headers })).statusCode).toBe(404);
    // Measured numbers cannot be sent as profile edits.
    expect((await app.inject({ method: "PUT", url: "/v1/creator/profile", headers: owner.headers, payload: { bio: "Hi", followers: 1_000_000 } })).statusCode).toBe(400);

    const brand = await as("brand@shan.pk");
    const m = await app.inject({ method: "GET", url: `/v1/creators/${c.creatorId}/marketplace`, headers: brand.headers });
    expect(m.statusCode).toBe(200);
    expect(m.json()).toMatchObject({ claimed: true, verifiedPlatforms: ["instagram"] });
    // A creator-added account waiting for verification is a hidden catalogue entry: brands cannot open it.
    const extra = await s.claims.startFromUrl({ userId: owner.userId, email: "r@route.pk" }, "https://www.tiktok.com/@route.other", "owner", "1.1.1.1");
    const [stub] = await ownerQuery<{ creator_id: string }>(`select p.creator_id from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id where k.id = '${extra.claimId}'`);
    expect((await app.inject({ method: "GET", url: `/v1/creators/${stub?.creator_id}/marketplace`, headers: brand.headers })).statusCode).toBe(404);
  });

  it("Creator B is refused on every claim and audience route of Creator A's account, and nothing changes (Stage 4, scope 19.4)", async () => {
    const { s, app, as } = await api();
    const c = await listed({ name: "Iso Creator", handle: "iso.creator", email: "a@iso.pk" });
    const a = await as("a@iso.pk", true);
    const b = await as("b@iso.pk", true);
    for (const p of [a, b]) await app.inject({ method: "POST", url: "/v1/creator/account", headers: p.headers, payload: { agreementVersion: "creator-2026-12-26-draft" } });
    const claimId = (await app.inject({ method: "POST", url: "/v1/creator/claims", headers: a.headers, payload: { token: await linkFor(s, c.creatorId, "a@iso.pk"), relationship: "owner" } })).json().claim.id;
    const [{ profile_id: profileId } = { profile_id: "" }] = await ownerQuery<{ profile_id: string }>(`select profile_id from creator.claims where id = '${claimId}'`);
    const shot = `data:image/png;base64,${PNG.toString("base64")}`;
    const audience = { countries: [{ label: "Pakistan", pct: 80 }] };
    expect((await app.inject({ method: "PUT", url: `/v1/creator/demographics/${profileId}`, headers: a.headers, payload: audience })).statusCode).toBe(200);
    const state = () => ownerQuery(`select (select state from creator.claims where id = '${claimId}') claim, (select count(*) from creator.verification_codes where claim_id = '${claimId}')::int codes,
      (select count(*) from creator.verification_proofs where claim_id = '${claimId}')::int proofs, (select count(*) from creator.verification_attempts where claim_id = '${claimId}')::int attempts,
      (select json_agg(json_build_object('account', account_id, 'status', status, 'breakdown', breakdown)) from creator.demographics where profile_id = '${profileId}') audience`);
    const before = await state();
    const tries: [string, string, object][] = [
      ["GET", `claims/${claimId}`, {}], ["POST", `claims/${claimId}/anchor-check`, {}], ["POST", `claims/${claimId}/codes`, { method: "tier3c_bio_code" }],
      ["POST", `claims/${claimId}/bio-check`, {}], ["POST", `claims/${claimId}/screenshot`, { image: shot }], ["POST", `claims/${claimId}/oauth/start`, {}],
      ["PUT", `demographics/${profileId}`, { countries: [{ label: "India", pct: 90 }] }], ["POST", `demographics/${profileId}/proof`, { image: shot }],
    ];
    const answers = [];
    for (const [method, path, payload] of tries) {
      const r = await app.inject({ method: method as "GET", url: `/v1/creator/${path}`, headers: b.headers, ...(method === "GET" ? {} : { payload }) });
      answers.push([path.replace(claimId, ":claim").replace(profileId, ":profile"), r.statusCode]);
      expect(r.body).not.toMatch(/Pakistan|iso\.creator/);
    }
    // Someone else's claim does not exist for B (404). Audience edits need one verified account of B's own first (409),
    // so B is refused before A's profile is even looked up.
    expect(answers).toEqual([
      ["claims/:claim", 404], ["claims/:claim/anchor-check", 404], ["claims/:claim/codes", 404], ["claims/:claim/bio-check", 404],
      ["claims/:claim/screenshot", 404], ["claims/:claim/oauth/start", 404], ["demographics/:profile", 409], ["demographics/:profile/proof", 409],
    ]);
    expect(await state()).toEqual(before);
  });
});
