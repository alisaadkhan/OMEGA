/**
 * Contact-leakage scanner (spec C.4 bio scanner and pre-deposit message masking; overnight CP-4 foundation). Finds
 * phone numbers, emails, WhatsApp / Telegram links, @handles and outside payment links, including common
 * obfuscations ("name [at] gmail [dot] com", spaced digits, digits written as words). The bare word "at" is not read as
 * "@" (too many false alarms: "pay at paypal.me"). Times, prices, dates and follower counts are not contacts.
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

/**
 * Homoglyphs and look-alike digits (Stage 2): Cyrillic/Greek letters that look Latin, full-width forms, Arabic-Indic and
 * circled digits become their ASCII twins; zero-width characters are dropped; "name at gmail dot com" style spellings
 * of well-known mail domains become "@" and ".". Matching runs on this copy; every match maps back to the original
 * text through `from`/`to`, so masking replaces exactly what the person wrote.
 */
const CONFUSABLES: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "һ": "h", "ӏ": "l",
  "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P", "С": "C", "Т": "T", "Х": "X",
  "α": "a", "ο": "o", "ε": "e", "ρ": "p", "ν": "v", "τ": "t", "ι": "i", "κ": "k", "Ο": "O", "Α": "A", "Ε": "E",
  "＠": "@", "﹫": "@", "．": ".", "。": ".", "․": ".",
};
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/;
type Folded = { text: string; from: number[]; to: number[] };

export function foldConfusables(input: string): Folded {
  const out: string[] = [];
  const from: number[] = [];
  const to: number[] = [];
  // One map entry per UTF-16 unit of the output (review of fd0e048): an emoji is two units, and one entry for both
  // shifted every later position by one, so a mask after emoji fell short of the contact's last characters.
  const push = (ch: string, a: number, b: number) => { for (const unit of ch.split("")) { out.push(unit); from.push(a); to.push(b); } };
  let i = 0;
  for (const ch of input) {
    const start = i;
    i += ch.length;
    if (ZERO_WIDTH.test(ch)) continue;
    const cp = ch.codePointAt(0) ?? 0;
    let mapped = CONFUSABLES[ch];
    if (!mapped && cp >= 0xff01 && cp <= 0xff5e) mapped = String.fromCharCode(cp - 0xfee0); // full-width ASCII
    if (!mapped && cp >= 0x0660 && cp <= 0x0669) mapped = String(cp - 0x0660); // Arabic-Indic digits
    if (!mapped && cp >= 0x06f0 && cp <= 0x06f9) mapped = String(cp - 0x06f0); // Extended Arabic-Indic (Urdu)
    if (!mapped && cp >= 0x2460 && cp <= 0x2468) mapped = String(cp - 0x245f); // circled 1–9
    if (!mapped && cp === 0x24ea) mapped = "0";
    if (!mapped && cp >= 0x1d7ce && cp <= 0x1d7ff) mapped = String((cp - 0x1d7ce) % 10); // mathematical digits
    if (!mapped && ch.length === 1) {
      const nfkc = ch.normalize("NFKC");
      if (nfkc.length === 1 && nfkc.charCodeAt(0) < 0x80) mapped = nfkc;
    }
    push(mapped ?? ch, start, i);
  }
  let text = out.join("");
  // Spelled-out mail domains: " at gmail dot com" → "@gmail.com" (only well-known providers and real TLDs).
  const spelled = /\s+(?:at|\(at\)|\[at\])\s+(gmail|yahoo|hotmail|outlook|icloud|proton|protonmail|live|ymail)\s+(?:dot|\(dot\)|\[dot\])\s+(com|pk|net|org|co)\b/gi;
  const domainDot = /\b(gmail|yahoo|hotmail|outlook|icloud|proton|protonmail|live|ymail)\s+(?:dot|\(dot\)|\[dot\])\s+(com|pk|net|org|co)\b/gi;
  for (const re of [spelled, domainDot]) {
    let m: RegExpExecArray | null;
    const pieces: { s: number; e: number; r: string }[] = [];
    while ((m = re.exec(text))) pieces.push({ s: m.index, e: m.index + m[0].length, r: re === spelled ? `@${m[1]}.${m[2]}` : `${m[1]}.${m[2]}` });
    for (const p of pieces.reverse()) {
      const a = from[p.s] ?? 0;
      const b = to[p.e - 1] ?? a;
      text = text.slice(0, p.s) + p.r + text.slice(p.e);
      from.splice(p.s, p.e - p.s, ...Array.from({ length: p.r.length }, () => a));
      to.splice(p.s, p.e - p.s, ...Array.from({ length: p.r.length }, () => b));
    }
  }
  return inStep({ text, from, to });
}

/** Every map keeps one entry per UTF-16 unit of its text; a mismatch is a bug and refuses the text instead of masking it wrongly. */
function inStep(f: Folded): Folded {
  if (f.from.length !== f.text.length || f.to.length !== f.text.length) throw new Error("contact masking: position map out of step with the text");
  return f;
}

/**
 * Percent-encoding (reviews of 003e1ed, bdf2c14, 1393c28 and 75cd631). The whole text is decoded, not word by word, so a
 * contact split over several words is still one match; every run of %XX escapes is read as UTF-8 on its own (Buffer,
 * never throws), so a stray "%" cannot stop it; each round's result is folded for look-alikes again. Every pass runs on
 * every form, and each match maps back to the characters the person wrote (the run of escapes it came from). Text still
 * changing after MAX_DECODES rounds has each still-encoded word hidden as a link: only someone hiding an address
 * encodes it that often.
 */
const MAX_DECODES = 10;
const ESCAPE_RUN = /(?:%[0-9a-f]{2})+/gi;

/** `outer` was computed on `inner.text`; the result maps `outer.text` straight to what `inner` maps to. */
function compose(outer: Folded, inner: Folded): Folded {
  return inStep({
    text: outer.text,
    from: outer.from.map((a) => inner.from[a] ?? 0),
    to: outer.to.map((b) => inner.to[b - 1] ?? inner.to[inner.to.length - 1] ?? 0),
  });
}

/** One decoding round: each run of %XX escapes becomes its UTF-8 text, every character of it mapped to the run. */
function decodeRound(f: Folded): Folded {
  const text: string[] = [];
  const from: number[] = [];
  const to: number[] = [];
  let i = 0;
  const copy = (until: number) => {
    for (; i < until; i++) { text.push(f.text[i] as string); from.push(f.from[i] ?? 0); to.push(f.to[i] ?? 0); }
  };
  for (const m of f.text.matchAll(ESCAPE_RUN)) {
    copy(m.index);
    const a = f.from[m.index] ?? 0;
    const b = f.to[m.index + m[0].length - 1] ?? a;
    for (const unit of Buffer.from(m[0].replace(/%/g, ""), "hex").toString("utf8").split("")) { text.push(unit); from.push(a); to.push(b); }
    i = m.index + m[0].length;
  }
  copy(f.text.length);
  return inStep({ text: text.join(""), from, to });
}

/** The text as written (folded), then each decoding round (folded again); the last flag: still changing at the bound. */
function decodedForms(input: string): { forms: Folded[]; endless: boolean } {
  const forms = [foldConfusables(input)];
  for (let i = 0; i < MAX_DECODES; i++) {
    const last = forms[forms.length - 1] as Folded;
    if (!last.text.includes("%")) return { forms, endless: false };
    const decoded = decodeRound(last);
    if (decoded.text === last.text) return { forms, endless: false };
    forms.push(compose(foldConfusables(decoded.text), decoded));
  }
  const last = forms[forms.length - 1] as Folded;
  return { forms, endless: decodeRound(last).text !== last.text };
}

/** Every match of every pass on one form, in that form's positions. */
function formLeaks(text: string): Leak[] {
  const leaks: Leak[] = [];
  // One host list for text and links (security review of 003e1ed): "whatsapp.com", "m.me" or "paypal.com" in a note is
  // caught as in a portfolio link; the whole word is the leak.
  for (const m of text.matchAll(/\S+/g)) {
    const kind = contactHostKind(m[0]);
    if (kind) leaks.push({ kind, start: m.index, end: m.index + m[0].length });
  }
  const words = normaliseDigitWords(text);
  const passes: { kind: LeakKind; re: RegExp; v: string }[] = PATTERNS.map((p) => ({ ...p, v: text }));
  // Only when a digit was written as a word: the wider gaps this pass allows would otherwise join unrelated numbers.
  if (words !== text) passes.push({ kind: "phone", re: WORD_PHONE, v: words });
  for (const { kind, re, v } of passes) {
    for (const m of v.matchAll(re)) {
      if (kind === "phone" && !isPhoneLike(m[0])) continue;
      leaks.push({ kind, start: m.index, end: m.index + m[0].length });
    }
  }
  return leaks;
}

/** Every match of every pass on every form, overlaps included, in positions of the original text (longest first). */
function rawLeaks(input: string): Leak[] {
  const { forms, endless } = decodedForms(input);
  const out: Leak[] = [];
  for (const f of forms) {
    for (const l of formLeaks(f.text)) out.push({ kind: l.kind, start: f.from[l.start] ?? 0, end: f.to[l.end - 1] ?? input.length });
  }
  if (endless) {
    const f = forms[forms.length - 1] as Folded;
    for (const m of f.text.matchAll(/\S*%[0-9a-f]{2}\S*/gi)) out.push({ kind: "messaging_link", start: f.from[m.index] ?? 0, end: f.to[m.index + m[0].length - 1] ?? input.length });
  }
  return out.sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * Overlapping matches become one span covering all of them (review of bdf2c14: dropping a match that overlapped an
 * earlier one left "0300 123456" visible in "0300 123456 7/wa.me"). The span is named after its longest match and
 * keeps every kind found in it.
 */
function mergeLeaks(leaks: Leak[]): (Leak & { kinds: LeakKind[] })[] {
  const out: (Leak & { kinds: LeakKind[]; longest: number })[] = [];
  for (const l of leaks) {
    const last = out[out.length - 1];
    if (last && l.start < last.end) {
      if (l.end - l.start > last.longest) Object.assign(last, { kind: l.kind, longest: l.end - l.start });
      last.end = Math.max(last.end, l.end);
      if (!last.kinds.includes(l.kind)) last.kinds.push(l.kind);
    } else out.push({ ...l, kinds: [l.kind], longest: l.end - l.start });
  }
  return out.map(({ kind, start, end, kinds }) => ({ kind, start, end, kinds }));
}

export function findContactLeaks(input: string): Leak[] {
  return mergeLeaks(rawLeaks(input)).map(({ kind, start, end }) => ({ kind, start, end }));
}

function isPhoneLike(s: string): boolean {
  const digits = s.replace(/\D/g, "");
  // Pakistani mobiles, numbers written with a country code, or long runs that are no plausible price or count.
  return /^(?:0092|92)?0?3\d{9}$/.test(digits) || /^(?:\+|00)/.test(s) || digits.length >= 11;
}

/** Replaces each leak with a placeholder (pre-deposit masking). */
export function maskContactLeaks(text: string): string {
  return maskLeaks(text).text;
}

const ALL_KINDS: readonly LeakKind[] = ["phone", "email", "messaging_link", "handle", "payment_link"];

/** Replaces each found contact of the given kinds with "[kind hidden]"; returns the kinds found (for the leakage log). */
export function maskLeaks(text: string, kinds: readonly LeakKind[] = ALL_KINDS): { text: string; kinds: LeakKind[] } {
  // The kinds filter runs before merging, so a kind left out here can never shorten or absorb one that is masked.
  const leaks = mergeLeaks(rawLeaks(text).filter((l) => kinds.includes(l.kind)));
  let out = "";
  let at = 0;
  for (const l of leaks) {
    out += text.slice(at, l.start) + `[${l.kind.replace("_", " ")} hidden]`;
    at = l.end;
  }
  return { text: out + text.slice(at), kinds: [...new Set(leaks.flatMap((l) => l.kinds))] };
}

export const CONTACT_HOSTS: { kind: LeakKind; hosts: readonly string[] }[] = [
  { kind: "messaging_link", hosts: ["wa.me", "whatsapp.com", "t.me", "telegram.me", "telegram.org", "m.me", "messenger.com", "signal.me"] },
  { kind: "payment_link", hosts: ["paypal.me", "paypal.com", "buymeacoffee.com", "ko-fi.com", "payoneer.com", "wise.com", "easypaisa.com.pk", "jazzcash.com.pk", "sadapay.pk", "nayapay.com"] },
];
const HOST_TOKEN = /(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}/g;
/** The contact kind of the first CONTACT_HOSTS host (or a subdomain of one) named in the text, if any. */
function contactHostKind(text: string): LeakKind | null {
  for (const token of text.toLowerCase().match(HOST_TOKEN) ?? []) {
    for (const g of CONTACT_HOSTS) if (g.hosts.some((h) => token === h || token.endsWith(`.${h}`))) return g.kind;
  }
  return null;
}
// Inside a link only a Pakistani mobile counts as a phone: long numeric post and video ids are not phone numbers.
const PK_MOBILE = /(?<!\d)(?:\+92|0092|92|0)[\s.-]?3\d{2}[\s.-]?\d{7}(?!\d)/;

/**
 * A link brands will open (portfolio): parsed, not pattern-matched, so encoding tricks (wa%2Eme, upper case, a user
 * name before the host, a contact link inside a redirect) cannot hide a contact or payment link (security review,
 * 26 Dec). Returns the canonical https address, or no address and the kinds of contact found.
 */
export function checkLink(raw: string): { href: string | null; host: string | null; kinds: LeakKind[] } {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { href: null, host: null, kinds: [] };
  }
  if (u.protocol !== "https:" || u.username || u.password) return { href: null, host: null, kinds: [] };
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  // Every decoded form is checked (double encoding), and a malformed or endlessly encoded address is refused, not
  // checked as written (third security review, 26 Dec).
  const forms = [`${u.pathname}${u.search}${u.hash}`];
  for (let i = 0; ; i++) {
    const last = forms[forms.length - 1] as string;
    let next: string;
    try {
      next = decodeURIComponent(last);
    } catch {
      return { href: null, host, kinds: [] };
    }
    if (next === last) break;
    if (i === 3) return { href: null, host, kinds: [] };
    forms.push(next);
  }
  const kinds = new Set<LeakKind>();
  for (const text of [host, ...forms]) {
    // One host list for the address itself and for any address inside its path, query or fragment.
    // maskLeaks reads the same host list (formLeaks); the address itself is checked as one token.
    const k0 = contactHostKind(text);
    if (k0) kinds.add(k0);
    for (const k of maskLeaks(text, ["email", "messaging_link", "payment_link"]).kinds) kinds.add(k);
    if (PK_MOBILE.test(text)) kinds.add("phone");
  }
  return kinds.size ? { href: null, host, kinds: [...kinds] } : { href: u.href, host, kinds: [] };
}
