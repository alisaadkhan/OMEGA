# Software requirements specification (as built)

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-10 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering, approved by the founder |
| Audience | Engineers, testers, owner |

## 1. Introduction

Purpose: state what MUSHIN does today, each requirement with a unique ID, its status and how it is verified. The
structure follows ISO/IEC/IEEE 29148 ideas; this document claims no formal conformance. Requirements describe the
**as-built** system unless marked Planned. Test paths are relative to `apps/api/src/modules/` unless given in full.

Conventions: priority **M** (must) / **S** (should); status **Built** (code and tests exist), **Built-off** (code
exists, switched off), **Foundation** (schema and API only, local, not on live), **Planned**.

## 2. Product perspective

A web application (React SPA) over a Fastify API on Vercel, with Supabase for auth, database and storage, and a
pg-boss worker for queued jobs (not hosted live). Context and containers: `diagrams/c4-context.mmd`,
`diagrams/c4-container.mmd`. User classes and roles: `02-product-vision-and-scope.md`.

## 3. Functional requirements

| ID | Requirement | P | Status | Verification |
|---|---|---|---|---|
| FR-01 | A visitor can sign up with email and password, protected by a Turnstile check | M | Built | `http/turnstile.test.ts`, customer E2E `auth` checks |
| FR-02 | A signed-in request is accepted only with a valid Supabase JWT; others get 401 | M | Built | `auth/customer-auth.test.ts` |
| FR-03 | Each user belongs to a workspace; data of one workspace is never visible to another | M | Built | `security.int.test.ts`, E2E break-it cross-workspace checks |
| FR-04 | Workspace members have roles owner, admin, member; owner-only actions refuse others | M | Built | `identity/identity.int.test.ts` |
| FR-05 | A customer can search the catalogue by text and filters (niche, city, followers, price) | M | Built | `acceptance/search-v2.int.test.ts`, `creators/price-filter-backend.int.test.ts`, customer E2E `search` checks (`creators/creators-api.int.test.ts` needs Meilisearch: NOT RUN 25 Dec) |
| FR-06 | Search shows only eligible creators (active, email, niche, location, individual creator, followers above 0) | M | Built | `creators/eligibility*.test.ts`, `creators/catalogue-visibility-guard.int.test.ts` |
| FR-07 | A search costs a server-drawn amount between the minimum and the listed price, which the customer confirmed | M | Built | `acceptance/credits.int.test.ts`, load race (CP-7) |
| FR-08 | A search with zero results is free; the same search within 30 minutes is free | M | Built | `creators/search-charge` tests, E2E `ZR-*` checks |
| FR-09 | A search the workspace cannot pay for is refused before it runs (402), so a balance of 0 cannot probe the catalogue | M | Built | search pre-check in `creators/search-charge.ts`, int tests |
| FR-10 | A customer can open a creator profile with platforms, metrics, niche and evidence | M | Built | customer E2E `profile` checks (`creators/creators-api.int.test.ts`: NOT RUN 25 Dec, needs Meilisearch) |
| FR-11 | A customer can reveal a creator's contact for 5 credits; values are sealed at rest | M | Built | `creators/contact-routes.test.ts`, `creators/contact-availability.int.test.ts` |
| FR-12 | A customer can create shortlists and add or remove creators within plan limits | M | Built | `lists/lists.int.test.ts`, `billing/limits.int.test.ts` |
| FR-13 | A customer can create campaigns with stages, fees and outcomes | M | Built | `campaigns/campaigns.int.test.ts` |
| FR-14 | A customer can Approach a creator by email from a campaign; one thread per creator and workspace | M | Built | `approach/approach.int.test.ts`, load race (1 thread of 20, CP-7) |
| FR-15 | Approach attachments are limited to 5 MB | S | Built | `approach/files.int.test.ts` |
| FR-16 | A customer can request a creator's rates; staff answer from a rate catalogue | S | Built | `approach/rates.int.test.ts` (14 tests) |
| FR-17 | A customer can run live discovery (Find new) with a confirmed quote; delivered creators are charged per creator, never above the quote | S | Built (needs worker) | `discovery/live-*.int.test.ts` |
| FR-18 | A customer can upload creators (200 credits each) and see them only in their workspace | S | Built | `discovery/uploads.int.test.ts` |
| FR-19 | An owner can buy a plan or top-up by bank transfer with a proof upload; staff approve or reject | M | Built | `billing/*.int.test.ts`, staff E2E |
| FR-20 | Card payments through Paddle | S | Built-off (owner: off until the Paddle account is verified) | `billing/payments-closed.test.ts` |
| FR-21 | A free trial starts only when staff approve it: 14 days, 1,000 credits | M | Built | `trials/trials.int.test.ts` |
| FR-22 | Every credit movement is an append-only ledger entry; balances never go negative | M | Built | `billing/engine.int.test.ts`, trigger `credit_ledger_keep`, load race (0 negative lots) |
| FR-23 | Mutating customer requests can carry an Idempotency-Key; a repeat returns the first answer | M | Built | `platform/idempotency*.test.ts` |
| FR-24 | A customer can open and follow support tickets with attachments (PDFs scanned) | M | Built | `support/*.test.ts` |
| FR-25 | A customer receives in-app notifications and can mark them read | S | Built | `notifications/notifications.int.test.ts` |
| FR-26 | A customer can export or erase their personal data | M | Built | `identity/privacy.int.test.ts` |
| FR-27 | Anyone can ask for a creator to be removed; staff review; approved removals suppress the creator | M | Built | `creators` removal tests, `POST /v1/public/removal-requests` |
| FR-28 | Staff sign in with password and TOTP; sensitive actions need a fresh second factor | M | Built | `staff/staff-login.int.test.ts`, `staff/two-factor.int.test.ts` |
| FR-29 | Staff permissions differ by role (CEO, admin, support); refused actions answer 403, never 500 | M | Built | `staff` tests, `approach/rates.int.test.ts` (Support 403), staff E2E 62/62 |
| FR-30 | Staff review catalogue entries (Creator Checks), users, subscriptions and payments | M | Built | `staffops/*.int.test.ts`, staff E2E |
| FR-31 | A daily job processes billing webhooks and clears YouTube API data older than 30 days | M | Built | `cron/cron.test.ts` |
| FR-32 | Staff can request an AI review of a creator (Hugging Face); off without token and budget | S | Built-off | `ai-review/ai-review.int.test.ts` |
| FR-33 | A creator can claim a catalogue profile and prove it (claim states, proofs, drafts) | S | Foundation (0156, local) | `creator-portal/*.test.ts` |
| FR-34 | Brand-to-creator escrow orders with a double-entry ledger and payouts | S | Foundation (0157, local); money flows Planned and BLOCKED on legal review | `escrow/*.test.ts` |

## 4. Non-functional requirements

| ID | Requirement | Target | Status / evidence |
|---|---|---|---|
| NFR-PERF-01 | Search and page API latency | TBD by owner | Measured locally 25 Dec: p95 41-48 ms at 10-50 users, 951 ms at 100, 5,032 ms at 250 (`28-*`) |
| NFR-PERF-02 | Main frontend bundle | TBD | 798.58 kB, gzip 238.01 kB with `NODE_ENV=production` (same as 24 Dec); a plain local build is a development bundle, 1,130.67 kB (PERF-005) |
| NFR-REL-01 | No server error (5xx) under the load stages | 0% | Met locally at 10-250 users (CP-7) |
| NFR-REL-02 | Concurrent spending never overdraws credits | 0 negative lots | Met (search race, CP-7) |
| NFR-SEC-01 | Per-account rate limit for signed-in users; forged tokens charged to the IP | Built | `rate-limit/*.test.ts` (CP-2) |
| NFR-SEC-02 | Secrets never in source or bundle | CI secret scans | `.github/workflows/ci.yml` |
| NFR-SEC-03 | Contact values sealed with a 32-byte key; staff see masked values | Built | `creators` contact tests |
| NFR-PRIV-01 | YouTube API data kept at most 30 days | 30 days | `cron` module |
| NFR-ACC-01 | Key pages pass axe checks on desktop and a 390x844 phone | No serious violations | Customer E2E `a11y` / `phone` checks (CP-7) |
| NFR-MAINT-01 | Module boundaries enforced; files under 500 lines | 0 violations | `npm run boundaries` (720 modules, 0 violations, 25 Dec) |
| NFR-OBS-01 | Error tracking in production | Required | Not built (OBS-001) |
| NFR-AVAIL-01 | Availability target | TBD by owner | No SLO approved |

## 5. Data, rules and errors

Data requirements: `17-database-design.md` and `18-data-dictionary/`. Business rules: prices and costs from the
database seed (`03-business-case.md`). Errors use stable codes with HTTP statuses (`packages/core/src/errors.ts`):
for example `UNAUTHENTICATED` 401, `INSUFFICIENT_CREDITS` 402, `FORBIDDEN` 403, `CONFLICT` 409.

## 6. Migration and compatibility

Migrations are forward-only SQL files in `packages/db/migrations/` with byte-identical Supabase mirrors (CI checks
them). Live is at 0154; 0155 (search document source time), 0156 (creator portal) and 0157 (escrow) are local only.

## 7. Open questions

Success targets (NFR-PERF, NFR-AVAIL), worker hosting, escrow legal clearance, Paddle reactivation, AI review budget.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
