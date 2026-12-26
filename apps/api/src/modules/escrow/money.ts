/**
 * Marketplace escrow money rules (Phase 2B foundation, spec §7 / D, overnight CP-5). Integer minor units (paisa) only,
 * computed with BigInt so no amount ever passes through a float. Used by the Stage 3 escrow services.
 */
export type Split = { grossMinor: bigint; commissionMinor: bigint; taxMinor: bigint; netMinor: bigint };

const MAX_GROSS = 100_000_000_000n; // PKR 1 billion in paisa, the database's cap

function bps(v: number, name: string): bigint {
  if (!Number.isInteger(v) || v < 0 || v > 5000) throw new RangeError(`${name} must be a whole number of basis points from 0 to 5000`);
  return BigInt(v);
}

/**
 * Commission is taken from the gross; tax withholding (default 0 until the FBR / legal review) from what is left for
 * the creator. Both round down, so the creator receives the remainder and gross = commission + tax + net exactly.
 * Proposed basis: which amount tax applies to is a legal question (NEEDS OWNER DECISION before tax is turned on).
 */
export function splitGross(grossMinor: bigint, commissionBps: number, taxBps: number): Split {
  if (typeof grossMinor !== "bigint" || grossMinor <= 0n || grossMinor > MAX_GROSS) throw new RangeError("gross must be a positive whole amount of paisa within the cap");
  const commissionMinor = (grossMinor * bps(commissionBps, "commission")) / 10_000n;
  const taxMinor = ((grossMinor - commissionMinor) * bps(taxBps, "tax")) / 10_000n;
  return { grossMinor, commissionMinor, taxMinor, netMinor: grossMinor - commissionMinor - taxMinor };
}

/** "15,000.50" or "15000" (PKR) → 1500050n paisa. Refuses anything that is not a plain amount with at most 2 decimals. */
export function pkrToMinor(text: string): bigint {
  const t = text.trim().replace(/,/g, "");
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m?.[1]) throw new RangeError("not a PKR amount");
  return BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0"));
}
