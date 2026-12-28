# Software requirements specification (as built)

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-10 |
| Version | 0.3 (scope gaps, 28 Dec) |
| Created / last updated | 2026-12-25 / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering, approved by the founder |
| Audience | Engineers, testers, owner |

## 1. Introduction

Purpose: state what MUSHIN does today, each requirement with a unique ID, its status and how it is verified. The
structure follows ISO/IEC/IEEE 29148 ideas; this document claims no formal conformance. Requirements describe the
**as-built** system unless marked Planned. Test paths are relative to `apps/api/src/modules/` unless given in full.

Conventions: priority **M** (must) / **S** (should); status **Built** (code and tests exist), **Built-off** (code
exists, switched off), **Built-local** (code, screens and tests on the local branch `feat/overnight-2026-12-24`, not
pushed or live), **Retired** (removed by the owner; refused by the API), **Planned**. Test names under "E2E" are
phases of `scripts/e2e-customer/` and `scripts/e2e-staff/`.

## 2. Product perspective

A web application (React SPA) over a Fastify API on Vercel, with Supabase for auth, database and storage, and a
pg-boss worker for queued jobs (not hosted live; it also runs the escrow timers every 5 minutes). Context and containers: `diagrams/c4-context.mmd`,
`diagrams/c4-container.mmd`. User classes and roles: `02-product-vision-and-scope.md`.

## 3. Functional requirements

| ID | Requirement | P | Status | Verification |
|---|---|---|---|---|
| FR-01 | A visitor can sign up with email and password, protected by a Turnstile check | M | Built | `http/turnstile.test.ts`, customer E2E `auth` checks |
| FR-02 | A signed-in request is accepted only with a valid Supabase JWT; others get 401 | M | Built | `auth/customer-auth.test.ts` |
| FR-03 | Each user belongs to a workspace; data of one workspace is never visible to another | M | Built | `security.int.test.ts`, E2E break-it cross-workspace checks |
| FR-04 | Workspace members have roles owner, admin, member; owner-only actions refuse others | M | Built | `identity/identity.int.test.ts` |
| FR-05 | A customer can search the catalogue by text and filters (niche, city, followers, price) | M | Built | `acceptance/search-v2.int.test.ts`, `creators/price-filter-backend.int.test.ts`, customer E2E `search` checks (`creators/creators-api.int.test.ts` needs Meilisearch: NOT RUN 25 and 26 Dec) |
| FR-06 | Search shows only eligible creators (active, email, niche, location, individual creator, followers above 0) | M | Built | `creators/eligibility*.test.ts`, `creators/catalogue-visibility-guard.int.test.ts` |
| FR-07 | A search costs a server-drawn amount between the minimum and the listed price, which the customer confirmed | M | Built | `acceptance/credits.int.test.ts`, load race (CP-7) |
| FR-08 | A search with zero results is free; the same search within 30 minutes is free | M | Built | `creators/search-charge` tests, E2E `ZR-*` checks |
| FR-09 | A search the workspace cannot pay for is refused before it runs (402), so a balance of 0 cannot probe the catalogue | M | Built | search pre-check in `creators/search-charge.ts`, int tests |
| FR-10 | A customer can open a creator profile with platforms, metrics, niche and evidence | M | Built | customer E2E `profile` checks (`creators/creators-api.int.test.ts`: NOT RUN 25 and 26 Dec, needs Meilisearch) |
| FR-11 | Contact values are sealed at rest and never shown to a brand; the paid reveal is refused (`reveal_retired`) and charges nothing; brands reach creators through Approach | M | Retired 6 Dec (reveal); Built (sealing) | customer E2E `journey.mjs` row 15 (403 `reveal_retired`, no charge), `creators/contact-availability.int.test.ts` |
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
| FR-28 | Staff sign in with password and TOTP; sensitive actions (`TWO_FACTOR_ACTIONS`) are refused unless the account has two-factor on, so its sign-in used a code | M | Built | `staff/staff-login.int.test.ts`, `staff/two-factor.int.test.ts` |
| FR-29 | Staff permissions differ by role (CEO, admin, support); refused actions answer 403, never 500 | M | Built | `staff` tests, `approach/rates.int.test.ts` (Support 403, SEC-007), staff E2E 84/0 (26 Dec) |
| FR-30 | Staff review catalogue entries (Creator Checks), users, subscriptions and payments | M | Built | `staffops/*.int.test.ts`, staff E2E |
| FR-31 | A daily job processes billing webhooks and clears YouTube API data older than 30 days | M | Built | `cron/cron.test.ts` |
| FR-32 | Staff can request an AI review of a creator (Hugging Face); off without token and budget | S | Built-off | `ai-review/ai-review.int.test.ts` |
| FR-33 | A creator can sign up as a creator (or add the creator role to a brand sign-in) and claim a catalogue profile; claims move only along the 25 allowed edges of 8 states | S | Built-local (0156, 0158) | `creator-portal/creator-portal.int.test.ts`, `portal-flow.int.test.ts`, customer E2E `creator` 47/0 |
| FR-34 | Brand-to-creator escrow orders with a double-entry ledger and payouts; orders move only along the 28 allowed edges of 17 states | S | Built-local (0157, 0159–0162); live money OFF and BLOCKED on legal review | `escrow/escrow.int.test.ts`, `deals.int.test.ts`, customer E2E `escrow` 47/0 |
| FR-35 | A claim is proved by email to the confirmed contact address (instant), a one-time DM or bio code, a screenshot (type checked by magic bytes, private storage), YouTube sign-in (only with a client id), or a link from a verified profile (staff decide); tokens are 32 random bytes stored as sha256 and revoked at the 3rd mismatch; claim 10/h, verify 20/h | M | Built-local | `creator-portal/verification.test.ts`, `portal-security.int.test.ts` |
| FR-36 | Link checks fetch only https pages on allow-listed hosts whose every DNS answer is public, pin the checked address, follow at most 3 checked redirects, stop at 5 s / 512 KB | M | Built-local | `creator-portal/verification.test.ts` (`safe-fetch`) |
| FR-37 | A creator's edits stay drafts until the claim is verified; measured fields cannot be edited | M | Built-local | `creator-portal/creator-portal.test.ts`, `portal-flow.int.test.ts` |
| FR-38 | Phone numbers, emails, handles and messaging links in bios, briefs, messages and reviews are masked on the server (spelled-out, look-alike and percent-encoded forms too), each hit logged for staff | M | Built-local | `creator-portal/creator-portal.test.ts` (100 unit tests with escrow, incl. SEC-008/009) |
| FR-39 | Brand search shows a Claimed badge and can filter to claimed creators (PostgreSQL backend); Facebook is a fourth platform without engagement scores | S | Built-local (0158) | `creators/price-filter-backend.int.test.ts`, customer E2E `creator` |
| FR-40 | A brand funds an order by bank or wallet transfer with a receipt (jpeg/png/webp, at most 2.5 MB); staff match it against the statement; a transfer reference is used once | M | Built-local | `escrow/deals.int.test.ts`, staff E2E Marketplace pages |
| FR-41 | Work is approved by the brand or auto-released 72 h after delivery (warning at 24 h); an unclaimed paid order is refunded on day 14 (reminders on days 2/5/10); timers run every 5 min, at most 500 orders per kind per run | M | Built-local | `escrow/escrow.int.test.ts`, `escrow-load.int.test.ts` |
| FR-42 | Disputes are settled by staff as full release, full refund or a split; change orders need their extra deposit first; reviews only after a finished order, immutable, hideable by staff | M | Built-local | `escrow/deals.int.test.ts` |
| FR-43 | A payout goes only to the verified owner's sealed payout method; a method change needs a sign-in in the last 15 min and waits 72 h | M | Built-local | `escrow/escrow.int.test.ts`, `deals.int.test.ts` |
| FR-44 | Staff money decisions (deposit, payout, refund, dispute, policy) are CEO-only with two-factor; Admin reads the queues and moderates reviews; every decision is audited | M | Built-local | `escrow/escrow-http.int.test.ts` (64 cross-tenant and role refusals), staff E2E 84/0 |
| FR-45 | Live money stays OFF until the founder confirms every policy number; no route or staff role can switch it on | M | Built-local | migration 0159 `policy_guard`, `escrow/escrow.int.test.ts` |
| FR-46 | A verified creator can send a brand a custom offer inside a brand conversation (one open offer per conversation, withdrawable); the brand's owner or admin declines it or accepts it after seeing the breakdown and ticking the terms, which creates one ordinary order the creator then accepts (scope C.4.7) | S | Built-local (0162); live money OFF | `escrow/custom-offers.int.test.ts`, `escrow-http.int.test.ts` |
| FR-47 | A creator can reply once, publicly, to the brand's review of a finished order; the reply is masked like other creator text and can never be edited | S | Built-local (0162) | `escrow/custom-offers.int.test.ts` |
| FR-48 | Brand search and Creator Checks filter by Facebook; Find New refuses Facebook with an explanation (it is never collected); staff can record a Facebook page with Add Other Socials (staff-added, no collection job); Creator Checks shows a Claimed chip | S | Built-local | `search-mapping.test.ts`, `find-new-facebook.test.ts`, `staffops/creator-editor.int.test.ts` |
| FR-49 | A reviewer can run an advisory AI review from the Creator Checks inspector; the answer is labelled AI-assisted and shows evidence, matches, gaps, contradictions, risks, model and version apart; a manual outcome says why; a synthetic evaluation set scores any model before use | S | Built-off; model measurement BLOCKED (token, budget) | `ai-review-run.test.ts`, `scripts/eval/ai-review/score.test.ts` |

## 4. Non-functional requirements

| ID | Requirement | Target | Status / evidence |
|---|---|---|---|
| NFR-PERF-01 | Search and page API latency | TBD by owner | Measured locally 25 Dec: p95 41-48 ms at 10-50 users, 951 ms at 100, 5,032 ms at 250 (`28-*`) |
| NFR-PERF-02 | Main frontend bundle | TBD | 763.15 kB, gzip 228.27 kB with `NODE_ENV=production` (26 Dec, `990426d`; 799.17 / 238.26 kB before Stage 3 made the escrow screens lazy and contracts side-effect free); a plain local build is a development bundle (PERF-005) |
| NFR-PERF-03 | Escrow throughput and timers | TBD | 1,000 orders through the whole flow by 50 at once: 125.1 s, 7.99 orders/s, ledger sum 0; timer query 0.25 ms at 1,000 orders (`docs/audit/05-*`) |
| NFR-REL-01 | No server error (5xx) under the load stages | 0% | Met locally at 10-250 users (CP-7) |
| NFR-REL-02 | Concurrent spending never overdraws credits | 0 negative lots | Met (search race, CP-7) |
| NFR-REL-03 | Escrow money is never paid twice and the ledger always balances, under races and outages | 0 double payments, sum 0 | Met: approve vs dispute and auto-release vs dispute races, 1,000×50 load, outage mid-write rolled back (Stage 4) |
| NFR-SEC-01 | Per-account rate limit for signed-in users; forged tokens charged to the IP | Built | `rate-limit/*.test.ts` (CP-2) |
| NFR-SEC-02 | Secrets never in source or bundle | CI secret scans | `.github/workflows/ci.yml` |
| NFR-SEC-03 | Contact values and payout destinations sealed with a 32-byte key; staff see masked values (last 4) | Built | `creators` contact tests, `escrow` payout tests |
| NFR-SEC-04 | No tenant can read or change another's orders, claims, drafts or payouts | 0 leaks | Met: 68 cross-tenant refusals (`escrow-http.int.test.ts`, 28 Dec), Creator B refused (`portal-flow.int.test.ts`), E2E outsider 404 |
| NFR-PRIV-01 | YouTube API data kept at most 30 days | 30 days | `cron` module |
| NFR-ACC-01 | Key pages pass axe checks (WCAG 2.2 AA rules) on desktop and a 390x844 phone; creator and escrow screens 375–1440 px | No serious violations | Customer E2E `a11y` / `phone` checks incl. creator and escrow phases (26 Dec) |
| NFR-MAINT-01 | Module boundaries enforced; files under 500 lines | 0 violations | `npm run boundaries` (758 modules, 3,326 dependencies, 0 violations, 26 Dec) |
| NFR-OBS-01 | Error tracking in production | Required | Not built (OBS-001) |
| NFR-AVAIL-01 | Availability target | TBD by owner | No SLO approved |

## 5. Data, rules and errors

Data requirements: `17-database-design.md` and `18-data-dictionary/`. Business rules: prices and costs from the
database seed (`03-business-case.md`). Errors use stable codes with HTTP statuses (`packages/core/src/errors.ts`):
for example `UNAUTHENTICATED` 401, `INSUFFICIENT_CREDITS` 402, `FORBIDDEN` 403, `CONFLICT` 409.

## 6. Migration and compatibility

Migrations are forward-only SQL files in `packages/db/migrations/` with byte-identical Supabase mirrors (CI checks
them). Live is at 0154. Local only: 0155 (search document source time), 0156 (creator portal), 0157 (escrow),
0158 (creator portal completion, Facebook), 0159 (escrow marketplace), 0160 and 0161 (escrow fixes), 0162 (custom
offers, review replies; 28 Dec). All eight mirrors are byte-identical (`cmp`).

## 7. Open questions

Success targets (NFR-PERF, NFR-AVAIL), worker hosting, escrow legal clearance and policy numbers, deposit account,
Google OAuth client for YouTube claims, Paddle reactivation, AI review budget.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | FR-33/34 Built-local; FR-35 to FR-45 (creator portal, escrow); reveal retired; Stage 4 numbers |
| 0.3 | 2026-12-28 | FR-46 to FR-49 (scope gaps: custom offers, review replies, Facebook filter, Run AI review); 0162 |
