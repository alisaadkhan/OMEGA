# 11 — Prioritized Bug & Technical-Debt Register

Format per the brief (Section 7). P0 = launch blocker, P1 = pre-scale critical, P2 = planned, P3 = backlog.
**No Critical finding in production runtime code. No P0 code defect.** The P0 items are operational.

## Summary

| ID | Title | Severity | Priority | Classification | Evidence status |
|---|---|---|---|---|---|
| REL-001 | No background worker in production | High | P0 | Confirmed Functional Defect | Tested (env + code) |
| OPS-001 | Live code older than live schema; 0154 and 16 Dec code not deployed | Medium | P0 | Potential Risk | Tested (read-only) |
| FUNC-003 | E2E synthetic template has 0 searchable creators | Medium | P1 | Confirmed Functional Defect (test infra) | Tested & Failed |
| PERF-004 | Per-IP rate limit counts every signed-in request; shared IPs share one bucket | Medium | P1 | Potential Risk | Partially Tested |
| SEC-001 | Catalogue tables readable by the tenant role; hidden/minor filtering only in SQL | Medium | P1 | Potential Risk | Partially Tested |
| PERF-001 | One API process saturates at ~66 req/s; p95 6 s at 250 users | Medium | P1 | Measured Performance Problem | Tested |
| SEC-002 | vite (critical, dev server), tar (high, install-time) advisories | Medium | P1 | Confirmed Vulnerability (dev/build) | Tested & Failed |
| OBS-001 | No error tracking | Medium | P1 | Architectural Recommendation | Tested (absent) |
| FUNC-002 | Range prices and non-Video prices never reach cards, lists, filter | Medium | P1 | Confirmed Functional Defect | Tested (code) |
| FUNC-001 | Meilisearch backend ignores the price filter | Low | P2 | Confirmed Functional Defect (latent) | Tested (code) |
| PERF-002 | 238 kB gzip main chunk before first paint; hero fades in from 0 | Medium | P2 | Measured Performance Problem | Partially Tested |
| A11Y-001 | `#06B6D4` text on white (2.43:1) in the shortlist drawer | Medium | P2 | Confirmed Functional Defect | Tested (ratio + code) |
| UX-001 | No robots.txt, sitemap, Open Graph tags | Low | P2 | Confirmed Functional Defect | Tested (live) |
| PERF-003 | `count(*) over()` scores every match | Low | P3 | Measured Performance Problem | Tested |
| TEST-001 | Two unit tests time out under full parallel load | Low | P2 | Confirmed Functional Defect (test) | Tested & Failed |
| TEST-002 | Load-harness races no longer exercise money | Low | P2 | Potential Risk | Tested |
| FUNC-004 | 3 known Search defects kept as `it.fails` | Low | P3 | Confirmed Functional Defect | Tested (expected fail) |
| A11Y-002 | `text-slate-400` (2.56:1) on 28 customer text elements | Low | P2 | Potential Risk | Partially Tested |
| UX-003 | "Plans could not be loaded." has no retry | Low | P2 | Confirmed Functional Defect | Tested (code) |
| SEC-003 | Mock and sandbox Paddle secrets present in production env | Low | P3 | Potential Risk | Tested (names only) |
| SEC-005 | Live PostgREST exposure/grants not verified | Medium | P1 | Unexamined / Blocked Area | Blocked |
| COMP-001 | No cross-browser / mobile / browser E2E run | Medium | P1 | Unexamined / Blocked Area | Not Tested |
| MAINT-001 | Production deploys by CLI from a laptop; CI runs unverified | Medium | P1 | Architectural Recommendation | Partially Tested |

---

## REL-001 — No background worker in production
- **Category:** Pillar C (infrastructure) / Dimension 6 (reliability)
- **Severity:** High · **Classification:** Confirmed Functional Defect · **Evidence:** Tested (env names + code)
- **Location:** `apps/worker/src/schedules.ts` (18 scheduled jobs); `vercel.json:4` (one daily cron); `apps/api/src/server.ts:86` (`workerAvailable`)
- **Reference:** schedules include `system.approach_replies`, `system.discovery_sweep`, `creator.reassessment_step`, `creator.lifecycle_sweep`, 7 purge jobs; Vercel runs only `/api/v1/internal/cron/daily`.
- **Problem:** the pg-boss worker is a long-running process; Vercel hosts only the API and a daily cron, so every-minute and hourly jobs never run.
- **Reproduction:** `vercel env ls production` lists no worker service; `GET /health/ready` worker check; `docs/OWNER_TODO.md` line 17.
- **Impact:** Find New Creators requests stay queued with credits reserved; Approach replies show only when someone opens Approach/Inbox or after the daily cron; purges (raw payloads, search cache, trash, removal emails) run at most daily through the cron or not at all.
- **Consequences:** customers see stuck jobs; retention promises (YouTube 30 days, raw payload purge) depend on the single cron.
- **Remediation:** run `apps/worker` on an always-on host (a small VM or container) with `DIRECT_URL`, or move each needed job into Vercel crons with short schedules where the function limit allows.
- **Dependencies:** paid hosting needs owner approval; P0; effort Med.

## OPS-001 — Live code older than live schema; fixes waiting
- **Category:** C / 10 (production readiness) · **Severity:** Medium · **Classification:** Potential Risk · **Evidence:** Tested (read-only)
- **Location:** live `platform.schema_migrations` (latest `0153_rate_labels_followups.sql`, 16 Dec 14:00 UTC); Vercel production build of 14 Dec; branch `feat/redesign-2026-11-16` @ `b101335`.
- **Reference:** `0154_fix_rate_inquiry_claim_conflict.sql` = one `create or replace function platform.rate_inquiry_claim_selected`.
- **Problem:** schema, code and deployment are released separately by hand; they have drifted.
- **Reproduction:** `supabase db query --remote --read-only "select name, applied_at from platform.schema_migrations order by name desc limit 3"`; `vercel ls`.
- **Impact:** the 16 Dec features (rate labels, follow-ups, staff inbox improvements) are not reachable live; the 0154 bug fix is not live, and its two migration files are **untracked** (not in `b101335`).
- **Consequences:** the next deploy ships two weeks of changes at once; a future migration that is not additive would break the old code.
- **Remediation:** apply `0154` live (backup `backups/live-2026-12-24-pre-0154.dump` exists), deploy `b101335` + the reviewed local edits to a Preview, smoke-test, then promote.
- **Dependencies:** owner sign-off for both; P0; effort Low.

## FUNC-003 — E2E synthetic template has 0 searchable creators
- **Category:** E (testing) / 2 (functional) · **Severity:** Medium · **Classification:** Confirmed Functional Defect (test infrastructure) · **Evidence:** Tested & Failed
- **Location:** template built by `scripts/e2e/run-suite.sh` (`mushin_e2e_synthetic_template`); gate `platform.creator_is_search_eligible` (0150)
- **Reference:** `scripts/stress-test.ts` → `the catalogue returned no creators`; template creators lack `account_type`, `niche_main`, emails (8 of 22) and search documents.
- **Problem:** the fictional catalogue predates migrations 0148–0150, which tightened the search gate.
- **Reproduction:** `createdb -T mushin_e2e_synthetic_template x`, migrate with `node --import tsx packages/db/src/migrate-cli.ts`, then `select count(*) from gcp.creator_search_documents where search_eligible` → 0.
- **Impact:** browser E2E journeys that search, and the load harness, cannot pass without manual seeding.
- **Consequences:** regressions in search/lists/campaigns UI go unnoticed.
- **Remediation:** update the fictional catalogue builder to set `account_type='INDIVIDUAL_CREATOR'`, confidence `high`, a `niche_main`, an email contact, and run the indexer; `scripts/audit/seed-load-catalogue.ts` shows the needed fields.
- **Dependencies:** none; P1; effort Low.

## PERF-004 — Per-IP rate limit counts every signed-in request
- **Category:** B (performance) / 4 · **Severity:** Medium · **Classification:** Potential Risk · **Evidence:** Partially Tested
- **Location:** `apps/api/src/rate-limit/plugin.ts:23`; `apps/api/src/rate-limit/types.ts:15`; `packages/core/src/config-schema.ts:203` (default 120/min)
- **Reference:** 10-minute soak with all users on one IP: 5,267 of 23,822 responses were 4xx (the API log shows them as `429`) at a 2,000/min limit.
- **Problem:** the `ip` bucket applies to all routes, and the separate `user` bucket exists, so many people behind one IP (an office, a mobile carrier's shared address) share one budget.
- **Reproduction:** run `scripts/stress-test.ts` with the default `env.sh` → 64–80 % 429s at 100–250 users.
- **Impact:** unknown in production (the value of `RATE_LIMIT_MAX_REQUESTS` there was not read).
- **Consequences:** an agency team or users on carrier-grade NAT get "too many requests" during normal use.
- **Remediation:** for authenticated requests, count against the `user` bucket and keep `ip` only for unauthenticated routes, or raise the IP limit well above the per-user limit.
- **Dependencies:** rate-limit changes are security-relevant (owner review); P1; effort Low.

## SEC-001 — Catalogue readable by the tenant role
- **Category:** A (security) / 3 · **Severity:** Medium · **Classification:** Potential Risk · **Evidence:** Partially Tested
- **Location:** `gcp.creators`, `gcp.creator_profiles`, `gcp.creator_search_documents`, `gcp.creator_links` etc. (RLS off; `mushin_app` has SELECT); filter `CREATOR_VISIBLE` in `apps/api/src/modules/creators/postgres-search.ts:94`
- **Reference:** `select relrowsecurity from pg_class …` → gcp 0/13; `has_table_privilege('mushin_app', 'gcp.creators', 'select')` → true.
- **Problem:** hidden, trashed and possible-minor creators are excluded by application SQL, not by the database.
- **Reproduction:** as `mushin_app`: `select count(*) from gcp.creators` returns every row.
- **Impact:** none observed — all API queries reviewed apply the filter; contacts are not granted.
- **Consequences:** one new query without `CREATOR_VISIBLE` would expose protected creators.
- **Remediation:** expose catalogue reads to `mushin_app` through a `security_invoker` view or RLS policy that applies the visibility rule, or add an integration test that asserts every catalogue read path excludes a hidden + minor fixture.
- **Dependencies:** performance check of the policy on search; P1; effort Med.

## PERF-001 — One API process saturates at ~66 req/s
- **Category:** B / 5 (load) · **Severity:** Medium · **Classification:** Measured Performance Problem · **Evidence:** Tested
- **Location:** search endpoints (`POST /v1/search`), `GET /v1/creators/:id`; pool `DATABASE_POOL_MAX` default 10
- **Reference:** 100 users p95 875 ms; 250 users 66 req/s, p95 6,036 ms, p99 9,489 ms, 0 errors (`audit-logs/load-stages2.log`).
- **Problem:** per-process CPU and a 10-connection pool; every request also writes a rate-limit counter.
- **Reproduction:** report 05 §2.
- **Impact:** none today (traffic is far below this).
- **Consequences:** a launch spike concentrated on few warm instances would show multi-second searches.
- **Remediation:** rely on Vercel scale-out (verify instance concurrency), keep the pool small per instance, cache plan/settings reads, and measure again on a Preview deployment with the production build.
- **Dependencies:** Preview load test needs owner approval; P1; effort Med.

## SEC-002 — Dependency advisories
- **Category:** A / 3 · **Severity:** Medium (dev/build only) · **Classification:** Confirmed Vulnerability · **Evidence:** Tested & Failed
- **Location:** `frontend/package.json` (vite 6.4.5), transitive `tar` 7.5.22 via `@tailwindcss/oxide`, `semver`, `dependency-cruiser`
- **Reference:** GHSA-p4f5-76q4-ffq7 (vite dev server, network-exposed).
- **Problem:** pinned range excludes the fixed vite 6.4.6.
- **Reproduction:** `npm audit` in root and `frontend`.
- **Impact:** a developer running `vite --host` on a shared network is exposed; the production bundle is not.
- **Consequences:** developer machine compromise.
- **Remediation:** bump vite to ≥ 6.4.6 in `frontend/package.json`, update the lockfile, rebuild; never use `--host` on public Wi-Fi.
- **Dependencies:** lockfile change (integration owner); P1; effort Low.

## OBS-001 — No error tracking
- **Category:** C / 10 · **Severity:** Medium · **Classification:** Architectural Recommendation · **Evidence:** Tested (absent)
- **Location:** no error-tracking SDK in `package.json` files; alerts via `ALERT_WEBHOOK_URL` (`server.ts:234`)
- **Problem:** unhandled errors are visible only in Vercel function logs.
- **Reproduction:** `grep -r "sentry" --include=package.json` → none.
- **Impact:** errors are found when customers report them.
- **Consequences:** slow incident response after launch.
- **Remediation:** add an error tracker on the API's error handler and the SPA's error boundary (free tier), keyed by the existing request ID; no PII in events.
- **Dependencies:** new dependency + data-processing review; P1; effort Low.

## FUNC-002 — Range prices and other services never reach brand pages
- **Category:** D (functional) / 2 · **Severity:** Medium · **Classification:** Confirmed Functional Defect · **Evidence:** Tested (code)
- **Location:** `packages/db/migrations/0142_creator_rate_catalogue.sql:189-195`; `creatorCardSchema.ratePerVideoPkr`
- **Reference:** `gcp.creators.rate_per_video_pkr` is updated only from a *published*, whole-number `Video`/`PKR` rate.
- **Problem:** the card, list, campaign and filter read only the legacy column.
- **Reproduction:** in `rates.int.test.ts`, a rate saved with `amountLabel "100k–250k"` leaves `rate_per_video_pkr` null.
- **Impact:** brands do not see most collected prices.
- **Consequences:** the price feature looks empty; staff work is wasted.
- **Remediation:** add `rateLabel` (and service) to the search document and card contract; show the label when there is no exact amount; filter on `rate_min/max`.
- **Dependencies:** contract + search document change (Search is frozen — owner decision); P1; effort Med.

## FUNC-001 — Meilisearch ignores the price filter
- **Severity:** Low · **Classification:** Confirmed Functional Defect (latent) · **Evidence:** Tested (code) · **Location:** `apps/api/src/modules/creators/rules.ts` (no `rateMinPkr`/`rateMaxPkr`)
- **Problem / Impact:** with `CATALOG_SEARCH_BACKEND=meilisearch` the filter is silently dropped; production uses PostgreSQL, so no impact today.
- **Reproduction:** `grep -c "rateMinPkr" rules.ts` → 0. **Remediation:** add the filter or refuse it when the backend lacks it. **P2, Low.**

## PERF-002 — Heavy first paint
- **Severity:** Medium · **Classification:** Measured Performance Problem · **Evidence:** Partially Tested · **Location:** build output; `LandingTop.tsx:90`
- **Problem:** 238 kB gzip main chunk; hero starts at `opacity: 0`. **Impact:** slower first impression on mobile (not measured).
- **Remediation:** split landing motion/showcase into a lazy chunk, render the hero visible at first paint, run Lighthouse before/after. **P2, Med.**

## A11Y-001 — Cyan text on white
- **Severity:** Medium · **Classification:** Confirmed Functional Defect · **Evidence:** Tested · **Location:** `frontend/src/app/components/dashboard/ShortlistDrawer.tsx:178`, `:207`
- **Reference:** `#06B6D4` on `#FFFFFF` = 2.43:1 (AA 4.5:1).
- **Remediation:** `text-cyan-700` (5.36:1) or `text-cyan-800`. **P2 (quick win), Low.**

## UX-001 — No robots.txt, sitemap, preview tags
- **Severity:** Low · **Evidence:** Tested (live 404s) · **Location:** `frontend/public/`, `frontend/index.html`
- **Remediation:** add both files and OG/Twitter meta + image. **P2 (quick win), Low.**

## PERF-003 — Exact totals cost grows with matches
- **Severity:** Low · **Evidence:** Tested (`EXPLAIN ANALYZE`, 55.7 ms for 4,104 matches at 25,956 docs) · **Location:** `postgres-search.ts` `count(*) over()`
- **Remediation:** cap the count ("1,000+") or count separately; revisit above ~100k documents. **P3, Low.**

## TEST-001 — Unit timeouts under load
- **Severity:** Low · **Evidence:** Tested & Failed (2 of 885 at default concurrency; pass alone) · **Location:** `scripts/package-source.test.ts`, `apps/api/src/modules/gmail/gmail-push.test.ts`
- **Remediation:** give these tests an explicit timeout (e.g. 30 s) or run the archive test in the `int` project. **P2, Low.**

## TEST-002 — Harness races do not exercise money
- **Severity:** Low · **Evidence:** Tested · **Location:** `scripts/stress-test.ts:186-217`
- **Problem:** the search race finds 0 creators (free) and the Approach race needs an email provider; the "new, charged" mix appends a random number, so most "charged" searches find nothing and are free.
- **Remediation:** race on a text the seeded catalogue matches; configure the mock email provider in the E2E env. **P2, Low.**

## FUNC-004 — Known Search defects (expected fails)
- **Severity:** Low · **Evidence:** Tested (`it.fails`) · **Location:** `brain1.int.test.ts:266` (VAR-C05), `brain2.int.test.ts:522` (VAR-L03), `indexing.int.test.ts:152` (IDX-07b)
- **Remediation:** schedule with the next Search change (Search frozen by owner). **P3.**

## A11Y-002 — Light grey body text
- **Severity:** Low · **Evidence:** Partially Tested (28 uses counted, each not classified) · **Remediation:** `slate-500` for body text; keep `slate-400` only for disabled/placeholder. **P2, Low.**

## UX-003 — Plans error state has no retry
- **Severity:** Low · **Location:** `frontend/src/app/components/landing/LandingBottom.tsx` · **Remediation:** retry button + static fallback. **P2, Low.**

## SEC-003 — Extra Paddle secrets in production
- **Severity:** Low · **Evidence:** Tested (env names only, values not read) · **Location:** Vercel production env `MOCK_PADDLE_WEBHOOK_SECRET`, `PADDLE_SANDBOX_*`
- **Problem:** required only when live Paddle keys are absent (`config-schema.ts:178`). **Remediation:** remove after confirming the live keys load. **P3, Low.**

## SEC-005 — Live API exposure not verified (Blocked)
- **Severity:** Medium · **Classification:** Unexamined / Blocked Area · **Reason:** the audit rules forbid touching live Supabase settings.
- **Next step:** owner opens Supabase → API settings and confirms exposed schemas = `public, graphql_public` only, and runs a read-only `has_table_privilege('anon', …)` sweep. **P1.**

## COMP-001 — Browser E2E, cross-browser, mobile not run (Not Tested)
- **Severity:** Medium · **Reason:** port 4000 occupied by the audit's own load API; only Chrome installed; FUNC-003 blocks search journeys.
- **Next step:** fix FUNC-003, then `npm run e2e:customer` and `npm run e2e:staff`. **P1.**

## MAINT-001 — Release provenance
- **Severity:** Medium · **Classification:** Architectural Recommendation · **Evidence:** Partially Tested
- **Problem:** production is deployed with the Vercel CLI from a local working tree; CI exists but no hosted run was verified.
- **Consequences:** a deploy can include uncommitted files; no green-build gate.
- **Remediation:** deploy only from a pushed commit (Git integration or `vercel deploy --prebuilt` from CI), require CI green. **P1, Low.**
