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

Design, rules and the full not-done list: `docs/architecture/creator-portal-phase-2a.md`.

| Item | Result (Verified) |
|---|---|
| Migration **0156** `creator` schema (accounts, claims, verification_proofs, claim_tokens, profile_drafts), additive, forced RLS; Supabase mirror `20261001000156_…` byte-identical | applied to **54331 only** (`db:migrate:test`, disposable-URL check) — not staging, not live |
| Database-enforced anti-impersonation rules (zero auto-claim, proof per method, one verified owner, anchor rule, append-only proofs, single-use 14-day tokens, no locked fields in drafts) | `creator-portal.int.test.ts` 11/11 |
| Code rules (state machine = SQL table, Tier 1 forwarded-email trap, masking, tokens, locked fields) and contact-leakage scanner (13 leak forms found, 6 false positives left alone) | `creator-portal.test.ts` 28/28. The first run found 2 scanner bugs (spaces around a literal "@", digit words not joined); fixed |
| Existing schema-wide tests with 0156 | `rls.int`, `migrate.int`, `env.int` pass (23/23 with the new files) |
| Not started | `/creator/*` screens, dual-role switcher, Creator Agreement gate, outreach claim CTA, OAuth / DM / bio-code / screenshot flows, `/_omega_` Creator Claims queue, Facebook as a 4th platform |
| Gates | root `tsc` 0 · lint 0 · boundaries 0 (714 modules) |

## CP-5 — Escrow Phase 2B foundation — PARTIAL (foundation only; no flows, rails or screens)

Design, rules and the not-done list: `docs/architecture/escrow-phase-2b.md`. Paddle billing and `wp.credit_ledger` untouched.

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
