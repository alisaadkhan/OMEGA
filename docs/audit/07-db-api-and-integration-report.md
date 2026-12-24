# 07 — Database, API & Integration Testing Report

## 1. Migrations

| Check | Result | Status |
|---|---|---|
| Clean replay `0001 → 0154` on a fresh UTF-8 database | integration suite applies all 154 to `mushin_test_claude_audit` (created `-E UTF8 -T template0`); ledger count 154 | Passed |
| Incremental upgrade of an older database | `mushin_e2e_synthetic_template` copy → `done: 20 migration(s) applied` (0135→0154) | Passed |
| Supabase mirror parity | 154 numbered files in both folders; mirror adds only `_migration_runner_prelude.sql` | Passed |
| Live ledger | live latest `0153_rate_labels_followups.sql` (applied 16 Dec 14:00 UTC); `0154` **not applied** | Tested (read-only) — see OPS-001 |
| Down/rollback migrations | none exist; rollback = restore from `pg_dump` backup | Architectural note (DB-002) |
| `0154` safety | single `create or replace function platform.rate_inquiry_claim_selected(...)` + grants; no data change | Passed (code read) |

## 2. Integrity controls

| Control | Status | Evidence |
|---|---|---|
| `wp.credit_ledger` append-only (UPDATE and DELETE refused, also for superuser) | Passed | active test on `mushin_load` |
| `credit_lots.remaining` never negative under concurrent load | Passed | `select count(*) from wp.credit_lots where remaining < 0` → 0 after the load run |
| Lots = ledger per workspace | Passed for 300 of 301 load-test workspaces; the one mismatch is the harness's own race account, whose lots the script zeroes directly (`stress-test.ts:189`) | |
| One conversation per creator per workspace (`approaches_one_per_creator`) | Passed | `approach.int.test.ts` |
| One rate inquiry per creator (`rate_inquiries_creator_id_key`), `0154` uses it by name | Passed (code + `rates.int.test.ts`) | |
| Webhook event uniqueness | Passed | `0005_billing.sql:63` |
| Creator platforms limited to instagram/tiktok/youtube (CHECK) | Present | `creator_profiles_platform_check` (Facebook would need a migration) |

## 3. Query plans (`EXPLAIN (ANALYZE, BUFFERS)`)

Baseline: local `mushin_catalog_v4` (5,335 creators, 1,442 search documents). Scaled: disposable `mushin_audit_scale`,
the same documents ×18 = **25,956** rows with the same indexes (no join to `gcp.creators`, so this measures the search
table alone).

| Query shape | Baseline | Scaled ×18 | Plan |
|---|---|---|---|
| Text "fashion lahore" + eligibility + rank, limit 50 | 8.5 ms (planning 41.9 ms, cold) | 3.0 ms | Bitmap Index Scan on `creator_search_documents_vector_idx` |
| Typo "ayesah" (trigram `<%`) | ~2 ms | 2.4 ms | Bitmap Index Scan on `creator_search_documents_trigram_idx` |
| Browse, no text, ordered by engagement/authenticity | n/a | 34.9 ms | **Seq Scan** (18,126 rows) + top-N heapsort; `count(*) over()` needs every match |
| Common word "food" (4,104 matches) | n/a | 55.7 ms | index scan, then WindowAgg over all matches |

Finding PERF-003: `count(*) over()` (exact total) forces scoring every match before `limit`; cost grows linearly with
matches. Acceptable at 26k (≤56 ms); revisit above ~100k documents (cap the count or count separately with a cheaper
estimate).

## 4. API contract

- Contracts are zod schemas in `packages/contracts`, used by the frontend through a path alias and by the API in
  `sendOk(reply, schema, …)`: responses are validated on the way out. `npx tsc -p apps/api --noEmit` and the frontend
  `tsc --noEmit` both pass (report 09), so the shared types agree at HEAD.
- Drift found: `creatorCardSchema.ratePerVideoPkr` is fed from the legacy column `gcp.creators.rate_per_video_pkr`,
  which `0142` keeps in sync only from a published, whole-number `Video` PKR rate (`0142_creator_rate_catalogue.sql:189`).
  Range labels (`amount_label`, e.g. "100k–250k") and other services (Short, Long, Dedicated) never reach search cards,
  lists, campaigns, the price filter or price sort — **FUNC-002**.
- Meilisearch filter builder (`apps/api/src/modules/creators/rules.ts`) has no `rateMinPkr`/`rateMaxPkr`: with
  `CATALOG_SEARCH_BACKEND=meilisearch` the price filter is silently ignored — **FUNC-001** (production uses PostgreSQL, so
  latent).
- No per-endpoint fuzz sweep (huge/malformed/unicode payloads for all 247 routes) was run: **Not Tested**. Covered
  partially by `app.test.ts` (malformed JSON → 400 normalized) and `security.int.test.ts`.

## 5. Integrations

| Boundary | Status | Note |
|---|---|---|
| Frontend ↔ API | Partial | load harness exercised 13 customer endpoints; browser E2E see report 02 |
| API ↔ PostgreSQL (RLS roles `mushin_app`, `mushin_worker`) | Passed | integration suite |
| API ↔ Meilisearch adapter | Passed (int tests with local Meilisearch); not used in production | |
| Supabase Auth ↔ workspace provisioning | Partial | JWKS stub; real Supabase not used |
| Paddle ↔ subscription/credits | Passed with mock + signature tests; live Blocked | |
| Email out / IMAP in (reply tokens) | Passed with mock (int tests) | |
| LLM chain | Passed with mocks | |
| YouTube Data API, Apify, Serper | Blocked (quota / paid / policy) | |
