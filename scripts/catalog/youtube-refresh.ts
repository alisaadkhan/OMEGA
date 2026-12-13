/**
 * One-time API-only refresh of active YouTube profiles in a local catalogue. Channels are processed macro-first
 * (largest stored audience first), and each saved YouTube reading receives the existing 30-day expiry. The system
 * refresh path uses rule-only assessment; an injected LLM that always throws protects against accidental LLM calls.
 * No Apify client is built, avatar downloads are disabled, and the script pauses before its conservative YouTube quota
 * ceiling. Resume it later if the quota ceiling leaves channels pending.
 *
 *   node --env-file=.env --import tsx scripts/catalog/youtube-refresh.ts --db mushin_catalog_v4 [--limit 1000000]
 *   node --env-file=.env --import tsx scripts/catalog/youtube-refresh.ts --live --candidate-manifest <outside-repo-json>
 *   [--concurrency 4] [--quota-units 9000] [--order-as-of <timestamp from the previous report to resume>]
 */
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createLogger, loadWorkerConfig, readCaFile } from "@mushin/core";
import { createDatabase, createDbProviderCallSink, createDbProviderRunStore, tlsOptions } from "@mushin/db";
import { createProfileScraper, type Llm } from "@mushin/integrations";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import { createCreatorIndexer, createEnrichmentPipeline, expireYoutubeApiData, getEnrichmentSettings } from "../../apps/api/src/modules/creators/index";
import { fileStorage } from "./file-storage";

const { values } = parseArgs({ options: { db: { type: "string" }, live: { type: "boolean", default: false }, limit: { type: "string", default: "1000000" }, concurrency: { type: "string", default: "4" }, "quota-units": { type: "string", default: "9000" }, "order-as-of": { type: "string" }, "candidate-manifest": { type: "string" } } });
const live = values.live === true;
const dbName = values.db ?? "";
if (live) {
  if (dbName) throw new Error("--db cannot be combined with --live");
} else if (!/^mushin_catalog_[a-z0-9_]+$/.test(dbName) || /eval/.test(dbName)) {
  throw new Error("--db must name a local operational catalogue (mushin_catalog_*)");
}
const quotaUnits = Number(values["quota-units"]);
if (!(Number.isInteger(quotaUnits) && quotaUnits > 0 && quotaUnits <= 9000)) throw new Error("--quota-units must be between 1 and 9000");
const limit = Number(values.limit);
const concurrency = Number(values.concurrency);
if (!(Number.isInteger(limit) && limit > 0) || !(Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 8)) {
  throw new Error("--limit must be positive; --concurrency must be between 1 and 8");
}
const orderAsOf = values["order-as-of"] ? new Date(values["order-as-of"]) : new Date();
if (!Number.isFinite(orderAsOf.getTime())) throw new Error("--order-as-of must be a valid timestamp");
const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const storageName = live ? "mushin-live-youtube-refresh" : dbName;
const caPath = process.env["DATABASE_SSL_CA_FILE"] || (live ? "builtin:supabase-root-2021" : undefined);
const caPem = readCaFile(caPath);
let url: string;
if (live) {
  const directUrl = process.env["DIRECT_URL"];
  if (!directUrl) throw new Error("--live requires DIRECT_URL in the environment");
  const target = new URL(directUrl);
  const projectRef = decodeURIComponent(target.username).split(".")[1];
  if (!/^postgres(ql)?:$/.test(target.protocol) || target.hostname !== "aws-1-ap-northeast-2.pooler.supabase.com"
      || target.port !== "5432" || target.pathname !== "/postgres" || projectRef !== "yknpqhrxutxpcrlscont") {
    throw new Error("--live is restricted to the approved MUSHIN Supabase project and session pooler");
  }
  if (!caPem) throw new Error("--live requires DATABASE_SSL_CA_FILE so the Supabase server certificate is verified");
  url = directUrl;
} else {
  url = `postgres://postgres@127.0.0.1:54330/${dbName}`;
}
const manifestPath = values["candidate-manifest"] ? resolve(values["candidate-manifest"]) : null;
let candidateUrls: string[] | null = null;
if (manifestPath) {
  const relativeManifest = relative(resolve(process.cwd()), manifestPath);
  if (relativeManifest !== ".." && !relativeManifest.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) && !isAbsolute(relativeManifest)) {
    throw new Error("candidate manifest must be outside the repository");
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { platform?: string; deleteAfter?: string; candidates?: { url?: string }[] };
  if (manifest.platform !== "youtube" || !manifest.deleteAfter || new Date(manifest.deleteAfter) <= new Date() || !Array.isArray(manifest.candidates)) {
    throw new Error("candidate manifest is invalid or expired");
  }
  candidateUrls = manifest.candidates.flatMap((c) => {
    try {
      const u = new URL(c.url ?? "");
      return u.protocol === "https:" && ["youtube.com", "www.youtube.com"].includes(u.hostname.toLowerCase()) && /^\/@[a-zA-Z0-9._-]{3,30}$/.test(u.pathname) ? [u.toString()] : [];
    } catch {
      return [];
    }
  });
}
// This one-off refresh must not initialize unrelated paid providers even if their keys are present in the operator's
// .env. Keep only YouTube configured; the API-only pipeline below never calls an LLM or mail service.
const apiOnlyEnv: NodeJS.ProcessEnv = { ...process.env };
delete apiOnlyEnv.APIFY_TOKEN;
delete apiOnlyEnv.APIFY_TOKEN_1;
delete apiOnlyEnv.APIFY_TOKEN_2;
delete apiOnlyEnv.APIFY_TOKEN_3;
delete apiOnlyEnv.APIFY_TOKEN_4;
delete apiOnlyEnv.APIFY_TOKEN_5;
delete apiOnlyEnv.SERPER_API_KEY;
delete apiOnlyEnv.OPENROUTER_API_KEY;
delete apiOnlyEnv.GEMINI_API_KEY;
delete apiOnlyEnv.GROQ_API_KEY;
delete apiOnlyEnv.GROQ_API_KEY_1;
delete apiOnlyEnv.GROQ_API_KEY_2;
delete apiOnlyEnv.GROQ_API_KEY_3;
delete apiOnlyEnv.GROQ_API_KEY_4;
delete apiOnlyEnv.GROQ_API_KEY_5;
delete apiOnlyEnv.OLLAMA_API_KEY;
delete apiOnlyEnv.RESEND_API_KEY;
delete apiOnlyEnv.PADDLE_API_KEY;
delete apiOnlyEnv.PADDLE_CLIENT_TOKEN;
delete apiOnlyEnv.PADDLE_WEBHOOK_SECRET;
delete apiOnlyEnv.PADDLE_SANDBOX_API_KEY;
delete apiOnlyEnv.PADDLE_API_SANDBOX_KEY;
delete apiOnlyEnv.PADDLE_SANDBOX_CLIENT_TOKEN;
delete apiOnlyEnv.PADDLE_SANDBOX_WEBHOOK_SECRET;
apiOnlyEnv["PADDLE_ENVIRONMENT"] = "sandbox";
apiOnlyEnv["MOCK_PADDLE_WEBHOOK_SECRET"] ||= "youtube-api-only-local-mock-webhook-secret";
apiOnlyEnv["YOUTUBE_API_CALLS"] = "on";
const config = loadWorkerConfig({ ...apiOnlyEnv, DATABASE_URL: url, DIRECT_URL: url, DATABASE_SSL_CA_FILE: caPath ?? "", SEARCH_PROFILE: "v2" });
if (!config.scraping.youtubeApiKey) throw new Error("YOUTUBE_API_KEY is not set");
const logger = createLogger({ level: "warn", name: "youtube-refresh" });
const db = createDatabase(url, { max: 6, applicationName: "youtube-refresh", caPem });
const ownerSql = postgres(url, { max: 2, prepare: false, ssl: tlsOptions(caPem, url), onnotice: () => {}, connection: { application_name: "youtube-refresh-quota" } });
const sink = createDbProviderCallSink(db);
const llm: Llm = { complete: async () => { throw new Error("LLM calls are disabled in the API-only YouTube refresh"); } };
const enrichment = await db.withSystem((tx) => getEnrichmentSettings(tx));
// YouTube only: without an Apify client an Instagram or TikTok request fails instead of spending.
// The paid-scrape guard refuses every unit, as a second lock.
const noPaidScrapes = { begin: async () => { throw new Error("paid scraping is not allowed in the YouTube refresh"); } };
const scraper = createProfileScraper({ apify: null, youtubeApiKey: config.scraping.youtubeApiKey, tiktokVideos: enrichment.tiktokRecentVideos, youtubeVideos: enrichment.recentPosts, spendGuard: noPaidScrapes, runs: createDbProviderRunStore(db), sink, logger });
const storage = fileStorage(join(root, ".catalog-storage", storageName));
const pipeline = createEnrichmentPipeline({ db, scraper, storage, llm, fetchImage: async () => new Response(null, { status: 403 }), encryptionKey: config.dataEncryptionKey, logger, attributePolicy: config.enrichment.attributePolicy, youtube: { contentEvidence: config.enrichment.youtubeContentEvidence, descriptionContacts: config.enrichment.youtubeDescriptionContacts }, semanticNiche: config.enrichment.semanticNiche });

// Read every active YouTube profile once, macro-first. A rolling 24-hour provider-call window is conservative relative
// to YouTube's daily quota reset and includes calls made by other local scripts.
const due = candidateUrls
  ? await (async () => {
    if (candidateUrls.length === 0) return [];
    const alreadyStored = await ownerSql<{ canonical_url: string }[]>`
      select canonical_url from gcp.creator_profiles
      where platform = 'youtube' and lower(canonical_url) = any(${candidateUrls.map((item) => item.toLowerCase())})`;
    const known = new Set(alreadyStored.map((item) => item.canonical_url.toLowerCase()));
    return candidateUrls.filter((item) => !known.has(item.toLowerCase())).slice(0, limit).map((canonical_url) => ({ canonical_url }));
  })()
  : await db.withSystem((tx) =>
    tx.execute<{ canonical_url: string }>(sql`
    select p.canonical_url from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
    where p.platform = 'youtube' and c.status = 'active' and coalesce(p.last_scraped_at, p.created_at) < ${orderAsOf.toISOString()}::timestamptz
    order by p.followers desc nulls last, p.canonical_url
    limit ${limit}`),
  );
const report = { due: due.length, attempted: 0, refreshed: 0, unavailable: 0, failed: 0, stoppedFor: null as string | null, errors: {} as Record<string, number> };
const queue = [...due];
const started = Date.now();
const quotaSince = new Date(Date.now() - 24 * 60 * 60 * 1000);
const [initialQuota] = await ownerSql<{ units: number }[]>`select coalesce(sum(units), 0)::int units from platform.provider_calls where provider = 'youtube' and created_at >= ${quotaSince}`;
let reservedUnits = initialQuota?.units ?? 0;
let quotaHit = false;
const reserveQuota = async (): Promise<boolean> => {
  const [latest] = await ownerSql<{ units: number }[]>`select coalesce(sum(units), 0)::int units from platform.provider_calls where provider = 'youtube' and created_at >= ${quotaSince}`;
  reservedUnits = Math.max(reservedUnits, latest?.units ?? 0);
  if (quotaHit || reservedUnits + 3 > quotaUnits) return false;
  reservedUnits += 3;
  return true;
};
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      if (!(await reserveQuota())) {
        report.stoppedFor = quotaHit ? "YouTube quota exhausted" : "conservative YouTube quota ceiling";
        break;
      }
      report.attempted++;
      try {
        const handle = decodeURIComponent(new URL(r.canonical_url).pathname.split("/").filter(Boolean).at(-1) ?? "").replace(/^@/, "");
        const out = await pipeline.refreshKnown({ platform: "youtube", handle, canonicalUrl: r.canonical_url });
        if (out.kind === "saved" || out.kind === "reused") report.refreshed++;
        else report.unavailable++;
      } catch (err) {
        report.failed++;
        const raw = err instanceof Error ? err.message : "unknown";
        if (/quota/i.test(raw)) quotaHit = true;
        const k = raw.replace(/[0-9a-f-]{36}|@[\w.-]+|\d+/g, "#").slice(0, 80);
        report.errors[k] = (report.errors[k] ?? 0) + 1;
      }
      const done = report.refreshed + report.unavailable + report.failed;
      if (done % 100 === 0) console.error(`${done}/${due.length} (${Math.round((Date.now() - started) / 1000)} s)`);
    }
  }),
);
const expiredCreatorIds = await expireYoutubeApiData(db, { storage });
const purgedPayloads = await pipeline.purgeExpiredPayloads();
// The local search projection follows (the worker does this from the outbox); run after expiry clears stale data.
await createCreatorIndexer({ db, index: null, logger, sourcePolicy: config.sourcePolicy }).reconcile();
const [units] = await ownerSql<{ calls: number; units: number }[]>`
  select count(*)::int calls, coalesce(sum(units), 0)::int units from platform.provider_calls where provider = 'youtube' and created_at >= ${new Date(started)}`;
console.log(JSON.stringify({ ...report, pending: Math.max(0, due.length - report.refreshed - report.unavailable), orderAsOf: orderAsOf.toISOString(), resumeWithOrderAsOf: orderAsOf.toISOString(), expiredCreatorIds: expiredCreatorIds.length, purgedPayloads, youtubeCalls: units?.calls, youtubeQuotaUnitsThisRun: units?.units, rolling24hUnits: reservedUnits, quotaCeiling: quotaUnits, seconds: Math.round((Date.now() - started) / 1000) }, null, 1));
await ownerSql.end();
await db.close();
