/**
 * Audit harness (24 Dec): seeds complete synthetic creators into a LOCAL disposable database and indexes them, so the
 * load test (scripts/stress-test.ts) has searchable creators under the 0148-0150 search gate. Refuses non-local URLs.
 *   DATABASE_URL=postgres://postgres@localhost:54330/mushin_load node --import tsx scripts/audit/seed-load-catalogue.ts [count]
 * 25 Dec: inserts through the production insertCreator (not the test fixtures, which only tests may import) with the
 * gate's niche and account type set at insert time.
 */
import { randomBytes } from "node:crypto";
import { createDatabase } from "@mushin/db";
import { createLogger } from "@mushin/core";
import postgres from "postgres";
import { insertCreator } from "../../apps/api/src/modules/creators/index";
import { createCreatorIndexer } from "../../apps/api/src/modules/creators/indexer";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("DATABASE_URL must be a local database");
const count = Number(process.argv[2] ?? 200);
const db = createDatabase(url, { max: 4, applicationName: "audit-seed" });
const owner = postgres(url, { max: 1, onnotice: () => {} });
const NICHES = ["Fashion & Style", "Food & Drink", "Beauty", "Technology", "Travel"];
const CITIES = ["Lahore", "Karachi", "Islamabad"];
// A throwaway key: the invented creators' contact details are never read back (only their hashes gate search).
const key = randomBytes(32);
const ids: string[] = [];
for (let i = 0; i < count; i++) {
  const niche = NICHES[i % NICHES.length] ?? "Fashion & Style";
  const city = CITIES[i % CITIES.length] ?? "Lahore";
  const handle = `load_creator_${i}`;
  ids.push(await db.withSystem((tx) => insertCreator(tx, {
    displayName: `Load Creator ${i}`, primaryHandle: handle, primaryPlatform: "instagram", city, country: "PK", confirmedCountry: "PK",
    niches: [niche], tags: [], nicheMain: niche, accountType: "INDIVIDUAL_CREATOR", accountTypeConfidence: "high",
    contacts: [{ kind: "email", value: `load${i}@example.pk`, trust: "unverified", source: "bio" }],
    profiles: [{ platform: "instagram", handle, followers: 20_000 + i * 997, engagementRate: 1 + (i % 9), bio: `${niche} creator in ${city}` }],
  }, key)));
}
await createCreatorIndexer({ db, index: null, logger: createLogger({ level: "silent" }) }).sync(ids);
const [r] = await owner`select count(*)::int n from gcp.creator_search_documents where eligible and search_eligible`;
console.log(`seeded ${ids.length}; searchable now ${r?.n}`);
await owner.end();
process.exit(0);
