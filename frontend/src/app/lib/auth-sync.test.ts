import { afterEach, beforeAll, describe, expect, it } from "vitest";

// The node test environment has BroadcastChannel; window and localStorage are minimal stand-ins.
beforeAll(() => {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    window: new EventTarget(),
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
});

const stops: (() => void)[] = [];
afterEach(() => stops.splice(0).forEach((s) => s()));

describe("sign-out in every tab (owner, 8 Dec)", () => {
  it("a Log out in one tab reaches the others, and counts as on purpose (not an expired session)", async () => {
    const { announceSignOut, onSignOutAnnounced, signedOutOnPurpose } = await import("./auth-sync");
    const got: string[] = [];
    stops.push(onSignOutAnnounced((m) => got.push(m.type)));
    expect(signedOutOnPurpose()).toBe(false);
    announceSignOut({ type: "LOGOUT" });
    announceSignOut({ type: "STAFF_LOGOUT" });
    await new Promise((r) => setTimeout(r, 50));
    expect(got).toEqual(["LOGOUT", "STAFF_LOGOUT"]);
    expect(signedOutOnPurpose()).toBe(true);
  });
});

describe("security check button labels", () => {
  it("say why the button waits, and nothing once the check passed or is off", async () => {
    const { humanCheckLabel } = await import("./turnstile");
    expect(humanCheckLabel("verifying")).toBe("Verifying security check...");
    expect(humanCheckLabel("failed")).toBe("Complete security check to continue");
    expect(humanCheckLabel("ready")).toBeNull();
    expect(humanCheckLabel("off")).toBeNull();
  });
});
