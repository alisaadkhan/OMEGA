import { describe, expect, it } from "vitest";
import { ownText, readRatePrices } from "./rate-price";

describe("readRatePrices", () => {
  it.each([
    ["My rate is Rs 25,000 per video", 25_000],
    ["25k for one reel", 25_000],
    ["PKR 30000", 30_000],
    ["1.5 lakh for a video", 150_000],
    ["2 lac", 200_000],
    ["Rs.15000/-", 15_000],
    ["15000 rupees", 15_000],
    ["It's 40000 for a video", 40_000],
  ])("reads %s", (body, pkr) => expect(readRatePrices(body).pkr).toBe(pkr));

  it("skips follower and view counts, years and phone numbers", () => {
    expect(readRatePrices("I have 120k followers and 50k views. Call 03001234567. Since 2021.").amounts).toEqual([]);
  });

  it("never reads views, dates or times as a price", () => {
    expect(readRatePrices("My last reel got 25k views and 3000 likes").amounts).toEqual([]);
    expect(readRatePrices("Posting on 15/12/2026 at 10:30, or 12-01-2027").amounts).toEqual([]);
    expect(readRatePrices("I can post within 2000 hours, sorry 2 days").amounts).toEqual([]);
    expect(readRatePrices("Rs 25k views")).toEqual({ amounts: [], pkr: null });
  });

  it("gives no single price when the reply has several", () => {
    expect(readRatePrices("Reel 20k, story 8k")).toEqual({ amounts: [8_000, 20_000], pkr: null });
  });

  it("ignores MUSHIN's quoted email and too-small or too-large numbers", () => {
    const body = "Rs 18,000\n\nOn Mon, 1 Dec 2026, MUSHIN <rates@mushiniq.com> wrote:\n> What is your price? Rs 99,000";
    expect(ownText(body)).not.toContain("99,000");
    expect(readRatePrices(body).pkr).toBe(18_000);
    expect(readRatePrices("Rs 500 or Rs 50,000,000").amounts).toEqual([]);
  });

  it("returns nothing for a reply without a price", () => {
    expect(readRatePrices("Thanks, I'll get back to you")).toEqual({ amounts: [], pkr: null });
  });
});
