import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { searchRequestSchema } from "@mushin/contracts";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockLlm, MockPayments, UnavailableSearchIndex } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createPostgresCatalogSearch } from "./postgres-search";
import { isIndexable, toDocument } from "./projection";
import * as repo from "./repository";
import { createCreatorsService } from "./service";
import { addCreator, fixtureEmail, TEST_KEY } from "./test-fixtures";

// SEC-001 guard (25 Dec): the catalogue tables have no row-level security, so the visibility rule lives in application
// SQL (CREATOR_VISIBLE). This pins the customer discovery paths (search, name lookup, link lookup) to it: a hidden
// creator, a possible minor and another account's reserved upload are never found, while a visible control creator is.
// Opening a profile by id is deliberately outside this guard: a workspace may still open a creator it already holds.
const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
const creators = createCreatorsService({
  db, index: new UnavailableSearchIndex(), nativeSearch: createPostgresCatalogSearch(db), llm: new MockLlm(() => ({})), billing, encryptionKey: TEST_KEY, logger,
});
const req = (text: string) => searchRequestSchema.parse({ text, filters: {}, confirmedCost: 50 });

afterAll(() => db.close());

type Fixture = { id: string; handle: string };
let fx: Record<"visible" | "hidden" | "minor" | "reserved", Fixture>;
let other: TenantContext;

async function customer(): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  return { ...ws, requestId: "req-visibility-guard", role: "owner" };
}

beforeEach(async () => {
  await resetTables();
  other = await customer();
  const make = async (name: string): Promise<Fixture> => {
    const handle = `guard_${name.toLowerCase()}_${Math.random().toString(36).slice(2, 7)}`;
    const id = await addCreator(db, { displayName: `Guardbridal ${name}`, primaryHandle: handle, contacts: fixtureEmail(), profiles: [{ handle }] });
    return { id, handle };
  };
  fx = { visible: await make("Visible"), hidden: await make("Hidden"), minor: await make("Minor"), reserved: await make("Reserved") };
  await ownerQuery(`update gcp.creators set status = 'hidden' where id = '${fx.hidden.id}'`);
  await ownerQuery(`update gcp.creators set is_minor = true where id = '${fx.minor.id}'`);
  await ownerQuery(`update gcp.creators set exclusive_workspace_id = '${other.workspaceId}', exclusive_until = now() + interval '30 days' where id = '${fx.reserved.id}'`);
  // Index all four as the worker would (the hidden and minor ones are refused by the projection itself).
  const all = Object.values(fx).map((f) => f.id);
  const docs = (await db.withSystem((tx) => repo.indexRows(tx, all))).filter(isIndexable).map(toDocument);
  await db.withSystem((tx) => repo.upsertPostgresSearchDocuments(tx, docs));
});

describe("catalogue visibility guard (SEC-001)", () => {
  it("search finds the visible creator and none of the protected ones", async () => {
    const names = (await creators.search(await customer(), req("Guardbridal"))).results.map((r) => r.displayName);
    expect(names).toContain("Guardbridal Visible");
    expect(names.filter((n) => n !== "Guardbridal Visible")).toEqual([]);
  });

  it("name lookup finds the visible creator and none of the protected ones", async () => {
    const names = (await creators.lookup(await customer(), "Guardbridal")).matches.map((m) => m.displayName);
    expect(names).toContain("Guardbridal Visible");
    expect(names.filter((n) => n !== "Guardbridal Visible")).toEqual([]);
  });

  it("a profile link finds the visible creator and reveals nothing about the protected ones", async () => {
    const c = await customer();
    const byLink = async (f: Fixture) => (await creators.lookup(c, `https://www.instagram.com/${f.handle}/`)).matches.map((m) => m.id);
    expect(await byLink(fx.visible)).toEqual([fx.visible.id]);
    for (const f of [fx.hidden, fx.minor, fx.reserved]) expect(await byLink(f)).toEqual([]);
  });

  it("the account that uploaded the reserved creator still finds it (the 90-day reservation is theirs)", async () => {
    const names = (await creators.lookup(other, "Guardbridal")).matches.map((m) => m.displayName);
    expect(names).toContain("Guardbridal Reserved");
    expect(names).not.toContain("Guardbridal Hidden");
    expect(names).not.toContain("Guardbridal Minor");
  });
});
