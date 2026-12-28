import { inArray } from "drizzle-orm";
import { sha256Hex } from "@mushin/core";
import { creatorSuppressions, type SystemTx, type TenantTx } from "@mushin/db";
import { profileMatchKey, type CatalogPlatform } from "./rules";

type Tx = TenantTx | SystemTx;

/**
 * Only this hash of an erased profile link is kept (spec D9): it can be matched, never read back. It hashes the
 * link's comparison key, so every spelling of one Facebook username is one entry (SEC-011); for the other platforms
 * the key is the trimmed, lower-case link, as before. The database's gcp.suppression_hash (0163) is the same.
 */
export const urlHash = (canonicalUrl: string): string => sha256Hex(profileMatchKey(canonicalUrl).trim().toLowerCase());

/** Of the given canonical profile URLs, those on the do-not-re-add list. */
export async function suppressedUrls(tx: Tx, canonicalUrls: string[]): Promise<Set<string>> {
  if (canonicalUrls.length === 0) return new Set();
  // Several links can share a hash (spellings of one Facebook username): every one of them is reported.
  const byHash = new Map<string, string[]>();
  for (const u of canonicalUrls) byHash.set(urlHash(u), [...(byHash.get(urlHash(u)) ?? []), u]);
  const rows = await tx.select({ h: creatorSuppressions.urlHash }).from(creatorSuppressions).where(inArray(creatorSuppressions.urlHash, [...byHash.keys()]));
  return new Set(rows.flatMap((r) => byHash.get(r.h) ?? []));
}

export async function suppress(tx: SystemTx, entries: { canonicalUrl: string; platform: CatalogPlatform }[], removalRequestId: string | null): Promise<void> {
  if (entries.length === 0) return;
  await tx
    .insert(creatorSuppressions)
    .values(entries.map((e) => ({ urlHash: urlHash(e.canonicalUrl), platform: e.platform, removalRequestId })))
    .onConflictDoNothing();
}
