/**
 * Candidate YouTube channels for catalogue growth, from the official YouTube Data API (search.list type=channel,
 * regionCode=PK; channels.list for the handle and subscriber count). Writes a seed manifest for build.ts seed, which
 * fetches each channel through the add-by-link path and applies every existing rule (country, eligibility, account type,
 * niche, engagement). Channels already in the catalogue are left out, so no fetch is spent on them. Candidates are
 * ordered by audience tier: 1M+, 100K-1M, 50K-100K, 10K-50K, then smaller or hidden counts. The report includes direct social links found in channel descriptions, marked unverified and
 * requiring identity review; subscriber figures stay in memory only. Candidate data expires after 30 days. Each API
 * call is recorded in platform.provider_calls (quota units).
 *
 *   node --env-file=.env --import tsx scripts/catalog/youtube-candidates.ts --db mushin_catalog_v4 --out <file>
 *   Optional: --queries "pakistani food vlog,urdu tech review" --pages 1 --quota-units 9000
 */
import { writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { createLogger } from "@mushin/core";
import { createDatabase, createDbProviderCallSink } from "@mushin/db";
import { sql } from "drizzle-orm";
import { rotationQueries } from "../../apps/api/src/modules/creators/discovery-seeds";

const { values } = parseArgs({ options: { db: { type: "string" }, out: { type: "string" }, queries: { type: "string" }, pages: { type: "string", default: "1" }, "min-subscribers": { type: "string", default: "0" }, "quota-units": { type: "string", default: "9000" } } });
const dbName = values.db ?? "";
if (!/^mushin_catalog_[a-z0-9_]+$/.test(dbName) || /eval/.test(dbName)) throw new Error("--db must name a local operational catalogue (mushin_catalog_*)");
if (!values.out) throw new Error("--out <manifest file> is required");
const outputPath = resolve(values.out);
const outputRelative = relative(resolve(process.cwd()), outputPath);
if (outputRelative !== ".." && !outputRelative.startsWith(`..${sep}`) && !isAbsolute(outputRelative)) {
  throw new Error("YouTube candidate manifests must be written outside the repository");
}
const key = process.env["YOUTUBE_API_KEY"];
if (!key) throw new Error("YOUTUBE_API_KEY is not set");
const queryPlan = values.queries
  ? values.queries.split(",").map((text) => ({ text: text.trim(), vertical: "Custom" })).filter((q) => q.text)
  : rotationQueries(80).map((q) => ({ text: q.text, vertical: q.vertical }));
const pages = Number(values.pages);
const quotaUnits = Number(values["quota-units"]);
if (!(Number.isInteger(pages) && pages > 0 && pages <= 5)) throw new Error("--pages must be between 1 and 5");
if (!(Number.isInteger(quotaUnits) && quotaUnits > 0 && quotaUnits <= 9000)) throw new Error("--quota-units must be between 1 and 9000");
const minimumSubscribers = Number(values["min-subscribers"]);
if (!(Number.isInteger(minimumSubscribers) && minimumSubscribers >= 0)) throw new Error("--min-subscribers must be a non-negative integer");
if (queryPlan.length === 0) throw new Error("no search queries were provided");
const url = `postgres://postgres@127.0.0.1:54330/${dbName}`;
const db = createDatabase(url, { max: 2, applicationName: "youtube-candidates", caPem: null });
const sink = createDbProviderCallSink(db);
const logger = createLogger({ level: "info", name: "youtube-candidates" });
const quotaSince = new Date(Date.now() - 24 * 60 * 60 * 1000);
const [usage] = await db.withSystem((tx) => tx.execute<{ units: number }>(sql`select coalesce(sum(units), 0)::int units from platform.provider_calls where provider = 'youtube' and created_at >= ${quotaSince.toISOString()}::timestamptz`));
let reservedUnits = usage?.units ?? 0;
let quotaStopped = false;

function linkedSocials(description: string): { platform: "instagram" | "tiktok" | "youtube"; url: string; source: "youtube_channel_description"; review: "unverified" }[] {
  const found = new Map<string, { platform: "instagram" | "tiktok" | "youtube"; url: string; source: "youtube_channel_description"; review: "unverified" }>();
  for (const raw of description.match(/https?:\/\/[^\s<>"')]+/gi) ?? []) {
    try {
      const u = new URL(raw.replace(/[.,!?;:]+$/, ""));
      const host = u.hostname.toLowerCase().replace(/^www\./, "");
      const path = u.pathname.replace(/\/$/, "");
      let platform: "instagram" | "tiktok" | "youtube" | null = null;
      let normalized = "";
      if (host === "instagram.com" && /^\/[a-zA-Z0-9._]{1,30}$/.test(path)) {
        platform = "instagram";
        normalized = `https://www.instagram.com${path}/`;
      } else if (host === "tiktok.com" && /^\/@[a-zA-Z0-9._-]{2,24}$/.test(path)) {
        platform = "tiktok";
        normalized = `https://www.tiktok.com${path}`;
      } else if (host === "youtube.com" && /^\/@[a-zA-Z0-9._-]{3,30}$/.test(path)) {
        platform = "youtube";
        normalized = `https://www.youtube.com${path}`;
      }
      if (platform && !found.has(normalized)) found.set(normalized, { platform, url: normalized, source: "youtube_channel_description", review: "unverified" });
    } catch {
      // Ignore malformed URLs; third-party short links are intentionally not followed.
    }
  }
  return [...found.values()].slice(0, 10);
}

async function api<T>(operation: string, units: number, path: string, params: Record<string, string>): Promise<T> {
  if (reservedUnits + units > quotaUnits) throw new Error("local YouTube quota ceiling reached");
  reservedUnits += units;
  const started = Date.now();
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: key as string })}`, { signal: AbortSignal.timeout(20_000) });
  const ok = res.ok;
  await sink.record({ provider: "youtube", operation, model: null, tokensIn: null, tokensOut: null, units, latencyMs: Date.now() - started, status: ok ? "ok" : "error", costUsd: 0, errorCode: ok ? null : `http_${res.status}`, workspaceId: null, jobId: null, requestId: null });
  if (!ok) {
    const message = await res.text();
    if (/quotaExceeded|dailyLimitExceeded/.test(message)) {
      quotaStopped = true;
      throw new Error("YouTube daily quota used up");
    }
    throw new Error(`YouTube ${path} answered HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

const known = new Set(
  [...(await db.withSystem((tx) => tx.execute<{ h: string }>(sql`select lower(handle) h from gcp.creator_profiles where platform = 'youtube'`)))].map((r) => r.h),
);
const suppressed = new Set(
  [...(await db.withSystem((tx) => tx.execute<{ h: string }>(sql`select url_hash h from gcp.creator_suppressions`)))].map((r) => r.h),
);
const ids = new Map<string, string>(); // channel id -> first query that found it
const verticalByQuery = new Map(queryPlan.map((q) => [q.text, q.vertical]));
for (const q of queryPlan) {
  let pageToken: string | undefined;
  for (let page = 0; page < pages; page++) {
    // Reserve one channels.list unit per possible search page before spending the 100-unit search request.
    const statsHeadroom = queryPlan.length * pages;
    if (reservedUnits + 100 + statsHeadroom > quotaUnits) {
      quotaStopped = true;
      break;
    }
    try {
      const r = await api<{ items?: { id?: { channelId?: string } }[]; nextPageToken?: string }>("channel_search", 100, "search", { part: "snippet", type: "channel", regionCode: "PK", maxResults: "50", q: q.text, ...(pageToken ? { pageToken } : {}) });
      for (const it of r.items ?? []) if (it.id?.channelId && !ids.has(it.id.channelId)) ids.set(it.id.channelId, q.text);
      pageToken = r.nextPageToken;
      if (!pageToken) break;
    } catch (err) {
      logger.warn({ q: q.text, err: (err as Error).message }, "search failed");
      if (quotaStopped) break;
      break;
    }
  }
  if (quotaStopped) break;
}
const candidates: { handle: string; url: string; query: string; vertical: string; linkedSocials: ReturnType<typeof linkedSocials> }[] = [];
const tierByHandle = new Map<string, number>(); // Subscriber counts remain in memory only.
let tooSmall = 0;
let alreadyKnown = 0;
const all = [...ids.keys()];
for (let i = 0; i < all.length; i += 50) {
  const batch = all.slice(i, i + 50);
  let r: { items?: { id: string; snippet?: { customUrl?: string; description?: string }; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } }[] };
  try {
    r = await api("channel_lookup", 1, "channels", { part: "snippet,statistics", id: batch.join(","), maxResults: "50" });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "channel details stopped");
    quotaStopped = true;
    break;
  }
  for (const ch of r.items ?? []) {
    const handle = (ch.snippet?.customUrl ?? "").replace(/^@/, "").toLowerCase();
    if (!handle) continue;
    if (known.has(handle)) {
      alreadyKnown++;
      continue;
    }
    const subs = ch.statistics?.hiddenSubscriberCount ? null : Number(ch.statistics?.subscriberCount ?? "0");
    if (subs !== null && subs < minimumSubscribers) {
      tooSmall++;
      continue;
    }
    const link = `https://www.youtube.com/@${handle}`;
    const hash = (await import("node:crypto")).createHash("sha256").update(link.toLowerCase()).digest("hex");
    if (suppressed.has(hash)) continue;
    const tier = subs === null ? 5 : subs >= 1_000_000 ? 0 : subs >= 100_000 ? 1 : subs >= 50_000 ? 2 : subs >= 10_000 ? 3 : 4;
    const query = ids.get(ch.id) ?? "";
    candidates.push({ handle, url: link, query, vertical: verticalByQuery.get(query) ?? "Unmapped", linkedSocials: linkedSocials(ch.snippet?.description ?? "") });
    tierByHandle.set(handle, tier);
  }
}
candidates.sort((a, b) => (tierByHandle.get(a.handle) ?? 4) - (tierByHandle.get(b.handle) ?? 4));
const preparedAt = new Date();
const deleteAfter = new Date(preparedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
writeFileSync(outputPath, `${JSON.stringify({ platform: "youtube", prepared: preparedAt.toISOString(), deleteAfter: deleteAfter.toISOString(), method: "Official YouTube Data API only; default discovery follows 80 broad Pakistan vertical queries from the project seed matrix. Candidates are ordered macro-to-micro and are not eligible until normal MUSHIN review. Social links are from channel descriptions, marked unverified, and require identity review; a search result is not evidence of nationality.", candidates }, null, 1)}\n`, { flag: "wx" });
console.log(JSON.stringify({ queries: queryPlan.length, channelsFound: ids.size, alreadyKnown, belowMinimumSubscribers: tooSmall, candidates: candidates.length, stoppedForQuota: quotaStopped, rolling24hUnits: reservedUnits, quotaCeiling: quotaUnits, deleteAfter: deleteAfter.toISOString() }));
await db.close();
