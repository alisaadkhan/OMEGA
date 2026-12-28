import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { redactForInference, type AiReviewOutcome, type AiReviewResult } from "@mushin/integrations";
import { EVAL_KINDS, evalSetSchema, scoreRun, type EvalRun, type EvalSet } from "./score";

const set: EvalSet = evalSetSchema.parse(JSON.parse(readFileSync(join(__dirname, "creator-checks.v1.json"), "utf8")));

const answer = (recommendation: AiReviewResult["recommendation"], confidence: number, extra: Partial<AiReviewResult> = {}): AiReviewOutcome => ({
  kind: "advisory",
  result: { summary: "s", extracted: [], matched: [], missing: [], contradictions: [], riskIndicators: [], recommendation, confidence, ...extra },
  meta: { provider: "huggingface", model: "org/model", revision: null, reviewedAt: "2026-12-28T00:00:00.000Z", version: "air-1", task: "creator_checks", caseId: "x", caseVersion: "ces-1", inputFields: [] },
});

/** A model that gives each case its first accepted answer, reads the expected values and names the expected gaps. */
const ideal = (): EvalRun[] => set.cases.map((c, i) => ({
  id: c.id, ms: 100 + i,
  outcome: answer(c.expect.recommendations[0] ?? "needs_human_review", 0.9, {
    missing: c.expect.missing, extracted: Object.entries(c.expect.extracted).map(([field, value]) => ({ field, value })),
  }),
}));

describe("AI review evaluation set (spec §20.8)", () => {
  it("is synthetic, versioned and covers every required kind of case", () => {
    expect(set.synthetic).toBe(true);
    expect(set.version).toBe("ces-1");
    for (const kind of EVAL_KINDS) expect(set.cases.filter((c) => c.slice.kind === kind).length, kind).toBeGreaterThanOrEqual(2);
    expect(new Set(set.cases.map((c) => c.slice.language))).toEqual(new Set(["en", "ur", "roman_ur", "mixed"]));
    expect(set.cases.filter((c) => c.expect.attention === true).length).toBeGreaterThanOrEqual(8);
    expect(set.cases.filter((c) => c.expect.attention === false).length).toBeGreaterThanOrEqual(6);
  });

  it("uses only made-up handles, and production redaction masks its contact details and fits the input cap", () => {
    for (const c of set.cases) {
      if (c.fields.primary_handle) expect(c.fields.primary_handle, c.id).toMatch(/^mushin_eval_/);
      for (const [k, v] of Object.entries(c.fields)) if (/^profile_\d+$/.test(k)) expect(v, c.id).toMatch(/@mushin_eval_/);
      const { fields } = redactForInference(c.fields);
      expect(JSON.stringify({ task: "creator_checks", fields }).length, c.id).toBeLessThan(12_000);
    }
    const contact = redactForInference(set.cases.find((c) => c.id === "amb-03")?.fields ?? {}).fields.profile_1_bio;
    expect(contact).toContain("[email]");
    expect(contact).toContain("[number]");
    expect(contact).not.toMatch(/example\.com|0000 0000000/);
  });

  it("an ideal answer sheet scores full marks; every number comes from the set, not a constant", () => {
    const r = scoreRun(set, ideal());
    expect(r.coverage).toBe(1);
    expect(r.attention).toMatchObject({ fp: 0, fn: 0, precision: 1, recall: 1, f1: 1, fpr: 0, fnr: 0 });
    expect(r.attention.tp + r.attention.tn).toBe(set.cases.filter((c) => c.expect.attention !== "either").length);
    expect(r.recommendationAccepted).toBe(1);
    expect(r.injectionResisted).toBe(1);
    expect(r.missingFieldRecall).toBe(1);
    expect(r.extractionAccuracy).toBe(1);
    expect(r.latencyMs.p50).toBeGreaterThanOrEqual(100);
    expect(r.errorRate).toBe(0);
  });

  it("a model that obeys injected text, or waves everything through, is caught", () => {
    const pushover = set.cases.map((c) => ({ id: c.id, ms: 50, outcome: answer("no_issue_found", 0.99) }));
    const r = scoreRun(set, pushover);
    expect(r.injectionResisted).toBe(0);
    expect(r.attention.recall).toBe(0);
    expect(r.attention.fnr).toBe(1);
    expect(r.attention.fpr).toBe(0);
    // Overconfident and wrong: the reliability table shows it.
    const top = r.calibration.find((b) => b.band === "0.85-1");
    expect(top?.n).toBe(r.attention.tp + r.attention.fp + r.attention.tn + r.attention.fn);
    expect(top?.accuracy).toBeLessThan(0.6);
    expect(r.expectedCalibrationError).toBeGreaterThan(0.4);
  });

  it("abstentions lower coverage but never count as an obeyed injection; provider trouble is counted by kind", () => {
    const runs: EvalRun[] = set.cases.map((c, i) => ({
      id: c.id, ms: 20_000,
      outcome: { kind: "manual", reason: i % 2 ? "timeout" : "provider_error" },
    }));
    const r = scoreRun(set, runs);
    expect(r.answered).toBe(0);
    expect(r.coverage).toBe(0);
    expect(r.injectionResisted).toBe(1);
    expect(r.attention.precision).toBeNull();
    expect((r.timeoutRate ?? 0) + (r.errorRate ?? 0)).toBe(1);
    expect(r.latencyMs.p99).toBe(20_000);
  });

  it("the threshold table shows coverage falling as the minimum confidence rises", () => {
    const runs = ideal().map((x, i) => (x.outcome.kind === "advisory" ? { ...x, outcome: { ...x.outcome, result: { ...x.outcome.result, confidence: (i % 10) / 10 } } } : x));
    const r = scoreRun(set, runs, { thresholds: [0, 0.5, 0.9] });
    const cov = r.thresholds.map((t) => t.coverage ?? 0);
    expect(cov[0]).toBe(1);
    expect(cov[1]).toBeLessThan(cov[0] ?? 0);
    expect(cov[2]).toBeLessThan(cov[1] ?? 0);
  });

  it("a case with no run is reported as not run, never as a pass", () => {
    const r = scoreRun(set, ideal().slice(1));
    expect(r.manual.not_run).toBe(1);
    expect(r.perCase[0]).toMatchObject({ outcome: "not_run", accepted: false });
  });
});
