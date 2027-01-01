import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { FixtureScraper, MemoryStorage, MockLlm, MockPayments } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createEnrichmentPipeline, lockedForWorkspace } from "../creators/index";
import { addCreator, fixtureEmail, TEST_KEY } from "../creators/test-fixtures";
import { createDiscoveryRunner } from "./runner";
import { createDiscoveryService } from "./service";
import { isVisibleCreator } from "../creators/index";
import { createUploadService, readLine } from "./uploads";

// Owner, 29 Nov: upload a small file of creators from Search; each creator found costs the upload price, joins the
// catalogue and is always shown to the uploader. "Was this contact right?" after reaching out.
const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "u".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
beforeEach(async () => {
  await resetTables();
  // Cheap in tests so a trial's credits cover several creators; the shipped price is 200.
  await ownerQuery(`update platform.credit_action_costs set credits = 20 where action = 'upload_creator'`);
});
afterAll(async () => {
  // The price lives in a settings table resetTables keeps: put the shipped price back for the other test files.
  await ownerQuery(`update platform.credit_action_costs set credits = 200 where action = 'upload_creator'`);
  await db.close();
});

async function customer(): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, requestId: `req-${randomUUID().slice(0, 8)}`, role: "owner" };
}
const balance = async (c: TenantContext) => (await billing.summary(c)).balance;
const llm = () => new MockLlm(() => ({ verdict: null, score: null, evidence: [], watchOuts: [], audience: { age: [], gender: null, cities: [], countries: [] }, niches: [], creatorCity: null, creatorCountry: null, minorSigns: { likely: false, reason: "" } }));
const runner = () =>
  createDiscoveryRunner({ db, billing, logger, pipeline: createEnrichmentPipeline({ db, scraper: FixtureScraper.defaults(), storage: new MemoryStorage(), llm: llm(), encryptionKey: TEST_KEY, logger, fetchImage: async () => new Response("", { status: 404 }) }) });

describe("reading an upload file", () => {
  it("takes profile links and usernames (on the chosen platform), the first cell of a CSV row, and refuses the rest", () => {
    expect(readLine("https://www.instagram.com/Sana.Cooks/", "tiktok")).toEqual({ platform: "instagram", canonicalUrl: "https://instagram.com/sana.cooks", handle: "sana.cooks" });
    expect(readLine("@ali_travels", "tiktok")).toEqual({ platform: "tiktok", canonicalUrl: "https://tiktok.com/@ali_travels", handle: "ali_travels" });
    expect(readLine("techwithhamza,Tech,PK", "youtube")).toEqual({ platform: "youtube", canonicalUrl: "https://youtube.com/@techwithhamza", handle: "techwithhamza" });
    expect(readLine('"instagram.com/coke_studio"', "instagram")?.canonicalUrl).toBe("https://instagram.com/coke_studio");
    for (const bad of ["", "hello world", "https://example.com/x", "instagram.com/explore"]) expect(readLine(bad, "instagram")).toBeNull();
  });
});

describe("creator uploads", () => {
  it("previews the file without charging: ready, invalid and repeated lines, and the price per creator", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    const p = await svc.preview(c, { lines: ["sana.cooks", "not a link!", "https://instagram.com/sana.cooks", "ali_travels"], platform: "instagram" });
    expect(p.rows.map((r) => r.status)).toEqual(["ready", "invalid", "repeat", "ready"]);
    expect(p).toMatchObject({ costEach: 20, ready: 2 });
    expect(await balance(c)).toMatchObject({ reserved: 0 });
  });

  it("charges a creator MUSHIN already has at once and always shows it to the uploader, even one the catalogue rules hide", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    const id = await addCreator(db, { displayName: "Dubai Chef", profiles: [{ platform: "instagram", handle: "dubai_chef" }] });
    await ownerQuery(`update gcp.creator_profiles set country_status = 'foreign', country = 'AE' where creator_id = '${id}'`);
    const before = (await balance(c)).available;
    const out = await svc.upload(c, { lines: ["dubai_chef"], platform: "instagram", confirmedCostEach: 20 });
    expect(out).toMatchObject({ creditsCharged: 20, creditsHeld: 0, rows: [{ status: "added", creatorId: id }] });
    expect((await balance(c)).available).toBe(before - 20);
    expect((await svc.mine(c)).creators.map((x) => x.id)).toEqual([id]);
    expect(await db.withTenant(c, (tx) => lockedForWorkspace(tx, id, new Date()))).toBe(false);
    // Uploading it again charges nothing; another account does not see it through this upload.
    expect(await svc.upload(c, { lines: ["instagram.com/dubai_chef"], platform: "instagram", confirmedCostEach: 20 })).toMatchObject({ creditsCharged: 0, rows: [{ status: "added" }] });
    expect((await svc.mine(await customer())).creators).toEqual([]);
    // Owner, 7 Dec: "Your creators" shows the same cards as Search, once per creator, and leaves out accounts only opened.
    expect((await svc.mine(c)).cards.map((x) => x.id)).toEqual([id]);
    const opened = await addCreator(db, { displayName: "Opened Only", profiles: [{ platform: "youtube", handle: "opened_only" }] });
    await ownerQuery(`insert into wp.creator_uploads (workspace_id, created_by, input, platform, canonical_url, creator_id) values ('${c.workspaceId}', '${c.userId}', 'linked account', 'youtube', 'https://youtube.com/@opened_only', '${opened}')`);
    expect((await svc.mine(c)).cards.map((x) => x.id)).toEqual([id]);
  });

  it("tells the uploader whether each added creator is in general search yet, and what keeps it out (1 Jan)", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    const ready = await addCreator(db, { displayName: "Ready One", contacts: fixtureEmail(), profiles: [{ platform: "instagram", handle: "ready_one" }] });
    const noEmail = await addCreator(db, { displayName: "No Email", contacts: [], profiles: [{ platform: "instagram", handle: "no_email_one" }] });
    await svc.upload(c, { lines: ["ready_one", "no_email_one"], platform: "instagram", confirmedCostEach: 20 });
    const by = new Map((await svc.mine(c)).creators.map((x) => [x.id, x]));
    const gate = async (id: string) => (await ownerQuery<{ ok: boolean }>(`select platform.creator_is_search_eligible('${id}') ok`))[0]?.ok;
    // The status is the search gate itself, and the reasons say why not.
    expect(by.get(ready)?.inSearch).toBe(await gate(ready));
    expect(by.get(ready)?.notInSearch?.length === 0).toBe(by.get(ready)?.inSearch);
    expect(by.get(noEmail)).toMatchObject({ inSearch: false });
    expect(by.get(noEmail)?.notInSearch).toContain("email");
    expect(by.get(ready)?.notInSearch).not.toContain("email");
  });

  it("keeps creators based in other countries out of general search, but keeps the Pakistani diaspora (0166, 1 Jan)", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    const pk = await addCreator(db, { displayName: "Lahore Cook", contacts: fixtureEmail(), profiles: [{ platform: "instagram", handle: "lahore_cook" }] });
    const foreign = await addCreator(db, { displayName: "Delhi Cook", contacts: fixtureEmail(), profiles: [{ platform: "instagram", handle: "delhi_cook", bio: "Home cook in Delhi" }] });
    const abroad = await addCreator(db, { displayName: "Dubai Cook", contacts: fixtureEmail(), profiles: [{ platform: "instagram", handle: "dubai_cook", bio: "Proud Pakistani in Dubai" }] });
    await ownerQuery(`update gcp.creators set country = null, country_source = null where id in ('${foreign}', '${abroad}')`);
    await ownerQuery(`update gcp.creator_profiles set country_status = 'foreign', country = 'IN', country_source = 'creator_stated' where creator_id = '${foreign}'`);
    await ownerQuery(`update gcp.creator_profiles set country_status = 'foreign', country = 'AE', country_source = 'creator_stated' where creator_id = '${abroad}'`);
    const gate = async (id: string) => (await ownerQuery<{ ok: boolean }>(`select platform.creator_is_search_eligible('${id}') ok`))[0]?.ok;
    const inPk = await gate(pk);
    expect(await gate(foreign)).toBe(false);
    expect(await gate(abroad)).toBe(inPk);
    await svc.upload(c, { lines: ["delhi_cook", "dubai_cook"], platform: "instagram", confirmedCostEach: 20 });
    const by = new Map((await svc.mine(c)).creators.map((x) => [x.id, x]));
    expect(by.get(foreign)?.notInSearch).toContain("location");
    expect(by.get(abroad)?.notInSearch).not.toContain("location");
    expect(inPk).toBe(true);
  });

  it("holds the price for a new creator, fetches and checks it, then charges it and shows it; a changed price is refused", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    await expect(svc.upload(c, { lines: ["coke_studio"], platform: "instagram", confirmedCostEach: 5 })).rejects.toMatchObject({ code: "CONFLICT" });
    const out = await svc.upload(c, { lines: ["coke_studio"], platform: "instagram", confirmedCostEach: 20 });
    expect(out).toMatchObject({ creditsCharged: 0, creditsHeld: 20, rows: [{ status: "fetching" }] });
    expect((await svc.mine(c)).fetching).toEqual([{ input: "coke_studio", platform: "instagram", status: "fetching" }]);
    const [job] = await ownerQuery<{ id: string }>(`select id from wp.discovery_jobs where canonical_url = 'https://instagram.com/coke_studio'`);
    await runner().run(job?.id as string, c.workspaceId);
    const mine = await svc.mine(c);
    expect(mine.fetching).toEqual([]);
    expect(mine.creators.map((x) => x.handle)).toEqual(["coke_studio"]);
    expect(await balance(c)).toMatchObject({ reserved: 0 });
    const [charged] = await ownerQuery<{ n: number }>(`select credits_charged n from wp.discovery_jobs where id = '${job?.id}'`);
    expect(charged?.n).toBe(20);
  });

  it("a creator an upload brings into MUSHIN is the uploader's alone for 90 days (owner, 6 Dec)", async () => {
    const a = await customer();
    const svc = createUploadService({ db, billing });
    await svc.upload(a, { lines: ["coke_studio"], platform: "instagram", confirmedCostEach: 20 });
    const [job] = await ownerQuery<{ id: string }>(`select id from wp.discovery_jobs where canonical_url = 'https://instagram.com/coke_studio'`);
    await runner().run(job?.id as string, a.workspaceId);
    const [row] = await ownerQuery<{ id: string; exclusive_workspace_id: string }>(`select id, exclusive_workspace_id from gcp.creators where primary_handle = 'coke_studio'`);
    expect(row?.exclusive_workspace_id).toBe(a.workspaceId);
    const id = row?.id as string;
    const b = await customer();
    const seen = (c: typeof a) => db.withTenant(c, (tx) => isVisibleCreator(tx, id));
    expect(await seen(a)).toBe(true);
    expect(await seen(b)).toBe(false);
    await ownerQuery(`update gcp.creators set exclusive_until = now() - interval '1 minute' where id = '${id}'`);
    expect(await seen(b)).toBe(true);
  });

  it("never rides on a cheaper add-by-link job already fetching the same creator (security review)", async () => {
    const c = await customer();
    const discovery = createDiscoveryService({ db, billing });
    await discovery.start(c, { kind: "add_by_url", url: "https://instagram.com/coke_studio", confirmedCost: 50 });
    const svc = createUploadService({ db, billing });
    expect(await svc.upload(c, { lines: ["coke_studio"], platform: "instagram", confirmedCostEach: 20 })).toMatchObject({ creditsHeld: 0, rows: [{ status: "unavailable" }] });
    expect(await ownerQuery(`select 1 from wp.creator_uploads`)).toEqual([]);
  });

  it("a creator the job finds hidden from customers (a possible minor) is not shown to the uploader and not charged (security review)", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    await svc.upload(c, { lines: ["coke_studio"], platform: "instagram", confirmedCostEach: 20 });
    const [job] = await ownerQuery<{ id: string }>(`select id from wp.discovery_jobs where canonical_url = 'https://instagram.com/coke_studio'`);
    // While the job waits, the same creator reaches the catalogue flagged as a possible minor.
    const id = await addCreator(db, { displayName: "Coke Studio", profiles: [{ platform: "instagram", handle: "coke_studio" }] });
    await ownerQuery(`update gcp.creators set is_minor = true, minor_reason = 'test' where id = '${id}'`);
    await runner().run(job?.id as string, c.workspaceId);
    const mine = await svc.mine(c);
    expect(mine.creators).toEqual([]);
    expect(await balance(c)).toMatchObject({ reserved: 0 });
    expect((await ownerQuery<{ n: number }>(`select credits_charged n from wp.discovery_jobs where id = '${job?.id}'`))[0]?.n).toBe(0);
    expect(await ownerQuery(`select creator_id from wp.creator_uploads`)).toEqual([{ creator_id: null }]);
  });

  it("starts nothing and holds nothing for new creators while the fetching service is down", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing, workerAvailable: async () => false });
    const out = await svc.upload(c, { lines: ["coke_studio"], platform: "instagram", confirmedCostEach: 20 });
    expect(out).toMatchObject({ creditsCharged: 0, creditsHeld: 0, rows: [{ status: "unavailable" }] });
    expect(await ownerQuery(`select 1 from wp.discovery_jobs`)).toEqual([]);
  });
});

describe("was this contact right?", () => {
  it("yes confirms the revealed contact as verified; no sends the creator to staff; only after a reveal", async () => {
    const c = await customer();
    const svc = createUploadService({ db, billing });
    const id = await addCreator(db, { displayName: "Hira Styles" });
    await ownerQuery(`insert into gcp.creator_contacts (creator_id, kind, value_encrypted, value_hash, masked, trust, source, status)
      values ('${id}', 'email', '\\x00', '${"a".repeat(64)}', 'h***@gmail.com', 'likely', 'bio', 'unverified')`);
    await expect(svc.contactFeedback(c, id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await ownerQuery(`insert into wp.contact_reveals (workspace_id, creator_id, revealed_by) values ('${c.workspaceId}', '${id}', '${c.userId}')`);
    expect(await svc.contactFeedback(c, id, true)).toEqual({ correct: true, confirmed: 1 });
    expect(await ownerQuery(`select status, trust from gcp.creator_contacts where creator_id = '${id}' and kind = 'email'`)).toEqual([{ status: "verified", trust: "verified" }]);
    // A contact found after the reveal was never shown to this account: a later "yes" leaves it alone.
    await ownerQuery(`insert into gcp.creator_contacts (creator_id, kind, value_encrypted, value_hash, masked, trust, source, status, first_seen_at)
      values ('${id}', 'phone', '\\x00', '${"b".repeat(64)}', '+92***', 'likely', 'bio', 'unverified', now() + interval '1 hour')`);
    expect(await svc.contactFeedback(c, id, true)).toEqual({ correct: true, confirmed: 1 });
    expect(await svc.contactFeedback(c, id, false)).toEqual({ correct: false, confirmed: 0 });
    expect(await ownerQuery<{ ids: string[] }>(`select platform.staff_wrong_contact_ids() ids`)).toEqual([{ ids: [id] }]);
  });
});
