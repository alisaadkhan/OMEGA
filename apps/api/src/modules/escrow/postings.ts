import { TRANSFER_REFERENCE } from "@mushin/contracts";
import type { Split } from "./money";

/**
 * Balanced ledger postings for escrow.post (migration 0157). Each builder returns entries that sum to zero; the database
 * refuses any that do not, and refuses a holding balance below zero. Idempotency keys are derived from the order and
 * the step, so a retried request can never post twice.
 */
export type LedgerAccount =
  | "brand_deposit" | "escrow_hold" | "escrow_awaiting_claim" | "platform_commission" | "tax_withheld" | "creator_payable"
  | "payable_awaiting_claim" | "payout_disbursed" | "brand_refund";
export type PostingKind = "deposit" | "hold_for_claim" | "claim_resolved" | "release" | "hold_payable" | "payable_resolved" | "payout" | "refund";
export type Posting = { kind: PostingKind; idempotencyKey: string; externalRef: string | null; entries: { account: LedgerAccount; delta: bigint }[] };

/**
 * One form for a bank or provider reference (security review of 9449390): letters and digits only, upper case, so
 * "IBFT-778899", "ibft 778899" and "IBFT778899" are the same transfer everywhere a reference may be used only once.
 * The same rule is `escrow.normalized_reference` in migration 0160.
 */
export const normalizeReference = (r: string): string => {
  // Printable ASCII only (security review of 003e1ed): upper-casing other letters ("ı" → "I", "ß" → "SS") would give
  // the API and the database different forms. Stripped first, then upper-cased, in the database's order.
  if (!TRANSFER_REFERENCE.test(r.trim())) throw new RangeError("a reference has letters, digits, spaces and . _ / # : - only");
  return r.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
};
const ref = (r: string) => {
  const t = normalizeReference(r);
  if (t.length < 3 || t.length > 200) throw new RangeError("a bank or provider reference has 3 to 200 letters or digits");
  return t;
};

/** The brand's verified deposit lands in escrow (or, for an unclaimed creator, in the awaiting-claim hold). */
export function deposit(orderId: string, split: Split, externalRef: string, creatorClaimed: boolean): Posting {
  return {
    kind: "deposit", idempotencyKey: `deposit:${orderId}`, externalRef: ref(externalRef),
    entries: [{ account: "brand_deposit", delta: -split.grossMinor }, { account: creatorClaimed ? "escrow_hold" : "escrow_awaiting_claim", delta: split.grossMinor }],
  };
}

/** The creator claimed and accepted in time: the hold becomes ordinary escrow. */
export function claimResolved(orderId: string, split: Split): Posting {
  return {
    kind: "claim_resolved", idempotencyKey: `claim_resolved:${orderId}`, externalRef: null,
    entries: [{ account: "escrow_awaiting_claim", delta: -split.grossMinor }, { account: "escrow_hold", delta: split.grossMinor }],
  };
}

/** Work completed: escrow splits into commission, tax and the creator's payable (or a payable held until claimed). */
export function release(orderId: string, split: Split, creatorCanBePaid: boolean): Posting {
  const entries: Posting["entries"] = [
    { account: "escrow_hold", delta: -split.grossMinor },
    { account: creatorCanBePaid ? "creator_payable" : "payable_awaiting_claim", delta: split.netMinor },
  ];
  if (split.commissionMinor > 0n) entries.push({ account: "platform_commission", delta: split.commissionMinor });
  if (split.taxMinor > 0n) entries.push({ account: "tax_withheld", delta: split.taxMinor });
  return { kind: "release", idempotencyKey: `release:${orderId}`, externalRef: null, entries };
}

export function payableResolved(orderId: string, split: Split): Posting {
  return {
    kind: "payable_resolved", idempotencyKey: `payable_resolved:${orderId}`, externalRef: null,
    entries: [{ account: "payable_awaiting_claim", delta: -split.netMinor }, { account: "creator_payable", delta: split.netMinor }],
  };
}

const positive = (v: bigint) => {
  if (v <= 0n) throw new RangeError("an amount that moves is more than zero");
  return v;
};

/**
 * A staff-confirmed transfer to the creator's verified payout method: what the order owes the creator (the net, or a
 * dispute split's share; the database checks it equals the creator's payable balance).
 */
export function payout(orderId: string, amountMinor: bigint, transferReference: string): Posting {
  const a = positive(amountMinor);
  return {
    kind: "payout", idempotencyKey: `payout:${orderId}`, externalRef: ref(transferReference),
    entries: [{ account: "creator_payable", delta: -a }, { account: "payout_disbursed", delta: a }],
  };
}

/** Money back to the brand from whichever hold has it (before release; for a dispute split, the brand's part). */
export function refund(orderId: string, amountMinor: bigint, transferReference: string, from: "escrow_hold" | "escrow_awaiting_claim"): Posting {
  const a = positive(amountMinor);
  return {
    kind: "refund", idempotencyKey: `refund:${orderId}`, externalRef: ref(transferReference),
    entries: [{ account: from, delta: -a }, { account: "brand_refund", delta: a }],
  };
}

/** The jsonb argument for escrow.post (amounts as JSON numbers; all are within Number.MAX_SAFE_INTEGER by the cap). */
export function entriesJson(p: Posting): string {
  return JSON.stringify(p.entries.map((e) => ({ account: e.account, delta: Number(e.delta) })));
}
