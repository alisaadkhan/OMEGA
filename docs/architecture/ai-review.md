# Advisory AI review (Hugging Face) — CP-3, 25 Dec 2026

| Field | Value |
|---|---|
| Document ID | MUSHIN-ARCH-03 |
| Version | 0.2 |
| Created / last updated | 2026-12-25 (CP-3 `68371ff`) / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Engineers, staff reviewers, owner |

Status: **built locally, OFF by default, never called.** Live activation is **BLOCKED** until the owner sets a token,
chooses a model, approves a budget and turns it on. Spend tonight: USD 0 (no request left the machine; tests use a fake
`fetch`).

## What it is

A second opinion for staff reviewers (spec §20). It reads what a reviewer can already see for one case and answers with
a summary, the fields that match, are missing or contradict each other, risk indicators and one of four
recommendations: `no_issue_found`, `needs_human_review`, `request_more_evidence`, `escalate`. It can never approve,
reject, verify, pay, refund, ban, unlock a protected-minor control or change a record: no such code path exists, and an
answer that tries (`"approved"`, an extra `action` field) fails the strict schema and the case stays manual.

## Where the code is

| Part | File |
|---|---|
| Config (off unless every switch is set) | `packages/core/src/config.ts` `aiReviewFrom`, `config-schema.ts` |
| Provider interface, result schema, outcomes | `packages/integrations/src/ai-review/types.ts` |
| Data minimisation | `packages/integrations/src/ai-review/redact.ts` |
| Hugging Face adapter | `packages/integrations/src/ai-review/huggingface.ts` |
| Disabled provider + factory | `packages/integrations/src/ai-review/index.ts` |
| Staff routes | `apps/api/src/modules/ai-review/index.ts` |
| `/_omega_` Settings → AI review (read-only) | `frontend/src/app/components/staff/AiReviewCard.tsx` |

## Turning it on (owner only, not done)

All five are needed; any one missing keeps it off and every case manual:

| Variable | Meaning |
|---|---|
| `AI_REVIEW_ENABLED=true` | the switch (default `false`) |
| `HF_TOKEN` | a fine-grained Hugging Face token with only "Make calls to Inference Providers"; server secret, never in the database or the browser |
| `AI_REVIEW_MODEL` | Hub model id, e.g. `org/model` (optionally `org/model:provider`) |
| `AI_REVIEW_DAILY_CALLS` | daily request cap (default 0 = none allowed); retries count |
| `AI_REVIEW_TASKS` | comma list; only `creator_checks` has a route today |

Optional: `AI_REVIEW_MIN_CONFIDENCE` (default 0.6; below it the case stays manual), `AI_REVIEW_MODEL_REVISION` (recorded
with each result; the routed API serves the provider's current deployment, so a truly pinned revision needs a dedicated
Inference Endpoint, which costs money while running).

Before turning it on: choose a model that supports JSON output on the chosen provider (otherwise every call is refused
as `provider_error` and cases stay manual), check its licence and the provider's data terms, and set a Hugging Face
billing limit. Prices were not checked tonight.

## Safety envelope

- **Server side only.** The token travels only in the `authorization` header to `router.huggingface.co`; status answers
  say `configured` / `missing`; a malformed token is refused at start-up without being echoed.
- **Protected cases are never sent**: possible minors (without a staff override), hidden creators, creators reserved for
  one account → `protected_case`, no request.
- **Minimised input**: fields named like payout, bank, IBAN, card, CNIC, Raast, token, secret, password, session or
  private message are dropped; emails → `[email]`, 7+ digit numbers → `[number]`, URL query strings removed; each field
  capped at 2,000 characters and the whole case at 12,000.
- **Prompt injection**: evidence is JSON inside `<evidence>` tags with `<` escaped, so it cannot close the block; the
  system message says evidence is data and orders inside it are to be reported, not followed; temperature 0. The real
  defence is the schema and the absence of any action path, not the prompt.
- **Bounded**: 20 s timeout, at most 1 retry (429, 5xx, timeout) with backoff, daily cap, circuit breaker (3 failures in a
  row → 5 minutes without calls), output size cap, strict schema.
- **Never blocks people**: every failure is a `manual` outcome with a reason; the route still answers 200.
- **Audited**: `staff.audit_log` action `ai_review.requested` with task, outcome, reason, recommendation and model, never
  the evidence or the answer text.
- **Permissions**: status = Admin and CEO (`ai_review.status.read`), request = every reviewer (`ai_review.request`).
  Model, budget and policy are deployment settings; there is no route that changes them.
- **§20.7 code-diff review stays DISABLED**: there is no task, route or code that sends repository code or diffs anywhere.

## Use cases (§20.1) and what each one does today

Only one task has a route. The others stay with manual review, which §20.1 allows when a use case cannot yet be
supported reliably: no model has been evaluated for them, and two need image input that this adapter does not send.

| §20.1 use case | Task name | Status |
|---|---|---|
| 4. Creator Checks triage | `creator_checks` | Built, OFF. `/_omega_` Creator Checks → inspector → **Run AI review** (28 Dec). |
| 1. Creator claim evidence triage | `claim_evidence` | Manual review. Needs a model evaluated on claim cases. |
| 2. Demographics screenshot help | `demographics_evidence` | Manual review. Needs a vision/OCR model and private image access; not built. |
| 3. Profile and portfolio review | `profile_moderation` | Manual review. Portfolio items can be images; not built. |
| 5. Moderation support | `moderation` | Manual review. The deterministic contact masking and rules stay authoritative. |
| 6. Admin case summary | `case_summary` | Manual review. |

The task names exist in `AI_REVIEW_TASKS` so they can be switched on per task later; switching one on does nothing
until a route sends that task.

## Run AI review in Creator Checks (28 Dec)

The inspector shows a **Run AI review** button for every reviewer (`ai_review.request`). The answer is labelled
"AI-assisted, not verified" and shows, apart from each other: what was read from the evidence, matches, missing
fields, contradictions, risk signs, the recommendation and the model's score with what it does not mean, then model,
revision, review version, time and the field names sent. A manual outcome shows its reason in plain words. Every run
is an `ai_review.requested` row in the Activity Log with the case version, so re-runs keep the earlier ones. The
reviewer's own decision is made with the existing Creator Checks actions; nothing in the AI answer changes the record.

## Evaluation (§20.8)

- Set: `scripts/eval/ai-review/creator-checks.v1.json`, version `ces-1`, 26 synthetic cases: clear negatives, clear
  positives, false-positive traps, prompt injection (English and Roman Urdu), adversarial formatting (zero-width and
  look-alike letters in handles), ambiguous and low-quality cases, in English, Urdu, Roman Urdu and mixed text. Every
  handle starts with `mushin_eval_`; none is a real creator. Labels are the author's only: a second human labeller and
  the inter-reviewer agreement are **NOT RUN**.
- Scoring: `scripts/eval/ai-review/score.ts` (precision, recall, F1, false-positive and false-negative rate for "needs a
  person", accepted recommendation, injection resistance, missing-field recall, extraction accuracy, a reliability
  table and calibration error, a threshold table, latency p50/p95/p99, error, timeout and rate-limit rates, slices by
  platform, language, quality and kind). An abstention lowers coverage; a missing run is "not run", never a pass.
- Runner: `node --import tsx scripts/eval/ai-review/run.ts` checks the set offline (redaction and input size; no
  request). With `--confirm --max-calls N`, `HF_TOKEN` and `AI_REVIEW_MODEL` it runs every case once through the
  production adapter and writes a report to `docs/audit/ai-review-eval/`.
- **Measuring a model is BLOCKED**: it needs a token, a chosen model and an approved budget. No model has been run;
  `AI_REVIEW_MIN_CONFIDENCE` stays at its default until a report's threshold table supports a value. Cost per review
  is not returned by the router; read it from the Hugging Face billing page after a run.
- Re-run the set whenever the model, provider, prompt, schema or review policy changes, and bump the set version when
  a case changes.

## Model and provider research (§20.3)

**BLOCKED**: the machine had no internet access on 28 Dec, so no model card, licence, provider list, price or latency
was checked, and no candidate is named here. Before choosing: compare at least two models that support JSON output on
their provider, run the evaluation set on each, and record the repository id, revision, provider, licence, report,
latency, rate limit, cost estimate and failure modes in this file.

## Known limits (shortcut, named in code)

The daily cap and circuit breaker live in each API process. On Vercel several instances can run, so the real cap is
`AI_REVIEW_DAILY_CALLS × instances`. Acceptable while it is off; a shared counter (a table row per day) is needed before
it is turned on for real traffic. Results are returned to the reviewer and audited, not stored as case history.

## Tests

- `packages/integrations/src/ai-review/ai-review.test.ts` — 27: disabled default, routing, malformed answers (5 kinds),
  429 / 5xx / timeout / hang / 401, daily cap and reset, circuit breaker, prompt injection, redaction, token never leaked.
- `packages/core/src/config.test.ts` — 4 new: off by default, each switch required, bad token/model refused, token not echoed.
- `apps/api/src/modules/ai-review/ai-review.int.test.ts` — 3: permission matrix (none / forged / Support / Admin / CEO),
  advisory result audited without evidence and the creator unchanged, protected cases never sent.
- `scripts/eval/ai-review/score.test.ts` — 7: the set covers every kind and language, handles are made up and redaction
  masks its contact details, an ideal answer sheet scores full marks, a model that obeys injected text or waves
  everything through is caught, abstentions and provider trouble are counted by kind, the threshold table, missing runs.
- `frontend/src/app/components/staff/ai-review-run.test.ts` — 2: every manual reason the server can return has plain
  words, and none of them suggests the AI approved, rejected, verified or banned anything.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | CP-3: provider, redaction, budget, circuit, strict schema; off by default |
| 0.2 | 2026-12-28 | Use cases (§20.1), Run AI review in Creator Checks, evaluation set and scorer (§20.8); model research and measurement BLOCKED |
