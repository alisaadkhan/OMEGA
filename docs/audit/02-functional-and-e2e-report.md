# 02 — Functional & End-to-End Testing Report

## 1. What was run

| Suite | Command | Result |
|---|---|---|
| API + packages unit | `npx vitest run --project unit` | **883 passed, 2 failed** of 885 (both "Test timed out in 5000ms" under full parallel load; both pass alone, 5/5) — TEST-001 |
| API integration (real PostgreSQL 17, UTF-8, all 154 migrations, local Meilisearch) | `TEST_DATABASE_URL=…/mushin_test_claude_audit npx vitest run --project int` | see report 09 for the final count |
| Frontend unit | `cd frontend && npx vitest run` | **25 files, 108 tests passed** |
| Browser E2E (`scripts/e2e/run-suite.sh customer|staff`) | not run | **Blocked/Not Tested** — see §3 |

## 2. Feature coverage by integration tests (evidence from the run log)

| Journey | Representative tests | Status |
|---|---|---|
| Sign-up → workspace provisioning, plan entitlements | `me`, `billing`, `plans` int tests | Passed (int) |
| Search: text, typo, Urdu/Roman Urdu forms, filters, price range, zero-result free, confirmed cost | `search.int.test.ts`, `search-charge.int.test.ts` (ZR-01..05, CLK-01), "search price range" | Passed (int) |
| Creator profile, contact unlock (Yes/No), hidden contacts | `creators-api.int.test.ts` | Passed (int) |
| Lists, campaigns, roster, uploads (200 cr, uploader-only, 90 days) | `lists`, `campaigns`, `imports` int tests | Passed (int) |
| Approach (outreach email, attachments ≤5 MB, one per creator, replies) | `approach.int.test.ts` | Passed (int) |
| Creator prices: catalogue, staff inbox, rate questions, follow-ups, range labels | `rates.int.test.ts` (with the uncommitted fix, see report 10) | Passed (int) |
| Support tickets (TKT-01..04), unread markers | `support.int.test.ts` | Passed (int) |
| Billing: Paddle webhooks, bank transfer, plan switch, top-ups, renewals | `billing*.int.test.ts` | Passed (int) |
| Staff console: users, subscriptions, trials, creator checks, scans, reports, staff roles + 2FA | `staffops*`, `staff*` int tests | Passed (int) |
| Performance smoke inside the suite | PERF-03 "20 concurrent clients × 10 searches" | Passed (6.3 s) |

## 3. Browser E2E — why it was not run, and a defect it would hit

- The runner needs `playwright-core` + `axe-core` in `scripts/e2e-customer/node_modules` (present) and a local Chrome
  (`CHROME_PATH`). It starts its own auth stub, Vite and API on ports 4999/5173/4000. Port 4000 was in use by the audit's
  own load-test API, and the runner (correctly) refuses to stop processes it did not start.
- **FUNC-003 (Tested & Failed, by a different path):** the synthetic template the runner builds
  (`mushin_e2e_synthetic_template`) has **0 search-eligible creators** under the current gate
  (`platform.creator_is_search_eligible`, 0148–0150: `account_type`, `niche_main`, an email, a search document are
  required). The load harness reported `the catalogue returned no creators` until the audit made 22 template creators
  complete in a disposable copy and seeded 200 complete creators (`scripts/audit/seed-load-catalogue.ts`). Every customer
  journey in `journey.mjs` that expects a search result would therefore fail on the template as it is today.
- Cross-browser (Firefox/WebKit) and mobile viewports: **Not Tested** (only Chrome is installed).

## 4. Negative & edge cases observed

| Case | Result |
|---|---|
| Approach with no email provider configured | `503 PROVIDER_UNAVAILABLE` "Sending emails is not set up yet.", 0 credits charged (load run) |
| Search that finds nothing | free; `search_events.charged = false` (1,075 events in the load run, no charge on zero results) |
| Ledger tampering | refused by trigger (report 08) |
| Malformed JSON, unknown fields | normalized 400; unknown fields refused (mass-assignment test) |
