# 02 — Functional & End-to-End Testing Report

## 1. What was run

| Suite | Command | Result |
|---|---|---|
| API + packages unit | `npx vitest run --project unit` | **883 passed, 2 failed** of 885 (both "Test timed out in 5000ms" under full parallel load; both pass alone, 5/5) — TEST-001 |
| API integration (real PostgreSQL 17, UTF-8, all 154 migrations, local Meilisearch) | `TEST_DATABASE_URL=…/mushin_test_claude_audit npx vitest run --project int` | see report 09 for the final count |
| Frontend unit | `cd frontend && npx vitest run` | **25 files, 108 tests passed** |
| Browser E2E (`scripts/e2e/run-suite.sh customer\|staff`) | not run | **Blocked/Not Tested** — see §3 |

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

## 5. Stage 4 browser E2E (26 Dec, commit `189825b` + the axe wait below, local, disposable cluster :54331)

| Suite | Run | Phases (passed / failed) | Exit |
|---|---|---|---|
| Customer, first run | `customer-20261226-170333-1` | main 129/0 · break-it 51/0 · after-restart **53/1** · creator 47/0 · escrow 47/0 | **1** |
| Customer, after the fix | `customer-20261226-173102-1` | main 129/0 · break-it 51/0 · after-restart 54/0 · creator 47/0 · escrow 47/0 | 0 |
| Staff | `staff-20261226-171936-1` | 84/0, including the generated role matrix (159 routes, 578 refusals, 190 allowed reads) | 0 |

The one failure: axe flagged colour contrast on the label inside the sign-up button at phone width (390 px). The same
check had failed once before in the 23 runs on record (25 Dec 18:19) and passed in the others; no frontend file changed
between the passing 14:01 run and this one. The label is white on `#131b2e`; the button is disabled at 50 % opacity
while the security check runs (inactive controls are exempt) and fades back over 150 ms when it finishes, so a scan
landing in that fade measures semi-transparent text. **Fix (test harness, `scripts/e2e-customer/journey.mjs`):** after
the fixed 1.2 s wait, the scan also waits for every finite animation and transition to finish (at most 3 s; spinners
are skipped), and a contrast finding now prints the measured colours and ratio, so a real failure shows its numbers.
The rules checked are unchanged. One clean run does not prove a 1-in-12 flake gone; the printed numbers will tell.

Viewports covered: 1440 × 950 (default), 390 × 844 (public pages), 375 × 812 (creator portal and Workroom), plus 768
and 1280 (tablet and laptop checks). Accessibility: axe WCAG 2.0–2.2 A/AA, serious and critical, on every page visited.

