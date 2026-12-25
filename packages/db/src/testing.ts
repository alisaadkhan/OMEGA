import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { readCaFile } from "@mushin/core";
import { createDatabase, type Db } from "./database";
import { tlsOptions } from "./tls";

export function testDatabaseUrl(): string {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url) throw new Error("TEST_DATABASE_URL is not set. Integration tests run only against the test database.");
  return assertDisposableTestDatabaseUrl(url);
}

/** Integration setup truncates application schemas, so only a clearly named local disposable DB is accepted. */
export function assertDisposableTestDatabaseUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a valid local disposable PostgreSQL URL.");
  }
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("Integration tests require PostgreSQL; TEST_DATABASE_URL was not accepted.");
  }
  if (!localHosts.has(parsed.hostname) || !/(test|disposable)/i.test(database)) {
    throw new Error("Refusing integration setup: TEST_DATABASE_URL must point to localhost and a database named with 'test' or 'disposable'. The suite truncates application tables.");
  }
  return value;
}

export function testCaPem(): string | null {
  return readCaFile(process.env["TEST_DATABASE_SSL_CA_FILE"]);
}

export function createTestDatabase(): Db {
  return createDatabase(testDatabaseUrl(), { max: 4, applicationName: "mushin-test", caPem: testCaPem() });
}

/** Runs SQL as the database owner (test setup only). */
export async function ownerQuery<T extends Record<string, unknown>>(text: string): Promise<T[]> {
  const url = testDatabaseUrl();
  const sql = postgres(url, { max: 1, prepare: false, ssl: tlsOptions(testCaPem(), url), onnotice: () => {} });
  try {
    return (await sql.unsafe(text)) as unknown as T[];
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * For `expect(p).rejects.toSatisfy(dbError(/…/))`: drizzle wraps database errors as "Failed query: …" and keeps the
 * Postgres message in `cause`, so this matches the error or anything in its cause chain.
 */
export function dbError(pattern: RegExp): (err: unknown) => boolean {
  return (err) => {
    for (let e: unknown = err; e instanceof Error; e = e.cause) if (pattern.test(e.message)) return true;
    return false;
  };
}

/**
 * The integration suite truncates every application table, so it must never run against a database that holds data
 * worth keeping, even a disposable one: the Search evaluation corpus (mushin_eval_*) was emptied this way on
 * 2026-10-16 when the freeze check's Brain 2 replay inherited TEST_DATABASE_URL. Corpus scripts that only read or add
 * use createTestDatabase; anything that truncates calls this first.
 */
export function assertTruncatableTestDatabaseUrl(value: string): string {
  assertDisposableTestDatabaseUrl(value);
  const database = decodeURIComponent(new URL(value).pathname.replace(/^\//, ""));
  if (/^mushin_eval|eval_disposable|_corpus/i.test(database)) {
    throw new Error(`Refusing to truncate ${database}: it holds the Search evaluation corpus. Use a separate test database (e.g. mushin_test_claude).`);
  }
  return value;
}

/** Config tables hold migration seeds; tests must not wipe them. */
const KEEP = ["schema_migrations", "plans", "topup_packs", "credit_action_costs", "billing_settings", "niches", "search_settings", "enrichment_settings", "provider_controls"];

/** Empties every app table except seeded config (owner privilege; app roles cannot truncate append-only tables). */
export async function resetTables(): Promise<void> {
  assertTruncatableTestDatabaseUrl(process.env["TEST_DATABASE_URL"] ?? "");
  const rows = await ownerQuery<{ t: string }>(
    `select format('%I.%I', schemaname, tablename) as t from pg_tables
     where schemaname in ('wp','staff','platform','gcp','creator','escrow')
       and not (schemaname = 'platform' and tablename in (${KEEP.map((k) => `'${k}'`).join(", ")}))`,
  );
  if (rows.length) await ownerQuery(`truncate ${rows.map((r) => r.t).join(", ")} restart identity cascade`);
  // The escrow policy is one seeded row (0157); the cascade from staff users empties it, so it is put back.
  await ownerQuery(`do $$ begin if to_regclass('escrow.policy_settings') is not null then insert into escrow.policy_settings (id) values (1) on conflict do nothing; end if; end $$`);
}

/** A user + workspace + owner membership, created as the owner (bypassing the API). */
export async function createTestWorkspace(): Promise<{ userId: string; workspaceId: string }> {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  await ownerQuery(`
    insert into wp.users (id, email) values ('${userId}', '${userId}@test.mushin.pk');
    insert into wp.workspaces (id, name, owner_user_id) values ('${workspaceId}', 'Test workspace', '${userId}');
    insert into wp.workspace_members (workspace_id, user_id, role) values ('${workspaceId}', '${userId}', 'owner');`);
  return { userId, workspaceId };
}

/** Gives a test workspace an active paid plan (default Agency: unlimited lists), for tests about something other than plan limits. */
export async function givePlan(workspaceId: string, planId: "explorer" | "growth" | "scale" = "scale"): Promise<void> {
  await ownerQuery(`insert into wp.subscriptions (workspace_id, plan_id, billing_interval, status, current_period_start, current_period_end)
    values ('${workspaceId}', '${planId}', 'month', 'active', now(), now() + interval '30 days')
    on conflict (workspace_id) do update set plan_id = excluded.plan_id, billing_interval = 'month', status = 'active', current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end`);
}

/**
 * Sets credit prices for a test file whose subject is ledger mechanics rather than the business price table, and
 * returns a function that restores the previous prices. Prices survive resetTables, so always restore in afterAll.
 */
export async function pinActionCosts(prices: Record<string, number>): Promise<() => Promise<void>> {
  const before = await ownerQuery<{ action: string; credits: number }>(`select action, credits from platform.credit_action_costs`);
  const set = (rows: [string, number][]) =>
    ownerQuery(rows.map(([action, credits]) => `update platform.credit_action_costs set credits = ${Math.trunc(credits)} where action = '${action.replace(/[^a-z_]/g, "")}';`).join("\n"));
  await set(Object.entries(prices));
  return async () => {
    await set(before.map((r) => [r.action, r.credits]));
  };
}

/**
 * For test files about live-search mechanics written against the 0027 price (50 a run): pins that price and lifts the
 * trial's one-run cap (0123) for the file, and returns a function that restores both. Always restore in afterAll.
 */
export async function pinLegacyLiveRuns(): Promise<() => Promise<void>> {
  const restorePrices = await pinActionCosts({ find_new: 50, live_creator: 10 });
  const [before] = await ownerQuery<{ e: unknown }>(`select trial_entitlements e from platform.billing_settings`);
  await ownerQuery(`update platform.billing_settings set trial_entitlements = trial_entitlements || '{"liveRunLimit": null}'::jsonb where trial_entitlements is not null`);
  return async () => {
    await restorePrices();
    const json = before?.e === null || before?.e === undefined ? "null" : `'${JSON.stringify(before.e).replace(/'/g, "''")}'::jsonb`;
    await ownerQuery(`update platform.billing_settings set trial_entitlements = ${json}`);
  };
}
