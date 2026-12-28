import { afterAll, describe, expect, it } from "vitest";
import { createTestDatabase, ownerQuery } from "@mushin/db/testing";
import { normalizeCatalogProfileUrl, profileMatchKey } from "./rules";
import { urlHash } from "./suppressions";

// SEC-011 (0163): the API (profileMatchKey, urlHash) and the database (gcp.profile_match_key, gcp.suppression_hash)
// must give the same key and hash for every link, or a removal written by one side is missed by the other.
const db = createTestDatabase();
afterAll(() => db.close());
/** A SQL string literal (the owner helper takes no parameters; these are fixed test links). */
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

const links = [
  "https://www.facebook.com/John.Smith.55", "https://m.facebook.com/johnsmith55/?ref=bookmarks", "fb.com/john.smith55",
  "https://facebook.com/profile.php?id=123&fbclid=x", "https://www.facebook.com/profile.php?__tn__=R&id=100012345678",
  "https://instagram.com/ali.khan", "https://www.instagram.com/AliKhan/", "https://www.tiktok.com/@ali.khan", "https://youtube.com/@Ali.Khan",
];

describe("one comparison key in the API and the database (0163)", () => {
  it("gives the same key and the same do-not-re-add hash for every link", async () => {
    const canonical = links.map((u) => normalizeCatalogProfileUrl(u)?.canonicalUrl ?? u);
    for (const u of [...canonical, " https://facebook.com/Mixed.Case ", "https://facebook.com/"]) {
      const [row] = await ownerQuery<{ k: string; h: string }>(`select gcp.profile_match_key(${lit(u)}) k, gcp.suppression_hash(${lit(u)}) h`);
      expect({ u, k: row?.k, h: row?.h }).toEqual({ u, k: profileMatchKey(u), h: urlHash(u) });
    }
  });

  it("leaves Instagram, TikTok and YouTube hashes as they were before 0163", async () => {
    for (const u of ["https://instagram.com/ali.khan", "https://tiktok.com/@ali.khan", "https://youtube.com/@ali.khan"]) {
      const [row] = await ownerQuery<{ same: boolean }>(`select gcp.suppression_hash(${lit(u)}) = encode(sha256(convert_to(lower(trim(${lit(u)})), 'UTF8')), 'hex') same`);
      expect(row?.same).toBe(true);
    }
  });

  it("is callable by the API's database roles", async () => {
    const [row] = await ownerQuery<{ worker: boolean; app: boolean; lift: boolean; ban: boolean; pub: boolean }>(`select
      has_function_privilege('mushin_worker', 'gcp.suppression_hash(text)', 'execute') worker,
      has_function_privilege('mushin_app', 'gcp.profile_match_key(text)', 'execute') app,
      has_function_privilege('mushin_worker', 'creator.relist_lift(uuid, uuid)', 'execute') lift,
      has_function_privilege('mushin_worker', 'gcp.ban_creator_links(uuid)', 'execute') ban,
      has_function_privilege('mushin_app', 'creator.relist_lift(uuid, uuid)', 'execute') pub`);
    expect(row).toEqual({ worker: true, app: true, lift: true, ban: true, pub: false });
  });
});
