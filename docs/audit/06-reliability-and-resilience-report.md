# 06 — Reliability, Resilience & Fault-Tolerance Report

## 1. Failure matrix

| Fault | Expected behaviour | Evidence | Status |
|---|---|---|---|
| PostgreSQL unavailable | `/health/ready` reports the database check; requests fail with a normalized error, no stack trace | `apps/api/src/modules/ops/health.ts`; `app.test.ts` ("never leaks internals") | Partial — DB was not stopped mid-load in this audit |
| Email provider not configured | Approach returns `503 PROVIDER_UNAVAILABLE` "Sending emails is not set up yet." and charges nothing | load-test race: 20×503, `creditsCharged: 0` (`audit-logs/load-stages.log`) | Passed (fail-closed, no charge) |
| Email provider down at send time | rate question marked `failed`, retried by staff "Retry failed" | `approach/rates.ts` (`ok=false` → failed), int tests | Passed (int tests) |
| Groq rate limit / outage | that model paused (15 s, doubling), next model in chain answers; per key+model cooldown | `packages/integrations/src/llm/openai-compatible.ts:61-120`, `llm.test.ts` | Passed (unit tests, mocked) |
| All LLMs down | budget/availability guard, summaries stay pending | `llm/budget.ts`, `budget.test.ts` | Partial |
| YouTube API quota exhausted | refresh stops; channels move to "Approaching the limit" | runbook + `creator.youtube_refresh` tests | Partial (no live quota exercised) |
| Duplicate Paddle webhook | second copy ignored (`unique (provider, provider_event_id)`) | `0005_billing.sql:63`, billing int tests | Passed |
| Out-of-order / stale webhook | stale timestamp refused (300 s) | `signature.ts` | Passed (unit) |
| Duplicate HTTP submissions | writes take an `idempotency-key`; replay header `idempotent-replayed` exposed | `platform.idempotency_keys`, CORS expose list | Passed (int tests) |
| 10 simultaneous Approach starts on one creator | one conversation, the rest `409 CONFLICT approach_exists` (fixed 10 Dec, 0a99cc7) | `approach.int.test.ts` | Passed (int test); load-harness race not reproducible today (provider not configured in E2E env) |
| 20 simultaneous searches on a small balance | never negative; reserved under workspace lock | int tests ZR-02, search-charge tests; disposable DB: 0 negative lots after 5,756+ requests | Passed |
| Worker killed mid-job | pg-boss retries; jobs idempotent | `apps/worker/src/queues.ts`, `worker.int.test.ts` | Partial (not killed in this audit) |
| Two workers on the same job | pg-boss `SKIP LOCKED`; rate-question claim `for update of c skip locked` | `0154_fix_rate_inquiry_claim_conflict.sql` | Partial (code read) |
| Daily cron runs while a worker is alive | cron skips (`worker_running`) | `cron/index.ts:63` | Passed (code + `cron.test.ts`) |

## 2. Single points of failure

| SPOF | Impact | Finding |
|---|---|---|
| No always-on worker in production | Every-minute jobs (Approach replies, discovery sweeps, reassessment, purges) do not run; Find New Creators stays queued with credits held; replies arrive only when someone opens Approach/Inbox or at the daily cron | REL-001 |
| One daily Vercel cron (`0 22 * * *`) | billing renewals/expiries, YouTube refresh (~200 s) and retention share one function with a 300 s limit | REL-002 |
| One Supabase project for API + jobs | no read replica; backups as `pg_dump` files taken by hand (`backups/`) | REL-003 |
| One Gmail mailbox (`APPROACH_MAILBOX_*`) for all replies and sending | an app-password revocation stops outreach and replies | REL-004 |

## 3. Timeouts and retries

- 12 integration modules use `AbortSignal.timeout`/`signal`; the only `fetch` without a timeout is the **test-only** Paddle
  mock (`packages/integrations/src/payments/mock.ts`).
- Turnstile 8 s, avatar 10 s, Meilisearch health 2.5 s.
- LLM: per-model cooldown with doubling on repeated 429s.

## 4. Not executed (and why)

- Stopping PostgreSQL or cutting the network during a load run — Not Tested (time budget; the shared local cluster also
  serves other sessions' test databases, so stopping it would disturb them).
- `SIGTERM` graceful shutdown of API/worker — Not Tested.
- Restore drill: `pg_dump` of live taken today (`backups/live-2026-12-24-pre-0154.dump`, 8.2 MB); restoring it into a
  local database was **not** done in this audit (a full restore into a disposable database was rehearsed on 10 Dec
  before migration 0139; it needed a restore with ACLs, because `--no-acl` left the app roles without grants).

## 5. Stage 4 update (26 Dec, disposable cluster 127.0.0.1:54331 only, started by this session)

| Fault | Result | Evidence | Status |
|---|---|---|---|
| **Database stops mid-transaction and comes back** (`pg_ctl stop -m fast`, then `start`), same driver and options as the API (`packages/db` `createSql`) | the write in flight was rolled back (`CONNECTION_CLOSED`) and left nothing behind; queries during the outage failed fast (`ECONNREFUSED`, 14 ms, no hang); the server was back in 0.9 s and the **same pool** answered without an app restart (1,000 orders, 3,000 postings, ledger sum 0) | job artifact `s4-gates/outage-drill.json` | **Passed** |
| Backup and restore | dump 2 s, restore 9 s; counts, triggers, forced row security, policies, grants and the append-only ledger identical (`07-db-api-and-integration-report.md` §6) | `s4-gates/restore-drill.txt` | **Passed** |
| Same money step twice at once (deposit verify, approve, payout confirm, withdraw against accept, dispute split) | exactly one applies; ledger whole | `escrow-load.int.test.ts` | **Passed** |
| Timer backlog (1,000 orders due at once) | 500 per kind per run, oldest first; the next runs take the rest; every order moved once | 1,000-order run: 3 runs | **Passed** |
| Timer step fails for one order | that order is skipped with its reason, the others continue (each in its own transaction) | `escrow/jobs.ts`, Stage 3 jobs tests | Passed (int tests) |
| API restart in the middle of the customer journey | state kept, the journey continues | customer E2E "after restart" phase (54/0, Stage 4 gate run `customer-20261226-173102-1`) | **Passed** |
| AI provider missing token / timeout / 429 / 5xx / malformed answer | manual review, no retry storm (circuit and daily budget) | `ai-review.test.ts` (22) | Passed (unit; provider disabled) |

Not executed in Stage 4: cache outage (no cache in the API; Meilisearch is stopped by owner rule), `SIGTERM` during a
request (shutdown closes the pool with a 5 s timeout, `database.ts close()`, but this was not driven), worker killed
mid-job, a soak over 10 minutes.

