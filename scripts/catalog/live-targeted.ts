/**
 * Live-safe, targeted refresh and re-score (owner, 1 Jan 2027). Touches only the creators a manifest names, on the live
 * MUSHIN Supabase project; never deletes a row, never changes migrations, and never runs the live-wide YouTube expiry or a
 * full reindex (only the named creators' search documents are rewritten).
 *
 *   youtube    official YouTube Data API only (channels.list + playlistItems.list + videos.list, no search.list); no Apify,
 *              no AI. A missing photo is saved as the channels.list thumbnail LINK (never downloaded); the 30-day YouTube
 *              retention clears it with the other API data.
 *   instagram  Apify profile scraper, one run per profile, each run capped by Apify itself; a hard --cap-usd stop. Photos
 *              are not copied (the stored ones stay).
 *   rescore    the existing assessment (reassess) from each creator's latest archived response: no fetch, no Apify; AI
 *              calls are capped by --cap-usd. Reusable later for the single-blocker backlog.
 *   purge      deletes local archived responses whose live raw_payloads row is gone (purged or erased) or past
 *              delete_after, so erasure and the 30-day YouTube limit reach this disk too. No manifest; run after every
 *              refresh and at least weekly. Deletes only files under the archive folder, never a database row.
 *
 *   node --env-file=.env --import tsx scripts/catalog/live-targeted.ts <mode> --manifest <outside-repo json> [--dry-run] [--cap-usd 2]
 * Manifest: { "deleteAfter": "<ISO time>", "creatorIds": ["<uuid>", ...] }. --dry-run calls no provider and writes nothing.
 */
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { parseArgs } from "node:util";
import { createLogger, loadWorkerConfig, readCaFile } from "@mushin/core";
import { createDatabase, createDbProviderCallSink, createDbProviderRunStore, tlsOptions } from "@mushin/db";
import { createLlm, createProfileScraper, type Llm, type ScrapeResult } from "@mushin/integrations";
import postgres from "postgres";
import { createCreatorIndexer, createEnrichmentPipeline, getEnrichmentSettings } from "../../apps/api/src/modules/creators/index";
import { fileStorage } from "./file-storage";
import { apifyEstimateUsd, classifyArchive, MODES, outsideRepo, parseManifest, withinCap, YOUTUBE_UNITS_PER_CHANNEL, youtubeThumbnail, type Mode } from "./live-targeted-rules";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { manifest: { type: "string" }, "dry-run": { type: "boolean", default: false }, "cap-usd": { type: "string", default: "2" } } });
const mode = positionals[0] as Mode;
if (!MODES.includes(mode)) throw new Error(`usage: live-targeted.ts <${MODES.join("|")}> --manifest <json> [--dry-run] [--cap-usd 2]`);
const dryRun = values["dry-run"] === true;
const capUsd = Number(values["cap-usd"]);
if (!(capUsd > 0 && capUsd <= 2)) throw new Error("--cap-usd must be above 0 and at most 2 (owner's approved ceiling)");
const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
if (mode !== "purge" && (!values.manifest || !outsideRepo(root, values.manifest))) throw new Error("--manifest must be a file outside the repository");
const ids = mode === "purge" ? [] : parseManifest(JSON.parse(readFileSync(resolve(values.manifest ?? ""), "utf8")), new Date());
// The same local archive the approved live YouTube refresh uses.
const archiveRoot = join(root, ".catalog-storage", "mushin-live-youtube-refresh");

// Live target only: the approved project through its session pooler, with the server certificate verified.
const url = process.env["DIRECT_URL"] ?? "";
const target = new URL(url || "postgres://invalid");
if (!/^postgres(ql)?:$/.test(target.protocol) || target.hostname !== "aws-1-ap-northeast-2.pooler.supabase.com" || target.port !== "5432"
    || target.pathname !== "/postgres" || decodeURIComponent(target.username).split(".")[1] !== "yknpqhrxutxpcrlscont") {
  throw new Error("DIRECT_URL must be the approved MUSHIN Supabase project's session pooler");
}
const caPath = process.env["DATABASE_SSL_CA_FILE"] || "builtin:supabase-root-2021";
const caPem = readCaFile(caPath);
if (!caPem) throw new Error("a CA certificate is required so the Supabase server certificate is verified");

// Only the provider this mode needs keeps its key (the same list the approved YouTube refresh strips).
const env: NodeJS.ProcessEnv = { ...process.env };
const strip = (k: string) => { Reflect.deleteProperty(env, k); };
const numbered = (base: string) => [base, ...[1, 2, 3, 4, 5].map((n) => `${base}_${n}`)];
if (mode !== "instagram") numbered("APIFY_TOKEN").forEach(strip);
// Re-scoring uses Groq only, as Production does; Gemini's free tier needs the owner's billing decision (GEMINI_BILLING).
["OPENROUTER_API_KEY", "GEMINI_API_KEY", "OLLAMA_API_KEY", "YEPAPI_API_KEY"].forEach(strip);
if (mode !== "rescore") numbered("GROQ_API_KEY").forEach(strip);
if (mode !== "youtube") strip("YOUTUBE_API_KEY");
["SERPER_API_KEY", "RESEND_API_KEY", "PADDLE_API_KEY", "PADDLE_CLIENT_TOKEN", "PADDLE_WEBHOOK_SECRET", "PADDLE_SANDBOX_API_KEY", "PADDLE_API_SANDBOX_KEY",
  "PADDLE_SANDBOX_CLIENT_TOKEN", "PADDLE_SANDBOX_WEBHOOK_SECRET"].forEach(strip);
env["PADDLE_ENVIRONMENT"] = "sandbox";
env["MOCK_PADDLE_WEBHOOK_SECRET"] ||= "live-targeted-local-mock-webhook-secret";
if (mode === "youtube") env["YOUTUBE_API_CALLS"] = "on";
const config = loadWorkerConfig({ ...env, DATABASE_URL: url, DIRECT_URL: url, DATABASE_SSL_CA_FILE: caPath, SEARCH_PROFILE: "v2" });
const logger = createLogger({ level: "warn", name: "live-targeted" });
const db = createDatabase(url, { max: 3, applicationName: `live-targeted-${mode}`, caPem });
const ownerSql = postgres(url, { max: 2, prepare: false, ssl: tlsOptions(caPem, url), onnotice: () => {}, connection: { application_name: `live-targeted-${mode}-read` } });

type Row = { id: string; canonical_url: string | null; handle: string | null; no_photo: boolean; er: number | null; bio: string | null; followers: number | null; iq: number | null; assessment: string | null; payload: boolean };
if (mode === "purge") {
  const bucket = join(archiveRoot, "raw-payloads");
  const keys = (() => { try { return readdirSync(bucket, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => relative(bucket, join(d.parentPath, d.name)).split(sep).join("/")); } catch (err) {
    // Only a missing archive folder is empty; any other read error fails the sweep rather than reporting it clean.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  } })();
  const rows = new Map<string, Date>();
  for (let i = 0; i < keys.length; i += 500) {
    const part = keys.slice(i, i + 500);
    for (const r of await ownerSql<{ k: string; until: Date }[]>`select storage_key k, delete_after until from platform.raw_payloads where storage_key = any(${part})`) rows.set(r.k, r.until);
  }
  const c = classifyArchive(keys, rows, new Date());
  const doomed = [...c.expired, ...c.orphaned];
  let deleted = 0;
  if (!dryRun) {
    for (const key of doomed) {
      const file = resolve(bucket, key);
      // Only inside the archive folder, at least one level below it (destructive-path rule).
      if (!file.startsWith(resolve(bucket) + sep)) throw new Error("refusing to delete outside the archive folder");
      rmSync(file, { force: true });
      deleted++;
    }
  }
  console.log(JSON.stringify({ mode, dryRun, files: keys.length, keep: c.keep.length, expired: c.expired.length, orphaned: c.orphaned.length, deleted }, null, 1));
  await ownerSql.end();
  await db.close();
  process.exit(0);
}
const platform = mode === "rescore" ? null : mode;
const state = async (): Promise<Row[]> => ownerSql<Row[]>`
  select c.id::text, p.canonical_url, p.handle, c.avatar_url is null no_photo, p.engagement_rate er, nullif(btrim(p.bio), '') bio, p.followers,
    c.authenticity_score iq, c.assessment_status assessment,
    exists (select 1 from platform.raw_payloads r where r.creator_id = c.id) payload
  from gcp.creators c
  left join lateral (select * from gcp.creator_profiles p where p.creator_id = c.id and p.platform = coalesce(${platform}, c.primary_platform) order by p.followers desc nulls last limit 1) p on true
  where c.id = any(${ids}::uuid[]) and c.status = 'active'`;
const spent = async (providers: string[], since: Date) => {
  const [r] = await ownerSql<{ calls: number; units: number; usd: number }[]>`
    select count(*)::int calls, coalesce(sum(units), 0)::float units, coalesce(sum(cost_usd), 0)::float usd
    from platform.provider_calls where provider = any(${providers}) and created_at >= ${since}`;
  return r ?? { calls: 0, units: 0, usd: 0 };
};
const summary = (rows: Row[]) => ({
  creators: rows.length, noPhoto: rows.filter((r) => r.no_photo).length, noEngagement: rows.filter((r) => r.er === null).length,
  noBio: rows.filter((r) => r.bio === null).length, noFollowers: rows.filter((r) => !r.followers).length, noIq: rows.filter((r) => r.iq === null).length,
});

const before = await state();
const targets = mode === "rescore" ? before.filter((r) => r.iq === null) : before.filter((r) => r.canonical_url);
const out: Record<string, unknown> = { mode, dryRun, manifestCreators: ids.length, activeFound: before.length, targets: targets.length, before: summary(before) };

if (dryRun) {
  if (mode === "youtube") {
    const last24h = await spent(["youtube"], new Date(Date.now() - 86_400_000));
    Object.assign(out, { channels: targets.map((r) => r.canonical_url), estimatedQuotaUnits: targets.length * YOUTUBE_UNITS_PER_CHANNEL, youtubeUnitsLast24h: last24h.units, apiKeySet: !!config.scraping.youtubeApiKey });
  } else if (mode === "instagram") {
    const token = config.scraping.apifyTokens[0];
    const act = config.scraping.instagramActor.replace("/", "~");
    const res = token ? await fetch(`https://api.apify.com/v2/acts/${act}`, { headers: { authorization: `Bearer ${token}` } }) : null;
    const info = res?.ok ? ((await res.json()) as { data?: { pricingInfos?: { pricingModel?: string; pricePerUnitUsd?: number; pricingPerEvent?: { actorChargeEvents?: Record<string, { eventPriceUsd?: number; eventTieredPricingUsd?: Record<string, { tieredEventPriceUsd?: number }> }> } }[] } }).data?.pricingInfos?.at(-1) : undefined;
    // Tiered prices: the FREE tier is the highest, so the estimate never comes out low.
    const events = Object.entries(info?.pricingPerEvent?.actorChargeEvents ?? {}).map(([k, v]) => ({ event: k, usd: v.eventPriceUsd ?? v.eventTieredPricingUsd?.["FREE"]?.tieredEventPriceUsd ?? null }));
    // Worst case: every event charged once per profile.
    const perResult = info?.pricePerUnitUsd ?? events.reduce((sum, e) => sum + (e.usd ?? 0), 0);
    Object.assign(out, { profiles: targets.map((r) => r.canonical_url), actor: config.scraping.instagramActor, pricingModel: info?.pricingModel ?? "unknown", pricePerResultUsd: perResult, chargeEvents: events,
      estimatedUsd: perResult ? apifyEstimateUsd(perResult * 1000, targets.length) : null, perRunCeilingUsd: Math.min(0.25, capUsd / Math.max(1, targets.length)), capUsd });
  } else {
    Object.assign(out, { llmProviders: config.llm.map((p) => `${p.name}:${p.model}`), withArchivedResponse: targets.filter((r) => r.payload).length, statuses: [...new Set(targets.map((r) => r.assessment))], capUsd,
      note: "an 'insufficient_data' creator (too few posts) keeps no score by design; payloads must be readable in the local archive" });
  }
  console.log(JSON.stringify(out, null, 1));
  await ownerSql.end();
  await db.close();
  process.exit(0);
}

const started = new Date();
const sink = createDbProviderCallSink(db);
const enrichment = await db.withSystem((tx) => getEnrichmentSettings(tx));
const storage = fileStorage(archiveRoot);
const seen: { thumbnail: string | null } = { thumbnail: null };
const noDownload = async (input: string | URL | Request) => { seen.thumbnail = youtubeThumbnail(String(input instanceof Request ? input.url : input)); return new Response(null, { status: 403 }); };
let runsAllowed = mode === "instagram" ? targets.length : 0;
const perRunUsd = Math.min(0.25, capUsd / Math.max(1, targets.length));
const guard = { begin: async (units: number) => {
  if (mode !== "instagram" || units > runsAllowed) throw new Error("paid scraping is limited to the named profiles");
  if (!withinCap((await spent(["apify"], started)).usd, perRunUsd * units, capUsd)) throw new Error(`stopped: the next run could pass the $${capUsd} cap`);
  runsAllowed -= units;
  return () => {};
} };
const apifyToken = config.scraping.apifyTokens[0];
const scraper = createProfileScraper({
  apify: mode === "instagram" && apifyToken ? { token: apifyToken, instagramActor: config.scraping.instagramActor, tiktokActor: config.scraping.tiktokActor, ...(config.scraping.instagramBuild ? { instagramBuild: config.scraping.instagramBuild } : {}) } : null,
  youtubeApiKey: mode === "youtube" ? config.scraping.youtubeApiKey : null,
  tiktokVideos: enrichment.tiktokRecentVideos, youtubeVideos: enrichment.recentPosts, spendGuard: guard, runs: createDbProviderRunStore(db), sink, logger,
  apifyRunLimits: { timeoutSecs: 300, maxTotalChargeUsd: perRunUsd },
});
const channelIds: string[] = [];
const watched = { ...scraper, fetchProfile: async (req: Parameters<typeof scraper.fetchProfile>[0]): Promise<ScrapeResult> => {
  const r = await scraper.fetchProfile(req);
  const id = ((r.raw as { channel?: { items?: { id?: string }[] } })?.channel?.items ?? [])[0]?.id;
  if (id) channelIds.push(id);
  return r;
} };
const noLlm: Llm = { complete: async () => { throw new Error("AI calls are off in this mode"); } };
const rawLlm = mode === "rescore" ? createLlm(config.llm, { sink, logger, budget: { budgetUsd: config.llmMonthlyBudgetUsd, spentSince: async () => 0 } }) : noLlm;
const llmProviders = config.llm.map((p) => p.name);
const llm: Llm = { complete: async (req) => {
  if (!withinCap((await spent(llmProviders, started)).usd, 0.01, capUsd)) throw new Error(`stopped: AI spend would pass the $${capUsd} cap`);
  return rawLlm.complete(req);
} };
const pipeline = createEnrichmentPipeline({ db, scraper: watched, storage, llm, fetchImage: noDownload as typeof fetch, encryptionKey: config.dataEncryptionKey, logger, attributePolicy: config.enrichment.attributePolicy, youtube: { contentEvidence: config.enrichment.youtubeContentEvidence, descriptionContacts: config.enrichment.youtubeDescriptionContacts }, semanticNiche: config.enrichment.semanticNiche });

const results: Record<string, number> = {};
const errors: Record<string, number> = {};
let photosSaved = 0;
for (const r of targets) {
  seen.thumbnail = null;
  try {
    let outcome: string;
    if (mode === "rescore") outcome = await pipeline.reassess(r.id);
    else {
      const res = await pipeline.refreshKnown({ platform: mode, handle: r.handle ?? "", canonicalUrl: r.canonical_url ?? "" });
      outcome = res.kind === "saved" ? res.outcome : res.kind;
      if (mode === "youtube" && res.kind === "saved" && seen.thumbnail) {
        const link = seen.thumbnail;
        const p = await ownerSql`update gcp.creator_profiles set avatar_url = ${link}, avatar_key = null where canonical_url = ${r.canonical_url} and avatar_url is null`;
        const c = await ownerSql`update gcp.creators set avatar_url = ${link}, avatar_key = null where id = ${r.id}::uuid and avatar_url is null and primary_platform = 'youtube'`;
        if (c.count > 0 || p.count > 0) photosSaved++;
      }
    }
    results[outcome] = (results[outcome] ?? 0) + 1;
  } catch (err) {
    const k = (err instanceof Error ? err.message : "unknown").replace(/[0-9a-f-]{36}|@[\w.-]+|\d+/g, "#").slice(0, 90);
    errors[k] = (errors[k] ?? 0) + 1;
    if (/stopped:/.test(k) || /quota/i.test(k)) break;
  }
}
// Only the named creators' search documents are rewritten (Postgres search; production has no Meilisearch).
await createCreatorIndexer({ db, index: null, logger, sourcePolicy: config.sourcePolicy }).sync(ids);
const after = await state();
const cost = await spent(mode === "youtube" ? ["youtube"] : mode === "instagram" ? ["apify"] : llmProviders, started);
console.log(JSON.stringify({ ...out, results, errors, photosSavedAsLinks: photosSaved, channelIds, after: summary(after), providerCalls: cost.calls, units: cost.units, spentUsd: cost.usd }, null, 1));
await ownerSql.end();
await db.close();
