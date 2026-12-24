# 03 — Security Audit & Vulnerability Report

Scope: static review of the whole repository plus active checks on local disposable databases and read-only requests to
the live site (headers, CORS preflight). No write, fuzz or load traffic was sent to production. Finding IDs refer to the
register (report 11).

## 1. Controls verified (Passed)

| Control | Evidence | How verified |
|---|---|---|
| Customer JWT: issuer, audience, algorithm allowlist (`RS256`, `ES256`; `none` refused) | `apps/api/src/auth/customer-token.ts:33` | code read; existing unit tests `customer-auth.test.ts` pass |
| Tenant isolation through RLS on every customer table | `wp`: 54/54 tables `relrowsecurity` | catalog query on migrated copy |
| Cross-workspace access returns 404 (no existence leak), mass-assignment refused, member cannot use owner functions, injection-shaped input treated as data | `apps/api/src/modules/security.int.test.ts` (API1, API3, API5, injection, headers) | integration suite (report 09) |
| Public `anon` role cut off from app schemas | `0001_foundation.sql:24`, `0009_creator_plane.sql:7`, `0048_public_schema_not_exposed.sql` | migration read; `anon`/`authenticated` roles absent from local DB, so the live grant state is **not** re-verified |
| Creator contacts not readable by the tenant role | no grant on `gcp.creator_contacts` to `mushin_app` | `has_table_privilege` sweep |
| Paddle webhook: HMAC-SHA256 over `ts:body`, `timingSafeEqual`, 300 s tolerance, strict header parse | `packages/integrations/src/payments/signature.ts` | code read + `payments.test.ts` |
| Webhook replay/idempotency | `unique (provider, provider_event_id)` on `platform.webhook_events` (`0005_billing.sql:63`) | migration read |
| Gmail push webhook: Google OIDC token verified (issuer list, audience) | `apps/api/src/modules/gmail/index.ts:23` | code read + `gmail-push.test.ts` |
| Daily cron endpoint: bearer secret compared with `sameSecret`, 404 on mismatch | `apps/api/src/modules/cron/index.ts:62` | code read |
| CORS: allowlist only; credentials allowed only for listed origins | `apps/api/src/http/security.ts:13` | live preflight with `Origin: https://evil.example` → no `Access-Control-Allow-Origin` |
| Security headers (site): CSP `default-src 'self'`, `frame-ancestors 'none'`, HSTS 1 y, `nosniff`, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy | `vercel.json` headers | live `curl -I https://www.mushiniq.com/` |
| Security headers (API): HSTS, `nosniff`, `DENY`, `Referrer-Policy: no-referrer` | live `curl -I .../api/health/ready` | live read-only |
| Raw SQL: only two `sql.raw` uses, both constant strings | `staff/repository.ts:35`, `staffops/catalogue-review.ts:76` | grep |
| No `dangerouslySetInnerHTML` / `innerHTML` in the SPA; staff email preview rendered in `<iframe sandbox="">` | `frontend/src/app/components/staff/EmailsPage.tsx:87` | grep |
| Outbound image fetch: https only, host allowlist, no redirects, 10 s timeout, byte cap | `apps/api/src/modules/creators/enrichment/avatar.ts` | code read |
| SSRF: no endpoint fetches a user-typed URL server-side; link-page contacts are parsed from provider results | grep of `fetch(` across `apps/api/src`, `packages/integrations/src` | static (Partial: provider actors not reviewed) |
| Rate limiting backed by the database (`platform.rate_limit_counters`), so it holds across serverless instances | migration + `customer-guard.ts` | code read |
| Append-only credit ledger, refused even for the `postgres` superuser | `ERROR: credit history cannot be changed` / `... is kept while the account exists` | active test on disposable DB (report 08) |
| Secrets: committed-source secret scan in CI and unit test (`scripts/package-source.test.ts`: "finds nothing in the committed tree at HEAD" passed) | | unit test |

## 2. Findings

| ID | Severity | Classification | Status | Summary |
|---|---|---|---|---|
| SEC-001 | Medium | Potential Risk | Partially Tested | Tenant role `mushin_app` can `SELECT` every row of `gcp.creators`, `gcp.creator_profiles`, `gcp.creator_search_documents`, `gcp.creator_links` etc. (no RLS on `gcp`). Hidden, trashed and possible-minor creators are filtered only in API SQL (`CREATOR_VISIBLE`), so one missing condition in a future query would expose them. |
| SEC-002 | High (dev machines) / Low (production) | Confirmed Vulnerability | Tested & Failed (`npm audit`) | `vite 6.4.5` — GHSA-p4f5-76q4-ffq7 (critical, dev server RCE when network-exposed); `tar 7.5.22` via `@tailwindcss/oxide` (high, install-time symlink escapes); `semver` ReDoS (moderate); `dependency-cruiser` (moderate). None ship in the production JS bundle. |
| SEC-003 | Low | Potential Risk | Tested (env names only) | Production env contains `MOCK_PADDLE_WEBHOOK_SECRET` and sandbox Paddle keys next to live keys. The schema only requires the mock secret when Paddle keys are absent; it is unused but widens the secret surface. |
| SEC-004 | Low | Potential Risk | Partially Tested | The dev API listens on all interfaces (`Server listening at http://192.168.18.5:4000`); with the Vite advisory (SEC-002) a developer machine on a shared network is reachable. |
| SEC-005 | Medium | Unexamined / Blocked | Blocked | Live Supabase API settings (which schemas PostgREST exposes, `anon`/`authenticated` grants on live) were not read: the audit rules forbid touching live Supabase. `supabase/config.toml` exposes only `public`, `graphql_public`. |
| SEC-006 | Low | Unexamined / Blocked | Blocked | Google OAuth consent screen branding (shows `yknpqhrxutxpcrlscont.supabase.co`) needs Google Cloud console access. |

No critical or high vulnerability was found in production runtime code. No IDOR was found in the paths the
integration suite covers; a full per-endpoint IDOR sweep of all 247 routes was **not** run (Not Tested).

## 3. OWASP API Security Top 10 coverage

| Item | Status | Basis |
|---|---|---|
| API1 Broken object level authorization | Partial | RLS on all `wp` tables + `security.int.test.ts` API1; staff routes use role pre-handlers (`r("…")`) |
| API2 Broken authentication | Passed (code) | JWT verification above; staff sessions + 2FA tables (`staff.step_ups`, `webauthn_*`) |
| API3 Broken object property level authorization | Partial | mass-assignment test; zod output schemas on responses (`sendOk(reply, schema, …)`) |
| API4 Unrestricted resource consumption | Partial | DB-backed rate limit; `limit` clamped to 1..1000 in search (`postgres-search.ts:89`); load test report 05 |
| API5 Broken function level authorization | Partial | API5 test; staff role checks per route |
| API6 Sensitive business flows | Partial | credit reservation under workspace lock; zero-result searches free (tests ZR-01..05) |
| API7 SSRF | Passed (static) | see table above |
| API8 Security misconfiguration | Partial | headers/CORS passed; SEC-003, SEC-005 |
| API9 Improper inventory | Passed | test-only routes not registered in production |
| API10 Unsafe consumption of APIs | Partial | provider responses parsed with zod in integrations; not fuzzed |

## 4. Privacy & compliance (dimension 22)

| Item | Status | Evidence |
|---|---|---|
| Creator contacts encrypted at rest (`value_encrypted`, AES via `DATA_ENCRYPTION_KEY`) and hashed for lookups | Passed (code) | `packages/core/src/crypto.ts`, `gcp.approach_recipient` |
| Staff inbox stores sender addresses sealed + hashed; brands' Approach replies are not stored there | Passed (code) | `0140_staff_inbox_quoted_fee.sql` (`inbox_receive` returns early for an Approach token) |
| Account erasure vs. append-only ledger | Passed | live demo removal on 16 Dec kept 197 ledger rows by design (`docs/completion/CONTINUATION_2026-12-16.md`) |
| YouTube 30-day retention job | Partial | `creator.youtube_retention` job + int tests; live run not observed |
| Protected-minor gate | Partial | enforced in API SQL + DB function `creator_is_search_eligible`; see SEC-001 |
| Error tracking / PII in logs | Partial | pino JSON logs with request IDs; no PII scan of log output was run |
