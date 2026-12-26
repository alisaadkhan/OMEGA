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

## 8. Stage 4: the marketplace money path (26 Dec, local, disposable `mushin_test_perf` on :54331)

Harness: `apps/api/src/modules/escrow/escrow-load.int.test.ts` (`ESCROW_LOAD_ORDERS`, `ESCROW_LOAD_CONCURRENCY`). It
drives the services the routes call, with the real database and its guards, triggers and ledger: offer → accept →
deposit receipt + staff verification → start → two deliveries → approval → timers (clearing ends) → payout method
verified → payout confirmed. **Not measured here:** the HTTP layer (one Node process topped out at ~66 req/s in §2;
the escrow routes add one or two queries each). Same laptop, nothing else running, no provider, no email.

| Orders | At a time | Wall | Orders/s | Offer p50/p95 ms | Accept | Deposit + verify | Deliver ×2 | Approve | Payout confirm | Timers |
|---|---|---|---|---|---|---|---|---|---|---|
| 40 | 10 | 7.6 s | 5.24 | 36 / 79 | 42 / 83 | 494 / 746 | 358 / 576 | 5 / 70 | 36 / 66 | 79 ms |
| 200 | 25 | 28.7 s | 6.96 | 67 / 145 | 85 / 150 | 1,222 / 1,630 | 974 / 1,264 | 138 / 303 | 311 / 672 | 442 ms |
| 200 | 50 (spike: twice the users at once) | 27.8 s | 7.20 | 135 / 265 | 223 / 353 | 2,307 / 2,617 | 1,753 / 2,475 | 323 / 421 | 253 / 481 | 500 ms |
| 1,000 | 50 (volume) | 125.1 s | 7.99 | 119 / 309 | 190 / 307 | 2,311 / 2,743 | 1,716 / 2,555 | 278 / 381 | 1,870 / 3,752 ¹ | 993 ms, 3 runs ² |

¹ All 1,000 confirmations were sent at once (worst case: every staff member at once); they queue for database
connections. ² A timer run moves at most 500 orders of each kind, oldest first; the next run (every 5 minutes) takes
the rest.

Every run: every order **paid once**, exactly 3 postings per order (deposit, release, payout), ledger sum **0**, no
negative hold, no deadlock, no 5xx-type error. Throughput levels off at **~7–8 complete orders/s** while latency grows
with concurrency: the single PostgreSQL on this machine is the limit. **Projection (labelled):** ~25,000 complete
orders an hour on one database, far beyond what a manual bank-transfer rail can carry, since every deposit and payout
is a person checking a statement.

### 8.1 Races (the same step twice at the same moment)

| Race | Result |
|---|---|
| Two staff verify one receipt | one verification, one posting; the other refused |
| Brand approves twice (two tabs) | one release; balances exact |
| Two staff confirm one payout | one payout row, one disbursement |
| Brand withdraws while the creator accepts | the order row is locked: withdraw first (accept refused) or accept then withdraw (allowed until funded); always ends cancelled with the events in that order |
| 10 disputes opened at once, each split by two staff at the same moment | 10 decisions, 10 refused; every order `clearing` with the exact split balances; ledger whole |
| Two brands racing with one transfer reference (Stage 3 follow-ups) | exactly one gets through, in any letter case or spacing |

### 8.2 Query plans at volume (1,000 orders, 7,000 ledger entries, `EXPLAIN (ANALYZE, BUFFERS)`)

| Query | Plan | Time |
|---|---|---|
| Timers: clearing due | Seq Scan on orders | 0.25 ms |
| Brand's order list | Seq Scan + sort (small table; `orders_workspace` index exists) | 0.9 ms |
| Staff payout queue (open + newest 300 paid, balance per row) | Seq Scan + `escrow.balance` per row | 21.5 ms |
| Waiting deposit receipts | Index Scan `deposits_one_waiting` | 0.03 ms |
| Ledger check (whole ledger) | Index Scan `ledger_entries_order_account` + GroupAggregate | 11.9 ms |
| One order's balance | function | 0.1 ms |

Nothing is slow at this size. Two grow with history: the ledger check is linear in ledger entries (~1.7 s projected at
a million entries; staff-only, on demand) and the timers / payout queue scan `escrow.orders` because there is no index
on `status` (PERF-006, Low: a partial index per waiting status when orders reach the tens of thousands).

### 8.3 Not done in Stage 4

HTTP-level load on the new routes, a soak longer than the 10 minutes of §4, and load with the Meilisearch engine
(stopped by owner rule). The customer and staff E2E suites drive every new screen once per run.

