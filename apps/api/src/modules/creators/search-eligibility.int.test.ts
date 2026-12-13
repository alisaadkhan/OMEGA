import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { searchFiltersSchema } from "@mushin/contracts";
import { createTestDatabase, createTestWorkspace, ownerQuery, pinActionCosts, resetTables } from "@mushin/db/testing";
import { MockLlm, MockPayments, UnavailableSearchIndex } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createCreatorIndexer } from "./indexer";
import { createPostgresCatalogSearch } from "./postgres-search";
import { createCreatorsService } from "./service";
import { addCreator as addFixture, fixtureEmail, TEST_KEY } from "./test-fixtures";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
const creators = createCreatorsService({ db, index: new UnavailableSearchIndex(), nativeSearch: createPostgresCatalogSearch(db), llm: new MockLlm(() => ({})), billing, encryptionKey: TEST_KEY, logger });
const indexer = createCreatorIndexer({ db, index: null, logger });
const addCreator = (over: Parameters<typeof addFixture>[1] = {}) => addFixture(db, { contacts: fixtureEmail(), ...over });
beforeEach(resetTables);
afterAll(async () => { await restorePrices(); await db.close(); });
let restorePrices: () => Promise<void> = async () => {};

async function customer(): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, role: "owner", requestId: `search-gate-${randomUUID().slice(0, 8)}` };
}

// Pin search to zero-cost synthetic runs; these tests assert the customer visibility boundary only.
beforeAll(async () => { restorePrices = await pinActionCosts({ search_existing: 0 }); });

describe("complete creator search gate", () => {
  it("excludes missing, placeholder or suppressed email, niche, country, count and proven classification from search totals", async () => {
    const good = await addCreator({ displayName: "Complete Nano", profiles: [{ followers: 9_000 }] });
    const noEmail = await addFixture(db, { contacts: [], displayName: "No Email" });
    const placeholderEmail = await addCreator({ displayName: "Placeholder Email", contacts: [{ kind: "email", value: "fake@example.invalid", trust: "unverified", source: "bio" }] });
    const noNiche = await addCreator({ displayName: "No Niche" });
    const noCountry = await addCreator({ displayName: "No Country" });
    const noCount = await addCreator({ displayName: "No Count", profiles: [{ followers: 0 }] });
    const unknownType = await addCreator({ displayName: "Unknown Type", accountType: "UNKNOWN" });
    await ownerQuery(`update gcp.creators set niche_main = null where id = '${noNiche}'`);
    await ownerQuery(`update gcp.creators set country = null, country_source = null where id = '${noCountry}'`);
    await ownerQuery(`update gcp.creator_profiles set country = null, country_source = null, country_status = 'unknown' where creator_id = '${noCountry}'`);
    await ownerQuery(`update gcp.creators set account_type = 'UNKNOWN', account_type_confidence = null where id = '${unknownType}'`);
    await indexer.sync([good, noEmail, placeholderEmail, noNiche, noCountry, noCount, unknownType]);

    const out = await creators.search(await customer(), { text: "", filters: searchFiltersSchema.parse({}), confirmedCost: 0 });
    expect(out.results.map((r) => r.id)).toEqual([good]);
    expect(out.total).toBe(1);
    expect(out.results[0]).toMatchObject({ creatorTier: "nano", provenCreator: true, approachable: true });
  });

  it("unlocks a creator on the next index update after missing fields are enriched", async () => {
    const id = await addCreator({ displayName: "Newly Complete", country: null, confirmedCountry: null });
    await indexer.sync([id]);
    const c = await customer();
    expect((await creators.search(c, { text: "", filters: searchFiltersSchema.parse({}), confirmedCost: 0 })).total).toBe(0);
    await ownerQuery(`update gcp.creators set country = 'PK', country_source = 'creator_stated' where id = '${id}'`);
    await indexer.sync([id]);
    expect((await creators.search(c, { text: "", filters: searchFiltersSchema.parse({}), confirmedCost: 0 })).results.map((r) => r.id)).toEqual([id]);
  });

  it("excludes a contact after its email hash is suppressed", async () => {
    const id = await addCreator({ displayName: "Suppressed Email" });
    const [row] = await ownerQuery<{ value_hash: string }>(`select value_hash from gcp.creator_contacts where creator_id = '${id}' and kind = 'email'`);
    await ownerQuery(`insert into platform.email_suppressions (recipient_hash, reason) values ('${row?.value_hash}', 'unsubscribed')`);
    await indexer.sync([id]);
    expect((await creators.search(await customer(), { text: "", filters: searchFiltersSchema.parse({}), confirmedCost: 0 })).total).toBe(0);
  });
});
