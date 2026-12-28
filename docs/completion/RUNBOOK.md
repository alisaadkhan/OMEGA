# Runbook (local; mandate v3 Phase 5)

Every command here exists in the repository and was run during this work unless marked *not run here*. No step
contacts a paid provider, a hosted Supabase project, Paddle or Resend. Never print secret values; refer to variables by
name.

## 1. Start locally

| Step | Command | Notes |
|---|---|---|
| PostgreSQL 17 | `pg_ctl -D <data dir> -l <log> start` (portable binaries: `tmp/pg-test-runtime/pgsql-portable/bin`) | listens on `localhost:54330`; after an unclean stop it recovers for a few seconds (`pg_isready` says "rejecting connections") |
| Migrate | `DIRECT_URL=postgres://postgres@localhost:54330/<db> DATABASE_SSL_CA_FILE= npm run db:migrate` | forward-only; next new migration is 0050 (see PROGRESS.md) |
| Meilisearch (optional) | `npm run meili:start` | PostgreSQL search is the default (`CATALOG_SEARCH_BACKEND=postgres`) |
| API | `npm run dev:api` | refuses to start on unsafe configuration (see §6) |
| Worker | `npm run dev:worker` | logs `reconciled at start-up` once the search documents are rebuilt |
| Frontend | `npm run dev:web` (Vite, `:5173`, proxies `/api` to the API port) | |
| Health | `curl localhost:4000/health/live` (process up) · `curl localhost:4000/health/ready` (database and search reachable) | ready answers 503 with `degraded` when a dependency is down |

## 2. Tests

| What | Command |
|---|---|
| Everything (lint, typecheck, boundaries, unit, integration) | `TEST_DATABASE_URL=postgres://postgres@localhost:54330/<name containing test> TEST_DATABASE_SSL_CA_FILE= npm run verify` |
| Customer browser suite | `PG_BIN=<pg bin> npm run e2e:customer -- <runs>` |
| Staff browser suite | `PG_BIN=<pg bin> npm run e2e:staff -- <runs>` |
| Either suite on another cluster (26 Dec runs used the disposable `:54331`; never run both at once) | `E2E_PG_PORT=54331 PG_BIN=<pg bin> npm run -s e2e:customer` (or `e2e:staff`) |
| Escrow volume (disposable database only) | `ESCROW_LOAD_ORDERS=1000 ESCROW_LOAD_CONCURRENCY=50 TEST_DATABASE_URL=…/mushin_test_perf npx vitest run --project int apps/api/src/modules/escrow/escrow-load.int.test.ts` |
| E2E template only | `PG_BIN=<pg bin> npm run e2e:template` (synthetic, fictional creators) |
| Frontend build + bundle scan | `npm --prefix frontend run build && node --import tsx scripts/check-bundle-secrets.ts frontend/dist` |
| Security headers in Chrome | `node scripts/e2e-customer/csp-check.mjs` (after the build) |
| Search freeze | `node --import tsx scripts/search-eval/freeze-check.ts ../MUSHIN_RECONCILED_DOCUMENTATION_CANDIDATE/testing/search_eval_queries_unlabeled.csv` (never set `TEST_DATABASE_URL` to the evaluation database) |
| Local Supabase checks (Docker) | `npx supabase start`; `bash scripts/supabase/auth-check.sh`; `bash scripts/e2e-customer/recovery-check.sh`; `node --import tsx scripts/supabase/exposure-check.ts <db url> --api <url> --key <publishable key>` |

The test-database guard refuses any `TEST_DATABASE_URL` whose name lacks `test` or starts with `mushin_eval`.

## 3. Backup and restore (local drill)

- Drill: `PG_BIN=<pg bin> bash scripts/ops/restore-drill.sh`: backup, an erasure after the backup, restore, re-apply,
  checks. Last result: all PASS, restore + re-apply 2 s.
- 26 Dec drill on the 1,000-order escrow load database (local, disposable): `pg_dump -Fc` 2 s / 2.03 MB,
  `pg_restore --exit-on-error` 9 s; orders, ledger entries and postings, ledger sum 0, payouts, 23 triggers, 15 forced
  RLS tables, 18 policies, 161 migrations and the `mushin_worker` grants identical; the append-only ledger still refuses
  changes in the copy. An outage drill (`pg_ctl stop -m fast` mid-write) rolled the write back; the same pool answered
  again 0.9 s after restart (`docs/audit/06-*` §5).
- Real procedure after restoring any backup, before taking traffic:
  1. `npm run ops:erasure-journal -- <file>` is run **daily** and kept outside the database (hashes only).
  2. Restore the backup (host tooling; hosted backups/PITR are the owner's decision D-12, not configured here).
  3. `npm run db:migrate` if the backup predates migrations.
  4. `npm run ops:after-restore -- <latest journal>`: re-applies erasures, clears YouTube API data past 30 days, checks
     migrations and every workspace's credits; non-zero exit on any failure.
  5. Start the worker (its start-up reconcile rebuilds search documents), then the API.

## 4. Key rotation (`DATA_ENCRYPTION_KEY`)

1. New key: `npm run env:secrets` or `openssl rand -base64 32`. Keep the old key until step 5.
2. Stop the API and the worker.
3. Dry run: `DATA_ENCRYPTION_KEY=<new> DATA_ENCRYPTION_KEY_PREVIOUS=<old> npm run rotate-encryption-key` → must report
   0 undecryptable values.
4. Apply: same with `-- --apply --operator "<name>" --reason "<why>"` (audited, `platform.encryption_key_rotated`).
5. Configure the services with the new key, start them, check a staff TOTP sign-in and a contact reveal; destroy the
   old key. Drill result (disposable copy): 10 v1 values re-encrypted, a second run changed nothing.

Other credentials (SEC-01): rotate at each provider (owner), then `node --import tsx scripts/revoke-staff-sessions.ts`.

## 5. Provider pause and incidents

- Pause/resume a provider family: staff console › Operations › Provider controls (Admin, reason required, audited).
  While paused, the worker refuses its calls and affected jobs refund.
- Job retry/cancel: staff console › Jobs (Admin, audited).
- Alerts: `ALERT_WEBHOOK_URL` (required in production). Test from the console (Send test alert). Drill:
  `PG_BIN=<pg bin> bash scripts/ops/alert-drill.sh` (stopped worker → critical within 5 minutes; last 289 s).
- Staff audit integrity: `npm run ops:verify-audit -- [--digest <seq>:<hash>]` daily; store the printed digest outside
  the database.
- Revoke every staff session: `node --import tsx scripts/revoke-staff-sessions.ts` (or `select staff.revoke_all_sessions('<reason>')`).
- Lost authenticator app (founder rule, 28 Dec): there is no in-app recovery (security keys and enrolment codes were
  removed on 9 Dec, and a console password reset keeps two-factor on). **Only the founder** runs the recovery, with
  database credentials, and only after checking the person's identity out of band (a call or meeting with someone
  they know, never only the email or chat that asked):
  `npm run set-staff-password -- --email <staff email> --password "<12+ characters>" --operator "<founder name>" --two-factor off`
  (`scripts/set-staff-password.ts`; it loads `.env`, so point it at the right database). It sets a new password, turns
  the authenticator code off, signs the person out everywhere, clears any sign-in pause and writes `staff.audit_log`.
  Hand the password over out of band. The staff member must turn two-factor on again in Settings straight away; until
  then every money, staff and Creator Checks change refuses them (`two_factor_required`). The founder logs the event
  (who, when, how identity was checked) in `docs/OWNER_TODO.md` and checks the audit log shows
  `staff.two_factor.enabled` for that person the same day.

## 6. Diagnosis

| Symptom | Likely cause | Check |
|---|---|---|
| API exits at start with a config error | the message names the variable; production needs `TRUSTED_PROXIES`, `ALERT_WEBHOOK_URL`, `SUPABASE_SERVICE_ROLE_KEY`, Paddle keys, `DATABASE_SSL_CA_FILE`, an LLM cap; `JWT_ISSUER`/`JWKS_URI` must be on the `SUPABASE_URL` project | read the first lines of the log |
| `/health/ready` degraded | database or Meilisearch unreachable | `pg_isready`; `npm run meili:health` |
| Staff action refused 403 `two_factor_required` | the action is in `TWO_FACTOR_ACTIONS` (Creator Checks and rates, inbox replies, creator claims and audience proofs, leakage decisions, every escrow change) and this session signed in without the code | turn two-factor on in Settings, sign out and sign in again with the code |
| Customer request 403 `workspace_access_denied` | the tab's selected workspace is not a membership (removed, deleted) | the app clears the selection and says so |
| Search results missing after a restore | search documents not rebuilt | restart the worker (start-up reconcile) or `npm run search:reindex` |
| Worker alert "never reported"/stale heartbeat | worker stopped or its queue is stuck | worker log; `platform.process_heartbeats` |
| Credit mismatch alert | lots and ledger differ for a workspace | worker log entry "credit lots do not match the ledger"; do not edit ledger rows by hand |
| E2E refuses to start | a port (4000/4999/5173 or 4100/4998/5174) is busy | stop the other process; the script never stops processes it did not start |

## 7. Hosted Supabase (staging `yknp…`, region ap-northeast-2)

| Task | Command | Notes |
|---|---|---|
| Point `.env` at one project | `node --import tsx scripts/supabase/align-env.ts [--pooler-host aws-1-ap-northeast-2.pooler.supabase.com] [--write]` | Dry run by default; prints refs only; `--write` keeps `.env.bak-<time>` |
| Prove the connection, stage by stage | `node --env-file=.env --import tsx scripts/supabase/connect-check.ts` | Read-only. Set `CHECK_ACCESS_TOKEN` to a token from a real sign-in to prove acceptance |
| Apply migrations | `npm run db:migrate` | Uses `DIRECT_URL` (session pooler 5432). The direct `db.<ref>` host is IPv6-only and unreachable from IPv4 networks |
| Data API exposure | `node --import tsx scripts/supabase/exposure-check.ts "$DATABASE_URL" --api "$SUPABASE_URL" --key "$VITE_SUPABASE_PUBLISHABLE_KEY"` | Expect `problems: 0` |

## 8. Founder-assisted trial

| Setting | Meaning |
|---|---|
| `TRIAL_ACTIVATION` (API) | `approval` (default; owner decision 2026-10-19): sign-up starts no trial, and a staff member approves each one in the staff console (Trial requests; every staff role may approve, owner 30 Nov). `automatic` gives the trial at first sign-in (E2E harnesses only) |
| `VITE_TRIAL_PHONE` (web build) | The business number for "Call us for a free 14-day trial", international format (`+92…`). Unset or invalid: the page shows only the callback form |
| `platform.billing_settings.trial_days / trial_credits` | 14 / 1,000 (migrations 0123 and 0131; 0050 first set 2,500). Changing them is a new migration |

Approving a trial:
1. Staff console → Trial requests.
2. Call the person back and press "Mark as called".
3. The person signs up with their email.
4. A staff member (any role) enters that email and approves. The approval is audited.

Approval is refused for these cases:
- the person already had a trial;
- the workspace already has a trial or plan;
- the request was rejected;
- no account uses that email.

## 9. Operational catalogue (search-v2)

The catalogue is built in a **local** database `mushin_catalog_*`, never in the frozen evaluation corpus. The scripts
below refuse any other target. Every paid provider call goes through one combined budget gate
(`scripts/catalog/budget.ts`: all workers, all providers, checked before each request). Apify's own account usage is
read before every paid scrape.

| Command | What it does | Cost |
|---|---|---|
| `node --env-file=.env --import tsx scripts/catalog/build.ts discover --db mushin_catalog_v2 --cap 20 --platform youtube --size 10 --label <name> [--niches a,b] [--cities X,Y]` | Live Discovery over a niche × city grid. Cleanly completed cells are skipped; cells that failed are retried | Paid, under `--cap` (USD, all spend since 2026-10-20) |
| `… build.ts refresh --db … --cap 20 [--platform youtube] [--limit N]` | Re-fetches existing creators | Paid, under `--cap` |
| `… build.ts reassess --db … --cap 20 --label reassess` | Completes AI assessments left pending (including the minor check) from archived payloads | AI calls only |
| `node --import tsx scripts/catalog/backfill-evidence.ts --db mushin_catalog_v3 [--payloads-from mushin_catalog_v2] [--apply] [--resume] [--rollback <before-images.json>]` | Re-derives niche, country and city evidence for every stored creator from its archived response (inside retention) or its stored bio; no provider or AI call, no `.env` needed. Dry run by default; resumable; a second run changes nothing; `--apply` saves before-images for `--rollback` and re-projects search. Run files go to `.catalog-storage/<db>/backfill/` | Free |
| `node --import tsx scripts/catalog/niche-review-sheet.ts --db mushin_catalog_v3` | The ~150-profile niche/country review sheet for two raters (`eval-v2/niche-benchmark/`, contains YouTube data: delete by 2026-11-12) | Free |
| `node --import tsx scripts/catalog/integrity.ts --db mushin_catalog_v2 [--out file.json]` | Read-only integrity check; exits 1 on a hard failure | Free |
| `node --env-file=.env --import tsx scripts/catalog/load-staging.ts --db mushin_catalog_v2 --expect-ref yknp [--apply]` | Loads public catalogue data into staging and syncs changed rows (minor flags only escalate); dry run by default. Rehearse on a fresh local database first by pointing `DIRECT_URL` at it with `--expect-ref 127` | Free |
| `node --env-file=.env --import tsx scripts/catalog/sync-avatars.ts --db mushin_catalog_v2 --expect-ref yknp [--apply]` | Run after every load: uploads the profile photos to the staging `creator-avatars` bucket and links creators that have none (a newer scraped photo is kept); skips YouTube creators past the 30-day retention window. Done 2026-10-22: 2,357 photos | Free |
| `EVAL_NOW=<iso> node --import tsx scripts/search-eval/compare-profiles.ts <queries.csv> <db> <packet dir> [out.json]` | v1 vs v2 retrieval measurements on the frozen queries; read-only | Free |

Enrichment policy (2026-10-26), independent of `SEARCH_PROFILE`: `ENRICHMENT_ATTRIBUTE_POLICY=evidence` (default; `legacy` restores AI-chosen niches), `YOUTUBE_CONTENT_EVIDENCE=off` and `YOUTUBE_DESCRIPTION_CONTACTS=off` until the YouTube policy decision. Country shown and searched = creator-confirmed, else creator-stated (bio), else platform-declared (`country_source` says which); city never implies country.

Rating packets for v2: `TEST_DATABASE_URL=<disposable copy> SEARCH_PROFILE=v2 node --import tsx scripts/search-eval/run-brain1.ts <queries.csv> eval-v2/packets/<name>`.
The output folder is git-excluded and must never be `eval-data/`.

## 10. Creator portal and escrow (*local branch*, 26 Dec; not live)

- **Live money is OFF.** `escrow.policy_settings.live_money_enabled` is `false`; no route or staff role can change it,
  only the database owner after the founder has confirmed every policy number (Marketplace Policy shows
  `REQUIRES_FOUNDER_CONFIRMATION`). While it is off every money step refuses.
- **Timers:** the worker runs `system.escrow_timers` every 5 minutes (auto-release 72 h after delivery, day-14 refund
  of unclaimed orders, reminders). Each run moves at most 500 orders of each kind, oldest first. Without a worker
  host (REL-001) they do not run live. Staff can preview (changes nothing) or run them from **Escrow & Deposits**
  (Admin, two-factor).
- **Deposits:** match each receipt against the bank or wallet statement before verifying (CEO, two-factor). A
  transfer reference is accepted once.
- **Payouts and refunds:** send the transfer by hand from the bank, then confirm it in **Payouts & Holds** with the
  bank's reference (CEO, two-factor). A payout goes only to a verified payout method whose 72 h cooldown has passed.
- **Ledger check:** **Escrow & Deposits → ledger check** (`GET /admin/v1/escrow/ledger/reconcile`) must show every
  order zero-sum; anything else is an incident: stop money steps and investigate before the next payout.
- **Claims and contact sharing:** **Creator Claims**, **Demographics** and **Contact Sharing** queues; decisions need a
  sign-in with two-factor. Proof screenshots are in the private `creator-proofs` bucket.
- **Going live** needs the owner's approval for each step: push, live migrations 0155–0161 (additive, with mirrors),
  deploy, a worker host, and the founder's escrow decisions (`docs/project/SEQUENTIAL_RUN_LOG.md`).
