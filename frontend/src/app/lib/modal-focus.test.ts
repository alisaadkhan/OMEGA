import { describe, expect, it } from "vitest";
import { modalStack, nextFocusIndex } from "./modal-focus";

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

describe("a dialog opened from inside another (Stage 3, 26 Dec)", () => {
  it("only the newest open dialog takes the keyboard, and the one under it gets it back when it closes", () => {
    const picker = {};
    const checkout = {};
    modalStack.open(picker);
    expect(modalStack.isTop(picker)).toBe(true);
    modalStack.open(checkout);
    expect(modalStack.isTop(checkout)).toBe(true);
    expect(modalStack.isTop(picker)).toBe(false);
    modalStack.close(checkout);
    expect(modalStack.isTop(picker)).toBe(true);
    modalStack.close(picker);
    expect(modalStack.isTop(picker)).toBe(false);
  });
  it("closing a dialog that is not the newest leaves the newest in charge", () => {
    const a = {};
    const b = {};
    modalStack.open(a);
    modalStack.open(b);
    modalStack.close(a);
    expect(modalStack.isTop(b)).toBe(true);
    modalStack.close(b);
  });
});
