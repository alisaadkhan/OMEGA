# Advisory AI review (Hugging Face) — CP-3, 25 Dec 2026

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
