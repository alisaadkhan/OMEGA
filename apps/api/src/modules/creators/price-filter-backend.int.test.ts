import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { searchRequestSchema } from "@mushin/contracts";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockLlm, MockPayments, UnavailableSearchIndex, type SearchIndex } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createPostgresCatalogSearch } from "./postgres-search";
import { isIndexable, toDocument } from "./projection";
import * as repo from "./repository";
import { createCreatorsService } from "./service";
import { addCreator, fixtureEmail, TEST_KEY } from "./test-fixtures";

// FUNC-001 (25 Dec): Meilisearch documents carry no price, so with Meilisearch as the backend a price range used to be
// ignored and creators outside it were shown. A price-filtered search now goes to the PostgreSQL projection.
const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
let meiliCalls = 0;
/** Meilisearch as the configured backend; it answers (with every creator) only if the router asks it. */
const meili = new Proxy(new UnavailableSearchIndex(), {
  get(target, prop, receiver) {
    if (prop === "search") return async () => { meiliCalls++; return { hits: [], total: 0 }; };
    return Reflect.get(target, prop, receiver);
  },
}) as SearchIndex;
const base = { db, index: meili, llm: new MockLlm(() => ({})), billing, encryptionKey: TEST_KEY, logger };
const withFallback = createCreatorsService({ ...base, fallbackSearch: createPostgresCatalogSearch(db) });
const withoutFallback = createCreatorsService(base);
const req = (filters: Record<string, unknown>) => searchRequestSchema.parse({ text: "bridal", filters, confirmedCost: 50 });

afterAll(() => db.close());
let cheap = "";
let dear = "";
beforeEach(async () => {
  await resetTables();
  meiliCalls = 0;
  cheap = await addCreator(db, { displayName: "Sana Bridal", niches: ["Bridal"], contacts: fixtureEmail() });
  dear = await addCreator(db, { displayName: "Hira Bridal", niches: ["Bridal"], contacts: fixtureEmail() });
  await ownerQuery(`update gcp.creators set rate_per_video_pkr = case id when '${cheap}' then 20000 else 90000 end where id in ('${cheap}', '${dear}')`);
  const docs = (await db.withSystem((tx) => repo.indexRows(tx, [cheap, dear]))).filter(isIndexable).map(toDocument);
  await db.withSystem((tx) => repo.upsertPostgresSearchDocuments(tx, docs));
});

async function customer(): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, requestId: "req-price-filter", role: "owner" };
}

describe("price filter with Meilisearch as the backend (FUNC-001)", () => {
  it("answers a price range from PostgreSQL, so creators outside the range are never shown", async () => {
    const r = await withFallback.search(await customer(), req({ rateMaxPkr: 50_000 }));
    expect(r.results.map((x) => x.displayName)).toEqual(["Sana Bridal"]);
    expect(meiliCalls).toBe(0);
  });

  it("still uses Meilisearch for a search without a price range", async () => {
    await withFallback.search(await customer(), req({}));
    expect(meiliCalls).toBe(1);
  });

  it("refuses a price range it cannot honour instead of ignoring it, and charges nothing", async () => {
    const c = await customer();
    const before = (await billing.summary(c)).balance.available;
    await expect(withoutFallback.search(c, req({ rateMinPkr: 50_000 }))).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(meiliCalls).toBe(0);
    expect((await billing.summary(c)).balance.available).toBe(before);
  });
});

describe("claimed filter and badge (creator portal, Stage 2)", () => {
  async function claimOn(creatorId: string, verify: boolean) {
    const { userId } = await createTestWorkspace();
    const [a] = await ownerQuery<{ id: string }>(`insert into creator.accounts (user_id) values ('${userId}') returning id`);
    const [k] = await ownerQuery<{ id: string }>(`insert into creator.claims (account_id, profile_id) select '${a?.id}', id from gcp.creator_profiles where creator_id = '${creatorId}' limit 1 returning id`);
    if (!verify) return;
    await ownerQuery(`insert into creator.verification_proofs (claim_id, method) values ('${k?.id}', 'tier3c_bio_code')`);
    await ownerQuery(`update creator.claims set state = 'verified_anchor', method = 'tier3c_bio_code' where id = '${k?.id}'`);
  }

  it("marks verified owners on cards and, with the filter, shows only them from PostgreSQL; an unverified claim does not count", async () => {
    await claimOn(cheap, true);
    await claimOn(dear, false);
    const all = await withFallback.search(await customer(), req({ rateMaxPkr: 100_000 }));
    expect(Object.fromEntries(all.results.map((x) => [x.displayName, x.claimed]))).toEqual({ "Sana Bridal": true, "Hira Bridal": false });
    meiliCalls = 0;
    const only = await withFallback.search(await customer(), req({ claimedOnly: true }));
    expect(only.results.map((x) => x.displayName)).toEqual(["Sana Bridal"]);
    expect(meiliCalls).toBe(0);
  });

  it("refuses the claimed filter when PostgreSQL is not available instead of ignoring it", async () => {
    await expect(withoutFallback.search(await customer(), req({ claimedOnly: true }))).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  });
});
