import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { apifyEstimateUsd, archiveKeys, classifyArchive, MAX_TARGETS, outsideRepo, parseManifest, withinCap, youtubeThumbnail } from "./live-targeted-rules";

const id = "3f2b8c1e-9a4d-4c6b-8e21-0a1b2c3d4e5f";
const now = new Date("2027-01-01T12:00:00Z");

describe("live-targeted rules", () => {
  it("accepts only an unexpired manifest of creator ids, de-duplicated", () => {
    expect(parseManifest({ deleteAfter: "2027-01-08T00:00:00Z", creatorIds: [id, id] }, now)).toEqual([id]);
    expect(() => parseManifest({ deleteAfter: "2026-12-31T00:00:00Z", creatorIds: [id] }, now)).toThrow(/deleteAfter/);
    expect(() => parseManifest({ deleteAfter: "2027-01-08T00:00:00Z", creatorIds: [] }, now)).toThrow(/creatorIds/);
    expect(() => parseManifest({ deleteAfter: "2027-01-08T00:00:00Z", creatorIds: ["'; drop table x; --"] }, now)).toThrow(/invalid/);
    expect(() => parseManifest({ deleteAfter: "2027-01-08T00:00:00Z", creatorIds: Array(MAX_TARGETS + 1).fill(id) }, now)).toThrow(/at most/);
  });

  it("keeps creator lists out of the repository", () => {
    expect(outsideRepo("/work/repo", "/tmp/m.json")).toBe(true);
    expect(outsideRepo("/work/repo", "/work/repo/docs/m.json")).toBe(false);
  });

  it("saves only a Google-hosted https channel photo link", () => {
    expect(youtubeThumbnail("https://yt3.ggpht.com/abc=s800")).toBe("https://yt3.ggpht.com/abc=s800");
    expect(youtubeThumbnail("https://yt3.googleusercontent.com/x")).not.toBeNull();
    expect(youtubeThumbnail("http://yt3.ggpht.com/abc")).toBeNull();
    expect(youtubeThumbnail("https://evil.example/ggpht.com")).toBeNull();
    expect(youtubeThumbnail("javascript:alert(1)")).toBeNull();
    expect(youtubeThumbnail(42)).toBeNull();
  });

  it("estimates Apify cost and stops before the cap", () => {
    expect(apifyEstimateUsd(2.6, 2)).toBe(0.01);
    expect(withinCap(1.8, 0.25, 2)).toBe(false);
    expect(withinCap(0.2, 0.25, 2)).toBe(true);
    expect(withinCap(1.75, 0.25, 2)).toBe(true);
  });

  it("deletes a local archived response once its live row is gone or due, and keeps the rest", () => {
    const rows = new Map([["a", new Date("2027-01-20T00:00:00Z")], ["b", new Date("2026-12-01T00:00:00Z")]]);
    expect(classifyArchive(["a", "b", "c"], rows, now)).toEqual({ keep: ["a"], expired: ["b"], orphaned: ["c"] });
  });

  it("lists archived files, treats only a missing folder as empty, and fails closed on any other read error", () => {
    const dir = mkdtempSync(join(tmpdir(), "mushin-purge-test-"));
    try {
      mkdirSync(join(dir, "youtube", "2027", "01"), { recursive: true });
      writeFileSync(join(dir, "youtube", "2027", "01", "a.json"), "{}");
      expect(archiveKeys(dir)).toEqual(["youtube/2027/01/a.json"]);
      expect(archiveKeys(join(dir, "missing"))).toEqual([]);
      const denied = (() => { throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" }); }) as unknown as Parameters<typeof archiveKeys>[1];
      expect(() => archiveKeys(dir, denied)).toThrow(/EACCES/);
      const io = (() => { throw Object.assign(new Error("EIO"), { code: "EIO" }); }) as unknown as Parameters<typeof archiveKeys>[1];
      expect(() => archiveKeys(dir, io)).toThrow(/EIO/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
