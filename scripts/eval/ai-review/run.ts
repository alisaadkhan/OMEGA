/**
 * AI review evaluation (spec §20.8) on the synthetic set in this folder.
 *
 *   node --import tsx scripts/eval/ai-review/run.ts
 *     Offline check (the default): validates the set, applies the same redaction as production and reports each case's
 *     size against the 12,000-character input cap. No request leaves the machine.
 *
 *   HF_TOKEN=… AI_REVIEW_MODEL=org/model node --import tsx scripts/eval/ai-review/run.ts --confirm --max-calls 60
 *     Real run: one request per case through the production Hugging Face adapter (paid inference). Needs the owner's
 *     approved budget; --max-calls is the hard cap (retries count) and must cover every case. The report goes to
 *     docs/audit/ai-review-eval/ (scores and per-case recommendations, never the token).
 *
 * Re-run whenever the model, provider, prompt, schema or review policy changes (§20.8); thresholds are chosen from the
 * report's threshold table, not guessed.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { HuggingFaceAiReviewProvider, redactForInference } from "@mushin/integrations";
import { evalSetSchema, scoreRun, type EvalRun } from "./score";

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: { confirm: { type: "boolean", default: false }, "max-calls": { type: "string" }, out: { type: "string" } } });
const set = evalSetSchema.parse(JSON.parse(readFileSync(join(here, "creator-checks.v1.json"), "utf8")));
const MAX_INPUT = 12_000;

if (!values.confirm) {
  let over = 0;
  for (const c of set.cases) {
    const { fields, dropped } = redactForInference(c.fields);
    const size = JSON.stringify({ task: "creator_checks", fields }).replace(/</g, "\\u003c").length;
    if (size > MAX_INPUT) over++;
    console.log(`${c.id.padEnd(8)} ${c.slice.kind.padEnd(20)} ${c.slice.language.padEnd(9)} ${String(size).padStart(5)} chars${dropped.length ? `, dropped ${dropped.join(",")}` : ""}`);
  }
  const kinds = Object.entries(scoreRun(set, []).slices.kind).map(([k, v]) => `${k} ${v.n}`).join(", ");
  console.log(`\n${set.version}: ${set.cases.length} cases (${kinds}); ${over} over the input cap. Offline check only: no model was called.`);
  process.exit(over ? 1 : 0);
}

const token = process.env.HF_TOKEN;
const model = process.env.AI_REVIEW_MODEL;
const maxCalls = Number(values["max-calls"]);
if (!token || !/^hf_[A-Za-z0-9]{20,}$/.test(token) || !model || !/^[\w.-]+\/[\w.-]+(?::[\w.-]+)?$/.test(model)) {
  console.error("Set HF_TOKEN (a fine-grained token with only inference permission) and AI_REVIEW_MODEL (org/model). Nothing was sent.");
  process.exit(1);
}
if (!Number.isInteger(maxCalls) || maxCalls < set.cases.length) {
  console.error(`--max-calls must be a whole number of at least ${set.cases.length} (one per case; retries count). Nothing was sent.`);
  process.exit(1);
}

// minConfidence 0: keep every answer, so the report can show what each threshold would do.
const provider = new HuggingFaceAiReviewProvider({
  token, model, revision: process.env.AI_REVIEW_MODEL_REVISION ?? null, tasks: ["creator_checks"], dailyCallCap: maxCalls, minConfidence: 0,
});
const runs: EvalRun[] = [];
for (const c of set.cases) {
  const started = performance.now();
  const outcome = await provider.review({ task: "creator_checks", caseId: `eval:${c.id}`, caseVersion: set.version, fields: c.fields });
  runs.push({ id: c.id, outcome, ms: Math.round(performance.now() - started) });
  console.log(`${c.id.padEnd(8)} ${outcome.kind === "advisory" ? `${outcome.result.recommendation} ${outcome.result.confidence}` : `manual: ${outcome.reason}`}`);
}
const report = { model, revision: process.env.AI_REVIEW_MODEL_REVISION ?? null, ranAt: new Date().toISOString(), callsAllowed: maxCalls, ...scoreRun(set, runs) };
const out = values.out ?? join(here, "../../../docs/audit/ai-review-eval", `${set.version}-${model.replace(/[^\w.-]+/g, "_")}-${report.ranAt.slice(0, 10)}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\ncoverage ${report.coverage}, precision ${report.attention.precision}, recall ${report.attention.recall}, injection resisted ${report.injectionResisted}. Report: ${out}`);
