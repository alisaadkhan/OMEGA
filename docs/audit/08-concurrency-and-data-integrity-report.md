# 08 — Concurrency & Data-Integrity Report

## 1. Active tests on the disposable database `mushin_load`

| Test | Command (abridged) | Result | Status |
|---|---|---|---|
| Ledger row cannot be edited | `begin; update wp.credit_ledger set note='tamper' where id=(…limit 1); rollback;` as `postgres` | `ERROR: credit history cannot be changed` | Passed |
| Ledger row cannot be deleted | `begin; delete from wp.credit_ledger where id=(…); rollback;` | `ERROR: credit history is kept while the account exists` | Passed |
| No negative credit lot after ~36,000 mixed requests from 300 accounts | `select count(*) from wp.credit_lots where remaining < 0` | `0` | Passed |
| Lots match ledger per workspace | sum(`credit_lots.remaining`) vs sum(ledger grant/spend/refund/expire/adjust) | 300 of 301 match; the one mismatch (`lots 1000`, `ledger 1700`) is the harness's race account, whose lots `stress-test.ts:189` zeroes with a direct `update` (test-only shortcut) | Passed (with harness note) |
| Ledger shape after the run | `select kind, count(*) …` | `grant 1,987 · reserve 216 · spend 218`; 161 reservations `committed` in the run window | consistent |
| Zero-result searches charge nothing | `wp.search_events`: 1,075 events, `charged=false` for all zero-result rows; `wp.catalog_search_charges` = 0 for the race account | Passed |

## 2. Concurrency controls in code (read and covered by passing integration tests)

| Scenario | Control | Evidence |
|---|---|---|
| Concurrent searches on one balance | credits reserved under a per-workspace lock, committed only on results | `search-charge.int.test.ts`, ZR-01..05 |
| Two Approach starts on the same creator | unique `approaches_one_per_creator` + `409 approach_exists` | `approach.int.test.ts` (fixed 10 Dec, 0a99cc7) |
| Two staff/workers claiming the same rate question | `for update of c skip locked`; insert `on conflict on constraint rate_inquiries_creator_id_key` | `0154_fix_rate_inquiry_claim_conflict.sql`, `rates.int.test.ts` |
| Migration runner run twice at once | session advisory lock `pg_advisory_lock(LOCK_KEY)` around the whole run | `packages/db/src/migrate.ts:20` |
| Duplicate webhook delivery | `unique (provider, provider_event_id)` | `0005_billing.sql:63` |
| Double-submit of a write | `idempotency-key` → `platform.idempotency_keys` (TTL `IDEMPOTENCY_TTL_HOURS`) | int tests |
| Daily cron overlapping a worker | cron skips when a worker heartbeat is < 300 s old | `cron/index.ts:63`, `server.ts:86` |

## 3. Gaps

| ID | Gap | Status |
|---|---|---|
| TEST-002 | The harness races did not exercise money: the search race found 0 creators (free), the Approach race hit `503` (no email provider in the E2E env). The controls are proven by integration tests, not by the load harness. | Partially Tested |
| DB-001 | `gcp` catalogue rows readable by the tenant role without RLS (visibility enforced in SQL only) — see SEC-001 | Partially Tested |
| DB-002 | No down migrations; rollback = `pg_dump` restore | Architectural note |

## 4. Stage 4: the escrow marketplace (26 Dec, local)

| Risk | Control | Evidence |
|---|---|---|
| Two steps on one order at once | every step loads the order `for update` in its transaction (`orders.ts loadOrder`); the database guard checks each status change (`orders_guard`, 0157: all 289 status pairs tested) | race tests in `escrow-load.int.test.ts` (verify, approve, payout, withdraw against accept) |
| Money posted twice | `escrow.ledger_postings` unique `(kind, external_ref)` and `idempotency_key`; append-only ledger; `escrow.post` refuses unbalanced, single-entry and fractional postings | 1,000-order run: exactly 3 postings per order, ledger sum 0 |
| One bank transfer used twice | normal form (ASCII, upper case, letters and digits) in the API and the database; unique `deposits_reference_once`; character CHECKs (0161) | two-brand race test; refused `ıBFT5566` |
| Two payouts for one order / the wrong payee | `payouts.order_id` unique; `payouts_guard` needs exactly one verified owner account (0160) | double-confirm race; two-owner test |
| Dispute decided twice | `disputes_one_open`; resolution under the order lock | 10 disputes × 2 staff at once: 10 decisions |
| Auto-release against a dispute | one wins under the order lock | Stage 3 test |
| Timers after a restart or twice in a row | each order moved in its own transaction, status re-checked; batches of 500, oldest first | 1,000 orders: 3 runs, every order once |

