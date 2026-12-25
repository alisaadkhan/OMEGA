# Performance and capacity test plan

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-28 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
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

## Bottleneck and next tests

Throughput flattens near 65-70 requests per second: the single process is saturated (PERF-001). Next: the same
stages against a Vercel Preview with a copy of staging data (needs approval), a 30-minute soak, and a spike from
0 to 250 users. Frontend bundle (25 Dec): main chunk 798.58 kB, gzip 238.01 kB with `NODE_ENV=production`, identical to 24 Dec; a plain local
build makes a development bundle of 1,130.67 kB, gzip 308.98 kB (PERF-005 in `docs/audit/11-*`).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
