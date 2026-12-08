import { describe, expect, it } from "vitest";
import { collapseHolds } from "./ledger-rows";

const row = (id: string, kind: string, amount: number, at: string, action = "search_existing") => ({ id, kind, amount, action, createdAt: `2026-12-08T10:00:${at}.000Z` });

describe("collapseHolds (QA 9 Dec: no doubled lines in billing history)", () => {
  it("shows a charged hold once, hides a returned hold, keeps an open one", () => {
    const entries = [
      row("spend1", "spend", -50, "02"),
      row("hold1", "reserve", -50, "01"),
      row("rel2", "release", 300, "05", "find_new"),
      row("hold2", "reserve", -300, "04", "find_new"),
      row("hold3", "reserve", -50, "09"),
      row("grant", "grant", 1000, "00", null as unknown as string),
    ];
    expect(collapseHolds(entries).map((e) => e.id)).toEqual(["spend1", "hold3", "grant"]);
  });
  it("pairs only holds of the same action and amount", () => {
    expect(collapseHolds([row("h", "reserve", -50, "01"), row("s", "spend", -60, "02")]).map((e) => e.id)).toEqual(["h", "s"]);
  });
});
