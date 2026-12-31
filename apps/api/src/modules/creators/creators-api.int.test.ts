import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@mushin/core";
import { createTestDatabase, resetTables } from "@mushin/db/testing";
import { MockLlm, MockPayments, testSearchIndex, UnavailableSearchIndex, type SearchIndex } from "@mushin/integrations";
import { createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createIdentityModule } from "../identity/index";
import { createPlatformModule } from "../platform/index";
import { createCreatorIndexer, createCreatorsModule, createCreatorsService } from "./index";
import { addCreator, TEST_KEY } from "./test-fixtures";

const db = createTestDatabase();
const index = testSearchIndex();
const logger = createLogger({ level: "silent" });
beforeAll(() => index.ensureSettings());
afterAll(async () => {
  await index.drop();
  await db.close();
});
beforeEach(async () => {
  await resetTables();
  await index.remove([...(await index.listIds()).keys()]);
});

async function setup(o: { index?: SearchIndex; aiLimit?: number; lookupLimit?: number } = {}) {
  const payments = new MockPayments({ webhookSecret: "h".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
  const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
  const identity = createIdentityModule({ db, autoTrial: billing.startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const big = { limit: 1000, windowSeconds: 60 };
  const limiter = new MemoryRateLimiter({ ip: big, user: big, auth: big, ai: { limit: o.aiLimit ?? 1000, windowSeconds: 60 }, lookup: { limit: o.lookupLimit ?? 1000, windowSeconds: 60 }, jobs: big, workspaceJobs: big, callback: big, claim: { limit: 1000, windowSeconds: 3600 }, verify: { limit: 1000, windowSeconds: 3600 } });
  const llm = new MockLlm(() => ({ niches: ["Bridal"], creatorCity: "Lahore" }));
  const service = createCreatorsService({ contactReveal: true, db, index: o.index ?? index, llm, billing, encryptionKey: TEST_KEY, logger });
  const iss = await createTestIssuer();
  const app = await buildTestApp({
    guards: {
      customer: createCustomerGuard({ verify: createCustomerTokenVerifier(iss), resolveTenant: identity.resolveTenant, limiter }),
      idempotent: platform.requireIdempotencyKey,
    },
    modules: [platform.module, identity.module, createCreatorsModule({ service, limiter })],
  });
  const token = await iss.sign({ sub: randomUUID(), email: `owner-${randomUUID().slice(0, 8)}@mushin.pk`, fullName: "Owner" });
  return { app, auth: { authorization: `Bearer ${token}` } };
}

describe("creators API", () => {
  it("requires sign-in", async () => {
    const { app } = await setup();
    expect((await app.inject({ method: "POST", url: "/v1/search", payload: { filters: {} } })).statusCode).toBe(401);
  });

  it("searches, opens a profile and reveals contacts once per Idempotency-Key", async () => {
    const id = await addCreator(db, { displayName: "Sana Bridal", contacts: [{ kind: "email", value: "sana@fixture.pk", trust: "verified", source: "bio" }] });
    await createCreatorIndexer({ db, index, logger }).sync([id]);
    const { app, auth } = await setup();
    const search = await app.inject({ method: "POST", url: "/v1/search", headers: auth, payload: { text: "Sana", filters: { niches: ["Bridal"] }, confirmedCost: 50 } });
    expect(search.statusCode).toBe(200);
    expect(search.json()).toMatchObject({ results: [{ id, displayName: "Sana Bridal" }], fewResults: true, charged: true, creditsCharged: 50 });
    // The same search again (e.g. a refetch) is free.
    const again = await app.inject({ method: "POST", url: "/v1/search", headers: auth, payload: { text: " sana ", filters: { niches: ["Bridal"] }, confirmedCost: 50 } });
    expect(again.json()).toMatchObject({ charged: false, creditsCharged: 0 });
    expect((await app.inject({ method: "GET", url: `/v1/creators/${id}`, headers: auth })).json()).toMatchObject({ revealed: false, revealCost: 5 });
    expect((await app.inject({ method: "POST", url: `/v1/creators/${id}/reveal`, headers: auth, payload: { confirmedCost: 5 } })).statusCode).toBe(400);
    const key = { ...auth, "idempotency-key": "reveal-1" };
    const first = await app.inject({ method: "POST", url: `/v1/creators/${id}/reveal`, headers: key, payload: { confirmedCost: 5 } });
    const replay = await app.inject({ method: "POST", url: `/v1/creators/${id}/reveal`, headers: key, payload: { confirmedCost: 5 } });
    expect(first.json()).toEqual({ contacts: [expect.objectContaining({ value: "sana@fixture.pk" })], charged: true });
    expect(replay.json()).toEqual(first.json());
  });

  // Security hardening 2026-11-03: the free lookup cannot be used to page the catalogue out unpaid.
  it("rate-limits the free creator lookup per user", async () => {
    const { app, auth } = await setup({ lookupLimit: 2 });
    for (let i = 0; i < 2; i++) expect((await app.inject({ method: "GET", url: `/v1/creators/lookup?q=sana${i}`, headers: auth })).statusCode).toBe(200);
    const limited = await app.inject({ method: "GET", url: "/v1/creators/lookup?q=sana", headers: auth });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();
  });

  // Master prompt §13: a follow-up refines the search on screen; the mock AI reads only the new words.
  it("reads a follow-up as a refinement of the current search and says what it kept", async () => {
    const { app, auth } = await setup();
    const previous = { text: "bridal creators", filters: { platform: "instagram", niches: ["Bridal"], hasContact: true } };
    const r = (await app.inject({ method: "POST", url: "/v1/search/interpret", headers: auth, payload: { text: "in Lahore", previous } })).json();
    expect(r.chips).toMatchObject({ platform: "instagram", niches: ["Bridal"], creatorCity: "Lahore", hasContact: true });
    expect(r.followUp).toMatchObject({ mode: "refine", text: "bridal creators", kept: ["platform"] });
    expect(r.understood.basis).toMatchObject({ platform: "kept", creatorCity: "stated" });
    // Without a current search nothing is carried over.
    expect((await app.inject({ method: "POST", url: "/v1/search/interpret", headers: auth, payload: { text: "in Lahore" } })).json()).toMatchObject({ followUp: null });
    expect((await app.inject({ method: "POST", url: "/v1/search/interpret", headers: auth, payload: { text: "x", previous: { text: "y", filters: { followersMin: -1 } } } })).statusCode).toBe(400);
  });

  it("validates filters, rate-limits interpretation and reports search outages as 503", async () => {
    const { app, auth } = await setup({ aiLimit: 2 });
    expect((await app.inject({ method: "POST", url: "/v1/search", headers: auth, payload: { filters: { followersMin: 10, followersMax: 1 }, confirmedCost: 50 } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/search", headers: auth, payload: { filters: {} } })).statusCode).toBe(400); // no confirmed price
    for (let i = 0; i < 2; i++) {
      const ok = await app.inject({ method: "POST", url: "/v1/search/interpret", headers: auth, payload: { text: "bridal Lahore" } });
      expect(ok.json()).toMatchObject({ chips: { niches: ["Bridal"], creatorCity: "Lahore" } });
    }
    const limited = await app.inject({ method: "POST", url: "/v1/search/interpret", headers: auth, payload: { text: "bridal Lahore" } });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();
    const down = await setup({ index: new UnavailableSearchIndex() });
    const r = await down.app.inject({ method: "POST", url: "/v1/search", headers: down.auth, payload: { filters: {}, confirmedCost: 50 } });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ error: { code: "PROVIDER_UNAVAILABLE" } });
  });

  it("saves and deletes searches, and rejects a malformed id", async () => {
    const { app, auth } = await setup();
    const saved = await app.inject({ method: "POST", url: "/v1/search/saved", headers: auth, payload: { name: "Bridal", filters: { niches: ["Bridal"] } } });
    expect(saved.statusCode).toBe(201);
    const id = (saved.json() as { id: string }).id;
    expect((await app.inject({ method: "GET", url: "/v1/search/saved", headers: auth })).json()).toMatchObject({ searches: [{ id, name: "Bridal" }] });
    expect((await app.inject({ method: "DELETE", url: `/v1/search/saved/${id}`, headers: auth })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/v1/creators/not-a-uuid", headers: auth })).statusCode).toBe(400);
  });
});
