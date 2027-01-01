import { isAbsolute, relative, resolve } from "node:path";

/** Modes of live-targeted.ts (owner, 1 Jan 2027): each touches only the creators a manifest names. */
export const MODES = ["youtube", "instagram", "rescore"] as const;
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
