import { describe, expect, it } from "vitest";
import { MANUAL_REASON } from "./AiReviewCard";

// Spec §20.5 / §20.9: every reason a case stays manual is explained to the reviewer in plain words.
describe("AI review: manual reasons", () => {
  const server = ["disabled", "not_configured", "task_disabled", "input_too_large", "budget_exhausted", "circuit_open", "timeout", "rate_limited",
    "unauthorized", "provider_error", "invalid_output", "low_confidence", "protected_case"];
  it("has a message for every manual reason the server can return", () => {
    for (const r of server) expect(MANUAL_REASON[r], r).toBeTruthy();
    expect(Object.keys(MANUAL_REASON).sort()).toEqual([...server].sort());
  });
  it("never suggests the AI decided anything", () => {
    for (const text of Object.values(MANUAL_REASON)) expect(text).not.toMatch(/approved|rejected|verified|banned/i);
  });
});
