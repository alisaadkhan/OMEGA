import { describe, expect, it } from "vitest";
import { brandProfileSchema, orderReviewSchema, reviewFlagSchema, reviewReplySchema, reviewSubmitSchema } from "@mushin/contracts";
import { isRevealed, projectReview, summarise, type ReviewRow } from "./reviews";

const completed = new Date("2026-12-01T10:00:00Z");
const revealAt = new Date(completed.getTime() + 14 * 86_400_000);
const row = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  id: "6f1c2a52-8f0e-4c4e-9a59-1f6a4d0c9b11", reviewer_role: "brand", rating: 4, comment: "Clear brief", reply: null, replied_at: null,
  status: "visible", reveal_at: revealAt.toISOString(), revealed_at: null, created_at: completed.toISOString(), ...over,
});

describe("review input bounds", () => {
  it("takes 1 to 5 whole stars and at most 2,000 characters", () => {
    for (const rating of [0, 6, 4.5, -1]) expect(reviewSubmitSchema.safeParse({ rating }).success).toBe(false);
    expect(reviewSubmitSchema.parse({ rating: 1 })).toEqual({ rating: 1, comment: "" });
    expect(reviewSubmitSchema.safeParse({ rating: 5, comment: "x".repeat(2001) }).success).toBe(false);
    expect(reviewReplySchema.safeParse({ reply: "  " }).success).toBe(false);
    expect(reviewReplySchema.safeParse({ reply: "x".repeat(1001) }).success).toBe(false);
  });
  it("reports only with a listed reason", () => {
    expect(reviewFlagSchema.safeParse({ reason: "spam_link" }).success).toBe(false);
    expect(reviewFlagSchema.parse({ reason: "contact_details" })).toEqual({ reason: "contact_details", note: "" });
    expect(reviewFlagSchema.safeParse({ reason: "other", note: "x".repeat(501) }).success).toBe(false);
  });
});

describe("double-blind reveal", () => {
  it("opens when both sides reviewed, or exactly at the end of the 14-day window", () => {
    expect(isRevealed(row(), false, new Date(revealAt.getTime() - 1))).toBe(false);
    expect(isRevealed(row(), false, revealAt)).toBe(true);
    expect(isRevealed(row(), true, completed)).toBe(true);
    expect(isRevealed(row({ revealed_at: completed.toISOString() }), false, completed)).toBe(true);
  });
  it("never opens a review staff hid", () => {
    expect(isRevealed(row({ status: "hidden", revealed_at: completed.toISOString() }), true, revealAt)).toBe(false);
    expect(projectReview(row({ status: "hidden" }), "creator", true, revealAt)).toBeNull();
  });
  it("shows the other side only the reveal time before it opens: no rating, text or date", () => {
    const sealed = projectReview(row(), "creator", false, completed);
    expect(sealed).toEqual({ state: "pending_reveal", id: row().id, by: "brand", mine: false, revealAt: revealAt.toISOString() });
    expect(orderReviewSchema.parse(sealed)).not.toHaveProperty("rating");
    expect(JSON.stringify(sealed)).not.toContain("Clear brief");
  });
  it("shows the writer their own review while it waits", () => {
    expect(projectReview(row(), "brand", false, completed)).toMatchObject({ state: "waiting_for_other_side", mine: true, rating: 4, comment: "Clear brief" });
  });
  it("shows everything once open, with the flag mark", () => {
    expect(projectReview(row({ status: "flagged" }), "creator", true, completed)).toMatchObject({ state: "revealed", rating: 4, comment: "Clear brief", flagged: true, mine: false });
  });
});

describe("rating summary", () => {
  it("has no average (not 0.0) without reviews", () => {
    expect(summarise([])).toEqual({ count: 0, average: null, distribution: [0, 0, 0, 0, 0] });
  });
  it("rounds to one decimal and counts each star", () => {
    expect(summarise([5, 5, 4])).toEqual({ count: 3, average: 4.7, distribution: [0, 0, 0, 1, 2] });
  });
  it("the brand profile contract carries no billing, email, bank or credit field", () => {
    const keys = Object.keys(brandProfileSchema.shape).join(" ").toLowerCase();
    for (const banned of ["email", "paddle", "billing", "bank", "credit", "brief", "reference", "iban"]) expect(keys).not.toContain(banned);
  });
});
