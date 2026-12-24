# 10 — Infrastructure, Observability & Production-Readiness Report

## 1. Deployment topology (verified)

| Item | Value | Evidence |
|---|---|---|
| Hosting | Vercel project `omega-api`, region `icn1` (Seoul), services `api` (Fastify) + `frontend` (Vite static) | `vercel.json` |
| Scheduled work | one cron, `0 22 * * *` → `/api/v1/internal/cron/daily` (03:00 PKT) | `vercel.json:4` |
| Database | Supabase PostgreSQL via transaction pooler (`prepare: false`), pool `max` = `DATABASE_POOL_MAX` default **10** per instance (not set in production) | `packages/db/src/client.ts:10`, `config-schema.ts:195`, `vercel env ls production` (names only) |
| Search backend in production | PostgreSQL full-text + trigram (no `MEILISEARCH_*` variables in production) | env names |
| Release path | `git push` does **not** deploy; production is deployed with the Vercel CLI from a local machine (last: 14 Dec) | `vercel ls` (earlier session), memory of that session |
| CI | `.github/workflows/ci.yml` (PostgreSQL 17 + Meilisearch services, verify, frontend build, secret scans) | file read; **no evidence a hosted run happened** (`gh` not installed, Not Tested) |

## 2. Drift between code, database and deployment (OPS-001)

| Layer | State on 24 Dec |
|---|---|
| Live database | migrations through `0153_rate_labels_followups.sql` (applied 16 Dec 14:00 UTC); `0154` not applied |
| Live code | Vercel production build from 14 Dec — before `0152` and `0153` were applied |
| Pushed branch | `feat/redesign-2026-11-16` @ `b101335` (16 Dec work by the other session) — pushed, not deployed |
| Local | 4 uncommitted edits + this audit's files (see §5) |

The live code is older than the live schema. Migrations 0152–0153 are additive (new columns/functions, `create or
replace`), so the older code keeps working, but new features that exist in the schema (rate labels, follow-ups) are not
reachable in production, and `0154` (a bug fix for `platform.rate_inquiry_claim_selected`) is waiting on both a migration
and a deployment.

## 3. Observability

| Capability | State | Finding |
|---|---|---|
| Structured logs | pino JSON, request ID per request (`request-log.test.ts`), stack traces kept out of responses | Passed |
| Health endpoint | `/health/ready` with DB, provider and alert-channel checks (`ops/health.ts`) | Passed (live returns 200) |
| Alerting | staff alerts go to `ALERT_WEBHOOK_URL` (set in production) else the log (`server.ts:234`) | Partial — not fired in this audit |
| Error tracking / APM | **none** (no Sentry or similar SDK; Vercel function logs only) | OBS-001 |
| Metrics (RED per route, queue depth) | none exported; staff Stats page reads DB counters | OBS-002 |
| Tracing | none | OBS-002 |
| Worker liveness | `platform` heartbeat read by `workerAvailable()`; no worker runs in production | REL-001 |

## 4. Production-readiness checklist

| Check | Status |
|---|---|
| TypeScript (API, frontend) | Passed (0 errors) |
| Lint, dependency boundaries | Passed (`✔ no dependency violations found (700 modules, 2989 dependencies cruised)`) |
| Unit | 883/885 (2 timeouts under load, TEST-001) |
| Integration | report 09 |
| Frontend build | Passed (18.5 s; main chunk 798.6 kB / 238 kB gzip, PERF-002) |
| Dependency audit | Failed — vite critical (dev only), tar high (install-time) — SEC-002 |
| Secrets in committed tree | Passed (`package-source.test.ts`) |
| Backups | manual `pg_dump` before each live migration (`backups/live-2026-12-24-pre-0154.dump`, 8.2 MB); Supabase daily backups depend on plan (not verified) |
| Rollback | redeploy previous Vercel build (CLI `vercel rollback`), restore dump for schema; no down migrations |
| Always-on worker | **missing** (REL-001) |

## 5. Working tree at the end of the audit (zero-change confirmation)

Runtime source, migrations and lockfiles were **not** changed by this audit. `git status --short` lists only:

| Path | Owner | Note |
|---|---|---|
| `packages/db/migrations/0154_fix_rate_inquiry_claim_conflict.sql` + `supabase/migrations/20261001000154_fix_rate_inquiry_claim_conflict.sql` | other session (16 Dec) | **untracked**: the 0154 fix is not in the pushed branch either |
| `apps/api/src/modules/approach/rates.int.test.ts` | other session (16 Dec) | test fix, already uncommitted before the audit |
| `frontend/src/app/components/dashboard/ListDetail.tsx`, `CampaignRoster.tsx` | this session (before the audit) | price column / own-price line (feature work requested earlier) |
| `frontend/src/app/api/billing-status.test.ts` | this session (before the audit) | `creditsUsedThisPeriod: 0` to fix TS2719 |
| `scripts/audit/seed-load-catalogue.ts` | audit | local-only seeder; refuses non-localhost URLs |
| `docs/audit/01…12-*.md`, `docs/audit/mushin-product-ux-cro-audit.md` | audit | these reports |

Plus pre-existing untracked files the owner asked never to commit (bundles, evidence JSONs, `eval-data`, etc.).
