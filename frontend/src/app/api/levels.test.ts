import { describe, expect, it } from "vitest";
import { perViewLevel, erLevel, iqLevel, nicheTone } from "./levels";
import { scoreTextColor } from "../components/dashboard/EngagementScore";

describe("IQ and engagement colour levels", () => {
  it("bands the IQ score", () => {
    expect([95, 90, 80, 75, 60, 59, 10].map((s) => iqLevel(s).word)).toEqual(["High", "High", "Good", "Good", "Fair", "Low", "Low"]);
  });
  it("bands the engagement rate per platform (owner, 25 Nov): a normal YouTube 0.3% is Typical, not Low", () => {
    expect([3, 2.5, 2.4, 0.5, 0.49].map((r) => erLevel(r, "instagram").word)).toEqual(["High", "High", "Typical", "Typical", "Low"]);
    expect([0.8, 0.79, 0.3, 0.15, 0.14].map((r) => erLevel(r, "youtube").word)).toEqual(["High", "Typical", "Typical", "Typical", "Low"]);
    expect([1, 0.99, 0.2, 0.19].map((r) => erLevel(r, "tiktok").word)).toEqual(["High", "Typical", "Typical", "Low"]);
    expect([4, 3.9, 1.5, 1.49].map((r) => perViewLevel(r).word)).toEqual(["High", "Typical", "Typical", "Low"]);
  });
});

// WCAG 2.x contrast of two #RRGGBB colours.
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05); };
const pair = (cls: string) => [...cls.matchAll(/(bg|text)-\[(#[0-9A-Fa-f]{6})\]/g)].reduce<Record<string, string>>((o, m) => ({ ...o, [m[1] ?? ""]: m[2] ?? "" }), {});

describe("semantic colours (1 Jan)", () => {
  it("gives each niche its own tint, every pair WCAG AA (4.5:1)", () => {
    const tones = ["Gaming", "Skincare", "Tech", "Fashion", "Food", "Fitness", "Comedy"].map(nicheTone);
    expect(new Set(tones).size).toBe(7);
    for (const t of tones) { const p = pair(t); expect(contrast(p["text"] ?? "", p["bg"] ?? "")).toBeGreaterThanOrEqual(4.5); }
  });
  it("colours the engagement score by band, each AA on white", () => {
    const bands = [9.5, 7.2, 5.5, 3].map(scoreTextColor);
    expect(new Set(bands).size).toBe(4);
    for (const b of bands) expect(contrast(pair(b)["text"] ?? "", "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps the status pairs AA: Confirmed, Needs review, rate limit and error", () => {
    for (const [fg, bg] of [["#047857", "#ECFDF5"], ["#92400E", "#FFFBEB"], ["#B91C1C", "#FEF2F2"], ["#0E7490", "#ECFEFF"], ["#475569", "#F1F5F9"]] as const) expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

