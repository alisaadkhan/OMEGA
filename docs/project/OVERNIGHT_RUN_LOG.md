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

## CP-1 — Codex unfinished-work repair — PARTIAL

FUNC-003 (E2E template had 0 search-eligible creators) is fixed. **Correction (25 Dec, CP-7):** the browser journey did
not run end to end; its main phase stopped after 84 checks (see the row below). The
break-it pass that follows it stopped once on a navigation timeout (below), so CP-1 is PARTIAL, not PASS.

| What | Change | Evidence (Verified unless marked) |
|---|---|---|
| Root cause 1 | `scripts/e2e-fixtures/catalogue.ts`: fixtures lacked `nicheMain`, `accountType`, `accountTypeConfidence` required by the search gate (0148/0150) | template rebuilt: before `22\|0` eligible |
| Root cause 2 | fixture emails used `example.com`, which `isUsableEmail` marks `invalid` (reserved domain, RFC 2606), so `hasEmail` was false | emails now `@e2e-fixtures.mushiniq.com` (no mail server; nothing is sent in test mode) |
| Result | `build-template.sh` exit 0, 154 migrations, 22 fixtures | `22\|8` eligible: BBQ Nights, Chai Corner, Code Lahore, Food Lahore, Karachi Kitchen, Lahore Bridal, Multan Music, Road Trips; Desi Bites (no contact), Small Food, Toronto Tech, Young Gamer (minor) stay hidden as the journey expects |
| Disposable DB support | `E2E_PG_PORT` (default 54330) in `build-template.sh`, `e2e-customer/{env,run}.sh`, `e2e-staff/{env,run}.sh`, `journey.mjs`, `breakit.mjs`, `run-suite.sh` | all runs tonight on `127.0.0.1:54331`; :54330 untouched |
| Safety pins | customer env: blank `APPROACH_MAILBOX_*`, `SMTP_*`, `RESEND_*` (run.sh also loads `.env`); staff env: `OUTREACH_EMAIL_MODE=test`, `NOTIFY_EMAIL_MODE=test`, same blanks, `YOUTUBE_API_CALLS=off`, PostgreSQL search | blank = unset (`packages/core/src/config.ts:64`); Node keeps exported values over `--env-file` |
| Customer journey | `E2E_PG_PORT=54331 npm run -s e2e:customer` | **Corrected 25 Dec (CP-7):** the main phase **crashed after 84 PASS** (timeout waiting for `@fxmultanmusic` in search results; it printed no summary line), so it was not 84/0. The old runner hid it (TEST-004). Log `customer-20261225-102725-1.log` |
| Break-it pass | same run | **FAIL (crash)** at `breakit.mjs:252` `nav(p, "Campaigns")`: the sidebar click left the page on `/dashboard`, heading "Campaigns" not shown within 15 s. The journey's own Campaigns navigation passed. Inferred: the click-during-first-render race the helper's comment describes; re-run in CP-7 |
| Suite exit | | 1 (break-it crash; the after-restart phase did not run) |

## CP-2 — Production stabilization (local only, nothing deployed) — PARTIAL

| Item | Change | Result (Verified) |
|---|---|---|
| PERF-004 rate limit | `app.ts` marks routes whose preHandler includes the customer guard (`onRoute`, never by path); `rate-limit/plugin.ts` skips the IP bucket for those routes when a bearer token is sent; `customer-guard.ts` charges a rejected token to the IP bucket | `rate-limit.test.ts` + `customer-auth.test.ts`: 20/20 (3 new: per-account allowance behind one IP, forged tokens still limited, public routes keep the IP limit with a token). Staff routes and `/admin/v1/auth/` unchanged |
| VAR-C05 | `understand.ts`: "youtuber(s)", "tiktoker(s)", "instagrammer(s)" also name the platform (as v2 already did) | `brain1.int.test.ts` passes as an ordinary test |
| VAR-L03 | `topic-evidence.ts`: Roman Urdu / Urdu concept names (khana, safar, warzish, …) resolve to their concept's alias list in the v1 fit check. The test brief became "khana vlogger creators" (live briefs need 3 words since a later change; the old 2-word brief now fails validation, not fit) | `brain2.int.test.ts` 31/31 |
| IDX-07b | migration **0155** (`creator_search_documents.source_changed_us bigint`, additive, nullable; Supabase mirror `20261001000155_…`, byte-identical) + repository/indexer: reconcile compares whole seconds **and** the exact source change in microseconds (kept as text, never through a JS Date). The test now stamps the change 1 µs after the indexed source change (same second, later), since stamping the bare second could date it before the creator's own last change | `indexing.int.test.ts` 14/14 three runs; with the microsecond comparison removed the test **fails** (fix proven). Rollout note: existing documents read as outdated once and are rebuilt by the next reconcile |
| TEST-001 | explicit timeouts: `gmail-push.test.ts` 30 s, `package-source.test.ts` archive 60 s | both pass |
| FUNC-001 | `service.ts` `fromIndex(…, { needsPostgres })`: with Meilisearch as backend, a price-range search is answered from the PostgreSQL projection (or refused with 503 if none is configured, charging nothing) | `price-filter-backend.int.test.ts` 3/3 |
| SEC-001 | guard test `catalogue-visibility-guard.int.test.ts`: search, name lookup and link lookup never return a hidden, possible-minor or another account's reserved creator; a visible control is found; the uploader still finds its reserved creator | 4/4. RLS or a `security_invoker` view remains a design follow-up |
| A11Y-001 | **withdrawn**: the shortlist drawer is `#0A0F24`, so `#06B6D4` text is 7.82:1 (the 24 Dec 2.43:1 assumed white) | no code change |
| UX-003 | **withdrawn**: "Try again" already calls `refetch` (`LandingBottom.tsx:41`, since 16 Nov) | no code change |
| UX-001 | OG/Twitter preview tags in `frontend/index.html`; `noindex, nofollow` (present since the first commit) kept | robots.txt + sitemap: **NEEDS APPROVAL** (opening the site to search engines is the owner's call) |
| SEC-002 | assessment only. `npm audit` incl. dev: root `vite` 8.3.3 (via vitest) critical, fix 8.3.7; `semver` moderate; frontend `vite` 6.4.5 (pinned) critical, fix 6.4.6; `tar` 7.5.22 (via `@tailwindcss/oxide`, install-time) high, fix available. Dev server binds localhost only (`server.host` unset), so the advisory needs `--host` to be reachable | **NOT APPLIED**: changes `package.json`/lockfiles and reinstalls. Commands (the audit reports every fix as non-major): root `npm audit fix` (never `--force`); `cd frontend && npm i -E vite@6.4.6 && npm audit fix`; review both lockfile diffs, then build + all tests |
| REL-001 worker | readiness facts + recommendation appended to `docs/readiness/worker-hosting.md` | nothing provisioned; host choice, variables and spend are the owner's |
| Integration suite | `vitest --project int` on 54331, 3,172 s | **94 files / 890 tests passed, 0 failed**, 43 skipped; 4 files **NOT RUN** (need Meilisearch on :7700, stopped per owner rule): `search`, `creators-api`, `worker-side`, `meilisearch.int` |
| CP-2 gates | root `tsc` (incl. tests) 0 · `tsc -p apps/api` 0 · lint 0 · boundaries 0 · unit **134 files / 888 tests passed** · frontend `tsc` 0 · frontend **25 files / 108 tests passed** (`audit-logs/cp2-checks2.log`). The first run found 1 lint + 1 boundary error in the 24 Dec load-seed script (it imported test fixtures) and 2 type errors in tests touched tonight; all fixed before the re-run | PASS |

## CP-3 — Advisory Hugging Face AI review (off by default, USD 0) — PASS (code) / BLOCKED (live activation)

Design and safety envelope: `docs/architecture/ai-review.md`.

| Item | Result (Verified) |
|---|---|
| `AiReviewProvider` interface, strict result schema (4 advisory recommendations, no decision fields), disabled provider, Hugging Face adapter (router chat completions, JSON output, temperature 0) | built; `packages/integrations/src/ai-review/` |
| Config fails closed: `AI_REVIEW_ENABLED` + `HF_TOKEN` + `AI_REVIEW_MODEL` + `AI_REVIEW_DAILY_CALLS` > 0 all required; bad token/model refused without echo | `config.test.ts` 4 new (41/41) |
| Timeouts, 1 retry, daily cap, circuit breaker, malformed output, prompt injection (`<` escaped in evidence), redaction (payout/bank/secret fields dropped; emails, long numbers, URL queries masked), token never in body/result/status | `ai-review.test.ts` 27/27 |
| Staff routes: `GET /admin/v1/ai-review/status` (Admin, CEO), `POST /admin/v1/ai-review/creators/:id` (every reviewer); minors / hidden / reserved creators never sent (`protected_case`); every request audited without evidence; creator row unchanged | `ai-review.int.test.ts` 3/3 on 54331 |
| `/_omega_` Settings → AI review: read-only status card (Admin, CEO); token shown only as Set / Not set | frontend `tsc` 0, lint 0, 108/108 |
| §20.7 code-diff upload | **stays DISABLED**: no task, route or code path exists |
| Live activation | **BLOCKED**: needs the owner's token, model choice (licence, JSON support, data terms), budget and switch. Shortcut named in code: daily cap and circuit are per API instance; a shared counter is needed before real traffic |
| Not done | the Creator Checks screen has no "Ask AI" button yet (route exists); other tasks (claim evidence, screenshots, moderation) wait for the CP-4/CP-5 screens they belong to |
| Gates | root `tsc` 0 · lint 0 · boundaries 0 (710 modules) · integrations + core unit 22 files / 188 tests · frontend 25 / 108 |

## CP-4 — Creator portal Phase 2A foundation — PARTIAL (foundation only; screens and routes not started)

Design, rules and the full not-done list: `docs/architecture/creator-identity-verification.md`.

| Item | Result (Verified) |
|---|---|
| Migration **0156** `creator` schema (accounts, claims, verification_proofs, claim_tokens, profile_drafts), additive, forced RLS; Supabase mirror `20261001000156_…` byte-identical | applied to **54331 only** (`db:migrate:test`, disposable-URL check) — not staging, not live |
| Database-enforced anti-impersonation rules (zero auto-claim, proof per method, one verified owner, anchor rule, append-only proofs, single-use 14-day tokens, no locked fields in drafts) | `creator-portal.int.test.ts` 11/11 |
| Code rules (state machine = SQL table, Tier 1 forwarded-email trap, masking, tokens, locked fields) and contact-leakage scanner (13 leak forms found, 6 false positives left alone) | `creator-portal.test.ts` 28/28. The first run found 2 scanner bugs (spaces around a literal "@", digit words not joined); fixed |
| Existing schema-wide tests with 0156 | `rls.int`, `migrate.int`, `env.int` pass (23/23 with the new files) |
| Not started | `/creator/*` screens, dual-role switcher, Creator Agreement gate, outreach claim CTA, OAuth / DM / bio-code / screenshot flows, `/_omega_` Creator Claims queue, Facebook as a 4th platform |
| Gates | root `tsc` 0 · lint 0 · boundaries 0 (714 modules) |

## CP-5 — Escrow Phase 2B foundation — PARTIAL (foundation only; no flows, rails or screens)

Design, rules and the not-done list: `docs/architecture/creator-escrow-marketplace.md`. Paddle billing and `wp.credit_ledger` untouched.

| Item | Result (Verified) |
|---|---|
| Migration **0157** `escrow` schema (policy, orders, append-only double-entry ledger via `escrow.post`, payout methods with enforced 72 h cooldown, payouts gated on a verified owner claim); Supabase mirror byte-identical | applied to **54331 only** — not staging, not live |
| Database money rules (zero-sum postings, idempotency, single-use references, no negative holds, immutable orders, lifecycle with money checks, safe payouts only) | `escrow.int.test.ts` 9/9 |
| Code: BigInt split, PKR parsing, lifecycle = SQL table, balanced posting builders, `ManualVerifiedRailAdapter` | `escrow.test.ts` 19/19 (first run: 1 wrong expected sign in my test, fixed) |
| Test harness | `resetTables` now also empties `creator` and `escrow` and re-seeds the escrow policy row |
| Schema-wide tests with 0156 + 0157 | `rls.int`, `migrate.int`, `env.int` + CP-3/4/5 int files: 6 files / 32 tests pass |
| Owner decisions | commission rate (unset; orders need it), tax basis, clearance window |
| Gates | root `tsc` 0 · lint 0 · boundaries 0 (720 modules) |

## CP-6 — `/_omega_` admin console readiness audit — PASS (audit) / NOT STARTED (marketplace operator screens)

Report: `docs/audit/admin-console-readiness.md` (inventory vs §21.1, wiring, configuration integrity, 59-action role matrix, browser evidence, acceptance).

| Item | Result (Verified) |
|---|---|
| Wiring (static) | 99 console calls, 135 routes, **0** calls without a route, **0** unguarded non-sign-in routes, 1 unused permission (`staff.security.read`, removal needs owner OK) |
| Staff browser suite (54331) | run 1: 60/2 — **FUNC-005** found: Support got HTTP 500 on `GET /admin/v1/catalogue/creators/:id/rates` · fixed in `approach/rates.ts` (42501 → 403) + new int test (`rates.int.test.ts` 14/14) · run 3 crashed at sign-in on a Cloudflare Turnstile timeout (network, not code) · run 4: 61/1, contact-add check was a harness race (list reloads ~0.4 s after the confirmation), fixed in `scripts/e2e-staff/journey.mjs` · **run 5: 62 pass / 0 fail** |
| Not covered in the browser | Admin (non-CEO) persona, provider pause/resume, job retry/cancel, suspension, removal requests, YouTube Creators, Rate Questions, Creator Inbox (integration tests only); all Phase 2A/2B screens (not built) |
## CP-7 — Full-system verification and load (local, disposable 54331 only) — PARTIAL

The 54331 cluster had stopped during the first CP-7 chain (its load, E2E and integration steps failed to connect); it
was restarted with a log file (`audit-logs/pg-54331.log`) and the whole chain re-run. Logs are in `audit-logs/` (outside the repository).

| Check | Command | Exit | Result (Verified) |
|---|---|---|---|
| Root typecheck | `npx tsc --noEmit -p tsconfig.json` | 0 | covers `scripts/**/*.ts` |
| Lint | `npm run -s lint` | 0 | first run 1: 8 errors, all in the two new `scripts/docs/*.mjs` (Node globals); fixed. Re-run after the E2E edits: 0 (43 s) |
| Boundaries | `npm run -s boundaries` | 0 | 722 modules, 3,076 dependencies, 0 violations |
| Unit | `npx vitest run --project unit` | 0 | 137 files, 966 tests. First run: 1 timeout (`auth/customer-auth.test.ts`, 5,072 ms under parallel load, 3.6 s alone) → explicit 20 s limit (TEST-001 class) |
| Integration, PostgreSQL-only search | migrate `mushin_test_overnight`, then `npx vitest run --project int` without the 4 Meilisearch files | 0 | 99 files passed, 6 skipped (105); 921 tests passed, 14 skipped; 3,515 s. NOT RUN: `creators-api.int`, `search.int`, `worker-side.int`, `meilisearch.int` (Meilisearch stays stopped). The 6 skipped files skip themselves (live-provider tests need paid keys; inferred from their guards) |
| Frontend | `cd frontend && npx tsc --noEmit && npx vitest run` | 0 / 0 | 25 files, 108 tests |
| Frontend build | `NODE_ENV=production npx vite build` | 0 | main chunk 798.58 kB (gzip 238.01 kB), identical to 24 Dec; StaffPortal +2.75 kB (AI review card). A plain `npx vite build` here makes a development bundle (1,130.67 kB): **PERF-005**, owner check |
| Dependency audit | `npm audit --omit=dev` (root, frontend) | 1 / 0 | root: 1 moderate (`semver` via fastify); frontend: 0. Unchanged from GATE-0 |
| Load stages | `scripts/stress-test.ts --stages 10,50,100,250` on `mushin_load` | 0 | 0% 5xx at every stage; p95 41 / 48 / 951 / 5,032 ms; flat near 65-70 req/s (PERF-001); 422 charged spends |
| Search race | same script | 0 | 20 parallel new searches, 1,000 credits: 8 paid, 12 refused, 948 spent, 0 negative lots: PASS |
| Approach race | same script, loopback test mailbox | 0 | 20 parallel Approaches to one creator: 1 thread (201), rest 409, charged once (100): PASS |
| Customer E2E run 3 | `npm run -s e2e:customer` | 0 (false) | main **crashed after 82 PASS** at the retired contact-reveal step (TEST-005); break-it crashed at SEC-9 after 31 checks; after-restart 54/0 (phone a11y now clean). The runner hid both crashes: **TEST-004** |
| Customer E2E run 4 | same, with the runner fix | 1 | main crashed after 82 PASS (TEST-005, same step); break-it 50 PASS / 1 FAIL (UPL-3 looked for the creator name as a button; the card shows it as text since 13 Dec; check fixed), nav retry needed twice for Campaigns (TEST-003); after-restart 54/0 |
| Customer E2E run 5 | same | 1 | main crashed after 82 PASS (TEST-005); break-it **51/0**, no nav retries; after-restart **54/0**. Journey step rewritten to check the retired reveal |
| Customer E2E run 6 | same, reveal step rewritten | 1 | main passed the reveal checks, then crashed at the next retired step, "Reach out" (replaced by Approach on 6 Dec; TEST-005, rewritten); break-it crashed at sign-up AUTH-1 (no "Create account" button within 30 s; passed in run 5; inferred cause: the real Turnstile script, TEST-006); after-restart 54/0 |
| Customer E2E run 7 | same, Approach step and sign-up wait | 1 | main: the Approach check passed (campaign list, "Sending costs 250 credits"), then the next step could not find the sidebar: the Approach dialog stays open after Escape (UX-A11Y-01); break-it 50 PASS / 1 FAIL: CRD-3 assumed every search costs 50 (random 50-200 since 7 Dec; one search cost 82; TEST-007, fixed); sign-up passed; after-restart 54/0 |
| Customer E2E run 8 | same, dialog closed by its button, CRD-3 reads the ledger | 1 | main: Approach passed; the upload worked ("Added", "Not a creator link", 200 credits) but the step waited for a "Done" button, which became "See your creators" on 13 Dec, so the dialog stayed open (1 FAIL), then the sidebar was hidden (crash at Support; TEST-005, fixed); break-it **51/0**; after-restart **54/0** |
| Static check | every literal button, heading, label and text the journey looks for, compared with `frontend/src` | — | after the upload step: no stale label left (the 5 not found are names the test creates or absence checks); earlier ones already passed tonight |
| Customer E2E run 9 | same, upload dialog closed by "See your creators" | 1 | main: uploads, support, privacy passed; 1 FAIL: isolation compared the outsider's search total with the owner's first search, taken before discovery and uploads changed the catalogue (check printed no numbers; rewritten to compare at the same moment and print them); then crashed at the pricing cards: the journey still expected the rupee-era cards and feature keys, replaced by the owner's 7 Dec table (`1bc1463`, 0123: USD, six rows, plans Starter/Growth/Agency, annual on); rewritten from the server's entitlements (TEST-005); break-it **51/0**; after-restart **54/0** |
| Customer E2E run 10 | same, pricing and isolation checks rewritten | 1 | main crashed after 13 checks: `/free-trial` stayed on "Checking your sign-in..." for 15 s although `/v1/me` answered 200 in 29 ms; no console error, no API error, 10.5 GB RAM free (**TEST-008**, cause unknown; passed in runs 3 to 9). Everything after it cascaded: break-it 49/3 (SEC-9 and SRCH-4 need the plan main buys; CRD-1 counted ledger rows: one search paid from two lots, **not a double charge**: each of 5 reservations spent exactly what it reserved, 679 in all; TEST-007, fixed), after-restart crashed (needs main's lists) |
| Customer E2E run 11 | same, CRD-1 counts reservations, trial stall diagnostics | 1 | no trial stall this time; main reached the plan upgrade: 2 FAIL (isolation: the outsider had spent its trial credits, 402; Starter "outreach refused": Starter has 40 Approach emails since 7 Dec) and a crash (a reload stayed on `/dashboard/campaigns`, which has no greeting, since clean addresses on 8 Dec); all rewritten, plus two later stale checks found by reading ahead (Agency allowance 500, not 2,000; sign-out check expected `#/login`); break-it **51/0**; after-restart **54/0** |
| Customer E2E run 12 | same | 1 | **main finished for the first time since about 6 Dec: 126 PASS / 1 FAIL**; break-it **51/0**; after-restart **54/0**. The one FAIL is a test artifact: sign-out worked (`POST /auth/v1/logout?scope=global` 204), but `pageAs` writes the session back on every page load (`journey.mjs:89`, `addInitScript`), so the next visit to `/dashboard` was signed in again; the check now reads the browser storage, as the account-deletion check does |
| **Customer E2E run 13** | same, sign-out check reads storage | **0** | **PASS: main 127/0, break-it 51/0, after-restart 54/0 = 232 PASS / 0 FAIL**; no nav retry, no sign-up or trial stall (label `customer-20261225-221514-1`, log `audit-logs/cp7-e2e-customer-13.log`). Desktop 1440×950 plus the phone-size checks in after-restart (axe WCAG 2.2 A/AA) |
| Staff E2E | `npm run -s e2e:staff` | 0 | **62 PASS / 0 FAIL** (label `staff-20261225-222818-1`, log `audit-logs/cp7-e2e-staff.log`) |

**Why PARTIAL, not PASS:** the 4 integration files that need Meilisearch were not run (Meilisearch stays stopped), the brief's "full integration suite" is therefore not complete; TEST-008 (one sign-in check stall in 13 runs) has no cause yet; PERF-005 needs the owner to check the build environment. The customer suite took 13 runs because its main phase had been stopping unseen since about 6 Dec (TEST-004, TEST-005).

Fixed in CP-7 (local): TEST-002 (load races exercise money), TEST-004 (runner exit codes), the `customer-auth` unit timeout,
the sign-in divider contrast on phones (`Login.tsx`, `Signup.tsx`: 2.63:1 → about 4.8:1), E2E fixtures kept as staff-classified
so the worker reassessment does not reset them, an E2E owner top-up before discovery (random search prices), the break-it
upload button text, and a logged nav retry for TEST-003 (open: cause unknown; no retry needed in any break-it pass that finished: runs 5 and 7 to 13). Then TEST-005
(journey steps for retired or redesigned features rewritten to check today's behaviour: contact reveal, Reach out → Approach,
upload dialog, USD pricing cards, Starter outreach allowance, isolation search, clean addresses, sign-out), TEST-006 (sign-up
waits for the Turnstile check and logs what it saw), TEST-007 (credit checks follow random prices and two-lot charges; the
ledger itself was verified correct). Recorded, not fixed: TEST-008, UX-A11Y-01, PERF-005.

## CP-8 — Project documentation package (after code stopped changing) — PARTIAL

Written after the CP-7 commit `6be31e6`; no product code changed in CP-8. Everything is in `docs/project-documentation/`.

| Item | Result (Verified unless marked) |
|---|---|
| Register | `00-documentation-index.md`: 43 documents with their status: 19 Linked (existing `docs/audit/`, `docs/architecture/`, `docs/roles/`, `docs/completion/` files, not copied), 16 Created (4 of them also link existing files), 5 Partial, 3 Generated |
| Written documents | 18 Markdown files (the index included; 19 and 32 are generated, below): charter, vision and scope, business case, feasibility, stakeholders, assumptions, risk register (RISK-01..12), glossary, SRS (FR-01..34 and NFRs, each with a status: Built, Foundation, Not built), traceability matrix, architecture, database design, security and access, threat model (T1..T16), privacy, performance plan, gap report; each with ID, version, status and revision history |
| Generated reference | `scripts/docs/generate-reference-docs.mjs` against the migrated disposable database (0157): data dictionary for 7 schemas, 127 tables, 1,369 columns (constraints in full); route inventory, 249 routes; environment variables, 161 names, values never read |
| Diagrams | 13 editable sources in `diagrams/` (12 Mermaid `.mmd`, 1 PlantUML `.puml`): C4 context and containers, deployment, modules, 4 ERDs, catalogue search sequence, escrow and claim state machines, data flow, use cases. **Rendering BLOCKED**: no Mermaid, PlantUML or pandoc renderer installed, none installed (no unapproved packages) |
| PDFs | `scripts/docs/render-pdfs.mjs` (local Chrome via `playwright-core`): 14 PDFs in `pdf/`, exit 0; the complete edition holds 27 documents; diagrams appear as source text with a BLOCKED note |
| Visual QA | Done in Chrome's PDF viewer (screenshots read page by page): 9 pages across 4 PDFs. Found and fixed: unfilled placeholders, constraints cut at 220 characters, narrow columns splitting short words. Not every page was inspected (`pdf/README.md`) |
| Links | every repository path cited in backticks in the package resolves: 181 checked, 0 missing |
| Honesty rules | unbuilt and blocked items are marked Foundation, Not built, BLOCKED or NOT RUN in the SRS and traceability matrix; 8 contradictions between older documents and the repository are listed for the owner (C-1..C-8), not silently resolved |

**Why PARTIAL:** diagrams are not drawn (renderer BLOCKED), visual QA covered sample pages only, and the owner has not
reviewed the drafts (every document is "Draft for owner review").

## Checkpoint status

| Checkpoint | Status | Commit |
|---|---|---|
| GATE-0 | PASS | `3abb421` |
| CP-1 | PARTIAL (E2E break-it phase crashed; main phase also crashed, unseen: corrected in CP-7) | `31d71e3` (local, not pushed) |
| CP-2 | PARTIAL (robots/sitemap + dependency upgrades need approval; 4 Meilisearch files NOT RUN) | `14a72af` (local, not pushed) |
| CP-3 | PASS (code) / BLOCKED (live activation) | `68371ff` (local, not pushed) |
| CP-4 | PARTIAL (foundation: 0156 + rules + 39 tests; screens/routes not started) | `b9e0cb5` (local, not pushed) |
| CP-5 | PARTIAL (foundation: 0157 + rules + 28 tests; no flows/rails/screens) | `95f9003` (local, not pushed) |
| CP-6 | PASS (audit; staff suite 62/0 after FUNC-005 fix) / NOT STARTED (marketplace operator screens) | `6b6b217` (local, not pushed) |
| CP-7 | PARTIAL: every check that ran passes (customer E2E 232/0, staff 62/0, unit 966, integration 921, races, lint, types, boundaries); NOT RUN: 4 Meilisearch integration files; open: TEST-008 (one unexplained sign-in stall), PERF-005 (build mode, owner check) | `6be31e6` (local, not pushed) |
| CP-8 | PARTIAL: package, generated reference, 13 diagram sources, 14 PDFs written and checked; diagram rendering BLOCKED; owner review pending | the commit after `6be31e6` (local, not pushed) |

## Task 1 (25 Dec, after CP-8) — evidence closure, CP-4/CP-5 backend audit, TEST-008, UX-A11Y-01 — PASS (fixes and checks) / evidence only for the rest

Scope set by the PM: Task 1 only (no CP-4 / CP-5 screens, no CP-8 documents or PDFs). Local only: no push, no deploy,
no live database read or write in this task, no paid calls. Database work on the disposable cluster `127.0.0.1:54331`.

### T1.1 Commits on the branch (`git log --oneline --shortstat ac624ba..feat/overnight-2026-12-24`, exit 0)

```
67a048c CP-8: project documentation package (docs/project-documentation)
 59 files changed, 5392 insertions(+), 3 deletions(-)
6be31e6 CP-7: full-system verification and load (local, disposable 54331 only)
 11 files changed, 379 insertions(+), 93 deletions(-)
6b6b217 CP-6: staff console readiness audit; fix Support's 500 on the rate catalogue
 4 files changed, 191 insertions(+), 2 deletions(-)
95f9003 CP-5: escrow Phase 2B foundation (schema, money rules, tests; no flows or screens)
 9 files changed, 1182 insertions(+)
b9e0cb5 CP-4: creator portal Phase 2A foundation (schema, rules, tests; no screens)
 8 files changed, 910 insertions(+), 1 deletion(-)
68371ff CP-3: advisory Hugging Face AI review, off by default (USD 0)
 16 files changed, 962 insertions(+), 3 deletions(-)
14a72af CP-2: production stabilisation (local only)
 22 files changed, 400 insertions(+), 52 deletions(-)
31d71e3 CP-1: make the E2E template searchable and the E2E port configurable
 8 files changed, 38 insertions(+), 18 deletions(-)
3abb421 GATE-0: baseline closure, Codex completion matrix, overnight run log
 3 files changed, 175 insertions(+)
```

Forbidden-path check: the 136 distinct paths of all 9 commits (`git log --name-only --format= ac624ba..feat/overnight-2026-12-24 | sort -u`)
against `(^|/)\.env`, `secret`, `\.crt$`, `^eval-data/`, `Bundle/`, `live-order\.test`, `smtp\.test`, `EXECUTION_STATUS`,
`A_EXECUTIVE_SUMMARY`, `reconciled-documentation`, `\.dump$`, `^DOCUMENTATION/`, `^research/`, `^tmp/`, `migrate-local\.ts`,
`run-local-worker`, `Mega_Prompt`, `Master_Prompt`, `^design/`, `logo`: no match.

### T1.2 Secret / PII scan of the branch diff (values never printed)

Script `scan-diff.mjs` (job temp folder) over the added lines of `git diff -U0 ac624ba..feat/overnight-2026-12-24`:
`scanned 9617 added lines; 30 matches; binary files not text-scanned: 14` (the 14 PDFs, rendered from the scanned Markdown).
Every match, classified with the value masked:

| file:line | pattern | what it is |
|---|---|---|
| `apps/api/src/modules/ai-review/ai-review.int.test.ts:72`, `:81` | email | made-up address in a test bio (proves it is never sent to the model) |
| `apps/api/src/modules/approach/rates.int.test.ts:93` | email | test staff user inserted into the disposable database |
| `apps/api/src/modules/creator-portal/claim-state.ts:41` | email | doc comment example (`b***@g***.com` masking) |
| `apps/api/src/modules/creator-portal/creator-portal.int.test.ts:116` | email | test claim token row |
| `apps/api/src/modules/creator-portal/creator-portal.test.ts:38`, `:39`, `:40`, `:41`, `:43`, `:46`, `:47`, `:67`, `:91` | email | made-up addresses for Tier 1 and masking tests |
| `apps/api/src/modules/creator-portal/creator-portal.test.ts:62`, `:64`, `:91` | pk-phone | made-up numbers for the contact-leakage tests |
| `packages/integrations/src/ai-review/ai-review.test.ts:5` | hf-token, assigned-secret-literal | a fake test token (masked: `<hf_ token len34 distinctChars9 looks-fake>`) |
| `packages/integrations/src/ai-review/ai-review.test.ts:207`, `:215` | email, pk-phone | made-up contact in a test bio (proves masking) |
| `scripts/stress-test.ts:220` (committed line) | email | contact of the "Loadtest Race Creator" fixture on `e2e-fixtures.mushiniq.com`, used only in the disposable `mushin_load` database |
| `docs/project/OVERNIGHT_RUN_LOG.md:34` | db-url-with-password | the literal placeholder `postgres://user:pass@` describing the GATE-0 scan pattern |
| `docs/audit/codex-work-completion-matrix.md:15` | email | `@example.invalid` placeholder (reserved domain) |
| `docs/completion/CONTINUATION_2026-12-16.md:10` | email | **the owner's own personal address** (CEO account) in Codex's log, committed in GATE-0. The same address is the git author of every commit and was already in 6 tracked files at `ac624ba`; not a third party's data, but it is personal data in a document |
| `docs/project-documentation/32-environment-variables.md:111`, `:112` (×2), `:168` | email | company addresses (`saad@`, `alerts@mail.`, `outreach@mail.` on `mushiniq.com`) copied from `packages/core/src/config-schema.ts` comments (already tracked at `ac624ba`, 4 files) |

No token, key, JWT, private key, real database password or real phone number found.

### T1.3 Would a push of `feat/overnight-2026-12-24` deploy anything?

- `.github/workflows/ci.yml` (the only workflow): `on: push` / `pull_request` (all branches). Its steps only check;
  `grep -nE "check-bundle|deploy|vercel|secrets\."` finds no deploy step, no `vercel` and no `secrets.` use, only line 67
  `run: node --import tsx scripts/check-bundle-secrets.ts frontend/dist` (a scan of the built bundle). Its services are
  disposable (`TEST_DATABASE_URL: postgres://postgres@localhost:5432/mushin_test`, `MEILI_MASTER_KEY: ci-only-master-key-not-a-secret`,
  commented at line 37 as not secrets). So a push runs CI, which touches nothing live.
- `vercel.json` keys: `$schema, regions, crons, services, rewrites, headers`; no `git` key, so no
  `git.deploymentEnabled` setting. `.vercel/` is not tracked.
- Whether the Vercel project is connected to the GitHub repository is a Vercel dashboard setting, **not visible in the
  repository** and not checked in this task (no Vercel access). Recorded, not re-verified: the 24 Dec handoff note says
  "Production on Vercel is deployed by CLI (`vercel --prod`, no git meta); last prod deploy 14 Dec. Git push does NOT
  deploy this branch."; register MAINT-001 says "Production deploys by CLI from a laptop; CI runs unverified". The same
  note records that a Preview environment exists with some variables set (it lacks `DATABASE_SSL_CA_FILE`); which
  database its variables point at is not verified. **If** the Git integration is connected, Vercel's default builds a
  Preview for every pushed branch with those Preview variables. So the answer is: **probably not, but unproven**.
  Before a push: check Vercel → Project → Settings → Git, or add `"git": { "deploymentEnabled": { "feat/*": false } }`
  to `vercel.json` (proposal only; not changed).

### T1.4 Migrations 0154–0157

| # | File | Supabase mirror (byte-identical, `cmp`) | Lines |
|---|---|---|---|
| 0154 | `packages/db/migrations/0154_fix_rate_inquiry_claim_conflict.sql` | `supabase/migrations/20261001000154_fix_rate_inquiry_claim_conflict.sql` | 45 |
| 0155 | `packages/db/migrations/0155_search_document_source_time.sql` | `supabase/migrations/20261001000155_search_document_source_time.sql` | 5 |
| 0156 | `packages/db/migrations/0156_creator_portal_foundation.sql` | `supabase/migrations/20261001000156_creator_portal_foundation.sql` | 211 |
| 0157 | `packages/db/migrations/0157_escrow_foundation.sql` | `supabase/migrations/20261001000157_escrow_foundation.sql` | 330 |

- **0154** (first committed `8d94c8f`, 24 Dec; on live): `create or replace function platform.rate_inquiry_claim_selected(uuid[], text[], boolean)`
  (`on conflict on constraint rate_inquiries_creator_id_key`), `revoke all … from public`,
  `grant execute … to mushin_app, mushin_worker`. Alters an existing **function** only; no table, enum or RLS change.
- **0155** (CP-2): `alter table gcp.creator_search_documents add column if not exists source_changed_us bigint;` —
  the **only change to an existing table** in 0155–0157: additive, nullable, no default, no index, no RLS change.
- **0156** (CP-4): new schema `creator`; 5 new tables (`accounts`, `claims`, `verification_proofs`, `claim_tokens`,
  `profile_drafts`), 5 functions, 3 triggers, 4 indexes, RLS enabled and forced on all 5, 8 policies, grants to
  `mushin_app` / `mushin_worker`. Foreign keys **to** existing tables (`wp.users`, `gcp.creator_profiles`,
  `staff.staff_users`), all `on delete no action`: nothing is altered, but once rows exist those parent rows cannot be
  deleted while referenced.
- **0157** (CP-5): new schema `escrow`; 6 new tables (`policy_settings` seeded with one row, `orders`,
  `ledger_postings`, `ledger_entries`, `payout_methods`, `payouts`), 7 functions (one `alter function … security definer`
  on the new `escrow.post`), 7 triggers, 6 indexes, RLS enabled and forced on all 6, 6 worker policies plus 3 owner
  policies created by a `do $$` block for `current_user`. Foreign keys to existing `wp.workspaces`, `gcp.creators`,
  `staff.staff_users` (`no action`), and to the new `creator.accounts`.
- No `create type` / `alter type` (no enums: statuses are `text` + `check`), no change to any existing policy.
- Check used: `grep -nE "^\s*(alter|drop|create policy|create type|alter type|comment on)" 0155_*.sql 0156_*.sql 0157_*.sql | grep -vE "(creator|escrow)\."`
  → one line, the 0155 `alter table` above.

**Evidence that live is at 0154** (no live query in this task): the last live read is a read-only Supabase CLI query
(`supabase db query --remote --read-only … "select name, left(checksum,16) c16, applied_at from platform.schema_migrations order by name desc limit 2"`)
run 2026-12-24 15:22:52 UTC, right after the owner-approved apply; its output (tool result 15:23:01 UTC):

```
name,c16,applied_at
0154_fix_rate_inquiry_claim_conflict.sql,4cf8afc1c7e23d81,2026-12-24 15:22:36.824398+00
0153_rate_labels_followups.sql,ceeb78bbe3976008,2026-12-16 14:00:31.158111+00
has_fix,src_md5,app_exec,worker_exec,inquiries
true,09c35087970d83fdecc9689f46375b65,true,true,288
```

No live query or write has been made since: the session transcript has 5 `supabase … --remote` commands, the last at
2026-12-24T15:22:52Z (the one above). Limit: anything another person or session applied after 24 Dec 15:23 UTC would
not show here; a fresh read-only check needs the owner's OK.

### T1.5 CP-1 Codex matrix counts (`docs/audit/codex-work-completion-matrix.md`)

The matrix uses the run's status vocabulary, not complete / repaired / deferred / blocked. Exact counts:

- Section 2 (Codex's own open checklist, 6 rows): 5 `PASS`, 1 `NEEDS APPROVAL` (deploy the 16 Dec work).
- Section 3 (feature by feature, 11 rows): 7 `PASS` (2 of them "PASS (int tests)"), 3 `PARTIAL`, 1 `NOT APPLICABLE now`.

Mapped to the PM's words (Verified from the matrix text):

| Bucket | Count | Items |
|---|---|---|
| Complete | 7 features + 5 checklist items | the `PASS` rows |
| Repaired tonight | 1 | FUNC-003 E2E catalogue (CP-1); plus 0154 earlier on 24 Dec (owner-approved) |
| Deferred | 2 | FUNC-002 range labels on cards/lists/campaigns (`98f209e`, PARTIAL); live YouTube discovery needs a worker (`e5067ed`/`a1f3207`, PARTIAL, REL-001) |
| Blocked | 1 | Google OAuth consent screen shows the Supabase domain (`1955760`, BLOCKED: Google Cloud console) |
| Remaining (needs approval) | 1 | deploy the 16 Dec work (Preview first) |

### T1.6 CP-2 status now (`14a72af`, checked against the tree 25 Dec)

| Item | Status | Evidence |
|---|---|---|
| (a) Signed-in requests and the per-IP limit (PERF-004) | FIXED locally, not deployed | Routes whose preHandler has the customer guard (marked in `app.ts` `onRoute`) skip the IP bucket when a bearer token is sent and use the per-user bucket; a rejected token is charged to the IP bucket; public routes keep the IP limit. Counters are in PostgreSQL by default (`server.ts:96-101`; memory only when `RATE_LIMIT_STORE=memory`). Tests: `rate-limit.test.ts:99` "gives each signed-in account its own allowance on guarded routes", `:108` "charges forged tokens to the address, so they cannot flood a guarded route", `:116` "keeps the address limit on public routes even when a token is sent"; `customer-auth.test.ts:114` "rate-limits per user" |
| (b) The 3 PG-only `it.fails` search defects | FIXED locally; no `it.fails` left that is switched on | VAR-C05: `brain1.int.test.ts:268` `knownDefects = new Set<string>([])` (was `["VAR-C05"]`). VAR-L03: `brain2.int.test.ts` `it.fails` → `it` (31/31). IDX-07b: `indexing.int.test.ts` `it.fails` → `it`, needs migration 0155 (local only). `grep -rn "it\.fails"` finds only the switch at `brain1.int.test.ts:270`, with the empty set |
| (c) The 2 flaky unit tests (TEST-001) | FIXED with explicit timeouts | `apps/api/src/modules/gmail/gmail-push.test.ts:43` `}, 30_000);` and `scripts/package-source.test.ts:44,57` `}, 60_000);`; CP-7 added `apps/api/src/auth/customer-auth.test.ts:103` `}, 20_000);`. CP-7 unit run 966/966 |
| (d) Background worker (REL-001) | RECOMMENDATION only, nothing provisioned | `docs/readiness/worker-hosting.md` (CP-2 appendix); host, variables and spend are the owner's |

### T1.7 CP-3 status now (`68371ff`)

- Off by default: `packages/core/src/config-schema.ts:256` `AI_REVIEW_ENABLED: z.enum(["true", "false"]).default("false")`,
  `:261` `AI_REVIEW_DAILY_CALLS … .default(0)`; `HF_TOKEN` and `AI_REVIEW_MODEL` optional with shape checks (`:257-258`).
- `HF_TOKEN` is server-only: the only files that name it are `packages/core/src/config-schema.ts`, `config.ts`,
  `config.test.ts` and `apps/api/src/server.ts`; no `VITE_` variable for it or for any `AI_REVIEW_*` exists, so the
  browser bundle cannot receive it (CI also runs `check-bundle-secrets.ts` on `frontend/dist`).
- Access-control tests (`apps/api/src/modules/ai-review/ai-review.int.test.ts`, 3/3 on 54331):
  `:47` "permission matrix: status for Admin and Super Admin, requests for every reviewer, nothing without a staff token";
  `:69` "an enabled provider gives advice tied to the case, audits it without the evidence, and changes nothing on the creator";
  `:93` "possible minors, hidden creators and reserved creators are never sent to the model".
- Prompt-injection and data tests (`packages/integrations/src/ai-review/ai-review.test.ts`, 27/27), describe
  "prompt injection and data minimisation": `:181` "evidence that gives orders is sent as data inside the evidence
  tags, after the system rules"; `:197` "a model persuaded to 'approve' cannot: the answer fails the schema and the
  case stays manual"; `:202` "payout, bank and secret fields are never sent; emails, phone numbers and URL query strings
  are masked"; `:225` "the token appears only in the authorization header, never in the request body or any result".
- Off-switch tests: `ai-review.test.ts:37` "the default config gives the disabled provider, which keeps every case
  manual and calls nothing", `:44` "a token and model without the switch stay disabled; the status says configured,
  never the value"; `config.test.ts:418` "is off by default, with no token, model or call budget", `:421` "a token and
  model alone do not turn it on; the switch and a daily cap above 0 are both needed", `:428`, `:433` "a refused token
  is never echoed in the error".
- §20.7 code-diff upload: no task, route or code path exists (DISABLED).

### T1.8 CP-7 test results, raw lines (before Task 1)

```
audit-logs/cp7-e2e-customer-13.log
{"label":"customer-20261225-221514-1","phase":"main","passed":127,"failed":0}
{"label":"customer-20261225-221514-1","passed":51,"failed":0,"navRetries":[]}
{"label":"customer-20261225-221514-1","phase":"after-restart","passed":54,"failed":0}
e2e-customer-exit=0
audit-logs/cp7-e2e-staff.log
{"label":"staff-20261225-222818-1","passed":62,"failed":0}
e2e-staff-exit=0
audit-logs/cp7-unit.log
 Test Files  137 passed (137)
      Tests  966 passed (966)
unit-exit=0
audit-logs/cp7-int.log
 Test Files  99 passed | 6 skipped (105)
      Tests  921 passed | 14 skipped (935)
int-exit=0
```

127 + 51 + 54 = 232 customer checks. The 4 Meilisearch integration files were not run (NOT RUN, Meilisearch stopped
per owner rule). Load races: T1.12.

### T1.9 CP-4 / CP-5 backend reality audit (read-only, `b9e0cb5` and `95f9003`)

Requirement source: `MUSHIN_Creator_Marketplace_Complete_Execution_Mega_Prompt.pdf` (repository root, untracked), Parts B,
C, D and §7–§9. Labels: `CODED + TESTED` (code and a test that fails if it breaks), `CODED UNTESTED`, `STUB`, `MISSING`.
No HTTP route, worker job or screen imports either module yet (`grep` for importers outside the two folders: none).

| # | Requirement (spec ref) | Status | Where |
|---|---|---|---|
| 1 | Zero auto-claim; new claims start unverified (B.1.1) | CODED + TESTED | `0156` `claims_guard` + `claim_transition_allowed`; `creator-portal.int.test.ts:48` |
| 2 | 8-state progressive machine `unverified … suspended` incl. `linked_pending`, `auto_verified_via_anchor`, `disputed_claim` (B.2) | CODED + TESTED | `claim-state.ts:8-30`; `0156:99-114`; int `:41` (all 64 pairs), unit `:8-21` |
| 3 | Private data only for verified owners; email masking `b***@g***.com` (B.1.2) | CODED + TESTED (rules + RLS) | `claim-state.ts:39-50`; unit `:23`, `:45`; RLS int `:155`. No route returns data yet |
| 4 | Forwarded-email trap: instant Tier 1 only for the exact provider-verified address, constant-time compare (B.1.4, §8) | CODED + TESTED | `claim-state.ts:66-74` `tier1Decision` (`timingSafeEqual`); unit `:37` |
| 5 | Security email to the original address on a mismatched claim (B.1.4) | MISSING (partly built): the decision returns `notifyOriginalAddress: true` on a mismatch (unit `:37`); nothing sends the email | `claim-state.ts:66,74` |
| 6 | One verified owner per profile; second claimant disputed (B.1.5, edge 6) | CODED + TESTED | `0156:50-51` unique index; int `:73` |
| 7 | Canonical platform-ID / parody-handle matching for claims (B.1.5) | MISSING (only `platform_account_id` stored on proofs) | `0156:59` |
| 8 | `relationship` owner / authorized_manager (B.1.6) | CODED UNTESTED (column + check; identity change refused, int `:70`; no manager flow) | `0156:37` |
| 9 | Dual role on one identity + role switcher (B.1.6, C.1) | MISSING (schema allows: `creator.accounts.user_id` → `wp.users`; no API) | `0156:22-30` |
| 10 | Extra account needs a verified anchor; anchor never locked (B.2) | CODED + TESTED | int `:48`, unit `:14` |
| 11 | Verified only with a proof receipt of the same method; method fixed after verification | CODED + TESTED | `0156:54-69`; int `:55` |
| 12 | Tier 1 email + single-use claim token (B.3.1, C.2) | CODED + TESTED (decision + token use) | `claim-state.ts:54-59`; `0156:72-84`, `consume_claim_token`; int `:122`, `:133`; unit `:29` |
| 13 | `creator_claim_tokens`: SHA-256 hashed, single-use, ≤ 14 days (C.2, D.2) | CODED + TESTED | `0156:72-84` (`token_hash` 32 bytes, `expires_at <= created_at + 14 days`, `used_at`) |
| 14 | Claim tokens: `attempt_count`, `revoked_at`, rate limiting (D.2, §8) | MISSING | columns not in `0156`; no route to rate-limit |
| 15 | Tier 2 read-only OAuth `SocialVerificationAdapter`, token discard (B.3.2) | MISSING (only the proof rule: OAuth proof needs platform id + subject hash, `0156:68`) | — |
| 16 | Tier 3A Anchor-and-Link auto-verification (B.3.3, edge 2) | CODED + TESTED for the database rule (verified anchor of the same creator + evidence URL, int `:83`); the link scanner / agency-hub check is MISSING | `0156:47`, `:62-65` |
| 17 | Tier 3B DM code, Tier 3C bio code `MUSHIN-XXXX` (B.3.4-5) | MISSING (method names only; DM proof needs a staff reviewer, `0156:67`) | — |
| 18 | Tier 3D screenshot proof upload (B.3.6) | MISSING (proof rule only; no storage / upload) | — |
| 19 | Append-only verification proofs (audit trail) | CODED + TESTED | `0156:152-158`; int `:96` |
| 20 | Failed-attempt log `creator_verification_attempts` (D.2) | MISSING (only successful proofs are recorded) | — |
| 21 | Private profile drafts; locked fields never staged (B.2, C.4) | CODED + TESTED | `0156:87-96`; unit `:53`, int `:103` |
| 22 | Atomic draft promotion on verification (D.2) | MISSING | — |
| 23 | Facebook as 4th platform (C.3) | MISSING (platform checks unchanged; only link icons know Facebook, `packages/contracts/src/creator-links.ts`) | — |
| 24 | Live-search dedup / auto-ingest as unclaimed (C.3, edge 4) | MISSING | — |
| 25 | `creator_social_accounts` extension, `creator_demographics`, `creator_portfolio_items` (D.2) | MISSING | — |
| 26 | Contact-leakage scanner: phones, emails, spaced digits, digit words, `[at]/[dot]`, WhatsApp/Telegram links, @handles, payment links; false positives (times, prices, counts) (§8, edge 15) | CODED + TESTED | `contact-leakage.ts`; unit `:60-95` (13 finds, 6 leave-alone, 1 masking) |
| 27 | Unicode homoglyph normalisation in the scanner (§8) | MISSING (no normalisation step) | — |
| 28 | Leak attempts logged to the `2026-12-14` strike ledger (§8) | MISSING | — |
| 29 | Protected-minor gate across claim and escrow (§8) | MISSING (only "minor status" as a locked draft field) | — |
| 30 | SSRF-safe fetcher for bios / link hubs (§8) | MISSING (no fetcher) | — |
| 31 | `/creator/*` API with role + ownership checks (§8) | MISSING (no routes) | — |
| 32 | Policy table with founder-confirmation values: commission (null until set), tax 0, auto-release 72 h (48–168), clearance, unclaimed 14 days, payout cooldown 72 h, `manual_verified` (D.1) | CODED + TESTED | `0157:22-34`; int `:191` |
| 33 | Integer minor units, BigInt split gross = commission + tax + net (§7) | CODED + TESTED | `money.ts`; unit `:10-41` |
| 34 | Orders: parties, amounts, contract snapshot immutable; never deleted (D.2) | CODED + TESTED | `0157:170-211`; int `:129` |
| 35 | 17-status lifecycle incl. `funded_awaiting_claim`, `expired_unclaimed`, `completed_payout_on_hold`, `disputed` (D.3) | CODED + TESTED | `order-state.ts`; `0157:66-84`; int `:47` (all 289 pairs), unit `:43-57` |
| 36 | Money gates on status: funded needs the deposit, paid needs the payout, refunded needs the refund | CODED + TESTED | `orders_guard`; int `:54` |
| 37 | Double-entry ledger: append-only (trigger), zero-sum per posting, ≥ 2 entries, whole units, idempotency key, unique `external_ref`, no hold below zero, written only via `escrow.post` (D.2, §8, edge 7) | CODED + TESTED | `0157:86-168`, triggers `:117-118`; int `:87`, `:96`, `:119`; unit `:59-89`. The spec's single `escrow_ledger` is two tables (postings + entries) |
| 38 | `ManualVerifiedRailAdapter` (D.4) | CODED + TESTED, payout side only: turns a named staff member's transfer reference into a payout posting | `manual-rail.ts` (20 lines); unit `:92` |
| 39 | Deposit side of the manual rail (receipt upload, staff match → funded) and the `PaymentRailAdapter` interface with fail-closed stubs (D.4) | MISSING | — |
| 40 | Payout methods: rails `raast/ibft/jazzcash/easypaisa/nayapay`, encrypted identifier column, last-4 mask, destination never changes, cooldown never shorter than policy (D.2, D.3, edge 12) | CODED + TESTED (database rules) | `0157:215-252`; int `:144` |
| 41 | AES-GCM encryption of payout identifiers; re-auth + alert email on change (§7, D.3) | MISSING (column is `bytea`; no encryption helper wired, no alert) | — |
| 42 | Payout only to the verified owner, verified method, after cooldown, net amount (D.3, edge 11) | CODED + TESTED | `payouts_guard` `0157:266-289`; int `:144` |
| 43 | Day-14 unclaimed expiry → refund; reminders Day 2/5/10 (D.3, edge 10) | MISSING (partly built): states CODED + TESTED (`funded_awaiting_claim` → `funded` / `expired_unclaimed` → `refunded`, unit `:53`); the refund posting from `escrow_awaiting_claim` is CODED UNTESTED (the tests refund only from `escrow_hold`); the Day-14 job and reminders are MISSING | `order-state.ts`, `postings.ts:63-68` |
| 44 | 72 h auto-release after delivery + 24 h warning (edge 9) | MISSING (timer columns `auto_complete_at` etc. exist, `0157:54-57`; no job) | — |
| 45 | Disputes: freeze, full release / full refund / custom partial split (D.3, edge 13) | `disputed` status CODED + TESTED; partial-split posting and disputes table MISSING | — |
| 46 | Milestones, change orders, deliverables, disputes, reviews, events, invoices tables (D.2, edge 14) | MISSING | — |
| 47 | Auto-release vs dispute at the same second: one winner (edge 8) | CODED UNTESTED: both are status updates of one row, which the database's row lock serialises, and the guard re-checks the move against the new status; no concurrency test | `orders_guard` `0157:170-209` |
| 48 | Signed-in app role cannot read escrow tables (default deny until routes exist) | CODED + TESTED | `0157:307-310`; int `:182` |
| 49 | Paddle B2B billing untouched | Verified by diff: no Paddle file in `b9e0cb5` / `95f9003` | — |
| 50 | `/deals/*`, `/payouts/*`, `/_omega_` escrow API (§8) | MISSING (no routes) | — |

Totals (rows 1–48 and 50; row 49 is a diff check, not code): 22 CODED + TESTED (rows 3 and 40 only as rules and
database checks, since no route exists), 2 CODED UNTESTED (8, 47), 0 STUB, 25 MISSING, of which 4 are partly built
(5, 16, 43, 45). In short: CP-4 and CP-5 are what their commit titles say, schema + rules + tests; no route, job,
adapter for Tier 2/3, Facebook, encryption, or screen exists yet.

### T1.10 TEST-008 — free-trial page stuck on "Checking your sign-in…" — FIXED (local)

- **Seen once in CP-7** (run 10, `customer-20261225-213042-1`): debug log `16:31:33.541Z [outsider] 200 GET /api/v1/me`,
  then the trial step timed out at 16:31:47 with the page still on "Checking your sign-in…"
  (`shots/customer-20261225-213042-1/FAILED-main-0.png`).
- **Reproduced 25 Dec** (job temp scripts `trial-repro.mjs`, `trial-mechanism.mjs`, on a private stack against the
  disposable 54331 database). 60 plain attempts did not stall: `{"runs":30,"busy":false,"stalls":0}` and
  `{"runs":30,"busy":true,"stalls":0}` (busy = 3 other pages open). The mechanism was then forced: page visibility
  `hidden`, and a first `/v1/me` answer that fails the response schema (HTTP 200, body `{"unexpected":true}`):
  ```
  {"hidden":false,"formShown":true,"meRequests":2,"stillChecking":false,...}
  {"hidden":true,"formShown":false,"meRequests":1,"stillChecking":false,"text":"Back to mushin.io Get a free 14-day trial Send the form and our team activates your 14-day trial with 200 credits on your account. No card is needed and nothing is charged when the trial ends. Checkin"}
  ```
  The hidden page made exactly one `/v1/me` request and showed no form within 12 s: the same signature as run 10
  (one 200, no retry). (`stillChecking` is `false` in both lines only because the script cut the text to 200
  characters before testing it; the cut text ends in "Checkin", the start of "Checking your sign-in…".)
- **Cause:** TanStack Query pauses retries while the tab counts as hidden (`focusManager.isFocused()` in
  `@tanstack/query-core` `retryer.js:69`). `AuthContext` used the library's `retry: 1`, so one failed first attempt in
  a hidden tab left `me.isPending` true and the status `loading` until the tab was shown. Headless test windows may
  never be shown. Inferred, not tested: a customer who opens the page in a background tab waits until they look at it.
- **Fix:** `frontend/src/app/auth/load-me.ts` (`loadWithRetry`): own retry (2 attempts, 800 ms apart, independent of
  focus), no retry on a 4xx refusal, and a 12 s limit per attempt. `AuthContext.tsx` uses it with `retry: false`. When
  every attempt fails, the query errors, the status leaves `loading`, and the app continues with the session's own
  name and email (existing behaviour for a `/v1/me` error).
- **Tests:** `frontend/src/app/auth/load-me.test.ts` (4: recovers after an unusable first answer; settles with the
  error; gives up on an answer that never comes; does not retry a refusal). Browser check added to the customer
  journey trial step: hidden tab + one unusable answer → the form appears and `/v1/me` is called twice. Result in the
  full customer run (`customer-20261225-232810-1`, suite log line 19):
  `PASS | trial | a hidden tab with one unusable sign-in answer still leaves "Checking your sign-in..." and shows the form (TEST-008) | form true, /v1/me calls 2`
- Still unknown: what made run 10's first answer unusable (it was not recorded). The fix makes the page recover
  from any such answer instead of waiting.

### T1.11 UX-A11Y-01 — Approach dialog and Escape — FIXED (local)

- `frontend/src/app/lib/modal-focus.ts` (`useModalFocus`): focus moves into the dialog when it opens, Tab and
  Shift+Tab wrap inside it, Escape (taken in the capture phase, before the profile's window listener) closes only the
  dialog (not while it is busy), and focus returns to the control that opened it.
- `Approach.tsx` `ApproachPicker` uses it (`tabIndex={-1}` on the dialog box). `CreatorProfilePanel.tsx`: the profile
  ignores Escape while the Approach dialog is open (`drawerOpen` includes `approachFor`).
- **Tests:** `frontend/src/app/lib/modal-focus.test.ts` (3: wrap at both ends, pull focus back in, no controls). The
  customer journey's Approach step now presses Escape and checks: focus was inside, the dialog closed, the profile is
  still open, focus is back on the Approach button. Result (same run, suite log line 94):
  `PASS | reach-out | Escape closes the Approach dialog only, focus was inside it and returns to the Approach button (UX-A11Y-01) | focus in true, closed true, profile open true, focus back true`
- Not done: other dialogs (Campaign, Shortlist drawers) were not changed; only the Approach dialog was in scope.

### T1.12 Load-test race verdicts (test-harness fix found while collecting T1 evidence)

`scripts/stress-test.ts` always exited 0 and the Approach race printed no verdict. Raw lines from the CP-7 runs
(`audit-logs/cp7-load-stages*.log`, request ids cut):

```
run 1: {"race":"20 simultaneous new searches, credits for 5","funded":1000,"succeeded":20,"refused":0,"other":[],"creditsSpent":0,"balanceLeft":1000,"negativeLots":0,"pass":true}
run 1: {"race":"20 simultaneous approaches, same creator","created":0,"statuses":[503],"threads":0,"creditsCharged":0,"firstError":{"error":{"code":"PROVIDER_UNAVAILABLE","message":"Sending emails is not set up yet.",…}}}
run 1: stress-exit=0
run 2: {"race":"20 simultaneous approaches, same creator","created":0,"statuses":[500],"threads":0,"creditsCharged":0,"firstError":{"error":{"code":"INTERNAL",…}}}
run 2: stress-exit=0
run 3: {"race":"20 simultaneous new searches, credits for 5","funded":1000,"succeeded":8,"refused":12,"other":[],"creditsSpent":948,"balanceLeft":52,"negativeLots":0,"pass":true}
run 3: {"race":"20 simultaneous approaches, same creator","created":1,"statuses":[409,201],"threads":1,"creditsCharged":100,"firstError":{"error":{"code":"CONFLICT",…}}}
run 3: stress-exit=0
```

Run 1's search race says `pass: true` with nothing charged; runs 1 and 2 had every Approach refused and still exited 0.
The CP-7 table rows "Search race … PASS" and "Approach race … PASS" (lines 163–164 above) are run 3: true as far as
they go, but the Approach "PASS" was my reading of that output; the script printed no verdict.
Now: the search race also needs at least one paid search, credits spent, and only 200/402/409 answers; the Approach
race needs exactly one conversation, one thread, a charge, and only 201/409; a failed race sets `process.exitCode = 1`.
Re-run (`STAGES=10 RUN=-4 bash load-run.sh`, which runs `node --import tsx scripts/stress-test.ts --users 300 --stages 10 --seconds 30`
against the disposable `mushin_load` database on 54331; `audit-logs/cp7-load-stages-4.log`):

```
{"race":"20 simultaneous new searches, credits for 5","funded":1000,"succeeded":9,"refused":11,"other":[],"creditsSpent":1000,"balanceLeft":0,"negativeLots":0,"pass":true}
{"race":"20 simultaneous approaches, same creator","created":1,"statuses":[409,201],"threads":1,"creditsCharged":100,"pass":true}
{"raceChecks":"PASS","failed":[]}
stress-exit=0
```

### T1.13 Checks for Task 1

All on 25 Dec, against the Task 1 working tree, disposable cluster 54331 only (`audit-logs/task1-*.log`).

| Check | Command | Exit | Result (exact summary line) |
|---|---|---|---|
| Customer browser suite | `E2E_PG_PORT=54331 PG_BIN=… npm run -s e2e:customer` | 0 | `{"label":"customer-20261225-232810-1","phase":"main","passed":129,"failed":0}` · `{"label":"customer-20261225-232810-1","passed":51,"failed":0,"navRetries":[]}` · `{"label":"customer-20261225-232810-1","phase":"after-restart","passed":54,"failed":0}` = 234 (232 + the 2 new checks); suite log 234 `PASS` lines, 0 `FAIL`, 0 Timeout/TypeError/NAV-RETRY/TRIAL-STALL lines |
| Frontend unit | `frontend: npx vitest run` | 0 | `Test Files  27 passed (27)` · `Tests  115 passed (115)` (108 + 7 new) |
| Frontend types | `frontend: npx tsc --noEmit -p tsconfig.json` | 0 | no output |
| Root types | `npm run -s typecheck` | 0 | no output |
| Lint | `npm run -s lint` | 0 | no output |
| Boundaries | `npm run -s boundaries` | 0 | `✔ no dependency violations found (722 modules, 3076 dependencies cruised)` |
| Root unit | `npm run -s test:unit` | 0 | `Test Files  138 passed (138)` · `Tests  969 passed (969)` (966 + `modal-focus.test.ts` 3; the root project includes `frontend/src/app/lib/**`, not `app/auth`) |
| Production build | `frontend: NODE_ENV=production npx vite build` | 0 | `dist/assets/index-BewK_hOm.js 799.17 kB │ gzip: 238.26 kB` (CP-7: 798.58 kB / 238.01 kB; +0.59 kB, +0.25 kB gzip) |
| Load races | `STAGES=10 RUN=-4 bash load-run.sh` | 0 | `{"raceChecks":"PASS","failed":[]}` (T1.12) |
| Staff browser suite | not run | — | NOT RUN: no staff file imports the changed code (`grep` of `frontend/src` for imports of `AuthContext`, `modal-focus`, `Approach`, `CreatorProfilePanel` from admin/staff code: none); last run CP-7 62/0 |
| Integration suite | not run | — | NOT RUN: Task 1 changes no API, worker or database code; last run CP-7 921 passed / 14 skipped, 4 Meilisearch files NOT RUN |

Still open after Task 1: why run 10's first `/v1/me` answer was unusable (not recorded); the documentation
contradictions C-1..C-8 (owner); the Vercel Git-integration check before any push (T1.3); everything in T1.9 marked
MISSING (Stage 2 and 3). `docs/OWNER_TODO.md` still lists TEST-008 and UX-A11Y-01 as open: left unchanged because
this commit is limited to the fixes and this log; to update after review.
