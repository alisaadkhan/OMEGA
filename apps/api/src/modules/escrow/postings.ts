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

const ref = (r: string) => {
  const t = r.trim();
  if (t.length < 3 || t.length > 200) throw new RangeError("a bank or provider reference is 3 to 200 characters");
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

/** A staff-confirmed transfer to the creator's verified payout method. */
export function payout(orderId: string, split: Split, transferReference: string): Posting {
  return {
    kind: "payout", idempotencyKey: `payout:${orderId}`, externalRef: ref(transferReference),
    entries: [{ account: "creator_payable", delta: -split.netMinor }, { account: "payout_disbursed", delta: split.netMinor }],
  };
}

/** Money back to the brand from whichever hold has it (before release only). */
export function refund(orderId: string, split: Split, transferReference: string, from: "escrow_hold" | "escrow_awaiting_claim"): Posting {
  return {
    kind: "refund", idempotencyKey: `refund:${orderId}`, externalRef: ref(transferReference),
    entries: [{ account: from, delta: -split.grossMinor }, { account: "brand_refund", delta: split.grossMinor }],
  };
}

/** The jsonb argument for escrow.post (amounts as JSON numbers; all are within Number.MAX_SAFE_INTEGER by the cap). */
export function entriesJson(p: Posting): string {
  return JSON.stringify(p.entries.map((e) => ({ account: e.account, delta: Number(e.delta) })));
}
