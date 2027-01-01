import { readdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** Modes of live-targeted.ts (owner, 1 Jan 2027): each touches only the creators a manifest names. */
export const MODES = ["youtube", "instagram", "rescore", "purge"] as const;
export type Mode = (typeof MODES)[number];
export const MAX_TARGETS = 200;
/** YouTube Data API units per channel: channels.list + playlistItems.list + videos.list, 1 unit each (no search.list). */
export const YOUTUBE_UNITS_PER_CHANNEL = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A manifest outside the repository (it names real creators), with an expiry, holding only creator ids. Throws with a plain
 * reason; returns the ids, de-duplicated, in manifest order.
 */
export function parseManifest(raw: unknown, now: Date): string[] {
  const m = (raw ?? {}) as { deleteAfter?: unknown; creatorIds?: unknown };
  const until = typeof m.deleteAfter === "string" ? new Date(m.deleteAfter) : null;
  if (!until || !Number.isFinite(until.getTime()) || until <= now) throw new Error("manifest needs a future deleteAfter");
  if (!Array.isArray(m.creatorIds) || m.creatorIds.length === 0) throw new Error("manifest needs creatorIds");
  if (m.creatorIds.length > MAX_TARGETS) throw new Error(`manifest may name at most ${MAX_TARGETS} creators`);
  const bad = m.creatorIds.filter((id) => typeof id !== "string" || !UUID.test(id));
  if (bad.length) throw new Error(`manifest has ${bad.length} invalid creator id(s)`);
  return [...new Set(m.creatorIds as string[])];
}

/** The manifest must live outside the repository, so creator lists are never committed. */
export function outsideRepo(repoRoot: string, manifestPath: string): boolean {
  const rel = relative(resolve(repoRoot), resolve(manifestPath));
  return rel === ".." || rel.startsWith("..") || isAbsolute(rel);
}

/**
 * A YouTube channel photo link from channels.list snippet.thumbnails, saved as a link (never downloaded). Only Google's
 * image hosts over https; the 30-day YouTube retention (platform.expire_youtube_api_data) clears it with the other API data.
 */
export function youtubeThumbnail(url: unknown): string | null {
  if (typeof url !== "string" || url.length > 2000) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return u.protocol === "https:" && (host.endsWith(".ggpht.com") || host.endsWith(".googleusercontent.com") || host === "i.ytimg.com") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Apify price for `n` profiles from the actor's pay-per-result price (USD per 1,000 results), rounded up to cents. */
export function apifyEstimateUsd(pricePer1000: number, n: number): number {
  return Math.ceil(((pricePer1000 / 1000) * n) * 100) / 100;
}

/** The hard stop: a run may start only while spent + this run's own ceiling stays within the cap. */
export function withinCap(spentUsd: number, runCeilingUsd: number, capUsd: number): boolean {
  return spentUsd + runCeilingUsd <= capUsd + 1e-9;
}

/**
 * Local archive sweep (security review, 1 Jan): an archived response stays on disk only while its live raw_payloads row
 * exists and is not past delete_after. A missing row means the worker purge or the eraser removed it; a past date means it
 * is due. Either way the local copy goes, so erasure and the 30-day YouTube limit hold for files the live project cannot reach.
 */
export function classifyArchive(keys: readonly string[], rows: ReadonlyMap<string, Date>, now: Date): { keep: string[]; expired: string[]; orphaned: string[] } {
  const out = { keep: [] as string[], expired: [] as string[], orphaned: [] as string[] };
  for (const key of keys) {
    const until = rows.get(key);
    if (!until) out.orphaned.push(key);
    else if (until <= now) out.expired.push(key);
    else out.keep.push(key);
  }
  return out;
}

/**
 * Every file under the archive bucket, as storage keys ("instagram/2027/01/<id>.json"). Fails closed: only a missing
 * folder (ENOENT, nothing archived yet) is empty; any other read error throws, so an incomplete sweep exits non-zero
 * instead of reporting a clean archive (security review, 1 Jan).
 */
export function archiveKeys(bucket: string, read: typeof readdirSync = readdirSync): string[] {
  try {
    return read(bucket, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => relative(bucket, join(d.parentPath, d.name)).split(sep).join("/"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}
