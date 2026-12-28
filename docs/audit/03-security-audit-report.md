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

## 5. Stage 4 update (26 Dec, local branch `feat/overnight-2026-12-24`, nothing pushed)

Scope: the Stage 2 creator portal and the Stage 3 escrow marketplace, plus the generated staff role matrix. Every test
below ran on the disposable cluster `127.0.0.1:54331`; no live database, provider, email or payment was touched.

### 5.1 Findings in this stage

| ID | Severity | Status | Summary | Evidence |
|---|---|---|---|---|
| SEC-007 | Medium | **Fixed** (`c765091`) | Follows FUNC-005. Eight rate-catalogue routes declared `catalogue.review.*` (every staff role) while the database functions behind them (0142/0146/0149) allow only Admin and Super Admin: Support got **500** on three reads and a 403 on a fourth. Routes now use `catalogue.rates.read` / `catalogue.rates.manage` (Admin+, manage with two-factor); every rate method maps the database refusal to 403 | generated role matrix (staff E2E), `rates.int.test.ts` Support test |
| SEC-008 | **High** | **Fixed** (`60068ab`) | Contact masking: the look-alike folding kept one position entry per code point while its text is indexed per UTF-16 unit, so each emoji before a contact moved the mask one character early. With seven emoji, `call 0300 1234567 thanks` became `call 0300 123[phone hidden]`. Dated from Stage 2 (`96be2d5`); local branch only, never deployed | emoji test (written and percent-encoded, before a phone, email, link); confirmed against `fd0e048` |
| SEC-009 | Medium (×9) | **Fixed** (`bdf2c14`, `1393c28`, `75cd631`, `fd0e048`) | Masking differentials found by four rounds of automated review: separate host lists for text and links; overlapping matches dropped; all-or-nothing percent-decoding (a stray `%` stopped it); only hosts looked for in decoded words; one kind per word; only the first phone candidate checked; contacts split over words; non-ASCII transfer references normalised differently by the API and the database. Now: one host list, whole-text decoding with a position map, every pass on every form, overlaps merged after the kinds filter; references are ASCII with database CHECKs (0161) | `creator-portal.test.ts`, `escrow.test.ts`, `deals.int.test.ts` |
| SEC-010 | Low | Open (Proposed) | `POST /v1/creator/demographics/:id/proof` stores the image under the **caller's own** account prefix before checking the profile, so a refused request leaves an orphan file. No cross-account read or write (Creator B gets 409 and A's rows are unchanged) | `portal-flow.int.test.ts` Creator B test |
| AI-001 | Low | **Fixed** (`189825b`) | AI review audit entries had no case version: a re-run could not be told apart from the first advice | `ai-review.int.test.ts` re-run test |

### 5.2 Tenant isolation (scope 19.4)

| Case | Result | Evidence |
|---|---|---|
| Brand B and Creator B on every order route of Brand A / Creator A: `GET` and 15 actions under both `/v1/deals/:id` and `/v1/creator/deals/:id` (64 requests, bodies valid, route list read from `routes.ts` so a new action cannot be missed) | **PASS**: every answer 403/404; order status, events, deposits, disputes, reviews, open changes and postings unchanged; A still reads it | `escrow-http.int.test.ts` |
| Another creator's order messages and money; another brand's list | **PASS** | `escrow-http.int.test.ts` (Stage 3) |
| Creator B on Creator A's claim and audience routes (claim view, anchor check, codes, bio check, screenshot, OAuth start, audience save, audience proof) | **PASS**: 404 on the claim routes, 409 on audience (B has no verified account of its own); claim state, codes, proofs, attempts and A's audience rows unchanged | `portal-flow.int.test.ts` |
| Drafts, rates, portfolio, payout methods | **PASS by construction**: these routes take no id; they act on the caller's own account only | `creator-portal/index.ts`, `escrow/payouts.ts` |
| Staff roles: every route refuses every role not allowed; customer tokens and no token get 401 | **PASS**: 159 routes, 578 refusals checked | staff E2E role matrix |
| Unverified / disputed users | **PASS** (Stage 2): look-alike, impersonator and frozen-claim cases | `portal-security.int.test.ts` |
| AI output cannot change money or identity | **PASS**: the AI module has no write path; a model told to "approve" fails the schema; the creator row is byte-identical after a review | `ai-review.test.ts`, `ai-review.int.test.ts` |

### 5.3 Dependencies (`npm audit --package-lock-only`, 26 Dec)

| Lockfile | Critical | High | Moderate | Entries |
|---|---|---|---|---|
| root `package-lock.json` | 1 | 0 | 2 | `vite 8.3.0–8.3.6` (GHSA-p4f5-76q4-ffq7, dev server); `semver 7.0.0–7.8.5` ReDoS (GHSA-rfgr-cjwv-66j6) via `dependency-cruiser` (dev tooling) |
| `frontend/package-lock.json` | 1 | 1 | 1 | `vite ≤6.4.5` (same advisory); `tar ≤8.0.1` (GHSA-25mm-r35j-6hgm, install-time); `semver 6.0.0–6.3.1` |

Unchanged from SEC-002 apart from the moderate `semver` entries: every one is development or install tooling, none is
in the API or the built bundle. Upgrading `vite` / `tar` is **NEEDS APPROVAL** (owner rule); no package was changed.

**Re-run 28 Dec (`npm audit --omit=dev --json`, runtime dependencies only, lockfiles unchanged since 26 Dec):**

| Project | Exit | Critical | High | Moderate | Low | Runtime packages | Entry |
|---|---|---|---|---|---|---|---|
| root (API, worker, packages) | 1 | 0 | 0 | 1 | 0 | 148 | `semver 7.0.0–7.8.5` ReDoS (GHSA-rfgr-cjwv-66j6) via `@mushin/api` → `fastify@5.12.7` → `semver@7.8.5`; fix available |
| `frontend` | 0 | 0 | 0 | 0 | 0 | 59 | none |

The `semver` entry is in the API's runtime tree. Inferred, not tested: Fastify uses it to compare plugin version ranges
that are fixed in code, and no request text reaches it, so it is not reachable from a request. Upgrading it is a lockfile
change: **NEEDS APPROVAL**; nothing was changed.

### 5.4 AI review (scope 20.9) — the provider stays disabled (`AI_REVIEW_ENABLED=false`), no paid inference, 20.7 HF code-diff upload disabled

| Requirement | Status | Evidence |
|---|---|---|
| Routing, malformed output, missing token, timeout / 429 / 5xx, retry, circuit, daily budget | PASS | `ai-review.test.ts` (22 cases) |
| No secrets in logs, bundle or API | PASS | token only in the auth header (unit); `dist/assets/*.js` has no `hf_` token, provider host or AI env name (grep, 26 Dec build) |
| Prompt injection in bios / portfolio | PASS | evidence sent as data inside tags after the system rules; a persuaded "approve" fails the schema |
| Human approval; AI cannot approve a claim, payout, release, refund, ban or minor override | PASS | advisory only; no write path in `ai-review/index.ts`; creator row unchanged |
| Reviewer cannot change AI settings | PASS by construction | settings are environment-only; the only AI actions are `ai_review.status.read` and `ai_review.request` (role matrix) |
| Re-run keeps history; case and version association | PASS (fixed AI-001) | audit entries carry `caseVersion`; re-run test |
| Manual fallback | PASS | disabled provider, protected cases (possible minors, hidden, reserved) stay manual without a call |

### 5.5 OWASP API Top 10 changes since §3

API1 (object level): **PASS** for the marketplace and portal routes (5.2); API5 (function level): **PASS**, generated
for all 159 guarded staff routes. Other rows unchanged.

