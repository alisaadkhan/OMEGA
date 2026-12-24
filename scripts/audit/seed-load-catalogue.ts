/**
 * Audit harness (24 Dec): seeds complete synthetic creators into a LOCAL disposable database and indexes them, so the
 * load test (scripts/stress-test.ts) has searchable creators under the 0148-0150 search gate. Refuses non-local URLs.
 *   DATABASE_URL=postgres://postgres@localhost:54330/mushin_load node --import tsx scripts/audit/seed-load-catalogue.ts [count]
 */
import { createDatabase } from "@mushin/db";
import { createLogger } from "@mushin/core";
import postgres from "postgres";
import { addCreator } from "../../apps/api/src/modules/creators/test-fixtures";
import { createCreatorIndexer } from "../../apps/api/src/modules/creators/indexer";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("DATABASE_URL must be a local database");
const count = Number(process.argv[2] ?? 200);
const db = createDatabase(url, { max: 4, applicationName: "audit-seed" });
const owner = postgres(url, { max: 1, onnotice: () => {} });
const NICHES = [["Fashion & Style"], ["Food & Drink"], ["Beauty"], ["Technology"], ["Travel"]];
const CITIES = ["Lahore", "Karachi", "Islamabad"];
const ids: string[] = [];
for (let i = 0; i < count; i++) {
  ids.push(await addCreator(db, {
    displayName: `Load Creator ${i}`, city: CITIES[i % 3], niches: NICHES[i % 5],
    contacts: [{ kind: "email", value: `load${i}@example.pk`, trust: "unverified", source: "bio" }],
    profiles: [{ followers: 20_000 + i * 997, engagementRate: 1 + (i % 9), bio: `${NICHES[i % 5]![0]} creator in ${CITIES[i % 3]}` }],
  }));
}
await owner`update gcp.creators set account_type = 'INDIVIDUAL_CREATOR', account_type_confidence = 'high', niche_main = coalesce(nullif(niche_main, ''), 'Fashion & Style') where id = any(${ids}::uuid[])`;
await createCreatorIndexer({ db, index: null, logger: createLogger({ level: "silent" }) }).sync(ids);
const [r] = await owner`select count(*)::int n from gcp.creator_search_documents where eligible and search_eligible`;
console.log(`seeded ${ids.length}; searchable now ${r?.n}`);
await owner.end();
process.exit(0);
