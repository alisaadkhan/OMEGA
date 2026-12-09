import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BillingPlans, Entitlements } from "@mushin/contracts";
import { TIKTOK_LIVE_MINIMUM_CREDITS, entitlementsSchema } from "@mushin/contracts";
import { annualSaving, liveDiscoveryRule, money, planFeatures, type CatalogPlan, type PricingFacts } from "../lib/plans";

/**
 * Owner's plan table, 7 Dec. The page reads the server catalogue; this checks how plan cards describe a catalogue
 * shaped like migration 0123, and that no price or allowance is written into frontend code. The browser journey
 * compares the rendered page with the live API.
 */
const migration = readFileSync(new URL("../../../../packages/db/migrations/0123_plans_dec7.sql", import.meta.url), "utf8");
// Prices since 9 Dec (owner: $17, $30, $50) come from 0134; names, credits and limits still from 0123.
const prices = readFileSync(new URL("../../../../packages/db/migrations/0134_plan_prices_17_30_50.sql", import.meta.url), "utf8");
const usd = (amountMinor: number) => ({ amountMinor, currency: "USD" });
function priceOf(id: CatalogPlan["id"]) {
  const m = new RegExp(String.raw`display_monthly_minor = (\d+), display_yearly_monthly_minor = (\d+),[^;]*where id = '${id}'`).exec(prices);
  if (!m) throw new Error(`no price for ${id}`);
  return { monthly: usd(Number(m[1])), yearlyPerMonth: usd(Number(m[2])) };
}
function planFromMigration(id: CatalogPlan["id"]): CatalogPlan {
  const stmt = migration.split(";").find((x) => x.includes("update platform.plans") && x.includes(`where id = '${id}'`)) ?? "";
  const m = /set name = '([^']+)', monthly_credits = (\d+),[\s\S]*?display_monthly_minor = (\d+), display_yearly_monthly_minor = (\d+),[\s\S]*?entitlements = '([^']+)'/.exec(stmt);
  if (!m) throw new Error(`no row for ${id}`);
  return { id, name: m[1]!, monthlyCredits: Number(m[2]), display: priceOf(id), charge: { monthly: usd(0), yearly: usd(0) }, entitlements: entitlementsSchema.parse(JSON.parse(m[5]!)) };
}
const trialEntitlements: Entitlements = entitlementsSchema.parse(JSON.parse(/trial_entitlements = '([^']+)'/.exec(migration)![1]!));
const costOf = (action: string) => Number(new RegExp(String.raw`set credits = (\d+), updated_at = now\(\) where action = '${action}'`).exec(migration)?.[1]);
const off: BillingPlans["availability"] = { audienceDetails: false, outreachEmail: "off", export: true };
const actionCosts = { search_existing: 50, find_new: costOf("find_new"), live_creator: costOf("live_creator"), reveal_contact: 5, refresh_data: 50, refresh_tiktok: 50, audience_estimate: 0, upload_creator: 200, open_account_small: 100, open_account_medium: 200, open_account_large: 300, approach_small: 100, approach_medium: 250, approach_large: 500, approach_xlarge: 750 };
const facts: PricingFacts = { availability: off, actionCosts, liveTiktokMinimum: TIKTOK_LIVE_MINIMUM_CREDITS };
const rows = (e: Entitlements, period: "month" | "trial" = "month") => Object.fromEntries(planFeatures(e, facts, period).map((f) => [f.key, f.value]));

describe("plan cards from the server catalogue", () => {
  it("matches the owner's table: names, prices, annual prices and credits", () => {
    expect((["explorer", "growth", "scale"] as const).map((id) => { const p = planFromMigration(id); return [p.name, money(p.display.monthly), money(p.display.yearlyPerMonth), annualSaving(p), p.monthlyCredits]; })).toEqual([
      ["Starter", "$17", "$13.60", 20, 5000],
      ["Growth", "$30", "$24", 20, 15000],
      ["Agency", "$50", "$40", 20, 45000],
    ]);
  });

  it("shows every row of the owner's table for each plan and the trial", () => {
    expect(rows(planFromMigration("explorer").entitlements)).toEqual({ campaigns: "3 campaigns", lists: "5 lists", members: "Up to 50 (250 total)", approach: "Up to 40 emails / mo", live: "Unlimited (uses credits)", uploads: "Unlimited (uses credits)" });
    expect(rows(planFromMigration("growth").entitlements)).toEqual({ campaigns: "15 campaigns", lists: "25 lists", members: "Up to 150 (3,750 total)", approach: "Up to 150 emails / mo", live: "Unlimited (uses credits)", uploads: "Unlimited (uses credits)" });
    expect(rows(planFromMigration("scale").entitlements)).toEqual({ campaigns: "Unlimited", lists: "Unlimited", members: "Up to 500 per list", approach: "Up to 500 emails / mo", live: "Unlimited (uses credits)", uploads: "Unlimited (uses credits)" });
    expect(rows(trialEntitlements, "trial")).toEqual({ campaigns: "1 campaign", lists: "2 lists", members: "Up to 15 (30 total)", approach: "Not included", live: "Up to 1 run", uploads: "Up to 2 creators" });
  });

  it("states Live Discovery charging exactly as the server settles it (audit BIL-01)", () => {
    expect([actionCosts.find_new, actionCosts.live_creator]).toEqual([500, 10]);
    const rule = liveDiscoveryRule(facts);
    expect(rule).toBe("A run that delivers at least one creator costs 500 credits plus 10 for each new creator, never more than the quote you confirm. If it delivers no creator, it costs nothing.");
    expect(planFeatures(trialEntitlements, facts, "trial").find((f) => f.key === "live")?.note).toContain(rule);
    expect(rule).not.toMatch(/only for new|already knows.*free/i);
    expect(liveDiscoveryRule({ ...facts, actionCosts: { ...actionCosts, find_new: 50 }, liveTiktokMinimum: 100 })).toContain("at least 100 when TikTok is included");
  });

  it("has no price, credit allowance or annual discount written into frontend code", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p);
      }
    };
    walk(fileURLToPath(new URL("..", import.meta.url)));
    // Prices and allowances come from the catalogue; and the old, untrue Live Discovery claims must not come back.
    const offenders = files.filter((f) =>
      /\$(49|99|249|39|79|199)\b|\b(45,?000|15,?000) credits|save 20%|14-day|2,500 credits|pay only for new|only for new creators|charged only for creators|already knows are free|nothing is charged if none/i.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
