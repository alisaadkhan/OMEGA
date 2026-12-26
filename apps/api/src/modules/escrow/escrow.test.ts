import { describe, expect, it } from "vitest";
import { depositReference, FUTURE_RAILS, ManualVerifiedRailAdapter, RailUnavailableError, railFor } from "./manual-rail";
import { pkrToMinor, splitGross } from "./money";
import { canMoveOrder, ORDER_STATUSES } from "./order-state";
import { claimResolved, deposit, entriesJson, normalizeReference, payableResolved, payout, refund, release, type Posting } from "./postings";

const sum = (p: Posting) => p.entries.reduce((s, e) => s + e.delta, 0n);
const STAFF = "7d0c8a52-8f4e-4a43-9d2b-2f1a6b8c9e01";

describe("money split (integer paisa)", () => {
  it("gross = commission + tax + net for every amount and rate tried, nothing negative", () => {
    for (const gross of [1n, 2n, 3n, 99n, 100n, 101n, 9_999n, 150_050n, 2_500_000n, 99_999_999_999n]) {
      for (const c of [0, 1, 250, 999, 1000, 1500, 5000]) {
        for (const t of [0, 1, 100, 1000, 5000]) {
          const s = splitGross(gross, c, t);
          expect(s.commissionMinor + s.taxMinor + s.netMinor).toBe(gross);
          for (const v of [s.commissionMinor, s.taxMinor, s.netMinor]) expect(v >= 0n).toBe(true);
        }
      }
    }
  });
  it("rounds commission and tax down, so the creator keeps the remainder", () => {
    expect(splitGross(999n, 1000, 0)).toEqual({ grossMinor: 999n, commissionMinor: 99n, taxMinor: 0n, netMinor: 900n });
    expect(splitGross(1_000_000n, 1000, 100)).toEqual({ grossMinor: 1_000_000n, commissionMinor: 100_000n, taxMinor: 9_000n, netMinor: 891_000n });
  });
  it("refuses floats, zero, negatives, amounts over the cap and rates out of range", () => {
    expect(() => splitGross(0n, 1000, 0)).toThrow(RangeError);
    expect(() => splitGross(-5n, 1000, 0)).toThrow(RangeError);
    expect(() => splitGross(100_000_000_001n, 1000, 0)).toThrow(RangeError);
    expect(() => splitGross(1.5 as unknown as bigint, 1000, 0)).toThrow(RangeError);
    expect(() => splitGross(100n, 10.5, 0)).toThrow(RangeError);
    expect(() => splitGross(100n, 5001, 0)).toThrow(RangeError);
    expect(() => splitGross(100n, 0, -1)).toThrow(RangeError);
  });
  it("reads PKR text into paisa without floats", () => {
    expect(pkrToMinor("15,000.50")).toBe(1_500_050n);
    expect(pkrToMinor(" 15000 ")).toBe(1_500_000n);
    expect(pkrToMinor("0.1")).toBe(10n);
    for (const bad of ["1.234", "-5", "1e5", "abc", "", "Rs 500"]) expect(() => pkrToMinor(bad)).toThrow(RangeError);
  });
});

describe("order lifecycle (spec D.3)", () => {
  it("paid, refunded and cancelled are final", () => {
    for (const to of ORDER_STATUSES) for (const from of ["paid", "refunded", "cancelled"] as const) expect(canMoveOrder(from, to)).toBe(false);
  });
  it("money can leave escrow only after completion, and a refund only before release", () => {
    for (const from of ORDER_STATUSES) {
      expect(canMoveOrder(from, "payout_queued")).toBe(from === "clearing");
      expect(canMoveOrder(from, "refunded")).toBe(["funded", "expired_unclaimed", "disputed"].includes(from));
    }
  });
  it("an unclaimed creator's deposit either reaches a claimed order or expires to a refund", () => {
    expect(ORDER_STATUSES.filter((s) => canMoveOrder("funded_awaiting_claim", s))).toEqual(["funded", "expired_unclaimed"]);
    expect(ORDER_STATUSES.filter((s) => canMoveOrder("expired_unclaimed", s))).toEqual(["refunded"]);
  });
});

describe("ledger postings balance to zero", () => {
  const s = splitGross(2_500_000n, 1000, 100);
  it.each([
    ["deposit (claimed)", deposit("o1", s, "BANK-REF-1", true)],
    ["deposit (unclaimed)", deposit("o1", s, "BANK-REF-1", false)],
    ["claim resolved", claimResolved("o1", s)],
    ["release", release("o1", s, true)],
    ["release (payable held)", release("o1", s, false)],
    ["payable resolved", payableResolved("o1", s)],
    ["payout", payout("o1", s.netMinor, "RAAST-123")],
    ["refund", refund("o1", s.grossMinor, "BANK-REF-2", "escrow_hold")],
    ["split release (creator share)", release("o1", splitGross(1_000_000n, 1000, 100), true)],
    ["split refund (brand share)", refund("o1", 1_500_000n, "BANK-REF-3", "escrow_hold")],
  ])("%s", (_n, p) => {
    expect(sum(p)).toBe(0n);
    expect(p.entries.every((e) => e.delta !== 0n)).toBe(true);
  });
  it("a whole funded → released → paid order nets to zero, with commission and tax kept", () => {
    const all = [deposit("o1", s, "BANK-1", true), release("o1", s, true), payout("o1", s.netMinor, "RAAST-1")].flatMap((p) => p.entries);
    const by = (a: string) => all.filter((e) => e.account === a).reduce((x, e) => x + e.delta, 0n);
    expect(all.reduce((x, e) => x + e.delta, 0n)).toBe(0n);
    expect([by("escrow_hold"), by("creator_payable")]).toEqual([0n, 0n]);
    expect(by("platform_commission") + by("tax_withheld") + by("payout_disbursed")).toBe(s.grossMinor);
  });
  it("release without commission or tax has no zero-amount entries", () => {
    expect(release("o1", splitGross(1000n, 0, 0), true).entries).toHaveLength(2);
  });
  it("keys are fixed per order and step; references are required for money that moves", () => {
    expect(deposit("o1", s, "BANK-1", true).idempotencyKey).toBe(deposit("o1", s, "OTHER", true).idempotencyKey);
    expect(() => payout("o1", s.netMinor, " ")).toThrow(RangeError);
    expect(() => payout("o1", 0n, "RAAST-1")).toThrow(RangeError);
    expect(JSON.parse(entriesJson(payout("o1", s.netMinor, "RAAST-1")))).toEqual([{ account: "creator_payable", delta: -Number(s.netMinor) }, { account: "payout_disbursed", delta: Number(s.netMinor) }]);
  });
});

describe("manual verified rail", () => {
  it("only turns a named staff member's confirmed transfer reference into a payout posting", () => {
    const rail = new ManualVerifiedRailAdapter();
    const s = splitGross(100_000n, 1000, 0);
    const r = rail.confirmTransfer({ orderId: "o1", split: s, transferReference: "RAAST-998877", confirmedByStaffId: STAFF });
    expect(r.posting).toMatchObject({ kind: "payout", externalRef: "RAAST998877" });
    expect(() => rail.confirmTransfer({ orderId: "o1", split: s, transferReference: "RAAST-1", confirmedByStaffId: "someone" })).toThrow(RangeError);
    expect(() => rail.confirmTransfer({ orderId: "o1", split: s, transferReference: "", confirmedByStaffId: STAFF })).toThrow(RangeError);
  });
});

describe("payment rails (spec D.4): one contract, only the manual rail works, every future rail fails closed", () => {
  const s = splitGross(500_000n, 1000, 0);
  it("the manual rail turns staff-confirmed transfers into balanced deposit, payout and refund postings", () => {
    const rail = railFor("manual_verified");
    expect(rail.createDepositIntent("1b2c3d4e-0000-4000-8000-000000000001", 500_000n)).toMatchObject({ reference: "MUSHIN-1B2C3D4E00", instructions: "bank_transfer" });
    expect(rail.verifyDeposit({ orderId: "o1", split: s, transferReference: "HBL-1", confirmedByStaffId: STAFF, creatorAccepted: false }).posting.entries.map((e) => e.account)).toEqual(["brand_deposit", "escrow_awaiting_claim"]);
    expect(rail.verifyPayout({ orderId: "o1", amountMinor: 300_000n, transferReference: "RAAST-2", confirmedByStaffId: STAFF }).posting).toMatchObject({ kind: "payout", externalRef: "RAAST2" });
    expect(rail.processRefund({ orderId: "o1", amountMinor: 200_000n, transferReference: "HBL-REF-3", confirmedByStaffId: STAFF, from: "escrow_hold" }).posting.entries).toEqual([{ account: "escrow_hold", delta: -200_000n }, { account: "brand_refund", delta: 200_000n }]);
    expect(() => rail.verifyPayout({ orderId: "o1", amountMinor: 1n, transferReference: "RAAST-2", confirmedByStaffId: "not-staff" })).toThrow(RangeError);
    expect(() => rail.handleWebhook({ paid: true })).toThrow(RailUnavailableError);
    expect(depositReference("abcdef12-3456-4789-8abc-def012345678")).toBe("MUSHIN-ABCDEF1234");
  });
  it.each(FUTURE_RAILS)("%s refuses every call, so no payment can be reported without a real connection", (mode) => {
    const rail = railFor(mode);
    const calls = [
      () => rail.createDepositIntent("o1", 1n),
      () => rail.verifyDeposit({ orderId: "o1", split: s, transferReference: "X-1", confirmedByStaffId: STAFF, creatorAccepted: true }),
      () => rail.initiatePayout("o1"),
      () => rail.verifyPayout({ orderId: "o1", amountMinor: 1n, transferReference: "X-1", confirmedByStaffId: STAFF }),
      () => rail.processRefund({ orderId: "o1", amountMinor: 1n, transferReference: "X-1", confirmedByStaffId: STAFF, from: "escrow_hold" }),
      () => rail.handleWebhook({ status: "paid" }),
    ];
    for (const c of calls) expect(c).toThrow(RailUnavailableError);
  });
  it("an unknown mode has no rail", () => {
    expect(() => railFor("paddle")).toThrow(RailUnavailableError);
  });
});

describe("transfer references (security review of 9449390)", () => {
  it("one form however typed: upper case, letters and digits only; fewer than 3 is refused", () => {
    for (const r of ["IBFT-778899", "ibft 778899", "I.B.F.T/778899", " ibft_778_899 "]) expect(normalizeReference(r)).toBe("IBFT778899");
    expect(deposit("o1", splitGross(100_000n, 1000, 0), "ibft-77-88", true).externalRef).toBe("IBFT7788");
    expect(() => deposit("o1", splitGross(100_000n, 1000, 0), "--1-", true)).toThrow(RangeError);
    // Letters outside ASCII are refused, not case-mapped: "ı".toUpperCase() is "I" in the API but the database strips it
    // (security review of 003e1ed), and full-width digits look like a reference but are another one.
    for (const r of ["ıBFT778899", "straße-12345", "ＩＢＦＴ778899", "IBFT\u200B778899", "IBFT+778899"]) expect(() => normalizeReference(r)).toThrow(RangeError);
  });
});
