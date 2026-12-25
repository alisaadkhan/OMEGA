/**
 * Contact-leakage scanner (spec C.4 bio scanner and pre-deposit message masking; overnight CP-4 foundation). Finds
 * phone numbers, emails, WhatsApp / Telegram links, @handles and outside payment links, including common
 * obfuscations ("name [at] gmail [dot] com", spaced digits, digits written as words). The bare word "at" is not read as
 * "@" (too many false alarms: "pay at paypal.me"). Times, prices, dates and follower counts are not contacts. No route
 * uses it yet.
 */
export type LeakKind = "phone" | "email" | "messaging_link" | "handle" | "payment_link";
export type Leak = { kind: LeakKind; start: number; end: number };

const DIGIT_WORDS: Record<string, string> = { zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };

const PATTERNS: { kind: LeakKind; re: RegExp }[] = [
  // A literal "@" or "." joins only without spaces; the written forms [at] (at) [dot] (dot) may have spaces around them.
  { kind: "email", re: /[\p{L}\p{N}._%+-]+(?:@|\s*[[(]at[\])]\s*)(?:[\p{L}\p{N}-]+(?:\.|\s*[[(]dot[\])]\s*))+\p{L}{2,}\b/giu },
  { kind: "messaging_link", re: /\b(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com\/|t\.me|telegram\.me)\S*/gi },
  { kind: "payment_link", re: /\b(?:https?:\/\/)?(?:paypal\.me|buymeacoffee\.com|ko-fi\.com|payoneer\.com|wise\.com\/pay|easypaisa\.com\.pk|jazzcash\.com\.pk|sadapay\.pk|nayapay\.com)\S*/gi },
  // A Pakistani mobile (03xx…, +92 3xx…, 0092…) or any 10–15 digit run, allowing spaces, dots and dashes between digits.
  { kind: "phone", re: /(?<![\d:,.])(?:\+|00)?\d(?:[\s.-]?\d){9,14}(?![\d:,])/g },
  { kind: "handle", re: /(?<![\p{L}\p{N}._%+-])@[A-Za-z0-9._]{3,30}\b/gu },
];

/** Digit words → digits ("zero three" → "0    3    "), keeping the text length so positions stay true. */
function normaliseDigitWords(text: string): string {
  return text.replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi, (w) => (DIGIT_WORDS[w.toLowerCase()] ?? w).padEnd(w.length, " "));
}
// In the digit-word copy, a written-out number leaves up to 5 spaces between digits.
const WORD_PHONE = /(?<![\d:,.])\d(?:[\s.-]{1,6}\d){9,14}(?![\d:,])/g;

export function findContactLeaks(text: string): Leak[] {
  const leaks: Leak[] = [];
  const words = normaliseDigitWords(text);
  const passes: { kind: LeakKind; re: RegExp; v: string }[] = PATTERNS.map((p) => ({ ...p, v: text }));
  // Only when a digit was written as a word: the wider gaps this pass allows would otherwise join unrelated numbers.
  if (words !== text) passes.push({ kind: "phone", re: WORD_PHONE, v: words });
  for (const { kind, re, v } of passes) {
    for (const m of v.matchAll(re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (kind === "phone" && !isPhoneLike(m[0])) continue;
      if (leaks.some((l) => start < l.end && end > l.start)) continue;
      leaks.push({ kind, start, end });
    }
  }
  return leaks.sort((a, b) => a.start - b.start);
}

function isPhoneLike(s: string): boolean {
  const digits = s.replace(/\D/g, "");
  // Pakistani mobiles, numbers written with a country code, or long runs that are no plausible price or count.
  return /^(?:0092|92)?0?3\d{9}$/.test(digits) || /^(?:\+|00)/.test(s) || digits.length >= 11;
}

/** Replaces each leak with a placeholder (pre-deposit masking). */
export function maskContactLeaks(text: string): string {
  let out = "";
  let at = 0;
  for (const l of findContactLeaks(text)) {
    out += text.slice(at, l.start) + `[${l.kind.replace("_", " ")} hidden]`;
    at = l.end;
  }
  return out + text.slice(at);
}
