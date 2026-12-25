/**
 * Data minimisation before any external inference (spec §20.4): fields that can hold secrets or payout identifiers are
 * dropped by name, and contact details inside the remaining text are masked. The model needs to compare evidence, not
 * to read anyone's email address or account number.
 */
const DROP_FIELD = /(token|secret|password|passcode|otp|iban|account.?number|payout|bank|card|cnic|raast|cookie|session|private.?message)/i;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
// Seven or more digits, allowing spaces, dots and dashes between them (phone numbers, account and CNIC numbers).
const LONG_NUMBER = /\+?\d(?:[\s.-]?\d){6,}/g;
// Query strings and fragments can carry tokens: keep the host and path, which identify a profile.
const URL_TAIL = /(https?:\/\/[^\s?#]+)[?#][^\s]*/gi;
export const MAX_FIELD_CHARS = 2_000;

export function redactForInference(fields: Record<string, string>): { fields: Record<string, string>; dropped: string[] } {
  const out: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [name, raw] of Object.entries(fields)) {
    if (DROP_FIELD.test(name)) {
      dropped.push(name);
      continue;
    }
    out[name] = raw.replace(URL_TAIL, "$1").replace(EMAIL, "[email]").replace(LONG_NUMBER, "[number]").slice(0, MAX_FIELD_CHARS);
  }
  return { fields: out, dropped };
}
