# 09 — Regression, Compatibility & Frontend Report

All commands ran on 24 Dec 2026 against the working tree described in report 10 (HEAD `b101335` + 4 uncommitted
edits). Logs: `D:/New folder (2)/New folder (2)/audit-logs/` (outside the repository).

## 1. Command results (verbatim counts)

| Command | Result | Status |
|---|---|---|
| `npx tsc -p apps/api --noEmit` | 0 errors | Passed |
| `cd frontend && npx tsc --noEmit` | 0 errors (after the `creditsUsedThisPeriod: 0` fixture fix made before the audit) | Passed |
| `npm run -s lint` | clean | Passed |
| `npm run -s boundaries` | `✔ no dependency violations found (700 modules, 2989 dependencies cruised)` | Passed |
| `npx vitest run --project unit` | `883 passed, 2 failed (885)` — `scripts/package-source.test.ts` "archives only committed files" and `apps/api/src/modules/gmail/gmail-push.test.ts`, both `Test timed out in 5000ms`; both pass alone (5/5) | Tested & Failed (flaky) — TEST-001 |
| `TEST_DATABASE_URL=…/mushin_test_claude_audit npx vitest run --project int` (fresh UTF-8 DB, all 154 migrations, local Meilisearch) | `Test Files 98 passed, 6 skipped (104)` · `Tests 916 passed, 3 expected fail, 14 skipped (933)` · 2,027 s · exit 0 | Passed |
| `cd frontend && npx vitest run` | `25 files, 108 tests passed` | Passed |
| `cd frontend && npx vite build` | exit 0, 18.51 s, main chunk 798.58 kB (gzip 238.01 kB) | Passed (with PERF-002 warning) |
| `npm audit` (root) | 1 critical (vite, transitive), 2 moderate | Tested & Failed — SEC-002 |
| `cd frontend && npm audit` | critical vite 6.4.5, high tar 7.5.22, moderate semver | Tested & Failed — SEC-002 |

### Skipped and expected-fail tests (all intentional)

| Kind | Tests | Reason in the code |
|---|---|---|
| Expected fail (`it.fails`) | `VAR-C05` ("YouTubers" read as a role word, not a platform), `VAR-L03` (Roman Urdu brief "khana, Lahore" ≠ English brief), `IDX-07b` (same-second change not repaired by reconciliation) | known Search defects, frozen with Search (`brain1.int.test.ts:266`, `brain2.int.test.ts:522`, `indexing.int.test.ts:152`) — FUNC-004 |
| Skipped | `acceptance-corpus` (7): `mushin_eval_disposable` deleted 12 Nov under the YouTube retention rule; `*.live.int.test.ts` (7): need paid providers (LLM, scrapers, Live Discovery) | by design |

### Regression check of the other session's 16 Dec work

The four Meilisearch-dependent integration files the other session could not run on 16 Dec passed in this run (local
Meilisearch on :7700), and `rates.int.test.ts` passed with its uncommitted fix. Nothing in the 16 Dec work regressed.

## 2. Compatibility

| Item | Status | Note |
|---|---|---|
| Node | Passed on Node 26.15.1 (local); Vercel runtime version not read | DEP0205 warning from `tsx`/`module.register()` |
| PostgreSQL | Passed on 17 (local); live Supabase major version not read | migrations use no 17-only syntax found by review |
| Browsers | **Not Tested** — no Playwright browsers installed; the E2E runner uses the local Chrome only | COMP-001 |
| Mobile viewports | **Not Tested** in a browser; Tailwind responsive classes present (`sm:`/`md:` throughout) | COMP-001 |
| Windows file-system quirks | the unit timeouts above are Windows-heavy file operations (`git archive` in `package-source.test.ts`) | TEST-001 |

## 3. Frontend

| Item | Status | Evidence |
|---|---|---|
| Route list matches `static-routes.ts` (15 public, 9 dashboard, 17 staff) | Passed | unit test |
| Lazy chunks for Dashboard, StaffPortal, PaddlePay | Passed | build output |
| CSP compatibility (`scripts/e2e-customer/csp-check.mjs`) | Not run | needs the browser runner |
| Error states: "Plans could not be loaded." has no retry | Confirmed by code | UX-003 |
| Contrast | 2 confirmed text failures, 28 `slate-400` text uses to triage | A11Y-001 / A11Y-002 |

## 4. Stage 4 gate (26 Dec, commit `189825b`, local)

| Gate | Exit | Summary line |
|---|---|---|
| Root typecheck (`npm run -s typecheck`, test files included) | 0 | — |
| Lint (`npm run -s lint`) | 0 | — |
| Boundaries | 0 | `✔ no dependency violations found (758 modules, 3326 dependencies cruised)` |
| Unit (`npm run -s test:unit`) | 0 | `Test Files  139 passed (139)` / `Tests  1024 passed (1024)`, 73.4 s |
| Integration, full, fresh UTF-8 database at 0161 (4 Meilisearch-engine files left out: the engine is stopped by owner rule) | 0 | `Test Files  104 passed \| 6 skipped (110)` / `Tests  975 passed \| 14 skipped (989)`, 4,374.7 s |
| Frontend typecheck · vitest | 0 · 0 | `Test Files  29 passed (29)` / `Tests  130 passed (130)` |
| Frontend build (`NODE_ENV=production npx vite build`) | 0 | `index-14wTyNgE.js 763.15 kB │ gzip: 228.27 kB` (baseline 799.17 / 238.26) |

### 4.1 Regression list (scope section 12) — where each is covered

| Item | Covered by | In the 26 Dec runs |
|---|---|---|
| `isSearchEligible` | `visibility.test.ts` | unit |
| Protected-minor gates | `portal-flow.int.test.ts`, `identity-merge.int.test.ts`, `profile.int.test.ts` (+1) | int |
| `amount_label` range labels (0153) | `rates.int.test.ts` "preserves flexible rate range labels with the numeric amount" | int |
| 0153 rate follow-ups | `rates.int.test.ts` "sends an explicit follow-up … preserving the reply token", `approach.int.test.ts`, `files.int.test.ts` | int |
| 2026-12-14 legal terms | `contracts.test.ts`, `creator-portal.test.ts`; customer E2E "only the current Terms version can be accepted, and acceptance is recorded per person" | unit, E2E |
| `/auth/callback` | `views.test.ts`, `static-routes.test.ts` | frontend vitest |
| `credit_ledger` append-only | `billing-schema.int.test.ts` "keeps the ledger append-only for the API role" (+ escrow ledger: restore drill) | int |
| Billing action costs | `credits.int.test.ts`, `approach.int.test.ts`, `files.int.test.ts` (+9) | int |
| Plan limits | 20 files incl. `analytics.int.test.ts`, `approach.int.test.ts`, `audience-api.int.test.ts` | int |
| Dashboard credit debits | `billing-status.test.ts` "follows the server's credit meter", customer E2E main phase | frontend vitest, E2E |

