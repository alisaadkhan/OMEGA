# 11 — Prioritized Bug & Technical-Debt Register

Format per the brief (Section 7). P0 = launch blocker, P1 = pre-scale critical, P2 = planned, P3 = backlog.
**No Critical finding in production runtime code. No open P0 code defect** (SEC-008, a High contact-masking defect in
the unreleased Stage 2 code, was found and fixed on 26 Dec on the local branch). The open P0 items are operational.

## Summary

| ID | Title | Severity | Priority | Classification | Evidence status |
|---|---|---|---|---|---|
| REL-001 | No background worker in production | High | P0 | Confirmed Functional Defect | Tested (env + code) |
| OPS-001 | Live code older than live schema; 0154 and 16 Dec code not deployed | Medium | P0 | Potential Risk | Tested (read-only) |
| FUNC-003 | E2E synthetic template has 0 searchable creators — **Fixed locally 25 Dec (CP-1): 8 of 22 eligible; journey 84/0** | Medium | P1 | Confirmed Functional Defect (test infra) | Tested & Failed |
| PERF-004 | Per-IP rate limit counts every signed-in request; shared IPs share one bucket — **Fixed locally 25 Dec (CP-2): per-account bucket on guarded routes; forged tokens charged to the IP; not deployed** | Medium | P1 | Potential Risk | Partially Tested |
| SEC-001 | Catalogue tables readable by the tenant role; hidden/minor filtering only in SQL — **Mitigated 25 Dec (CP-2): guard test `catalogue-visibility-guard.int.test.ts` (4/4); RLS/view still open** | Medium | P1 | Potential Risk | Partially Tested |
| PERF-001 | One API process saturates at ~66 req/s; p95 6 s at 250 users | Medium | P1 | Measured Performance Problem | Tested |
| SEC-002 | vite (critical, dev server), tar (high, install-time) advisories — **Assessed 25 Dec (CP-2): patch-level fixes; not applied (lockfile change); see run log** | Medium | P1 | Confirmed Vulnerability (dev/build) | Tested & Failed |
| OBS-001 | No error tracking | Medium | P1 | Architectural Recommendation | Tested (absent) |
| FUNC-002 | Range prices and non-Video prices never reach cards, lists, filter | Medium | P1 | Confirmed Functional Defect | Tested (code) |
| FUNC-001 | Meilisearch backend ignores the price filter — **Fixed locally 25 Dec (CP-2): price-filtered searches answered from PostgreSQL; 3 tests** | Low | P2 | Confirmed Functional Defect (latent) | Tested (code) |
| PERF-002 | 238 kB gzip main chunk before first paint; hero fades in from 0 | Medium | P2 | Measured Performance Problem | Partially Tested |
| A11Y-001 | ~~`#06B6D4` text on white in the shortlist drawer~~ **Withdrawn 25 Dec: not a defect** (the drawer is `#0A0F24`; 7.82:1) | — | — | Withdrawn (false positive) | Tested (ratio + code, CP-2) |
| UX-001 | No robots.txt, sitemap, Open Graph tags — **Partly fixed 25 Dec (CP-2): OG/Twitter preview tags added; robots.txt + sitemap NEED APPROVAL (site is deliberately `noindex`)** | Low | P2 | Confirmed Functional Defect | Tested (live) |
| PERF-003 | `count(*) over()` scores every match | Low | P3 | Measured Performance Problem | Tested |
| TEST-001 | Two unit tests time out under full parallel load — **Fixed locally 25 Dec (CP-2): explicit timeouts** | Low | P2 | Confirmed Functional Defect (test) | Tested & Failed |
| TEST-002 | Load-harness races no longer exercise money — **Fixed locally 25 Dec (CP-7): search race 8 paid / 12 refused / 0 negative lots; Approach race 1 thread of 20** | Low | P2 | Potential Risk | Tested & Fixed |
| TEST-005 | Customer E2E main phase has not finished since about 6 Dec: a journey step clicked "Unlock contact", which was removed on 6 Dec (`14a6c07`); the old runner hid the crash (TEST-004), so every check after it went untested | Medium | P1 | Confirmed (test gap, not a product bug) | Tested & Fixed (step rewritten 25 Dec) |
| TEST-006 | Customer E2E sign-up depends on the internet: the stack uses Cloudflare's test site key, so the page loads the real Turnstile script, and the button reads "Verifying security check..." until it answers (run 6, 25 Dec: no "Create account" within 30 s) | Low | P3 | Potential Risk (cause inferred, not confirmed) | Tested (intermittent) |
| TEST-007 | Break-it CRD-3 assumed every search costs 50 credits (random 50-200 since 7 Dec; run 7: one search cost 82), and CRD-1 counted ledger rows, so a charge paid from two lots looked like two (run 10) | Low | P2 | Confirmed (test bugs; ledger verified correct) | Tested & Fixed |
| TEST-008 | The free-trial page stayed on "Checking your sign-in..." for 15 s in one run although `/v1/me` answered 200 in 29 ms | Medium | P2 | Potential Risk (cause unknown; may be a real frontend auth-state stall) | Tested (once in 8 runs) |
| UX-A11Y-01 | The Approach dialog (`ApproachPicker`) does not close on Escape; Escape closes the profile under it and leaves the dialog open over the search page | Low | P3 | Confirmed | Tested (screenshot, run 7) |
| PERF-005 | A plain `npx vite build` in this checkout makes React's development bundle (main chunk 1,130.67 kB, gzip 308.98 kB); with `NODE_ENV=production` it is 798.58 kB / 238.01 kB, as on 24 Dec | Medium | P1 | Potential Risk (cause not confirmed) | Tested |
| TEST-003 | Customer E2E break-it: the first sidebar click right after `/dashboard` loads is ignored (run 4, 25 Dec: both Campaigns visits; the second click works) | Low | P2 | Potential Risk (cause not confirmed) | Tested (reproduced) |
| TEST-004 | Customer E2E runner ended with exit 0 when a phase crashed — **Found and fixed locally 25 Dec (CP-7)** | Medium | P1 | Confirmed Functional Defect (test harness) | Tested & Fixed |
| FUNC-004 | 3 known Search defects kept as `it.fails` — **Fixed locally 25 Dec (CP-2): VAR-C05, VAR-L03, IDX-07b pass (0155); not deployed** | Low | P3 | Confirmed Functional Defect | Tested (expected fail) |
| FUNC-005 | Support gets a server error (500) opening a creator's rate catalogue — **Found and fixed locally 25 Dec (CP-6): 403 now** | Low | P2 | Confirmed Functional Defect | Tested & Fixed (staff E2E + int test) |
| A11Y-002 | `text-slate-400` (2.56:1) on 28 customer text elements | Low | P2 | Potential Risk | Partially Tested |
| UX-003 | ~~"Plans could not be loaded." has no retry~~ **Withdrawn 25 Dec: not a defect** (a Try again button calls `refetch`, `LandingBottom.tsx:41`, since 16 Nov) | — | — | Withdrawn (false positive) | Tested (code + blame, CP-2) |
| SEC-003 | Mock and sandbox Paddle secrets present in production env | Low | P3 | Potential Risk | Tested (names only) |
| SEC-005 | Live PostgREST exposure/grants not verified | Medium | P1 | Unexamined / Blocked Area | Blocked |
| COMP-001 | No cross-browser / mobile / browser E2E run | Medium | P1 | Unexamined / Blocked Area | Not Tested |
| MAINT-001 | Production deploys by CLI from a laptop; CI runs unverified | Medium | P1 | Architectural Recommendation | Partially Tested |
| SEC-008 | Contact mask shifted by emoji (UTF-16 vs code-point map) — **Fixed 26 Dec (`60068ab`)** | High | P0 | Confirmed Vulnerability | Tested & Fixed |
| SEC-009 | Contact-mask decoding / overlap differentials (9 review findings) — **Fixed 26 Dec** | Medium | P1 | Confirmed Vulnerability | Tested & Fixed |
| SEC-007 | Rate routes let Support reach database refusals (500); follows FUNC-005 — **Fixed 26 Dec (`c765091`)** | Medium | P1 | Confirmed Functional Defect | Tested & Fixed |
| FUNC-006 | Staff payout queue window hid waiting payouts after 300 paid orders — **Fixed 26 Dec (`189825b`)** | Medium | P1 | Confirmed Functional Defect | Tested & Fixed |
| AI-001 | AI review audit had no case version — **Fixed 26 Dec (`189825b`)** | Low | P2 | Confirmed Functional Defect | Tested & Fixed |
| SEC-010 | Audience proof image stored before the profile check (orphan file) | Low | P3 | Potential Risk | Tested |
| PERF-006 | No index on `escrow.orders.status` (timers, payout queue scan the table) | Low | P3 | Architectural Recommendation | Tested (EXPLAIN) |
| PRIV-001 | Account deletion and the privacy export do not reach the creator-portal and escrow schemas (local branch) | Medium | P1 | Potential Risk (privacy) | Tested (code + database read, 26 Dec) |
| SEC-011 | One Facebook username, several stored forms: removal requests and the do-not-re-add list miss other spellings (local branch) — **Fixed 28 Dec (`70abc87`, 0163)** | Medium | P1 | Confirmed Vulnerability (privacy) | Tested & Fixed |
| REL-002 | Simultaneous claim starts froze the API: the claim budget took a second pooled connection inside the claim's transaction (local branch) — **Fixed 29 Dec (`fef53c2`)** | High | P1 | Confirmed Functional Defect (availability) | Tested & Fixed |
| SEC-012 | One person's simultaneous claim starts each counted against the profile's claim budget; a claim link counted repeats (local branch) — **Fixed 29 Dec (`164c2da`)** | Medium | P2 | Confirmed Vulnerability (abuse of a limit) | Tested & Fixed |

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

## A11Y-001 — Cyan text on white (WITHDRAWN 25 Dec, false positive)
- **Original claim (24 Dec):** `#06B6D4` on `#FFFFFF` = 2.43:1 at `ShortlistDrawer.tsx:178`, `:207`.
- **Correction (CP-2, Verified):** the drawer panel is `bg-[#0A0F24]` (`ShortlistDrawer.tsx:124`), so the text is `#06B6D4` on `#0A0F24` = **7.82:1**, which passes AA. The 24 Dec ratio assumed a white background without reading the container. The other 16 cyan-text uses were checked: text sits on navy (toast `toast.tsx:105`, drawer, dark buttons) and the rest are icons. No change made. Rule kept for new work: cyan text on white uses `#0E7490` (5.36:1).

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
- **Fixed locally 25 Dec (CP-7):** the mix searches seeded niches with a follower filter (422 spends, 49,895 credits charged); the search race uses "beauty" (8 paid, 12 refused, 948 of 1,000 spent, 0 negative lots); the Approach race uses a loopback test mailbox and a creator sealed with the API key (1 thread created, 19 refused with 409, 100 credits charged once).

## TEST-005 — The customer main journey stopped at a retired step
- **Severity:** Medium · **Evidence:** Tested 25 Dec (CP-7): runs 3, 4 and 5 all timed out at `journey.mjs` "Unlock contact for N credits" after 82 passing checks and printed no main summary line; the frontend has had no such button since `14a6c07` (6 Dec, owner: customers see no contact details, Approach instead). `POST /v1/creators/:id/reveal` refuses with 403 `reveal_retired` unless `contactReveal` is set, which only the acceptance harness does (`apps/api/src/acceptance/harness.ts:169`). Earlier runs today stopped at other steps that were fixed one by one (search wait, discovery confirm). · **Location:** `scripts/e2e-customer/journey.mjs`
- **Fix (local):** the step now checks that the profile offers no unlock and that a direct reveal call is refused with nothing charged. The next step was stale too (run 6): it clicked "Reach out", which became Approach on 6 Dec; it now checks the Approach dialog (which campaign, the stated price, nothing charged before sending). Steps after these had not run since about 6 Dec.
- **Lesson:** a phase without its summary line is a failure; `run.sh` now exits 1 for it (TEST-004). The unused frontend hooks `useRevealContact` and `useForgetReveal` (`frontend/src/app/api/search.ts`) can be deleted later. **P1.**

## TEST-006 — Sign-up checks wait on Cloudflare
- **Severity:** Low · **Evidence:** Tested 25 Dec (CP-7 run 6): `breakit.mjs` timed out after 30 s waiting for a "Create account" button on `/signup`; the same step passed in run 5. `scripts/e2e/run-suite.sh:32` sets Cloudflare's always-pass test key, so `frontend/src/app/lib/turnstile.ts` loads `challenges.cloudflare.com`; `humanCheckLabel` shows "Verifying security check..." or "Complete security check to continue" until it answers. No screenshot was kept, so the cause is **inferred**.
- **Change (local):** the step now waits up to 45 s and, if the button is still missing, logs what the submit button says and keeps a screenshot before failing (`SIGNUP-NOT-READY`). Nothing is retried silently.
- **Remediation option:** serve a local stand-in for the Turnstile script in E2E, so sign-up checks need no internet. **P3.**

## TEST-007 — A credit check that assumed a fixed price
- **Evidence:** Tested 25 Dec (run 7): `breakit.mjs` CRD-3 compared the balance change with `answered × 50`; one answered search cost 82 (ledger row -82). Fixed: the check now compares the balance change with the ledger's spend rows and requires each charge to fall within 50 and the list price. **P2.**

## TEST-008 — Sign-in check that did not finish
- **Severity:** Medium (if it is a product bug, a signed-in person can be left on a waiting message) · **Evidence:** Tested 25 Dec (CP-7 run 10, `customer-20261225-213042-1`): screenshot shows "Checking your sign-in..."; the API log shows one `GET /v1/me` answered 200 in 29 ms at 16:31:33 and no retry; the browser saw the 200; no console error; the state is `loading` only while the session is unknown or the `me` query is pending (`frontend/src/app/auth/AuthContext.tsx:140`). Passed in the 7 runs before. Cause **not found**.
- **Next step:** the journey now records the stored session (expiry, confirmation) if it happens again, then fails as before. Look at supabase-js session restore and token refresh against the E2E stub. **P2.**

## UX-A11Y-01 — The Approach dialog ignores Escape
- **Severity:** Low · **Evidence:** Tested 25 Dec (run 7 screenshot `FAILED-main-0.png`): after Escape the profile closed and "Approach Fixture Food Lahore" stayed open. `frontend/src/app/components/dashboard/Approach.tsx` has no key handler; `CreatorProfilePanel.tsx:137` closes the profile on Escape. Because the dialog is `aria-modal`, screen readers and keyboard users stay inside it, but Escape, the usual way out, does nothing.
- **Remediation:** close `ApproachPicker` on Escape (when not busy) and stop the event so the profile underneath stays open. Not changed tonight (product code; owner review). **P3.**

## PERF-005 — Local build is a development build
- **Severity:** Medium · **Evidence:** Tested 25 Dec (CP-7): plain build: 8 development-build markers (`jsxDEV`, `validateDOMNesting`), every JS chunk about twice its size (index 1,130.67 kB, Dashboard 739.56 kB, StaffPortal 768.49 kB); `NODE_ENV=production npx vite build`: index 798.58 kB / gzip 238.01 kB (identical to 24 Dec), Dashboard 374.43 kB, StaffPortal 383.95 kB (+2.75 kB: AI review card) · **Location:** `frontend/vite.config.ts` (`envDir: '..'`)
- **Likely cause (not confirmed):** Vite reads the root `.env` (envDir `..`); a `NODE_ENV` value there switches the build to development. The `.env` file was not read (secret file rule).
- **Remediation:** owner checks that neither the root `.env` used for builds nor Vercel's build settings set `NODE_ENV` to anything but `production`, and that the live JS bundle has no `jsxDEV`. Optionally make `npm run build` pass `--mode production` and set `NODE_ENV=production` explicitly. **P1, Medium.**

## TEST-003 — An ignored first sidebar click (intermittent)
- **Severity:** Low · **Evidence:** Tested (CP-1 on 24 Dec, CP-7 run 3, and both Campaigns visits in CP-7 run 4 on 25 Dec; the second click opened the page every time; earlier runs passed this step) · **Location:** `scripts/e2e-customer/breakit.mjs` `nav`, `frontend/src/app/components/dashboard/Dashboard.tsx`
- **Problem:** right after `/dashboard` loads, a click on Campaigns in the sidebar did not change the page (address stayed `/dashboard`, screenshot `nav-fail-Campaigns.png`). Cause not found: the page state lives in `Dashboard`, so a re-mount during the first load would undo a click; not reproduced on demand.
- **Interim:** the harness clicks once more and logs `NAV-RETRY <page>`, counted as `navRetries` in break-it's last line, so it is never hidden. **Remediation:** reproduce with a trace of the first load; if a re-mount is the cause, keep the view in the address only. **P3, Low.**

## TEST-004 — Runner hid crashed phases
- **Severity:** Medium · **Evidence:** Tested & Fixed · **Location:** `scripts/e2e-customer/run.sh`, `journey.mjs`, `breakit.mjs`
- **Problem:** `run.sh` ignored each phase's exit code and ended with 0; a crash prints no `FAIL` line, so `run-suite.sh` reported green (run 3, 25 Dec: break-it crashed after 31 checks).
- **Fixed locally 25 Dec (CP-7):** `run.sh` exits 1 if any phase fails; `journey.mjs` and `breakit.mjs` exit 1 when a check fails.

## FUNC-005 — Support's rate catalogue read is a 500, not a 403
- **Severity:** Low · **Evidence:** Tested (staff browser suite run 1, 25 Dec) · **Location:** `apps/api/src/modules/approach/rates.ts` `creatorRates`
- **Problem:** Creator Checks loads the rate catalogue for every staff role. The database allows Admin and CEO only (`platform.staff_creator_rates`, 0142) and raises SQLSTATE 42501 for Support; the read path passed that through as an unhandled error (HTTP 500, logged at error level), while the save path already mapped it to 403. Support saw "Rates are available to Admin and the designated CEO account" either way, so no data leaked; the cost was false 500s in monitoring.
- **Fix (local, 25 Dec):** the read path maps 42501 to `FORBIDDEN`. Test: `rates.int.test.ts` "Support is refused the rate catalogue with a 403, never a server error" (file 14/14). Staff suite run 2 onward: no 5xx. **Not committed.**

## FUNC-004 — Known Search defects (expected fails)
- **Severity:** Low · **Evidence:** Tested (`it.fails`) · **Location:** `brain1.int.test.ts:266` (VAR-C05), `brain2.int.test.ts:522` (VAR-L03), `indexing.int.test.ts:152` (IDX-07b)
- **Remediation:** schedule with the next Search change (Search frozen by owner). **P3.**

## A11Y-002 — Light grey body text
- **Severity:** Low · **Evidence:** Partially Tested (28 uses counted, each not classified) · **Remediation:** `slate-500` for body text; keep `slate-400` only for disabled/placeholder. **P2, Low.**

## UX-003 — Plans error state has no retry (WITHDRAWN 25 Dec, false positive)
- **Correction (CP-2, Verified):** `LandingBottom.tsx:40-41` shows "Plans could not be loaded." with a **Try again** button that calls `catalog.refetch()`; `git blame` dates both lines to `9648764` (16 Nov). A static price fallback remains an optional idea, not a defect: prices are server-owned (0134), so a hard-coded copy could go stale.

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

## Stage 4 entries (26 Dec, local branch `feat/overnight-2026-12-24`)

### SEC-008 — Contact mask shifted by emoji (Fixed)
- **Severity:** High · **Location:** `apps/api/src/modules/creator-portal/contact-leakage.ts` (`foldConfusables`)
- **Problem:** one position entry per code point, text indexed per UTF-16 unit: each emoji before a contact moved the
  mask one character early (`call 0300 1234567 thanks` → `call 0300 123[phone hidden]` with seven emoji).
- **Fix:** one entry per UTF-16 unit; every map checked against its text (a mismatch refuses the text). Test with
  emoji written and percent-encoded. Local only; dated from Stage 2, never deployed.

### SEC-009 — Contact-mask differentials (Fixed)
- Separate host lists for text and links; dropped overlapping matches; all-or-nothing and per-word decoding; one kind
  per word; first phone candidate only; non-ASCII transfer references. Fixed across follow-ups #2–#5 with tests for
  each reviewer example; references limited to ASCII with database CHECKs (0161).

### SEC-007 — Rate routes and Support (Fixed)
- Follows FUNC-005 (one read fixed on 25 Dec). The generated role matrix found three more reads giving Support a 500
  and the route guards themselves wrong: they declared `catalogue.review.*` (every staff role) while the database
  functions allow Admin+, so only the database stopped Support. Nothing leaked.
  Now `catalogue.rates.read` / `.manage`. Support reading rates would need the owner's approval (database + console).

### FUNC-006 — Payout queue window (Fixed)
- One 300-row window, newest first, held every bucket: after 300 paid orders a waiting payout could leave Ready and
  every count stopped at 300. Open payouts all listed oldest first; Paid history cut separately; counts from the table.
  Deposit and dispute queues list the oldest waiting first. Tests: queue-window test; 1,000-order volume run.

### AI-001 — AI review history (Fixed)
- Audit entries carry `caseVersion`; a re-run after a change is a second entry with a different version.

### SEC-010 — Audience proof stored before the profile check (Open, P3)
- `POST /v1/creator/demographics/:id/proof` saves the image under the caller's own account prefix, then refuses
  (409) when the profile is not theirs: an orphan file, no cross-account access. **Remediation:** check the profile in
  a read transaction before storing, or delete on refusal. Effort: Low.

### PERF-006 — Status index on escrow orders (Proposed, P3)
- Timers and the payout queue scan `escrow.orders` (0.25 ms / 21.5 ms at 1,000 orders). **Remediation** when orders
  reach the tens of thousands: partial indexes for the waiting statuses (additive migration).

### PRIV-001 — Account deletion leaves creator-portal and escrow data (Open, P1; found in Stage 6, 26 Dec)
- **Location:** `platform.delete_account` (migration 0035, called by `identity/privacy.ts` `deleteAccount`); the privacy
  export in the same module. Read on a fresh database at 0161: the function anonymises `wp.users` in place and erases
  workspaces; nothing in it, or in `apps/api/src/modules/identity/`, refers to the `creator` or `escrow` schemas.
- **Case:** a person with the creator role deletes their account; `creator.accounts` (linked by `user_id`), claims,
  profile drafts, the public profile, demographics, the sealed payout method and the proof files in `creator-proofs`
  stay. Their export does not list them either.
- **Scope:** local branch only; these schemas are not live, so no real person is affected yet.
- **Remediation:** extend account deletion and export to the creator schema (erase or anonymise; delete proof files),
  and decide with counsel which escrow records (orders, ledger, invoices) must be kept, and for how long; then a test
  like the existing `privacy.int.test.ts` workspace-table check for every `creator` / `escrow` table. Effort: Med.
  Needs a founder decision on retention before the creator portal goes live.

### SEC-011 — One Facebook username, several stored forms (Fixed 28 Dec, `70abc87`; found by the 28 Dec security review of `555fd94`)
- **Location:** `normalizeFacebookUrl` (`apps/api/src/modules/creators/rules.ts`, Stage 2 `96be2d5`, 0158). It
  lower-cases the username but keeps its dots, and it cannot relate a `profile.php?id=` link to the named form.
- **Case (verified 28 Dec):** `facebook.com/john.smith55`, `facebook.com/johnsmith55` and `facebook.com/John.Smith.55`
  give three canonical links, though Facebook's own help says dots and capitals do not count in a username. A removal
  request or a ban stored under one spelling does not match the page stored under another, so the page stays listed,
  and staff can add it again under another spelling (`4867fca`, `555fd94` match exact canonical links only).
- **Scope:** local branch only; Facebook is not on live (live is at 0154), so no real person is affected yet.
- **Fix (owner decision 28 Dec, option 2: a comparison key; stored links unchanged):** one key,
  `profileMatchKey` / `facebookMatchKey` (`creators/rules.ts`), and the same function in the database,
  `gcp.profile_match_key` (0163). For a Facebook username link it is the lower-case link without dots; a
  `profile.php?id=<digits>` link keeps its id (any length now, leading zeros dropped; tracking parameters were already
  ignored); every other platform's link is its own key, so Instagram, TikTok and YouTube hashes are unchanged.
  The do-not-re-add hash (`urlHash`, `gcp.suppression_hash`) hashes the key. Used by the catalogue lookup
  (`findIdByCanonicalUrl`: removal requests, the eraser), the creator portal (`profileByUrl`), Add Other Socials
  (owned, reserved and stored link), the anchor and bio-code checks (`verification.ts`), bans
  (`gcp.ban_creator_links`), the reassessment and journal checks, and the two local catalogue scripts.
  `suppressedUrls` now reports every spelling it was asked about (it kept only the last link per hash).
  A unique index (`creator_profiles_facebook_key`) allows each Facebook key once; the migration stops with a clear
  error if two stored Facebook profiles already share one, and re-keys the do-not-re-add entries of Facebook
  profiles that still exist.
- **Review of `70abc87` (fixed `5c41b15`):** (1) a ban that met a removal entry before 0163 was skipped; 0163 now
  records every existing ban again and re-keys an entry only toward the stricter origin; (2) a re-listing's lift is
  recorded (`creator.relist_lifts`) and put back (`creator.relist_restore`) when staff mark the account an impersonator;
  (3) re-listing needs an account already verified on another profile, so an unverified account that ticks the box gets
  the same refusal and nothing is written. Residual: a verified creator who re-lists learns the link was a removal, not
  a ban (only verified creators can tell; recorded as a security event).
- **Second review (of `5c41b15`, fixed `2bd48d6`):** (1) a lift is put back by its profile, whichever account was marked
  (two verified accounts on one page: marking the second one restores the first one's lift); (2) a lift put back on a
  link banned meanwhile is merged into that entry, so a later CEO ban lift keeps the removal; (3) freezing or rejecting
  the claim that lifted a removal hides the page again and puts the removal back; unfreezing lifts it again on the
  consent already recorded.
- **Third review (of `2bd48d6`, fixed `ef49c04`):** the undo ran only for the lifting account's own claim, and a frozen
  claim still counted as vouching. Rule now, enforced in `creator.relist_restore()`: a lift stands only while the owner
  who consented holds a verified owner claim on the page from an active account; whoever else vouches does not count
  (a manager's claim is not the person's consent). Every freeze, reject and impersonator decision re-checks all lifts.
- **Limits:** a `profile.php?id=` link and a username of the same page stay two keys; matching them needs Facebook,
  which MUSHIN never asks. A Facebook entry written before 0163 for an already erased profile with dots in its username
  stays keyed on the dotted form (only its hash was kept); this affects local test data only. `scripts/catalog/live-sync.ts`
  still hashes the old way, because live is at 0154 (no Facebook profiles, no `gcp.suppression_hash`); the hash is the
  same for the three platforms live holds. Switch it when live has 0163.
- **Tests:** `john.smith55`, `johnsmith55` and `John.Smith.55` give one key and hash (unit), are refused as a second
  profile by the database and by Add Other Socials (`creator-editor.int.test.ts`), are blocked by one removal or ban,
  and a removal request in one spelling erases the page stored in another (`erasure.int.test.ts`); `profile.php?id=123`
  matches with tracking parameters; the API and database keys and hashes agree (`profile-match-key.int.test.ts`).

### REL-002 — Simultaneous claim starts froze the API (Fixed 29 Dec, `fef53c2`; found by the 29 Dec load test)
- **Severity:** High (availability) · **Location:** `apps/api/src/modules/creator-portal/claims.ts` (`startFromUrl`,
  `startFromToken`), `apps/api/src/rate-limit/postgres.ts`. Local branch only (Stage 2 code, never deployed).
- **Case (tested 29 Dec):** one signed-in person sent 20 claim starts for one profile at once. 10 were refused by the
  claim limit (429); the other 10 never answered (the load client recorded 599) and the API log has no response for
  them. Each start held a pooled connection for its transaction and then asked the PostgreSQL rate limiter, which
  takes another connection, for the per-profile budget. With as many simultaneous starts as the pool has connections
  (`DATABASE_POOL_MAX`, 10) none could get one, and every other request waited too.
- **Fix:** `RateLimiter.limitIn(tx, …)` counts the hit on the transaction the caller holds; `limit` uses it on its own
  transaction (same SQL). Both in-transaction claim calls pass `tx`. A scan of 127 transaction callbacks found no
  other connection taken inside a transaction.
- **Tests:** `portal-security.int.test.ts` "simultaneous claim starts with the shared PostgreSQL limiter": eight starts at
  once on both paths with a pool of 4 finish (one claim). Negative control with the old calls: both hang
  (`claim starts did not finish (pool deadlock)`). Load test claim race: `claims 1, started 10, limited 10, pass true`.

### SEC-012 — One person could use up a profile's claim budget (Fixed 29 Dec, `164c2da`; commit security review of `fef53c2`)
- **Location:** `apps/api/src/modules/creator-portal/claims.ts` (`startFromUrl`, `startFromToken`). Local branch only.
- **Case (tested 29 Dec):** eight starts by one account on one profile, all inside their transactions before any
  committed, each passed "no claim yet" and counted: `expected 4 to be 1` on the link path (pool of 4). A claim link
  counted the profile budget again for an account that already held a claim: `expected 3 to be 1`. The budget is 10 an
  hour per profile, so one person's parallel repeats could block other people's claims on it for an hour.
- **Fix:** a transaction advisory lock per account and profile before the existing-claim check, on both paths; the
  claim-link path counts the budget only for an account without a claim. Test: `portal-security.int.test.ts` holds the
  counter table until all eight starts are waiting, then expects one hit (and one hit on the claim-link path).
