# Overnight Run Log — 24/25 Dec 2026

Branch: `feat/overnight-2026-12-24` (local only, created from `ac624ba`; never pushed overnight).
Spec: `MUSHIN_Creator_Marketplace_Complete_Execution_Mega_Prompt.pdf` (primary), overrides from the founder's
overnight brief (0155+ numbering, no push / live writes / deploys / paid calls / real emails).
Test database: disposable UTF-8 PostgreSQL 17 cluster on `127.0.0.1:54331`
(`D:/New folder (2)/New folder (2)/.pg-overnight-54331`, `initdb -E UTF8 --locale=C`, same locale as the main local
cluster). `:54330` and the port-5432 `postmaster.pid` were not touched.

Status vocabulary: `PASS`, `PARTIAL`, `FAIL`, `NOT RUN`, `BLOCKED`, `NEEDS APPROVAL`, `NOT APPLICABLE`.

## State before the run (corrections to the brief)

The brief assumed `0154` and the four edits were uncommitted. They were committed, pushed and (0154) applied live
earlier on 24 Dec with the founder's approval:

| Commit | Content |
|---|---|
| `8d94c8f` | `0154_fix_rate_inquiry_claim_conflict.sql` + Supabase mirror (identical, sha256 `4cf8afc1c7e23d81…`) + `rates.int.test.ts` fix |
| `1ca0885` | Lists "Price / video" column, roster "Own price", `creditsUsedThisPeriod: 0` test fixture |
| `ac624ba` | audit reports `docs/audit/01…12`, CRO audit, `scripts/audit/seed-load-catalogue.ts`, OWNER_TODO 0155 note |
| live DB | `0154` applied 2026-12-24 15:22:36 UTC (ledger checksum matches the file) |

So "commit 0154 as the Checkpoint 0 baseline" is `NOT APPLICABLE` — already done.

## GATE-0 — Baseline closure (read-only) — PASS

| Check | Command | Exit | Result |
|---|---|---|---|
| Git state | `git status --short --branch` | 0 | `## feat/redesign-2026-11-16...github/feat/redesign-2026-11-16`, 0 tracked changes, only untracked workspace files |
| History | `git log --oneline --decorate -n 15` | 0 | HEAD `ac624ba` = `github/feat/redesign-2026-11-16` |
| Lingering shells | task list | — | none of this session's shells remain (API, Meilisearch, soak, suites stopped/finished) |
| 0154 safety | file read + live read-only checks | 0 | one `create or replace function` + `revoke`/`grant`; same return type as 0153; no table DDL, no data change, no table locks (function catalog row only) |
| docs/audit secret/PII scan | `grep` for emails, `pdl_live_/pdl_sdbx_`, `sk-`, JWT `eyJ…`, `postgres://user:pass@`, `AKIA…`, `re_…`, 40+ hex, `+92 3…` phones, real names | 1 (no match) | 0 hits; the Supabase project ref appears but is already in 4 committed files and the public URL |
| Runtime advisories | `npm audit --omit=dev` (root) | 1 | `1 moderate severity vulnerability` (`semver` 7.8.5 via `fastify` 5.12.7, ReDoS in range parsing); 0 critical, 0 high |
| Runtime advisories | `cd frontend && npm audit --omit=dev` | 0 | `found 0 vulnerabilities` |
| Per-IP limit | read code | — | env `RATE_LIMIT_MAX_REQUESTS` (default 120) per `RATE_LIMIT_WINDOW_MS` (default 60000) — `packages/core/src/config-schema.ts:202-203`; bucket `ip` in `apps/api/src/rate-limit/types.ts:15`; applied to every route in `apps/api/src/rate-limit/plugin.ts:23` |
| 3 `it.fails` on PostgreSQL only | Meilisearch stopped; `TEST_DATABASE_URL=postgres://postgres@127.0.0.1:54331/mushin_test_overnight npx vitest run --project int apps/api/src/acceptance/brain1.int.test.ts …/brain2.int.test.ts …/indexing.int.test.ts` | 0 | `Test Files 3 passed (3)`, `Tests 79 passed \| 3 expected fail (82)`, 187 s. The harness uses `UnavailableSearchIndex` + `createPostgresCatalogSearch` (`apps/api/src/acceptance/harness.ts:169`), so **all 3 defects affect real users on production's PostgreSQL search** |
| Codex inventory | marker scan of `9087928^..b101335` | 0 | 0 TODO/FIXME/stub markers; see `docs/audit/codex-work-completion-matrix.md` |
| Existing docs | `find docs -maxdepth 2` | 0 | reuse `docs/audit/`, `docs/readiness/`, `docs/completion/`; new: `docs/project/` (this log), `docs/architecture/` (when design specs are written) |

### P0/P1 rows carried from `docs/audit/11-*`

| ID | Priority | Overnight plan |
|---|---|---|
| REL-001 no production worker | P0 | worker code check + hosting recommendation (no provisioning) — CP-2 |
| OPS-001 live drift | P0 | NEEDS APPROVAL (Preview → promote) |
| FUNC-003 E2E template 0 eligible | P1 | CP-2 |
| PERF-004 per-IP limit on signed-in traffic | P1 | CP-2 |
| SEC-001 catalogue RLS | P1 | CP-2 (guard test) |
| PERF-001 one process ~66 req/s | P1 | measure again in CP-7 |
| SEC-002 vite/tar (dev/build) | P1 | assess in CP-2 |
| OBS-001 no error tracking | P1 | NEEDS APPROVAL (new dependency + data processor) |
| FUNC-002 range labels on cards | P1 | CP-2 if small |
| SEC-005 live PostgREST exposure | P1 | BLOCKED (live settings) |
| COMP-001 browser E2E | P1 | CP-2/CP-7 after FUNC-003 |
| MAINT-001 release provenance | P1 | recommendation only |

## Checkpoint status

| Checkpoint | Status | Commit |
|---|---|---|
| GATE-0 | PASS | (this commit) |
| CP-1 | — | — |
| CP-2 | — | — |
| CP-3 | — | — |
| CP-4 | — | — |
| CP-5 | — | — |
| CP-6 | — | — |
| CP-7 | — | — |
| CP-8 | — | — |
