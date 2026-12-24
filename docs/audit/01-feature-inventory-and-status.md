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
| Phase 2A/2B (creator portal, claim tokens, Facebook, deals, escrow ledger, `PaymentRailAdapter`) | **N/A — not implemented** | 0 references to `creator_claim_tokens`, `deals_orders`, `escrow_ledger`, `PaymentRailAdapter`; `gcp.creator_profiles_platform_check` allows only instagram, tiktok, youtube |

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
