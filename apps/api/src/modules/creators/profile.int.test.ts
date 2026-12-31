import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockLlm, MockPayments, UnavailableSearchIndex } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import * as repo from "./repository";
import { sourceHash } from "./rules";
import { createCreatorsService } from "./service";
import { addCreator, TEST_KEY } from "./test-fixtures";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const cache = new MemoryAccessCache();
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache, logger });
const creators = createCreatorsService({ contactReveal: true, db, index: new UnavailableSearchIndex(), llm: new MockLlm(() => ({})), billing, encryptionKey: TEST_KEY, logger });

beforeEach(async () => {
  await resetTables();
  cache.entries.clear();
});
afterAll(() => db.close());

async function trialCustomer(): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, requestId: "req-profile", role: "owner" };
}
const available = async (c: TenantContext) => (await billing.summary(c)).balance.available;
const audience = { age: [{ label: "18–24", value: 52, confidence: "medium" as const }], gender: { female: 81, male: 19, confidence: "medium" as const }, cities: [], countries: [{ code: "PK", value: 88, confidence: "high" as const }], source: "modeled" };
const assessed = {
  verdict: "genuine",
  authenticityScore: 88,
  fakeFollowerPct: 4,
  evidence: [{ signal: "follower growth", detail: "Steady growth, no spikes in 12 months", weight: 0.4 }],
  audience,
  modelVersion: "test-1",
  confidence: 0.8,
};
const emails = [{ kind: "email" as const, value: "sana@fixture.pk", trust: "verified" as const, source: "bio" }];

describe("profile", () => {
  it("shows stats with per-metric freshness, masks contacts and marks an unassessed creator as such", async () => {
    const id = await addCreator(db, { displayName: "Sana", contacts: emails });
    const p = await creators.profile(await trialCustomer(), id);
    expect(p).toMatchObject({
      displayName: "Sana",
      authenticity: { status: "not_assessed" },
      contacts: [{ kind: "email", masked: "s***@f***.pk", value: null }],
      revealed: false,
      revealCost: 5,
      hasContacts: true,
      minorProtected: false,
      summary: { status: "generating" },
    });
    expect(p.profiles[0]?.freshness).toEqual({ followers: "current", engagement: "current", audience: "unknown" });
  });

  it("returns the authenticity score only together with its evidence", async () => {
    const id = await addCreator(db, { snapshot: assessed });
    const p = await creators.profile(await trialCustomer(), id);
    expect(p.authenticity).toMatchObject({ status: "assessed", score: 88, fakeFollowerPct: 4, evidence: assessed.evidence });
  });

  it("presents legacy YouTube zero counts as unknown when the old source value is ambiguous", async () => {
    const id = await addCreator(db, { primaryPlatform: "youtube", profiles: [{ platform: "youtube", handle: "hidden_subscribers", followers: 0 }] });
    const profile = await creators.profile(await trialCustomer(), id);
    expect(profile.profiles[0]?.followers).toBeNull();
    const c = await trialCustomer();
    const cards = await db.withTenant(c, (tx) => repo.cardRows(tx, [id]));
    expect(cards[0]?.followers).toBeNull();
  });

  it("lists another platform on the card only after this workspace paid to open it, as on the profile (31 Dec)", async () => {
    const id = await addCreator(db, { profiles: [{ platform: "instagram", handle: "two_main", followers: 50_000 }, { platform: "tiktok", handle: "two_tt", followers: 80_000 }] });
    const c = await trialCustomer();
    const other = await trialCustomer();
    const shown = async (ctx: TenantContext, openedBy: string | null) => (await db.withTenant(ctx, (tx) => repo.cardRows(tx, [id], false, openedBy)))[0]?.platforms?.map((p) => p.platform);
    expect(await shown(c, c.workspaceId)).toEqual(["instagram"]);
    expect(await shown(c, null)).toEqual(["instagram"]);
    await ownerQuery(`insert into wp.account_opens (id, workspace_id, creator_id, platform, target_creator_id, credits, created_by) values (gen_random_uuid(), '${c.workspaceId}', '${id}', 'tiktok', '${id}', 100, '${c.userId}')`);
    expect((await shown(c, c.workspaceId))?.sort()).toEqual(["instagram", "tiktok"]);
    // Another workspace's open, or a call without a workspace, shows nothing extra.
    expect(await shown(other, other.workspaceId)).toEqual(["instagram"]);
    expect(await shown(c, null)).toEqual(["instagram"]);
  });

  it("writes one summary request for concurrent opens, and shows a summary that matches the current data", async () => {
    const id = await addCreator(db);
    const c = await trialCustomer();
    await Promise.all(Array.from({ length: 5 }, () => creators.profile(c, id)));
    const events = await ownerQuery<{ n: number }>(`select count(*)::int n from platform.outbox where event_type = 'creator.summary_requested'`);
    expect(events[0]?.n).toBe(1);
    await db.withSystem(async (tx) => {
      const src = await repo.summarySource(tx, id);
      if (!src) throw new Error("creator missing");
      await repo.saveSummary(tx, id, "Lahore bridal creator with 50K followers. Engagement is strong at 5%. Suits wedding brands.", "mock", sourceHash(src.source));
    });
    expect((await creators.profile(c, id)).summary).toMatchObject({ status: "ready", text: expect.stringContaining("Lahore bridal"), model: "mock" });
    await ownerQuery(`update gcp.creator_profiles set followers = 99000 where creator_id = '${id}'`);
    expect((await creators.profile(c, id)).summary.status).toBe("generating");
  });

  // Regression (search audit 2026-10-22): with no worker, a profile said "generating" forever and the page kept polling.
  it("says the summary is unavailable, requesting nothing, while the worker is not running; asks once it runs again", async () => {
    let up = false;
    const gated = createCreatorsService({ contactReveal: true, db, index: new UnavailableSearchIndex(), llm: new MockLlm(() => ({})), billing, encryptionKey: TEST_KEY, logger, workerAvailable: async () => up });
    const id = await addCreator(db, { displayName: "Sana" });
    const c = await trialCustomer();
    const requests = async () => (await ownerQuery<{ n: number }>(`select count(*)::int n from platform.outbox where event_type = 'creator.summary_requested'`))[0]?.n;
    expect((await gated.profile(c, id)).summary).toMatchObject({ status: "unavailable", text: null });
    expect(await requests()).toBe(0);
    up = true;
    expect((await gated.profile(c, id)).summary.status).toBe("generating");
    expect(await requests()).toBe(1);
  });

  it("hides erased creators and flags possible minors", async () => {
    const erased = await addCreator(db);
    const minor = await addCreator(db, { isMinor: true });
    await ownerQuery(`update gcp.creators set status = 'erased' where id = '${erased}'`);
    const c = await trialCustomer();
    await expect(creators.profile(c, erased)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await creators.profile(c, minor)).minorProtected).toBe(true);
  });

  it("does not ask the AI to summarise a possible minor", async () => {
    const minor = await addCreator(db, { isMinor: true });
    const p = await creators.profile(await trialCustomer(), minor);
    expect(p.summary).toMatchObject({ status: "unavailable", text: null });
    const events = await ownerQuery<{ n: number }>(`select count(*)::int n from platform.outbox where event_type = 'creator.summary_requested'`);
    expect(events[0]?.n).toBe(0);
  });

  it("shows the refresh price, only Instagram/TikTok/YouTube links, last scrape and pending or insufficient assessments (owner, 6 Dec)", async () => {
    const id = await addCreator(db, { primaryPlatform: "tiktok", profiles: [{ platform: "tiktok", handle: "tt_one" }] });
    await ownerQuery(`insert into gcp.creator_links (creator_id, platform, url, source) values ('${id}', 'website', 'https://tt.one', 'bio'), ('${id}', 'website', 'https://linktr.ee/tt_one', 'bio'), ('${id}', 'website', 'https://wa.me/923001234567', 'bio');
      update gcp.creators set assessment_status = 'pending' where id = '${id}';`);
    const p = await creators.profile(await trialCustomer(), id);
    // Owner, 6 Dec: websites, Linktree and WhatsApp links are never shown to customers; only IG/TT/YT accounts.
    expect(p).toMatchObject({ refreshCost: 50, linkedAccounts: [], authenticity: { status: "pending" } });
    expect(p.lastScrapedAt).not.toBeNull();
    // Bio links as icons: only the creator's own Instagram, TikTok and YouTube accounts (owner, 6 Dec).
    expect(p.bioLinks.map((l) => [l.kind, l.label])).toEqual([["tiktok", "TikTok · @tt_one"]]);
    expect(JSON.stringify([p.bioLinks, p.linkedAccounts])).not.toContain("linktr.ee");
    expect(JSON.stringify(p)).not.toContain("923001234567");
    await ownerQuery(`update gcp.creators set assessment_status = 'insufficient_data' where id = '${id}'`);
    expect((await creators.profile(await trialCustomer(), id)).authenticity).toEqual({ status: "insufficient_data" });
    const minor = await addCreator(db, { isMinor: true });
    await ownerQuery(`insert into gcp.creator_links (creator_id, platform, url, source) values ('${minor}', 'website', 'https://minor.example', 'bio')`);
    const mp = await creators.profile(await trialCustomer(), minor);
    expect(mp.linkedAccounts).toEqual([]);
    expect(mp.bioLinks.every((l) => l.kind !== "website")).toBe(true);
  });

  it("links a bio @handle only when the platform is named; never a collaborator's catalogue account (owner, 25 Nov)", async () => {
    // @watch_by_ali is another creator in the catalogue (a collaborator): it must not appear as this creator's link.
    await addCreator(db, { profiles: [{ platform: "instagram", handle: "watch_by_ali" }] });
    const id = await addCreator(db, { profiles: [{ platform: "youtube", handle: "AliFilms" }] });
    await ownerQuery(`update gcp.creator_profiles set bio = 'TikTok: @ali_shorts | also @watch_by_ali and @AliFilms | managed by @some_agency' where creator_id = '${id}'`);
    const p = await creators.profile(await trialCustomer(), id);
    const labels = p.bioLinks.map((l) => l.label);
    expect(labels).toContain("TikTok · @ali_shorts");
    expect(p.bioLinks.filter((l) => l.kind === "youtube")).toHaveLength(1); // the creator's own profile, once
    expect(labels.join(" ")).not.toMatch(/watch_by_ali|some_agency/);
  });
});

// Audience data lives in the audience module (audience.int.test.ts): legacy LLM demographics are never shown.

describe("contact reveal (spec D4)", () => {
  it("charges 5 credits once and returns the contacts; repeats are free", async () => {
    const c = await trialCustomer();
    const id = await addCreator(db, { contacts: emails });
    expect(await creators.reveal(c, id, 5)).toEqual({ contacts: [expect.objectContaining({ kind: "email", value: "sana@fixture.pk", trust: "verified" })], charged: true });
    expect(await creators.reveal(c, id, 5)).toMatchObject({ charged: false, contacts: [expect.objectContaining({ value: "sana@fixture.pk" })] });
    expect(await available(c)).toBe(195);
    expect((await creators.profile(c, id)).contacts[0]?.value).toBe("sana@fixture.pk");
    const other = await trialCustomer();
    expect((await creators.profile(other, id)).contacts[0]?.value).toBeNull();
  });

  it("charges once for 10 simultaneous reveals", async () => {
    const c = await trialCustomer();
    const id = await addCreator(db, { contacts: emails });
    const results = await Promise.all(Array.from({ length: 10 }, () => creators.reveal(c, id, 5)));
    expect(results.filter((r) => r.charged)).toHaveLength(1);
    expect(await available(c)).toBe(195);
  });

  it("refuses possible minors, creators without contacts and a changed price, charging nothing", async () => {
    const c = await trialCustomer();
    const minor = await addCreator(db, { isMinor: true, contacts: emails });
    const empty = await addCreator(db);
    const normal = await addCreator(db, { contacts: emails });
    await expect(creators.reveal(c, minor, 5)).rejects.toMatchObject({ code: "FORBIDDEN", details: { reason: "minor_protected" } });
    await expect(creators.reveal(c, empty, 5)).rejects.toMatchObject({ code: "CONFLICT", details: { reason: "no_contacts" } });
    await expect(creators.reveal(c, normal, 3)).rejects.toMatchObject({ code: "CONFLICT", details: { confirmedCost: 3, currentCost: 5 } });
    expect(await available(c)).toBe(200);
    const reveals = await ownerQuery<{ n: number }>(`select count(*)::int n from wp.contact_reveals`);
    expect(reveals[0]?.n).toBe(0);
  });
});

// Owner master directive 2026-11-03 (Part 6): reassessment needs no niche, costs nothing and starts no discovery run.
describe("reassess a creator", () => {
  it("queues a reassessment from stored data, free, without a niche; a hidden creator answers like an unknown id", async () => {
    const c = await trialCustomer();
    const id = await addCreator(db, { niches: [] });
    const before = await available(c);
    expect(await creators.reassess(c, id)).toEqual({ status: "queued" });
    expect(await available(c)).toBe(before);
    // Shared record: a second request within 24 hours (any team) queues nothing.
    expect(await creators.reassess(await trialCustomer(), id)).toEqual({ status: "recent" });
    const events = await ownerQuery<{ event_type: string }>(`select event_type from platform.outbox where aggregate_id = '${id}' and event_type like 'creator.assessment%' or (aggregate_id = '${id}' and event_type like 'discovery%')`);
    expect(events.map((e) => e.event_type)).toEqual(["creator.assessment_requested"]);
    const abroad = await addCreator(db, { confirmedCountry: null, country: null, profiles: [{ bio: "Food reviews, based in Dubai, UAE" }] });
    await ownerQuery(`update gcp.creator_profiles set country_status = 'foreign', country = 'AE' where creator_id = '${abroad}'`);
    await expect(creators.reassess(c, abroad)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
