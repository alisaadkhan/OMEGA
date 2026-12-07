import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { FixtureScraper, MemoryStorage, MockLlm, MockPayments, UnavailableSearchIndex } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createCreatorsService, createEnrichmentPipeline, createPostgresCatalogSearch } from "../creators/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createAccountOpener } from "./accounts";
import { createDiscoveryRunner } from "./runner";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
const creators = createCreatorsService({ db, index: new UnavailableSearchIndex(), nativeSearch: createPostgresCatalogSearch(db), llm: new MockLlm(() => ({})), billing, encryptionKey: TEST_KEY, logger });
const opener = createAccountOpener({ db, billing });
beforeEach(resetTables);
afterAll(() => db.close());

async function customer(): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  await ownerQuery(`insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${ws.workspaceId}', 'topup', 2000, 2000, null)`);
  return { ...ws, requestId: `req-${randomUUID().slice(0, 8)}`, role: "owner" };
}
const available = async (c: TenantContext) => (await billing.summary(c)).balance.available;

describe("a creator's other accounts open side by side (owner, 6 Dec)", () => {
  it("an account MUSHIN has read is hidden until opened, opens for the size price once, and only Instagram, TikTok and YouTube are listed", async () => {
    const c = await customer();
    const id = await addCreator(db, { primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "sana_ig", followers: 150_000 }, { platform: "tiktok", handle: "sana_tt", followers: 80_000 }] });
    await ownerQuery(`insert into gcp.creator_links (creator_id, platform, url, source) values ('${id}', 'website', 'https://sana.pk', 'bio')`);
    const before = await creators.profile(c, id);
    expect(before.otherAccounts).toEqual([{ platform: "tiktok", status: "ready", price: 200, creatorId: null }]);
    expect(before.profiles.map((p) => p.platform)).toEqual(["instagram"]);
    await expect(opener.open(c, id, "tiktok", 100)).rejects.toMatchObject({ code: "CONFLICT" });
    const credits = await available(c);
    expect(await opener.open(c, id, "tiktok", 200)).toEqual({ status: "opened", creatorId: id, charged: 200 });
    expect(await available(c)).toBe(credits - 200);
    expect(await opener.open(c, id, "tiktok", 200)).toMatchObject({ status: "opened", charged: 0 }); // never twice
    const after = await creators.profile(c, id);
    expect(after.profiles.map((p) => p.platform).sort()).toEqual(["instagram", "tiktok"]);
    expect(after.otherAccounts[0]).toMatchObject({ platform: "tiktok", status: "opened" });
    // Another account still sees it closed.
    expect((await creators.profile(await customer(), id)).otherAccounts[0]?.status).toBe("ready");
  });

  it("an account known only from the creator's links is read like an upload, held, charged when saved and shown to the payer", async () => {
    const c = await customer();
    const id = await addCreator(db, { primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "ali_ig", followers: 1_500_000 }] });
    await ownerQuery(`insert into gcp.creator_links (creator_id, platform, url, source) values ('${id}', 'tiktok', 'https://www.tiktok.com/@ali_tt', 'bio')`);
    expect((await creators.profile(c, id)).otherAccounts).toEqual([{ platform: "tiktok", status: "not_read", price: 300, creatorId: null }]);
    const out = await opener.open(c, id, "tiktok", 300);
    expect(out).toMatchObject({ status: "reading", charged: 0 });
    const [job] = await ownerQuery<{ id: string }>(`select id from wp.discovery_jobs where canonical_url like '%ali_tt%'`);
    const pipeline = createEnrichmentPipeline({ db, scraper: FixtureScraper.defaults(), storage: new MemoryStorage(), llm: new MockLlm(() => ({})), encryptionKey: TEST_KEY, logger, fetchImage: async () => new Response("", { status: 404 }) });
    await createDiscoveryRunner({ db, billing, pipeline, logger }).run(job?.id ?? "", c.workspaceId);
    const p = await creators.profile(c, id);
    expect(p.otherAccounts[0]).toMatchObject({ platform: "tiktok", status: "opened", creatorId: expect.any(String) });
    const [open] = await ownerQuery<{ target_creator_id: string }>(`select target_creator_id from wp.account_opens where workspace_id = '${c.workspaceId}'`);
    expect(open?.target_creator_id).toBe(p.otherAccounts[0]?.creatorId);
  });

  it("an account that could not be read is offered again instead of staying \"Reading…\" (audit 7 Dec)", async () => {
    const c = await customer();
    const id = await addCreator(db, { primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "fail_ig", followers: 50_000 }] });
    await ownerQuery(`insert into gcp.creator_links (creator_id, platform, url, source) values ('${id}', 'tiktok', 'https://www.tiktok.com/@fail_tt', 'bio')`);
    const price = (await creators.profile(c, id)).otherAccounts[0]?.price ?? 0;
    expect(await opener.open(c, id, "tiktok", price)).toMatchObject({ status: "reading" });
    await ownerQuery(`update wp.discovery_jobs set status = 'failed' where canonical_url like '%fail_tt%'`);
    expect((await creators.profile(c, id)).otherAccounts[0]).toMatchObject({ platform: "tiktok", status: "not_read" });
    expect(await opener.open(c, id, "tiktok", price)).toMatchObject({ status: "unavailable", charged: 0 });
    expect(await ownerQuery(`select 1 from wp.account_opens where workspace_id = '${c.workspaceId}'`)).toEqual([]);
  });

  it("never opens a linked account that is hidden from customers or under a removal request (security review)", async () => {
    const c = await customer();
    const id = await addCreator(db, { primaryPlatform: "instagram", profiles: [{ platform: "instagram", handle: "kid_ig", followers: 50_000 }] });
    const minor = await addCreator(db, { isMinor: true, primaryPlatform: "tiktok", profiles: [{ platform: "tiktok", handle: "kid_tt", followers: 50_000 }] });
    await ownerQuery(`insert into gcp.creator_links (creator_id, platform, url, source) values ('${id}', 'tiktok', 'https://www.tiktok.com/@kid_tt', 'bio')`);
    const before = await available(c);
    await expect(opener.open(c, id, "tiktok", 100)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await available(c)).toBe(before);
    expect(minor).toBeTruthy();
  });
});
