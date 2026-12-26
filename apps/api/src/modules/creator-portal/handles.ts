import { foldConfusables } from "./contact-leakage";

/**
 * Look-alike and parody handles (Stage 2). A claimed handle is compared with the catalogue by its "skeleton": homoglyphs
 * folded to ASCII, lower case, separators and trailing digits removed, common decorations ("official", "real", "the",
 * "fan", "fc") dropped, and 0/1/3/5 read as o/l/e/s. Two different handles with one skeleton (ali.khan vs a1i_khan_official)
 * are sent to MUSHIN staff, never auto-verified. A display name never decides anything.
 */
const DECORATIONS = /(official|offical|theofficial|real|the|fanpage|fans|fan|fc|tv|hq|team|page|account|backup|private)/g;
const LEET: Record<string, string> = { "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s" };

export function handleSkeleton(handle: string): string {
  const ascii = foldConfusables(handle.normalize("NFKC")).text.toLowerCase().replace(/^@/, "");
  const base = ascii.replace(/[._\-\s]+/g, "").replace(/\d+$/, "");
  const leet = [...base].map((ch) => LEET[ch] ?? ch).join("");
  const stripped = leet.replace(DECORATIONS, "");
  return (stripped.length >= 3 ? stripped : leet).replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1");
}

/** Different handles that read the same to a person. Identical handles are the same account, not a look-alike. */
export function isLookalike(a: string, b: string): boolean {
  const x = a.toLowerCase().replace(/^@/, "");
  const y = b.toLowerCase().replace(/^@/, "");
  if (x === y) return false;
  const sx = handleSkeleton(x);
  return sx.length >= 3 && sx === handleSkeleton(y);
}

/** A follower band for claim screens ("10K–50K"): the exact count stays MUSHIN-measured and locked. */
export function followerBand(n: number | null): string | null {
  if (n === null || n <= 0) return null;
  const bands: [number, string][] = [[1_000_000, "1M+"], [500_000, "500K–1M"], [100_000, "100K–500K"], [50_000, "50K–100K"], [10_000, "10K–50K"], [5_000, "5K–10K"], [1_000, "1K–5K"]];
  return bands.find(([min]) => n >= min)?.[1] ?? "Under 1K";
}

/** MUSHIN-XXXXXX: 6 characters without 0/O/1/I, from crypto random bytes. */
export function newVerificationCode(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `MUSHIN-${[...bytes.slice(0, 6)].map((b) => alphabet[b % alphabet.length]).join("")}`;
}
