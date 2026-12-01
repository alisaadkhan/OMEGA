import { describe, expect, it } from "vitest";
import { integrationsOf, nextMidnightIn, resetOf } from "./integrations";

describe("integrations inventory (owner, 22 Nov)", () => {
  it("reports which services and backup keys are set, and never any part of a key", () => {
    const secret = "sk-live-abcdef123456";
    const r = integrationsOf({ GROQ_API_KEY: secret, GROQ_API_KEY_3: secret, APIFY_TOKEN_2: secret, GEMINI_API_KEY: "  " });
    const by = Object.fromEntries(r.integrations.map((i) => [i.key, i]));
    expect(by["groq-1"]).toMatchObject({ configured: true, role: "primary" });
    expect(by["groq-2"]?.configured).toBe(false);
    expect(by["groq-3"]).toMatchObject({ configured: true, role: "backup" });
    expect(by["apify-2"]?.configured).toBe(true);
    expect(by["gemini"]?.configured).toBe(false);
    expect(JSON.stringify(r)).not.toContain("sk-live");
  });

  it("knows when each limit starts again", () => {
    // 08:00 UTC on 1 Dec = 00:00 Pacific (PST), so the next Pacific midnight is 24 h later.
    expect(nextMidnightIn("America/Los_Angeles", new Date("2026-12-01T08:00:00Z")).toISOString()).toBe("2026-12-02T08:00:00.000Z");
    expect(nextMidnightIn("America/Los_Angeles", new Date("2026-12-01T20:30:00Z")).toISOString()).toBe("2026-12-02T08:00:00.000Z");
    expect(resetOf("serper", new Date("2026-12-15T10:00:00Z"))?.at).toBe("2027-01-01T00:00:00.000Z");
    expect(resetOf("groq", new Date("2026-12-15T10:00:00Z"))?.limit).toBe("MUSHIN's monthly AI budget");
    expect(resetOf("apify", new Date())).toBeNull();
  });
});
