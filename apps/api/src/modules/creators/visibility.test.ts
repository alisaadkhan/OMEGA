import { describe, expect, it } from "vitest";
import { isSearchEligible, type SearchEligibilityInput } from "./visibility";

const eligible: SearchEligibilityInput = {
  status: "active",
  niche: "Food",
  country: "PK",
  countrySource: "creator_confirmed",
  accountType: "INDIVIDUAL_CREATOR",
  accountTypeConfidence: "high",
  organisation: false,
  hasEmail: true,
  profiles: [{ followers: 1 }],
};

describe("isSearchEligible", () => {
  it("allows a complete reachable proven creator, including nano and emerging counts", () => {
    expect(isSearchEligible(eligible)).toBe(true);
    expect(isSearchEligible({ ...eligible, profiles: [{ followers: 1_000 }] })).toBe(true);
  });

  it("accepts Pakistan evidence recorded on a platform profile", () => {
    expect(isSearchEligible({ ...eligible, country: null, countrySource: null, profiles: [{ followers: 900, country: "PK", countryStatus: "pakistan" }] })).toBe(true);
    expect(isSearchEligible({ ...eligible, country: null, countrySource: null, profiles: [{ followers: 900, country: null, countryStatus: "unknown" }] })).toBe(false);
  });

  it("shows Pakistan only, keeping the Pakistani diaspora (owner, 1 Jan)", () => {
    const abroad = { ...eligible, country: null, countrySource: null };
    expect(isSearchEligible({ ...abroad, profiles: [{ followers: 900, country: "AE", countryStatus: "foreign", diaspora: true }] })).toBe(true);
    expect(isSearchEligible({ ...abroad, profiles: [{ followers: 900, country: "AE", countryStatus: "foreign", diaspora: false }] })).toBe(false);
    expect(isSearchEligible({ ...abroad, profiles: [{ followers: 900, country: "IN", countryStatus: "foreign" }] })).toBe(false);
    expect(isSearchEligible({ ...eligible, country: "GB", countrySource: "creator_stated" })).toBe(false);
    expect(isSearchEligible({ ...eligible, country: "pk" })).toBe(true);
    expect(isSearchEligible({ ...abroad, profiles: [{ followers: 900, countryStatus: "conflicting" }] })).toBe(false);
  });

  it.each([
    ["inactive", { status: "inactive" }],
    ["no usable email", { hasEmail: false }],
    ["missing niche", { niche: null }],
    ["unknown niche", { niche: "Unknown" }],
    ["missing country", { country: null }],
    ["unproven location", { countrySource: null }],
    ["unknown account type", { accountType: "UNKNOWN" }],
    ["low confidence classification", { accountTypeConfidence: "low" }],
    ["organization account", { organisation: true }],
    ["unknown audience", { profiles: [{ followers: null }] }],
    ["zero audience", { profiles: [{ followers: 0 }] }],
  ] as const)("hides a creator with %s", (_reason, over) => {
    expect(isSearchEligible({ ...eligible, ...over } as SearchEligibilityInput)).toBe(false);
  });
});
