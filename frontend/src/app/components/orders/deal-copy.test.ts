import { describe, expect, it } from "vitest";
import { breakdown, canManageDeals, MASKED, percent, rupees, rupeesToMinor, timeLeft } from "./deal-copy";

// The server's splitGross (apps/api/src/modules/escrow/money.ts), in BigInt: commission from the gross, tax from the
// rest, both rounded down. What checkout shows must be what the ledger will post.
function serverSplit(gross: bigint, commissionBps: number, taxBps: number) {
  const commission = (gross * BigInt(commissionBps)) / 10_000n;
  const tax = ((gross - commission) * BigInt(taxBps)) / 10_000n;
  return { commission, tax, net: gross - commission - tax };
}

describe("checkout money matches the ledger (Stage 3)", () => {
  it("breakdown rounds exactly as the server does, up to the largest order", () => {
    const grosses = [1, 99, 100, 101, 12_345, 999_999, 1_000_000, 2_500_000, 14_000_001, 99_999_999_999, 100_000_000_000];
    for (const g of grosses) {
      for (const c of [0, 1, 999, 1000, 1250, 5000]) {
        for (const t of [0, 1, 250, 500]) {
          const s = serverSplit(BigInt(g), c, t);
          const b = breakdown(g, c, t);
          expect([b.commissionMinor, b.taxMinor, b.netMinor]).toEqual([Number(s.commission), Number(s.tax), Number(s.net)]);
          expect(b.commissionMinor + b.taxMinor + b.netMinor).toBe(g);
        }
      }
    }
  });

  it("reads typed rupees as whole paisa and refuses anything else", () => {
    expect(rupeesToMinor("15,000")).toBe(1_500_000);
    expect(rupeesToMinor(" 15000.5 ")).toBe(1_500_050);
    expect(rupeesToMinor("0.01")).toBe(1);
    for (const bad of ["", "-5", "1.234", "1e5", "Rs 100", "12abc", "1,0.5.0"]) expect(rupeesToMinor(bad)).toBeNull();
  });

  it("shows paisa only when there are some", () => {
    expect(rupees(1_500_000)).toBe("Rs 15,000");
    expect(rupees(1_500_005)).toBe("Rs 15,000.05");
    expect(percent(1000)).toBe("10%");
    expect(percent(1250)).toBe("12.5%");
  });

  it("counts time left in hours, then days, and nothing once it has passed", () => {
    const now = Date.parse("2026-12-26T00:00:00Z");
    expect(timeLeft("2026-12-26T01:00:00Z", now)).toBe("1 hour");
    expect(timeLeft("2026-12-28T00:00:00Z", now)).toBe("48 hours");
    expect(timeLeft("2026-12-29T00:00:00Z", now)).toBe("3 days");
    expect(timeLeft("2026-12-25T23:00:00Z", now)).toBeNull();
    expect(timeLeft(null, now)).toBeNull();
  });

  it("recognises the server's masking marks", () => {
    expect(MASKED.test("WhatsApp me at [messaging link hidden]")).toBe(true);
    expect(MASKED.test("call me tomorrow")).toBe(false);
  });
});

describe("who may send funded orders and accept custom offers (28 Dec)", () => {
  it("only the workspace owner or an admin, as the server's requireBrandManager", () => {
    expect(canManageDeals("owner")).toBe(true);
    expect(canManageDeals("admin")).toBe(true);
    // A plain member, a role not loaded yet and an unknown value never see the money controls.
    for (const r of ["member", undefined, null, "", "Owner", "super_admin"]) expect(canManageDeals(r)).toBe(false);
  });
});
