import { describe, expect, it } from "vitest";
import { liveBriefProblem } from "./FindNewDialog";

// Find New Creators never collects Facebook (contracts/discovery.ts refuses it): the dialog says so before any quote.
describe("Find New Creators and Facebook", () => {
  const search = (platform?: "facebook" | "instagram") => ({ text: "food bloggers in Lahore who cook at home", filters: { niches: [], ...(platform ? { platform } : {}) } });

  it("explains that Facebook pages are added by the creator or staff", () => {
    expect(liveBriefProblem(search("facebook") as never)).toMatch(/Instagram, TikTok and YouTube.*Facebook pages are added by the creator or MUSHIN staff/);
  });

  it("does not block another platform", () => {
    expect(liveBriefProblem(search("instagram") as never) ?? "").not.toMatch(/Facebook/);
  });
});
