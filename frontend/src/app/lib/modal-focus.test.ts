import { describe, expect, it } from "vitest";
import { nextFocusIndex } from "./modal-focus";

describe("Tab inside a modal dialog (UX-A11Y-01)", () => {
  it("wraps from the last control to the first and back", () => {
    expect(nextFocusIndex(2, 3, false)).toBe(0);
    expect(nextFocusIndex(0, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 3, false)).toBe(1);
  });
  it("pulls focus that is outside back into the dialog", () => {
    expect(nextFocusIndex(-1, 3, false)).toBe(0);
    expect(nextFocusIndex(-1, 3, true)).toBe(2);
  });
  it("does nothing in a dialog without controls", () => {
    expect(nextFocusIndex(-1, 0, false)).toBe(-1);
  });
});
