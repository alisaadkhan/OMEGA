# Performance and capacity test plan

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-28 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Engineers, owner |

Earlier measurements and method: `docs/audit/04-performance-benchmark-report.md` and
`docs/audit/05-load-stress-spike-soak-scalability.md`. Targets are **TBD by the owner**; nothing below is a
production capacity claim.

## Environment and method (25 Dec 2026, Verified)

- One API process (`tsx`) and PostgreSQL 17 on one Windows laptop; database `mushin_load` on the disposable
  cluster `127.0.0.1:54331`, copied from the synthetic E2E template and seeded with 200 load creators.
- Tool: `scripts/stress-test.ts` (stages of concurrent virtual users, mixed read and charged search traffic, then
  two money races). Rate limit raised for the run only (`RATE_LIMIT_MAX_REQUESTS=1000000`); Approach email goes to
  a loopback test mailbox; no provider is called.
- Logs: `audit-logs/cp7-load-stages.log`, `audit-logs/cp7-load-stages-3.log` (outside the repository).

## Results

| Users | Requests | Throughput | p50 | p95 | p99 | 5xx |
|---|---|---|---|---|---|---|
| 10 | 283 | 9 req/s | 9 ms | 41 ms | 87 ms | 0% |
| 50 | 1,377 | 42 req/s | 8 ms | 48 ms | 82 ms | 0% |
| 100 | 2,165 | 65 req/s | 223 ms | 951 ms | 1,751 ms | 0% |
| 250 | 2,485 | 70 req/s | 1,614 ms | 5,032 ms | 7,465 ms | 0% |

Peak database connections 11. The mix charged real credits: 422 spends, 49,895 credits.

| Race | Setup | Result | Verdict |
|---|---|---|---|
| Search | 20 simultaneous new searches, 1,000 credits | 8 paid, 12 refused, 948 spent, 52 left, 0 negative lots | PASS |
| Approach | 20 simultaneous Approaches to one creator | 1 thread created (201), the rest 409 CONFLICT, 100 credits charged once | PASS |

## Escrow money path (26 Dec, Stage 4, Verified)

Harness `apps/api/src/modules/escrow/escrow-load.int.test.ts` on the disposable `mushin_test_perf` (same laptop): the
services behind the routes with the real database, guards, triggers and ledger, from offer to payout. The HTTP layer
is not in this measurement. Full table, races and query plans: `docs/audit/05-*` §8.

| Orders | At a time | Wall | Orders/s | Deposit + verify p50 / p95 | Payout confirm p50 / p95 |
|---|---|---|---|---|---|
| 40 | 10 | 7.6 s | 5.24 | 494 / 746 ms | 36 / 66 ms |
| 200 | 25 | 28.7 s | 6.96 | 1,222 / 1,630 ms | 311 / 672 ms |
| 200 | 50 (spike) | 27.8 s | 7.20 | 2,307 / 2,617 ms | 253 / 481 ms |
| 1,000 | 50 (volume) | 125.1 s | 7.99 | 2,311 / 2,743 ms | 1,870 / 3,752 ms |

Every run: every order paid once, 3 postings per order, ledger sum 0, no deadlock. Races (two staff on one receipt or
payout, double approval, withdraw against accept, 10 disputes split twice at once, one transfer reference from two
brands): exactly one wins each time. At 1,000 orders no query is slow (timers 0.25 ms, payout queue 21.5 ms); timers
and the payout queue scan `escrow.orders` (PERF-006, add partial indexes at tens of thousands of orders). Projection
(labelled, not measured): about 25,000 complete orders an hour on one database; the manual bank-transfer checks, not
the software, set the real limit.

## Bottleneck and next tests

Throughput flattens near 65-70 requests per second: the single process is saturated (PERF-001). Next: the same
stages against a Vercel Preview with a copy of staging data (needs approval), a 30-minute soak, and a spike from
0 to 250 users. Frontend bundle (26 Dec, `990426d`): main chunk 763.15 kB, gzip 228.27 kB with `NODE_ENV=production`
(25 Dec: 798.58 / 238.01 kB; Stage 3 made the escrow screens lazy chunks and marked `@mushin/contracts` side-effect
free). A plain local build makes a development bundle (PERF-005 in `docs/audit/11-*`).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Escrow money-path load, races and plans (Stage 4); bundle 763.15 kB |
