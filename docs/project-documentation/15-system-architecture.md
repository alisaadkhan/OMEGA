# System architecture

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-15 |
| Version | 0.3 (scope gaps, 28 Dec) |
| Created / last updated | 2026-12-25 / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Engineers, reviewers |

## 1. As-built overview

| Container | Technology | Responsibility | Evidence |
|---|---|---|---|
| Frontend | Vite, React, React Query (126 non-test `.tsx` files, 26 Dec) | Customer app, landing pages, creator portal at `/creator/*` (local), staff console at `/_omega_`; escrow screens are lazy route chunks | `frontend/` |
| API | Fastify on Node, 26 modules, 309 routes (142 customer, 160 staff, 7 health / webhooks / test-only) | All business rules, credit charging, creator portal, escrow, staff console API | `apps/api/src`, `19-api-route-inventory.md` |
| Worker | pg-boss queues (19 source files); imports API modules in process | Discovery, refresh, audience, billing, erasure, notifications, escrow timers every 5 min (local) | `apps/worker/src`; **not hosted live** |
| Daily cron | Vercel Cron, 22:00 UTC | Billing webhooks, YouTube 30-day expiry, due work when no worker runs | `vercel.json`, `modules/cron` |
| Database | Supabase PostgreSQL, 162 migrations (live at 0154; 0155–0162 local) | Schemas `wp` (tenant data, RLS on and forced on all 54 tables), `gcp` (catalogue), `platform`, `staff`, `creator` (12 tables) and `escrow` (16 tables), both with RLS forced on every table; `pgboss`. Deposit receipt images are kept in `escrow.deposit_submissions` | `17-database-design.md` |
| Auth | Supabase Auth (customers and creators; one sign-in can hold both roles); own staff sessions with TOTP | Identity | `auth/customer-guard.ts`, `modules/staff` |
| Storage | Supabase Storage | Files (creator avatars; private bucket `creator-proofs` for claim and audience proof screenshots, local) | `packages/integrations/src/storage` |

Diagrams (editable sources in `diagrams/`, not rendered: no renderer approved). Each file's header says what it was
checked against and labels anything PLANNED; everything else is IMPLEMENTED on the local branch or live as stated.

| Scope §22.2 item | Sources |
|---|---|
| Use cases | `use-cases.puml` |
| Activity: claim, verification, deposit and escrow, dispute, payout, AI review | `activity-creator-claim.mmd`, `activity-verification.mmd`, `activity-deposit-escrow.mmd`, `activity-dispute.mmd`, `activity-payout.mmd`, `activity-ai-review.mmd` (28 Dec, 0162) |
| Sequence: login and dual role, claim link, anchor and linked account, admin review, HF inference, deposit, release, dispute | `seq-login-dual-role.mmd`, `seq-claim-token.mmd`, `seq-anchor-and-linked-account.mmd` (one flow for both), `seq-admin-review.mmd`, `seq-hf-inference.mmd`, `seq-deposit-confirmation.mmd`, `seq-escrow-release.mmd`, `seq-dispute-resolution.mmd` (28 Dec) |
| State: creator and social-account verification, order lifecycle, AI review | `state-creator-claim.mmd` (one claim per creator account and social account, so it is also the social-account machine), `state-escrow-order.mmd`, `state-ai-review-outcome.mmd` (28 Dec) |
| Class | `class-domain.mmd` (28 Dec) |
| C4 context, container, component | `c4-context.mmd`, `c4-container.mmd`, `c4-component.mmd` (28 Dec) |
| Deployment | `deployment.mmd` |
| ERD | `erd-catalogue.mmd`, `erd-workspace-billing.mmd`, `erd-workspace-work.mmd`, `erd-creator-escrow.mmd` |
| Data flow and trust boundaries | `dataflow.mmd` |
| Integration and background jobs | `seq-catalogue-search.mmd`, `modules.mmd`, `c4-container.mmd` (worker and schedules) |

The 13 sources from 26 Dec were checked against the code at 0161; the 17 added on 28 Dec against 0162, and
`erd-creator-escrow.mmd` gained `escrow_custom_offers` (0162) by hand.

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
- **Idempotency:** `Idempotency-Key` on mutating routes that declare `guards.idempotent` (every escrow write).
- **Escrow ledger (local):** every order step locks the order row; money moves only as balanced double-entry postings
  through `escrow.post`, which refuses unbalanced, single-entry and fractional postings; postings and entries are
  append-only; state moves are checked twice (`ORDER_TRANSITIONS` in code and `escrow.order_transition_allowed` in the
  database, 289 pairs equal). Live money is OFF.
- **Creator claims (local):** the same double check for claims (`CLAIM_TRANSITIONS` and
  `creator.claim_transition_allowed`, 64 pairs equal); proof tokens hashed; link checks SSRF-safe.
- **Contact masking:** one server-side masker (`creator-portal/contact-leakage.ts`) for bios, briefs, messages and
  reviews before a brand or creator reads them.
- **Providers:** adapters in `packages/integrations` behind a pause switch and budgets; fixtures in tests; no live
  provider call in the test suites.

## 3. Quality attributes

| Attribute | As built | Gap |
|---|---|---|
| Performance | Local p95 under 50 ms to 50 users; escrow 7.99 orders/s at 50 at once | Saturates near 66-70 req/s per process (PERF-001); no index on `escrow.orders.status` yet (PERF-006, fine at 1,000 orders) |
| Reliability | Transactions around every charge and order step; idempotent retries; outage and restore drills passed (26 Dec) | No worker host (REL-001); no error tracking (OBS-001) |
| Security | RLS forced, per-account limits, sealed contacts and payout methods, staff 2FA on money steps, contact masking | Live PostgREST grants not verified (SEC-005) |
| Maintainability | Boundaries enforced, files under 500 lines, CI verify | Deploys by CLI from a laptop (MAINT-001) |

## 4. Target / proposed architecture (not built)

Hosted worker (recommendation in `docs/readiness/worker-hosting.md`), creator portal and escrow live (push, live
migrations 0155–0162, deploy), live escrow money after legal clearance, a payment-provider deposit adapter (the
`PaymentRailAdapter` interface exists; future adapters fail closed), error tracking. Earlier target decisions:
`docs/readiness/adr-0001-target-architecture.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creator portal and escrow (local); counts at 0161; ledger and claim mechanisms; Stage 4 results |
| 0.3 | 2026-12-28 | 0162; diagram register against scope §22.2 (13 new sources) |
