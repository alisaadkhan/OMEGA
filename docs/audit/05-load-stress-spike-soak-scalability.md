# 05 — Load, Stress, Spike, Soak & Scalability Report

Everything here ran **locally**: one API process (`node --import tsx apps/api/src/server.ts`, no build, tsx transpile)
on a Windows 11 laptop, PostgreSQL 17 on the same machine, disposable database `mushin_load` (synthetic template migrated
to 0154 + 200 complete synthetic creators from `scripts/audit/seed-load-catalogue.ts`, 300 `loadtest_` users). The
integration suite was running on the same CPU for the whole time, so these numbers are **conservative**. Nothing was sent
to production. Harness: `scripts/stress-test.ts` (mixed customer workload over 10 endpoints; weights in the script).

## 1. A harness pitfall found first (measurement validity)

The first staged run looked healthy at 250 users (p95 895 ms), but **64 % (100 users) and 80 % (250 users) of responses
were `429 RATE_LIMITED`**: all virtual users share 127.0.0.1, and the per-IP bucket is `RATE_LIMIT_MAX_REQUESTS`
(2,000/min in `scripts/e2e-customer/env.sh:31`). Fast 429s made latency look better than it was. Those two stages are
discarded. The API was restarted with `RATE_LIMIT_MAX_REQUESTS=1000000` and the stages were run again
(`audit-logs/load-stages2.log`). Production consequence: see PERF-004 (users behind one shared IP share one bucket).

## 2. Staged load (valid runs only)

| Virtual users | Requests (30 s) | Throughput | p50 | p95 | p99 | 5xx | 429 | Peak DB connections |
|---|---|---|---|---|---|---|---|---|
| 10 | 290 | 9 req/s | 14 ms | 47 ms | 90 ms | 0 % | 0 % | 11 |
| 50 | 1,382 | 42 req/s | 16 ms | 140 ms | 287 ms | 0 % | 0 % | 11 |
| 100 | 2,259 | 67 req/s | 213 ms | 875 ms | 1,551 ms | 0 % | 0 % | 11 |
| 250 | 2,400 | 66 req/s | 1,610 ms | 6,036 ms | 9,489 ms | 0 % | 0 % | 11 |

Slowest endpoints at 250 users: `POST /v1/search` (new) p95 9.2 s, `POST /v1/search` (catalogue) p95 9.1 s,
`GET /v1/creators/:id` p95 6.7 s.

**Measured ceiling: ~66 req/s for one API process.** Throughput stops growing between 100 and 250 users while latency
grows ~7×: a saturation knee, not a crash. No 5xx at any stage. The connection count sits at the pool cap
(`DATABASE_POOL_MAX` default 10, +1 harness), so requests queue for a database connection; the 10 Dec run on an idle
machine found the same shape with a ~91 req/s plateau bound by the single Node process's CPU.

## 3. Spike

The 50 → 100 → 250 step (each stage starts at full concurrency, no ramp) is the spike: no errors, no crash; latency
recovered at the next lower stage of the next run (10 users p95 47 ms).

## 4. Soak (endurance)

| Duration | Users | Requests | Throughput | p50 | p95 | p99 | 5xx | DB connections |
|---|---|---|---|---|---|---|---|---|
| 10 min (600 s) | 50 | 23,822 | 40 req/s | 15 ms | 718 ms | 1,478 ms | 0 % | 11 flat |

22 % of soak responses were 429s (rate limit not raised yet at that point), so the latency above includes some fast
refusals. API process memory (Windows working set, sampled every 30 s, `audit-logs/soak-mem.log`):
155 MB → 288 MB in the first minute (warm-up), then **270–390 MB with drops back to 240–330 MB** (garbage collection);
no steady upward slope over 10 minutes. DB connections did not drift. **Not done:** a 24 h soak, PostgreSQL bloat and
dead-tuple measurement after the soak, token-renewal over a long session.

## 5. Race tests in the harness

| Race | Result | Valid? |
|---|---|---|
| 20 simultaneous new searches, credits for 5 | 20 × 200, 0 credits spent, 0 negative lots | **Inconclusive**: every search found 0 creators, and empty searches are free by design, so no credit was at stake. The same race is covered by integration tests (ZR-02, search-charge) which pass. |
| 20 simultaneous approaches to one creator | 20 × 503 `PROVIDER_UNAVAILABLE` | **Not exercised**: the E2E environment has no email provider. Covered by `approach.int.test.ts` (one conversation, then `409`), which passes. |

## 6. Scalability (search table size)

From report 07: text search 3.0 ms and typo search 2.4 ms at 25,956 documents (index scans); browse without text 34.9 ms
and a common word 55.7 ms (whole-match `count(*) over()`), PERF-003.

## 7. Capacity: measured vs projected

| Statement | Basis |
|---|---|
| One API process serves ~66 req/s with p95 < 1 s up to ~100 concurrent active users, 0 errors | **Measured** (local, under CPU contention) |
| Mixed workload ≈ 0.3–0.8 req/s per active user (think time in the harness) → one process ≈ 80–200 *active at once* users | **Projection** from the harness mix |
| Vercel runs many function instances, so the API tier scales out; the shared limit becomes Supabase connections: instances × 10 (pool max) through the transaction pooler | **Projection** — pooler client limits depend on the Supabase plan and were not read (live is read-only for this audit) |
| Live public endpoints (10 Dec, read-only probe): 75 req/s, 0 errors, p95 ~0.7 s | **Measured earlier** (dated evidence, commit 0a99cc7) |
| External ceilings: YouTube Data API 10,000 units/day by default (runbook budgets ~9,000); Gmail sending limits per account; LLM free-tier RPM | **Documented limits**, not load-tested |
