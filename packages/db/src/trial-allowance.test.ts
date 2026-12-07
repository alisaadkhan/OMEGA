import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const migration = readFileSync(fileURLToPath(new URL("../migrations/0123_plans_dec7.sql", import.meta.url)), "utf8");

/** Owner's plan table, 7 Dec: an approved trial is 7 days with 1,000 credits. Test databases pin 200 (global setup). */
describe("trial allowance shipped by migration 0123", () => {
  it("sets a 7-day trial with 1,000 credits and its own limits", () => {
    expect(migration).toMatch(/update platform\.billing_settings set trial_days = 7, trial_credits = 1000,/);
    expect(migration).toMatch(/trial_entitlements = '\{"campaignLimit": 1, "listLimit": 2, "listMemberLimit": 15, "outreachEmailsPerMonth": 0, "liveRunLimit": 1, "uploadLimit": 2,/);
  });
});
