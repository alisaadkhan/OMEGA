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
