import { describe, expect, it } from "vitest";
import type { AccountResponse } from "@mushin/contracts";
import { callbackStep, landingSide } from "./account";

const account = (brand: boolean, creator: boolean): AccountResponse => ({
  user: { id: "00000000-0000-4000-8000-000000000001", email: "a@b.pk", displayName: null, twoStepEnabled: false },
  roles: { brand: { enabled: brand }, creator: { enabled: creator, status: creator ? "active" : null, verified: false }, staff: { enabled: false } },
  legal: { acceptedVersion: null, acceptedAt: null, currentVersion: "2026-12-14" },
});

describe("where a signed-in person lands (roles from the server, 29 Dec)", () => {
  it("a creator-only account opens the creator portal even when this browser last used the brand side", () => {
    expect(landingSide(account(false, true), "brand")).toBe("creator");
  });
  it("a brand-only account opens the brand dashboard even when this browser says creator", () => {
    expect(landingSide(account(true, false), "creator")).toBe("brand");
  });
  it("an account with both roles opens the side last used here", () => {
    expect(landingSide(account(true, true), "creator")).toBe("creator");
    expect(landingSide(account(true, true), "brand")).toBe("brand");
  });
  it("a new account (no role yet) or an unreadable answer goes where the person started", () => {
    expect(landingSide(account(false, false), "creator")).toBe("creator");
    expect(landingSide(undefined, "brand")).toBe("brand");
  });
});

describe("after a Google sign-in returns (sign-up flag, 31 Dec)", () => {
  it("a person on the creator path with no role yet is marked as a creator first, then sent to creator set-up", () => {
    expect(callbackStep(account(false, false), true, false)).toBe("mark-creator");
    expect(callbackStep(undefined, true, false)).toBe("mark-creator");
    expect(callbackStep(account(false, false), true, true)).toBe("creator");
  });
  it("an account that already has a role goes to it; the browser's choice never changes the server's roles", () => {
    expect(callbackStep(account(true, false), true, false)).toBe("destination");
    expect(callbackStep(account(false, true), false, false)).toBe("creator");
  });
  it("a brand sign-up is unchanged: it goes where the sign-in was headed and nothing is marked", () => {
    expect(callbackStep(account(false, false), false, false)).toBe("destination");
    expect(callbackStep(undefined, false, true)).toBe("destination");
  });
});
