/**
 * Reads a price out of a creator's reply to MUSHIN's rate question (owner, 30 Dec): "Rs 25,000", "25k", "1.5 lakh",
 * "PKR 30000 per video". Quoted text from MUSHIN's own email is ignored, and numbers that are follower or view counts
 * are skipped. Staff still choose to publish it: `pkr` is set only when the reply holds exactly one price.
 */
const QUOTE_START = /^(on .+wrote:|-{2,}\s*original message|from:\s.+@)/i;
const UNIT: Record<string, number> = { k: 1_000, thousand: 1_000, lac: 100_000, lacs: 100_000, lakh: 100_000, lakhs: 100_000 };
const AMOUNT = /(rs\.?|pkr|rupees?)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lacs?|lakhs?)?\b\s*(\/-|rs\.?|pkr|rupees?)?\s*([a-z]+)?/gi;
const COUNTS = /^(followers?|views?|subscribers?|subs|likes?|reels?|videos?|posts?|stories|days?|hours?|mins?|minutes?|seconds?|sec|percent|am|pm)$/i;

export const MIN_RATE_PKR = 1_000;
export const MAX_RATE_PKR = 10_000_000;

/** The reply without the quoted original below it (or lines starting with ">"). */
export function ownText(body: string): string {
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (QUOTE_START.test(line.trim())) break;
    if (!line.trim().startsWith(">")) out.push(line);
  }
  return out.join("\n");
}

export function readRatePrices(body: string): { amounts: number[]; pkr: number | null } {
  const found = new Set<number>();
  for (const m of ownText(body).matchAll(AMOUNT)) {
    const [, before, digits = "", unit, after, next] = m;
    if (next && COUNTS.test(next)) continue;
    const plain = Number(digits.replace(/,/g, ""));
    if (!Number.isFinite(plain)) continue;
    const marked = Boolean(before || after || unit);
    // Unmarked numbers count only when they look like a price (whole thousands), never a phone number or a year.
    if (!marked && (digits.replace(/\D/g, "").length > 8 || plain % 500 !== 0 || (plain >= 1900 && plain <= 2100))) continue;
    const pkr = Math.round(plain * (unit ? UNIT[unit.toLowerCase()] ?? 1 : 1));
    if (pkr >= MIN_RATE_PKR && pkr <= MAX_RATE_PKR) found.add(pkr);
  }
  const amounts = [...found].sort((a, b) => a - b);
  return { amounts, pkr: amounts.length === 1 ? amounts[0]! : null };
}
