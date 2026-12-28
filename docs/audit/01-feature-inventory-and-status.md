# 01 — Feature & Component Inventory and Status

Audit date: 24 Dec 2026. Branch `feat/redesign-2026-11-16`, HEAD `b101335` (pushed to `github`), plus local uncommitted
edits listed in report 10. Host: Windows 11 Home, Node 26.15.1, PostgreSQL 17 (local, port 54330), Meilisearch local
(port 7700). Every count below was produced by a command in this session; nothing is copied from earlier reports.

Status key: **Passed** = tested & passed · **Failed** = tested & failed · **Partial** = partially tested ·
**Not tested** · **Blocked** = blocked by infrastructure or an external dependency · **N/A** = not present in the architecture.

## 1. Workspace layout (verified)

| Package | Role | Evidence |
|---|---|---|
| `apps/api` | Fastify API (Vercel service `api`, entry `src/server.ts`) | `vercel.json` services |
| `apps/worker` | pg-boss worker (queues: audience, billing, erasure, notify, outreach, system) | `apps/worker/src/boss.ts`, `queues.ts` |
| `frontend` | Vite + React 18 SPA, hash routes | `frontend/vite.config.ts`, `frontend/src/app/lib/static-routes.ts` |
| `packages/contracts` | zod contracts shared by API and frontend | `frontend/tsconfig.json` path alias |
| `packages/core` | config, crypto, logging | |
| `packages/db` | Drizzle schema, 154 migrations, runner `src/migrate.ts` | `ls packages/db/migrations` = 154 |
| `packages/integrations` | email (SMTP/IMAP/Resend/mock), LLM (OpenAI-compatible chain), payments (Paddle/mock), scrapers, search, storage, websearch | `ls packages/integrations/src` |
| `supabase/migrations` | Supabase CLI mirror: 155 files = 154 + `_migration_runner_prelude.sql` | `diff` of both listings |

## 2. Infrastructure presence

| Component | Present? | Evidence |
|---|---|---|
| PostgreSQL (Supabase `yknpqhrxutxpcrlscont`) | Yes | live ledger read-only: latest `0153_rate_labels_followups.sql` |
| pg-boss job queue (inside PostgreSQL) | Yes | `apps/worker/src/boss.ts:1` |
| Meilisearch | Code yes; **production no** | Vercel production env names contain no `MEILISEARCH_*` / `CATALOG_SEARCH_BACKEND` → PostgreSQL search |
| Redis | **N/A** | `apps/api/src/server.ts:104` ("no Redis cache"); no client dependency |
| Supabase Edge Functions | **N/A** | no `supabase/functions` directory |
| Vector search / pgvector | **N/A** | 0 references |
| Error tracking (Sentry or similar) | **N/A — absent** | 0 SDK references |
| Always-on worker in production | **No** | `docs/OWNER_TODO.md` line 17; Vercel runs only the API + a daily cron |
| Phase 2A/2B (creator portal, claim tokens, Facebook, deals, escrow ledger, `PaymentRailAdapter`) | **N/A on 24 Dec — built since, see §8** | 0 references to `creator_claim_tokens`, `deals_orders`, `escrow_ledger`, `PaymentRailAdapter`; `gcp.creator_profiles_platform_check` allows only instagram, tiktok, youtube |

## 3. Frontend routes (from `static-routes.ts`)

| Area | Routes | Status |
|---|---|---|
| Public | login, signup, forgot, reset-password, confirmed, auth/confirm, auth/callback, unsubscribe, remove-my-data, free-trial, terms, privacy, refunds, creator-data, pay (15) | Partial — route list unit-tested (`static-routes` test); browser E2E see report 02 |
| Customer dashboard | overview, search, lists, campaigns, messages, billing, settings, support, approach (9) | Partial — see report 02 |
| Staff console `/_omega_` | overview, users, subscriptions, tickets, scans, checks, reports, staff, trials, stats, activity, outreach, rates, inbox, emails, settings, reset (17) | Partial — see report 02 |

112 `.tsx` components; 24 frontend test files (108 tests, all passed).

## 4. API surface

247 route registrations found by `grep app.(get|post|put|patch|delete)` across `apps/api/src`. Of these, `/v1/echo`,
`/v1/boom`, `/v1/conflict`, `/v1/bad-response`, `/v1/ip`, `/v1/ping` exist **only in test files** (`app.test.ts`,
`request-log.test.ts`) and are not registered in production.

| Prefix | Routes | Prefix | Routes |
|---|---|---|---|
| `/admin/v1/*` (staff) | 131 | `/v1/creators` | 14 |
| `/v1/campaigns` | 14 | `/v1/support` | 13 |
| `/v1/billing` | 9 | `/v1/lists` | 8 |
| `/v1/me` | 7 | `/v1/public` | 6 |
| `/v1/discovery` | 6 | `/v1/search` | 5 |
| `/v1/approaches` | 5 | `/v1/message-templates` | 4 |
| `/v1/imports`, `/v1/approach-files` | 3 each | `/v1/outreach`, `/v1/notifications` | 2 each |
| `/webhooks/paddle`, `/webhooks/gmail`, `/v1/internal/cron/daily`, `/health/ready`, others | 1 each | | |

Status: **Partial.** Every prefix has integration tests (104 `*.int.test.ts` files); no per-endpoint fuzz sweep was run
in this audit (report 07).

## 5. Database objects (migrated disposable copy at 0154)

| Schema | Tables | Indexes | RLS on |
|---|---|---|---|
| `wp` (customer workspaces) | 54 | 168 | 54 / 54 |
| `gcp` (shared creator catalogue) | 13 | 48 | 0 / 13 (by design: shared data, access through grants and functions) |
| `platform` | 35 | 68 | 9 / 35 |
| `staff` | 13 | 36 | 1 / 13 |

149 functions, 62 user triggers, 68 RLS policies. Append-only `wp.credit_ledger` (triggers `credit_ledger_keep`,
`credit_ledger_notify`) — **Passed** (report 08).

## 6. Background jobs

| Job | Where it runs today | Status |
|---|---|---|
| `system.approach_replies` (every minute) | worker only; in production replies are read when staff/customer opens Approach or the inbox | Partial (unit/int tests pass; no production worker) |
| `creator.youtube_refresh`, `creator.youtube_retention` | worker, and daily cron on Vercel | Partial (int tests); runbook `docs/readiness/youtube-expansion-runbook.md` |
| `billing.job` (renewals, expiries) | daily cron when no worker (`apps/api/src/modules/cron/index.ts:61`) | Passed (int tests) |
| Paddle webhooks | applied inline when no worker (`server.ts:262 applyWebhooksInline`) | Passed (int tests) |
| `creator.reassessment_step`, `creator.lifecycle_sweep`, `creator.reindex_all`, `system.discovery_sweep`, `system.audience_sweep`, purge jobs (7), `system.reconcile_provider_runs`, `system.provider_status`, `system.heartbeat` | worker only | Partial (worker int tests); **not running in production** |

## 7. Integrations

| Integration | Mode in this audit | Status |
|---|---|---|
| Supabase Auth (email + Google OAuth PKCE) | local JWKS stub | Partial (unit tests; Google consent screen not reachable → Blocked) |
| Paddle | signature code reviewed + int tests with mock | Passed (code + tests); live Paddle Blocked (not to be touched) |
| Email out (SMTP/Resend), IMAP replies | mock provider | Partial |
| LLM chain (Gemini/Groq/OpenRouter/Ollama via OpenAI-compatible) | unit tests with mocks | Partial |
| YouTube Data API | off (`YOUTUBE_API_CALLS=off`) | Blocked (quota, policy) |
| Apify / Serper scraping | off | Blocked (paid) |

## 8. Stage 2–4 update (26 Dec, local branch `feat/overnight-2026-12-24`, not pushed)

Status vocabulary from here on: **PASS**, **FAIL**, **PARTIAL**, **NOT TESTED**, **BLOCKED**, **NOT IMPLEMENTED**,
**NOT APPLICABLE**. Counts are from the code and a fresh disposable database migrated to 0161 (`mushin_test_f2`, :54331).

### 8.1 What exists now that did not on 24 Dec

| Area | Built in | Server wiring | Screens | Status | Evidence |
|---|---|---|---|---|---|
| Creator portal: claim, verification (email/code, screenshot proof, anchor links), drafts, rate cards, portfolio, demographics evidence, public profile | Stage 2 `96be2d5` + 6 security follow-ups | 24 routes under `/v1/creator*`; schema `creator` (0156, 0158) | `/creator/*` pages | **PASS** | customer E2E creator phase 47/0; creator-portal int (3 files) and unit (2 files) in every gate since |
| Contact-leakage masking + staff conduct queue (two-warning rule, 2026-12-14 terms) | Stage 2 | `platform.leakage_events`, `platform.conduct_warnings`; `/admin/v1/conduct/leakage` | Contact Sharing | **PASS** | staff E2E "conduct" checks; masking unit tests incl. every `CONTACT_HOSTS` host plain and encoded (follow-up #2) |
| Staff Creator Claims (approve/reject with reason, proof view) | Stage 2 | `/admin/v1/creator-claims*` | Creator Claims | **PASS** | staff E2E "claims" checks |
| Escrow marketplace: offers, milestones, change requests, deliveries, revisions, disputes (release / refund / split), deal-gated reviews, invoices, timeline | Stage 3 `9449390` | 7 `/v1/deals` registrations (deal actions built in a loop), schema `escrow` (0157, 0159–0161) | Orders + Workroom, Approach and campaign "Pay through MUSHIN" | **PASS** (live money **OFF**) | customer E2E escrow phase 47/0; escrow int (4 files) |
| Manual-verified rail: deposit receipts, staff verification, payouts to a checked method after a 72 h wait, refunds | Stage 3 | `/v1/payouts` (3), `/admin/v1/escrow/*` | Creator Payouts; staff Escrow & Deposits, Payouts & Holds, Refunds, Disputes, Policy | **PASS** for the code path; real money **BLOCKED** (live money off until the founder confirms the policy) | escrow int; ledger zero-sum check on every test |
| Escrow timers (auto-release, clearance, unclaimed expiry) | Stage 3 | worker schedule `system.escrow_timers` every 5 min; staff dry run | Escrow & Deposits "Run timers" | **PARTIAL**: tested in int and unit; no production worker exists (REL-001) | `apps/worker/src/queues.test.ts` |
| Generated staff role matrix | Stage 4 | — | — | see report `admin-console-readiness.md` §7 | `scripts/e2e-staff/role-matrix.mjs` |
| Facebook as a creator platform | — | contract enum only | — | **NOT IMPLEMENTED** | no Facebook discovery or verification code |
| Other payment rails (Raast API, JazzCash/Easypaisa APIs, bank API) | — | `FUTURE_RAILS` refuse | — | **NOT IMPLEMENTED** (by scope: manual rail first) | `manual-rail.ts` |

### 8.2 Counts at 0161

| Item | 24 Dec (0154) | 26 Dec (0161) |
|---|---|---|
| Migrations (`platform.schema_migrations`) | 154 | 161 (0155–0161 local only; live has up to 0154) |
| `/admin/v1` registrations | 131 | 166 (159 behind a staff action, 7 sign-in) |
| Customer API prefixes added | — | `/v1/creator*` 24, `/v1/deals` 7+, `/v1/payouts` 3 |
| Tables: `creator` / `escrow` | 0 / 0 | 12 / 15, row security on **and forced** on all 27 |
| Tables: `platform` (row security on / forced) | 35 (9 / —) | 37 (11 / 8); the 2 new ones forced; `storage_deletions`, `creator_rate_history`, `reassessment_runs` (older) are on but not forced (owner role only; the app roles are not owners) |
| Functions / user triggers / policies | 149 / 62 / 68 (as counted in §5) | 183 / 96 / 107 in schemas `wp`, `gcp`, `platform`, `staff`, `creator`, `escrow` (scope may differ from §5's; not a like-for-like delta) |


## 9. Scope gap update (28 Dec, same branch, not pushed; migration 0162 on a disposable test copy, `mushin_test_s7`)

Found by comparing the build against the scope document `MUSHIN_Creator_Marketplace_Complete_Execution_Mega_Prompt.pdf`.

| Area | Server wiring | Screens | Status | Evidence |
|---|---|---|---|---|
| Facebook as a creator platform (**corrects the §8.1 row**: 0158 already added Facebook to the platform checks, claim verification and the safe fetcher; it is never collected by a job) | 0158 checks; `creator-portal/methods.ts`, `verification.ts`, `safe-fetch.ts`; `staffops/creator-editor.ts` accepts staff-added Facebook pages | Brand search and Creator Checks filter by Facebook; Find New explains Facebook is not collected; Add Other Socials takes a Facebook page; Creator Checks shows a Claimed chip | **PASS** locally (unit, int); browser E2E **NOT TESTED** (no internet 28 Dec) | `search-mapping.test.ts`, `find-new-facebook.test.ts`, `creator-editor.int.test.ts` |
| Custom offers from a creator inside a brand conversation (scope C.4.7) | `escrow/custom-offers.ts`, 4 routes; table `escrow.custom_offers` (0162) | Creator: Messages thread; brand: Approach thread (owner or admin may accept) | **PASS** locally; live money **OFF** | `custom-offers.int.test.ts`, `escrow-http.int.test.ts` (cross-tenant refusals now 68) |
| Creator reply to a review (once, masked, never edited) | `deals.ts` `replyToReview`; 0162 columns and guard | Workroom review card | **PASS** locally | `custom-offers.int.test.ts` |
| Run AI review from Creator Checks (advisory, labelled; manual outcomes explained) | existing `/admin/v1/ai-review` route | Creator Checks inspector | **PASS** for the code; provider **OFF** (`AI_REVIEW_ENABLED=false`) | `ai-review-run.test.ts` |
| AI evaluation set and scorer (scope §20.8) | `scripts/eval/ai-review/` (26 synthetic cases, offline check, guarded live runner) | — | **PASS** offline; model measurement **BLOCKED** (no token, model or budget); second labeller **NOT TESTED** | `score.test.ts` (7) |
| Escrow policy change audit (before and after, founder confirmation cleared) | `PUT /admin/v1/escrow/policy` | Marketplace Policy | **PASS** | `escrow-http.int.test.ts` |

Counts at 0162 (generated, `docs/project-documentation/18-data-dictionary/`, `19-api-route-inventory.md`): 162
migrations, 146 tables in the documented schemas (`escrow` 16, row security on and forced on all), 1,584 columns,
307 route registrations (156 under `/admin/v1`; Task A removed the staff workspace-access routes).
