import type { Split } from "./money";
import { deposit, payout, refund, type Posting } from "./postings";

/**
 * Payment rails (spec D.4, Stage 3). One provider-agnostic contract; the pilot uses ManualVerifiedRailAdapter only
 * (spec D.1 pilot_payment_mode = manual_verified): MUSHIN never moves money through an API. The brand sends a bank /
 * wallet transfer and uploads the receipt; a staff member matches it against the settled statement; staff send payouts
 * and refunds by hand and record the reference. Each step returns the balanced ledger posting for escrow.post, which
 * refuses a reused reference. Future PSP adapters are typed stubs that refuse every call (fail closed): nothing here can
 * report a payment that did not happen. Paddle (brand SaaS plans explorer / growth / scale) is a separate module.
 */
const STAFF_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const staff = (id: string) => {
  if (!STAFF_ID.test(id)) throw new RangeError("a manual transfer is confirmed by a named staff member");
  return id;
};

export type DepositIntent = { orderId: string; amountMinor: bigint; reference: string; instructions: "bank_transfer" };
export type DepositConfirmation = { orderId: string; split: Split; transferReference: string; confirmedByStaffId: string; creatorAccepted: boolean };
export type ManualTransferConfirmation = { orderId: string; amountMinor: bigint; transferReference: string; confirmedByStaffId: string };
export type RefundConfirmation = ManualTransferConfirmation & { from: "escrow_hold" | "escrow_awaiting_claim" };
export type RailResult = { posting: Posting; confirmedByStaffId: string };

export interface PaymentRailAdapter {
  readonly mode: string;
  /** What the brand is asked to send, and the reference to quote. */
  createDepositIntent(orderId: string, amountMinor: bigint): DepositIntent;
  /** A settled deposit becomes the deposit posting (into escrow, or held for a creator who has not accepted yet). */
  verifyDeposit(c: DepositConfirmation): RailResult;
  /** Starting a payout. The manual rail has no API to call: a person sends it. */
  initiatePayout(orderId: string): { manual: true };
  /** A sent payout becomes the payout posting. */
  verifyPayout(c: ManualTransferConfirmation): RailResult;
  /** A sent refund becomes the refund posting. */
  processRefund(c: RefundConfirmation): RailResult;
  /** Provider callbacks. The manual rail has none and refuses any. */
  handleWebhook(body: unknown): never;
}

/** The reference a brand quotes on its transfer (not a secret: it only helps staff match the statement line). */
export const depositReference = (orderId: string) => `MUSHIN-${orderId.replace(/-/g, "").slice(0, 10).toUpperCase()}`;

export class RailUnavailableError extends Error {
  constructor(readonly rail: string) {
    super(`${rail} is not connected: no payment can be made or confirmed through it`);
  }
}

export class ManualVerifiedRailAdapter implements PaymentRailAdapter {
  readonly mode = "manual_verified" as const;

  createDepositIntent(orderId: string, amountMinor: bigint): DepositIntent {
    if (amountMinor <= 0n) throw new RangeError("nothing to deposit");
    return { orderId, amountMinor, reference: depositReference(orderId), instructions: "bank_transfer" };
  }

  verifyDeposit(c: DepositConfirmation): RailResult {
    return { posting: deposit(c.orderId, c.split, c.transferReference, c.creatorAccepted), confirmedByStaffId: staff(c.confirmedByStaffId) };
  }

  initiatePayout(): { manual: true } {
    return { manual: true };
  }

  verifyPayout(c: ManualTransferConfirmation): RailResult {
    return { posting: payout(c.orderId, c.amountMinor, c.transferReference), confirmedByStaffId: staff(c.confirmedByStaffId) };
  }

  processRefund(c: RefundConfirmation): RailResult {
    return { posting: refund(c.orderId, c.amountMinor, c.transferReference, c.from), confirmedByStaffId: staff(c.confirmedByStaffId) };
  }

  handleWebhook(): never {
    throw new RailUnavailableError("manual_verified");
  }

  /** A staff-confirmed transfer of the order's full net (the 0157 entry point). */
  confirmTransfer(c: { orderId: string; split: Split; transferReference: string; confirmedByStaffId: string }): RailResult {
    if (c.split.netMinor <= 0n) throw new RangeError("nothing to pay");
    return this.verifyPayout({ orderId: c.orderId, amountMinor: c.split.netMinor, transferReference: c.transferReference, confirmedByStaffId: c.confirmedByStaffId });
  }
}

/**
 * Future local PSPs (NayaPay Business Arc, Safepay, PayFast, Raast direct, IBFT). No credentials, contracts or webhook
 * secrets exist for any of them, so every call refuses; none can be selected while pilot_payment_mode is manual_verified.
 */
export type FutureRail = "nayapay_arc" | "safepay" | "payfast" | "raast" | "ibft";
export const FUTURE_RAILS: readonly FutureRail[] = ["nayapay_arc", "safepay", "payfast", "raast", "ibft"];
export class UnconnectedRailAdapter implements PaymentRailAdapter {
  constructor(readonly mode: FutureRail) {}
  private refuse(): never {
    throw new RailUnavailableError(this.mode);
  }
  createDepositIntent(): never { return this.refuse(); }
  verifyDeposit(): never { return this.refuse(); }
  initiatePayout(): never { return this.refuse(); }
  verifyPayout(): never { return this.refuse(); }
  processRefund(): never { return this.refuse(); }
  handleWebhook(): never { return this.refuse(); }
}

/** The rail for the policy's mode. Only manual_verified exists (the database allows no other mode). */
export function railFor(mode: string): PaymentRailAdapter {
  if (mode === "manual_verified") return new ManualVerifiedRailAdapter();
  if ((FUTURE_RAILS as readonly string[]).includes(mode)) return new UnconnectedRailAdapter(mode as FutureRail);
  throw new RailUnavailableError(mode);
}
