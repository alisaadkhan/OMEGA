# System architecture

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-15 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Engineers, reviewers |

## 1. As-built overview

| Container | Technology | Responsibility | Evidence |
|---|---|---|---|
| Frontend | Vite, React, React Query (113 `.tsx` files) | Customer app, landing pages, staff console at `/_omega_` | `frontend/` |
| API | Fastify on Node, 26 modules, 249 routes | All business rules, credit charging, staff console API | `apps/api/src`, `19-api-route-inventory.md` |
| Worker | pg-boss queues (19 source files) | Discovery, refresh, audience, billing, erasure, notifications | `apps/worker/src`; **not hosted live** |
| Daily cron | Vercel Cron, 22:00 UTC | Billing webhooks, YouTube 30-day expiry, due work when no worker runs | `vercel.json`, `modules/cron` |
| Database | Supabase PostgreSQL, 157 migrations (live at 0154) | Schemas `wp` (tenant data, RLS on all 54 tables), `gcp` (catalogue), `platform`, `staff`, `creator`, `escrow`, `pgboss` | `17-database-design.md` |
| Auth | Supabase Auth (customers); own staff sessions with TOTP | Identity | `auth/customer-guard.ts`, `modules/staff` |
| Storage | Supabase Storage | Files (for example creator avatars) | `packages/integrations/src/storage` |

Diagrams: `diagrams/c4-context.mmd`, `diagrams/c4-container.mmd`, `diagrams/deployment.mmd`,
`diagrams/modules.mmd`, `diagrams/dataflow.mmd`, `diagrams/seq-catalogue-search.mmd`.

## 2. Key mechanisms

- **Tenant isolation:** every `wp` table has row-level security; the API runs tenant queries through a tenant role
  scoped to the workspace, and catalogue reads through a system role with SQL visibility filters
  (`creators/catalogue-visibility-guard.int.test.ts`).
- **Credits:** reservations, append-only ledger (`credit_ledger_keep` trigger), lots with expiry by source; the
  workspace credit lock serialises concurrent spending (load race: 0 negative lots).
- **Search:** PostgreSQL search documents by default (`CATALOG_SEARCH_BACKEND=postgres`); Meilisearch optional,
  self-hosted; the indexer keeps the newest snapshot (0155, local).
- **Rate limiting:** per account for signed-in requests, per IP otherwise, stored in PostgreSQL
  (`rate-limit/postgres.int.test.ts`).
- **Idempotency:** `Idempotency-Key` on mutating routes that declare `guards.idempotent`.
- **Providers:** adapters in `packages/integrations` behind a pause switch and budgets; fixtures in tests; no live
  provider call in the test suites.

## 3. Quality attributes

| Attribute | As built | Gap |
|---|---|---|
| Performance | Local p95 under 50 ms to 50 users | Saturates near 66-70 req/s per process (PERF-001) |
| Reliability | Transactions around every charge; idempotent retries | No worker host (REL-001); no error tracking (OBS-001) |
| Security | RLS, per-account limits, sealed contacts, staff 2FA | Live PostgREST grants not verified (SEC-005) |
| Maintainability | Boundaries enforced, files under 500 lines, CI verify | Deploys by CLI from a laptop (MAINT-001) |

## 4. Target / proposed architecture (not built)

Hosted worker (recommendation in `docs/readiness/worker-hosting.md`), creator portal screens on the 0156
foundation, escrow flows on the 0157 foundation after legal clearance, error tracking. Earlier target decisions:
`docs/readiness/adr-0001-target-architecture.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
