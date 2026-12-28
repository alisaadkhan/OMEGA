# Sequential run log — Stages 2 → 6 (from 26 Dec 2026)

Branch `feat/overnight-2026-12-24`, started at `7ba2a9d` (Stage 1 accepted with non-blocking follow-ups). Local only:
no push, no deploy, no live database read or write, no real email / DM / payment, no paid API, scraping, AI or Hugging
Face spend, §20.7 code-diff upload disabled, `AI_REVIEW_ENABLED` stays `false`. Database tests run only on the
disposable cluster `127.0.0.1:54331`. New migrations start at `0158`, each with a byte-identical
`supabase/migrations/20261001000NNN_*.sql` mirror, additive only, forced RLS.

Rule: one stage at a time. A stage is done only when its backend, routes, jobs, screens and tests are finished, every
required check exits 0 (exact lines below), and it is committed locally. A failure that cannot be fixed safely is
logged here as `FAIL` / `BLOCKED` with its cause and the run stops.

Instruction note: the 26 Dec instruction text was cut off inside Stage 3 ("`/creator/payouts` (masked payout method UI,
72h cooldown display, ledger/status history — zero real transfers). -"). Stage 3's remaining items and Stages 4–6 are
taken from the locked master plan of 25 Dec (Stage 4 full verification, Stage 5 diagrams, Stage 6 docs and PDFs).

| Stage | Scope | Status | Commit |
|---|---|---|---|
| 2 | CP-4 creator portal, end to end | PASS | `96be2d5` |
| 3 | CP-5 escrow marketplace, end to end, live money off | PASS | `9449390` |
| 4 | CP-7 full verification and test campaign | PASS | `c765091`, `189825b`, `990426d`, `4222f76` (log `313c7ff`) |
| 5 | Diagrams | PASS for the 13 sources; C-1–C-8 and rendering NEEDS APPROVAL | `25c574e` (log `3232914`) |
| 6 | CP-8 final documents and PDFs | PASS for documents and PDFs; diagram drawings NEEDS APPROVAL | `ebf3cc6` (log: this entry's commit) |

## Stage 2 — CP-4 creator portal, end to end — PASS

Commit: `96be2d5` on `feat/overnight-2026-12-24` (local only, not pushed). Migration `0158_creator_portal_completion.sql`
with its byte-identical mirror `supabase/migrations/20261001000158_creator_portal_completion.sql` (`cmp` identical);
additive only, forced RLS on every new table, `0154`–`0157` untouched. Next migration: `0159`.

### Item-by-item closure

| Item | Where | Done |
|---|---|---|
| Facebook as a 4th platform (canonical page id, followers not measured, no engagement score) | 0158, `creators/rules.ts`, `eligibility-v3.ts`, contracts `search.ts`, `levels.ts`, `EngagementScore.tsx` | yes |
| Claim tokens: 32-byte random, sha256 at rest, attempt count, revoke at the 3rd mismatch, rate limits (claim 10/h per person, IP and social account; verify 20/h), every attempt logged | 0158 `creator.claim_tokens`, `verification_attempts`; `claims.ts`, `rate-limit/types.ts` | yes |
| Canonical-id and parody checks (homoglyph/look-alike handles go to staff) | `handles.ts`, `claims.ts` | yes |
| Mismatched-claim security notice to the outreach address: logged only, no email sent | `security_events` `claim_email_mismatch` `logged_only` | yes |
| Tier 1 email (instant only for the confirmed, contacted address) | `claim-state.ts` `tier1Decision`, `claims.ts` | yes |
| Tier 2 OAuth fail-closed (YouTube only when credentials are set; Meta/TikTok unavailable) | `methods.ts` | yes |
| Tier 3: DM code and bio code (one-time, hashed; bio read only with `CREATOR_BIO_FETCH=on`, default off → staff), screenshot (magic bytes must match the declared type, ≤ size, private storage) | `verification.ts`, `methods.ts`, `safe-fetch.ts` | yes |
| SSRF-safe Anchor-and-Link (https only, allow-listed hosts, every DNS answer must be public, the checked address is pinned against rebinding, at most 3 redirects each checked the same way, 5 s / 512 KB caps) | `safe-fetch.ts`, `verification.ts` | yes |
| Dual role (brand + creator on one sign-in), Creator Agreement (draft version recorded), demographics, portfolio, rate card, availability, messages | 0158, `portal-data.ts`, `messages.ts`, `index.ts` | yes |
| Draft promotion with locked (measured) fields; edits before verification stay drafts | `claim-state.ts` `LOCKED_FIELDS`/`DRAFT_FIELDS`, `claims.ts` `promoteDrafts` | yes |
| Search dedup and auto-ingest (a creator-added account is a hidden stub, merged into the verified creator) | `repository.ts` `settleVerifiedProfile`, `postgres-search.ts`, `service.ts` | yes |
| Leakage and safety: contact details masked in bios/messages (incl. homoglyph and spelled-out forms), strikes logged, staff warn/dismiss; protected-minor gate on every path | `contact-leakage.ts`, `portal-data.ts`, `staff-routes.ts`, `claims.ts` `verify` | yes |
| Routes: `/v1/creator/*`, claim flow, brand reads (`/v1/creators/:id/marketplace`, `claimedOnly` search), `/admin/v1` Creator Claims, Demographics, Contact Sharing with RBAC, 2FA actions and audit | `creator-portal/index.ts`, `staff-routes.ts`, `staff/permissions.ts` | yes |
| Frontend: dual-role `/login` and `/signup` (keyboard role switch), claim UI for every state, `/creator/*` portal (Overview, Profile, Rates, Audience, Past work, Messages, Settings), brand badges/filter/panel section, `/_omega_` queues | `components/creator/*`, `CreatorMarketplace.tsx`, `CreatorClaimsPage.tsx`, `App.tsx`, auth pages | yes |
| Design: `#0A0F24` / `#06B6D4` / `#F8FAFC`, Plus Jakarta Sans, tabular figures, `#0E7490` for text on light, 375–1440 px, dialogs trap focus and close on Escape | as above; axe and 375 px checks in E2E | yes |

### Fixed during the gate (found by tests or review)

- Security review 1 (HIGH): Anchor-and-Link accepted a link *from* the claimant's own verified bio as proof of owning
  another account. Now only a link *back* from the claimed account's own bio or link-in-bio page verifies it; a one-way
  link goes to staff (`anchor_link_one_way`); managed accounts never verify by links. Int test added.
- Security review 2 (MEDIUM): a claim link could move a claim staff had rejected, frozen or found disputed (the
  existing claim was reused). Now refused before the link is used; `verify()` itself refuses those states without a
  staff reviewer. Int test added (walks only transitions the database allows).
- TEST-008 root cause (the free-trial page stuck on "Checking your sign-in…", seen once in Stage 1, then in 3 of 4
  runs today): instrumented runs showed the sign-in settling (`status=signedIn`) while the landing page was still
  fading out; `AnimatePresence mode="wait"` mounted the next page with the props it had before. `FreeTrial` and the new
  creator route now read the sign-in state themselves. The same race had made the creator phone check time out once.
- Route-guard audit: two upload routes used a spread guard the static audit cannot see; written explicitly.
- Boundaries: the new int test imported two creators-module internals; now imports the public index.
- `search-charge.int`: platform counts now include `facebook: 0`.

### Gate (final code; raw lines and exit codes)

Run on the final working tree, 26 Dec 05:06–06:45, in this order (`s2-gates.sh`, `s2-int.sh`, then the two suites):

| Check | Command | Exit | Raw summary line |
|---|---|---|---|
| Root typecheck | `npm run -s typecheck` | 0 | `root-tsc-exit=0` (no output) |
| Lint | `npm run -s lint` | 0 | `lint-exit=0` (no output) |
| Boundaries | `npm run -s boundaries` | 0 | `✔ no dependency violations found (737 modules, 3180 dependencies cruised)` |
| Unit | `npm run -s test:unit` | 0 | `Test Files  139 passed (139)` / `Tests  984 passed (984)` |
| Frontend typecheck | `npx tsc --noEmit -p tsconfig.json` (frontend) | 0 | `frontend-tsc-exit=0` (no output) |
| Frontend unit | `npx vitest run` (frontend) | 0 | `Test Files  28 passed (28)` / `Tests  123 passed (123)` |
| Production build | `NODE_ENV=production npx vite build` | 0 | `index-D1WG9E9s.js 809.04 kB │ gzip: 241.48 kB`; `CreatorPortal-BN-BjjkE.js 48.85 kB │ gzip: 13.85 kB` (lazy) |
| Integration, PostgreSQL-only search, `TEST_DATABASE_URL=…127.0.0.1:54331/mushin_test_stage2` | `npx vitest run --project int` without the 4 Meilisearch files | 0 | `Test Files  100 passed \| 6 skipped (106)` / `Tests  939 passed \| 14 skipped (953)` / `Duration  3727.26s` |
| Customer E2E (`E2E_PG_PORT=54331`) | `npm run -s e2e:customer` | 0 | `{"label":"customer-20261226-061516-1","phase":"main","passed":129,"failed":0}` / `{…,"passed":51,"failed":0,"navRetries":[]}` / `{…,"phase":"after-restart","passed":54,"failed":0}` / `{…,"phase":"creator","passed":47,"failed":0}` |
| Staff E2E (`E2E_PG_PORT=54331`) | `npm run -s e2e:staff` | 0 | `{"label":"staff-20261226-062955-1","passed":74,"failed":0}` |

Regression: customer 129 + 51 + 54 = 234 / 0 (target ≥ 234 / 0); staff 74 / 0 (target ≥ 62 / 0; 12 new checks).
Bundle delta against the baseline 799.17 kB / 238.26 kB gzip: **+9.87 kB / +3.22 kB gzip** (mostly the creator-portal
contracts in the shared barrel; the portal itself loads on demand).

Stage 2 E2E coverage: creator sign-up through a claim link (token taken out of the address), keyboard role switch,
Terms and Creator Agreement gates, Tier 1 claim, used link refused, profile with contact details masked and logged,
rates, audience, past work, messages, availability, deletion dialog focus, axe on every portal page, 375 px; brand
marketplace read, claimed-only filter, "Claimed by creator" card and panel, unclaimed panel; negatives (forwarded link
not verified and logged only, another person's claim 404, no creator account 409, measured field 400, customer token on
the staff queue 401, unconfirmed email 403); staff: claim drawer with screenshot and claimant, approve / reject with a
reason, demographics verified, contact sharing warned once (masked excerpt, left the queue), Support refused the
decision (403), customer token 401; axe on the three new staff sections.

Earlier runs on this stage, kept for the record (not passes): customer E2E run 1 FAIL (TEST-008 stall, creator phase
39/5), run 2 FAIL (stall, creator 46/1), instrumented runs 3–4 (stall once; once main 129/0, after-restart 54/0, breakit
51/0, creator 45/1 on the same race); staff E2E 72/2 then 73/1 (journey check bugs, fixed); first full integration
run 1 failed file (`search-charge.int`, fixed); first unit run 2 failed (route-guard audit, fixed; `payments-closed`
timed out at 5.95 s under parallel load, 3/3 alone).

NOT RUN: `creators-api.int`, `search.int`, `worker-side.int`, `meilisearch.int` (Meilisearch stays stopped by owner
rule, as in Stage 1). Pre-existing files over 500 lines grew slightly: `journey.mjs` 1,056 → 1,065, `SearchModule.tsx`
978 → 984, `creators/service.ts` 591 → 594 (all over the limit before Stage 2; every new file is under 500).

### Founder decisions needed (NEEDS APPROVAL; nothing below is switched on)

1. Creator Agreement text: the portal records the draft version `creator-2026-12-26-draft`; legal text to approve.
2. `CREATOR_CLAIM_LINKS` (claim link in the first Approach email) and `CREATOR_BIO_FETCH` (reading public bios and
   link pages): both `off`.
3. YouTube OAuth credentials for Tier 2; Meta and TikTok app review (Tier 2 stays unavailable for them).
4. Third conduct warning: suspension is flagged for staff (`suspensionDue`), not automatic.
5. Creator pricing and fees: the sign-up page makes no price claim (C-policies).
6. Creator emails: notice preferences are saved, but MUSHIN sends no creator email yet.
7. Facebook followers are not measured; Facebook pages get no engagement score.
8. Anchor-and-Link auto-verify is off (security review, 26 Dec): a link between accounts, in either direction, sends
   the claim to staff (`anchor_link_match`); the spec's `auto_verified_via_anchor` path is not used by new claims.

### Stage 2 follow-up — security review of `96be2d5` — PASS (`5026a1c`)

An automated security review of `96be2d5` found 5 issues (2 high, 3 medium). All fixed in `5026a1c`, with tests:

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | A back-link (claimed account's bio links to the verified account) verified the claim alone | Goes to staff as `anchor_link_match`; staff approve against the link (`methods.ts`) |
| 2 | High | A verified manager claim merged the client's account into the manager's creator | Only owner claims merge (`claims.ts`) |
| 3 | Medium | Repeat claims and the owner's emailed link used the profile's shared rate budget | Checked before the limit; the owner's own link is exempt (`claims.ts`) |
| 4 | Medium | Marking an impersonator left the account's other claims and published data live | Other claims frozen or rejected; marketplace reads active accounts only (`staff-routes.ts`, `portal-data.ts`) |
| 5 | Medium | Only the bio was masked for contact details | Every brand-readable field masked: rates, audience labels, portfolio title, link, description (`portal-data.ts`) |

Gates on `5026a1c` (working tree = commit content for these paths; logs in the job's `tmp/s2-gates/`):

| Gate | Exit | Summary line |
|---|---|---|
| root typecheck | 0 | — |
| lint | 0 | — |
| boundaries | 0 | `✔ no dependency violations found (737 modules, 3180 dependencies cruised)` |
| unit | 0 | `Test Files 139 passed (139)` / `Tests 984 passed (984)` |
| frontend tsc | 0 | — |
| frontend vitest | 0 | `Test Files 28 passed (28)` / `Tests 123 passed (123)` |
| frontend build (`NODE_ENV=production`) | 0 | `index-BlUgEcTH.js 809.04 kB │ gzip: 241.48 kB` (unchanged from `96be2d5`) |
| customer E2E `customer-20261226-070308-1` | 0 | main 129/0, break-it 51/0, after-restart 54/0, creator 47/0 |
| staff E2E `staff-20261226-071801-1` | 0 | 74/0 |
| creator-portal int (`mushin_test_s2b`, :54331) | 0 | `Test Files 2 passed (2)` / `Tests 28 passed (28)` |

NOT RUN for the follow-up: the full int suite (last full run on `96be2d5`: 100 files / 939 tests passed). It runs
again in Stage 4.

### Stage 2 follow-up #2 — security review of `5026a1c` — PASS (`d59e69a`)

A second automated security review (of `5026a1c`) found 3 medium issues. All fixed in `d59e69a`, with tests:

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Medium | A marked impersonator's bio, rates and audience were merged into, or shown as, the real owner's profile | Published rows count only when written by an active account with a verified claim on the creator; the owner's audience numbers replace the impersonator's row (`portal-data.ts`) |
| 2 | Medium | An account the impersonator added (tiktok/YT URL + screenshot) stayed merged into the real creator | Marking unmerges it: back to its placeholder, which is hidden; both reindexed (`repository.ts` `unsettleProfilesOf`, `staff-routes.ts`) |
| 3 | Medium | Portfolio link check was a pattern match (`wa%2Eme`, upper case, `?to=wa.me/…` passed) | Links are parsed: https only, no user@host, exact host match against messaging/payment domains, decoded path/query checked (`contact-leakage.ts` `checkLink`) |

Gates (working tree = `d59e69a` plus the uncommitted Stage 3 escrow edits `escrow.test.ts`, `manual-rail.ts`,
`postings.ts`, `escrow.int.test.ts` and new, not-yet-imported frontend files; logs in the job's `tmp/s2-gates/`):

| Gate | Exit | Summary line |
|---|---|---|
| root typecheck | 0 | — |
| lint | 0 | — |
| boundaries | 0 | `✔ no dependency violations found (738 modules, 3194 dependencies cruised)` |
| unit | 0 | `Test Files 139 passed (139)` / `Tests 1004 passed (1004)` (+20: `checkLink` cases and the Stage 3 rail tests) |
| frontend tsc | 0 | — |
| frontend vitest | 0 | `Test Files 28 passed (28)` / `Tests 123 passed (123)` |
| frontend build (`NODE_ENV=production`) | 0 | `index-BlUgEcTH.js 809.04 kB │ gzip: 241.48 kB` (unchanged) |
| customer E2E `customer-20261226-074632-1` | 0 | main 129/0, break-it 51/0, after-restart 54/0, creator 47/0 |
| staff E2E `staff-20261226-080207-1` | 0 | 74/0 |
| creator-portal int (`mushin_test_s2b`, :54331) | 0 | `Test Files 3 passed (3)` / `Tests 31 passed (31)` |

NOT RUN: the full int suite (runs again in Stage 4).

### Stage 2 follow-up #3 — security review of `d59e69a` — PASS (`e58e94b`)

A third automated security review (of `d59e69a`) found 5 medium issues. All fixed in `e58e94b`, with tests:

| # | Finding | Fix |
|---|---|---|
| 1 | A malformed `%` escape skipped decoding, so the link was checked as written (fail-open) | Malformed or more than 4× encoded addresses are refused; every decoded form is checked (`contact-leakage.ts`) |
| 2 | Hosts inside the path/query were checked against a shorter pattern list (`m.me`, `signal.me`, `paypal.com` missed); a phone in the host name passed | One host list for the address and every address-like token inside it; phone check covers the host (`contact-leakage.ts`) |
| 3 | Un-merging hid entries row by row, so a self-added anchor could stay visible depending on order | Two passes: move every profile, then hide every touched entry left with no settled account (`repository.ts`) |
| 4 | Un-merging picked any profile the marked account had any claim on (a frozen real owner's account could be unmerged) | Only profiles the marked account proved itself (proof receipt), never one another active account holds a proven claim on; unfreeze settles the account back (`repository.ts`, `staff-routes.ts`) |
| 5 | Any verified claimant (a manager) could delete the owner's audience numbers | Owner-only (403 `owner_only`); another row is replaced only when its author is no longer the active verified owner; no takeover (`portal-data.ts`, `claims.ts`, `index.ts`) |

Tests run (working tree with the uncommitted Stage 3 files present; the commit excludes the Stage 3 `maskOrderText` hunks):

| Gate | Exit | Summary line |
|---|---|---|
| creator-portal unit | 0 | `Test Files 2 passed (2)` / `Tests 59 passed (59)` |
| creator-portal + escrow int (`mushin_test_s3`, :54331, fresh DB) | 1 (an escrow test, fixed after) | creator-portal 3 files / 34 tests passed; `Test Files 1 failed \| 5 passed (6)` |
| API typecheck, creator-portal lint | 0 | — |

NOT RUN for this follow-up alone: fast gates, E2E and the full int suite. They run on the Stage 3 commit, which
contains this one.

### Stage 2 follow-up #4 — security review of the creator portal — PASS (`d7fc8d0`)

A fourth automated security review found 2 medium issues in Stage 2 code. Both fixed in `d7fc8d0`, with tests:

| # | Finding | Fix |
|---|---|---|
| 1 | A claim for an account managed for a creator went to staff, but a bio code or a platform sign-in could still verify it automatically; the manager branch skipped the look-alike check | `core.verify` refuses any non-owner or look-alike claim without a staff reviewer (`pending_review`, no proof row); bio-code and sign-in paths send managers to staff; the look-alike check runs first for managers too (`claims.ts`, `methods.ts`) |
| 2 | With `CREATOR_BIO_FETCH` on, the code was matched anywhere on the fetched page, so a code posted by someone else (a comment or visitor post) could verify a stranger | The page must be the claimed profile (no redirect to another account) and the code must be in the profile's own description in the page head; anywhere else it goes to staff (`needs_review`). `CREATOR_BIO_FETCH` stays off by default (`verification.ts`, `methods.ts`) |

| Gate | Exit | Summary line |
|---|---|---|
| creator-portal unit | 0 | `Test Files  2 passed (2)` / `Tests  61 passed (61)` |
| creator-portal int (`mushin_test_s3`, :54331) | 0 | `Test Files  3 passed (3)` / `Tests  36 passed (36)` (first run 1 failed: the test's look-alike handle, see below) |
| API typecheck, lint of the changed files | 0 | — |

Known gap, not changed here (fixed later in follow-up #6, `f4794da`): the look-alike pre-filter in SQL compares the first 3 letters of the
handle *skeleton* (decoration words such as "real", "official" and "the" removed) with the raw handle letters, so a
listed handle that starts with a decoration word (`real.creator`) is never compared. A parody of such a handle is then
not sent to staff, and its owner can verify that (their own) parody account by a bio code or sign-in without a person
looking. Fix 1 holds for every claim that is flagged.
Fast gates, E2E and the full int suite run on the Stage 3 commit, which contains this one.

### Stage 2 follow-up #5 — security review of `d7fc8d0` — PASS (`1aecc5d`)

The automated review of `d7fc8d0` found 2 medium issues in that fix. Both fixed in `1aecc5d`, with tests:

| # | Finding | Fix |
|---|---|---|
| 1 | The new gate trusted the stored `state_reason = 'lookalike_handle'`, which a later step could overwrite (a claim link opened as "manager" rewrote it while the stored relationship stayed owner) | `verify` recomputes the look-alike check from the claim's platform, handle and profile on every automatic path (one shared `lookalikeOf`); the claim-link path decides from the stored claim and never replaces a reason under review (`claims.ts`) |
| 2 | The look-alike check ran only for profile links; a claim link to a listed look-alike could verify instantly | Covered by the same recomputation in `verify`: it goes to staff as `lookalike_handle`, no proof row |

| Gate | Exit | Summary line |
|---|---|---|
| creator-portal unit | 0 | `Test Files  2 passed (2)` / `Tests  61 passed (61)` |
| creator-portal int (`mushin_test_s3`, :54331) | 0 | `Test Files  3 passed (3)` / `Tests  37 passed (37)` |
| API typecheck, lint of the changed files | 0 | — |

Fast gates, E2E and the full int suite run on the Stage 3 commit, which contains this one.

### Stage 2 follow-up #6 — security review of `1aecc5d` — PASS (`f4794da`)

The automated review of `1aecc5d` flagged the known gap above as fail-open (MEDIUM, validator differential): the SQL
pre-filter matched the first 3 letters of the folded skeleton against the raw handle letters, capped at 200 rows, so a
listed handle starting with a decoration word (`real.creator`), written with leet digits (`s4na.bridal`) or with
homoglyphs was never compared, and a parody of it could verify automatically. Now `listedHandles` returns every listed
handle on the platform (active creators: catalogue entries and creator-added accounts once verified) and the single
`isLookalike` rule runs in code on both sides. A `shortcut:` comment names the limit (fine for the Pakistan-only
catalogue; past ~50k profiles a platform, store the skeleton in an indexed column).

| Gate | Exit | Summary line |
|---|---|---|
| creator-portal unit | 0 | `Test Files  2 passed (2)` / `Tests  61 passed (61)` |
| creator-portal int (`mushin_test_s3`, :54331) | 0 | `Test Files  3 passed (3)` / `Tests  38 passed (38)` |
| API typecheck, lint of the changed files | 0 | — |

## Stage 3 — CP-5 escrow marketplace, end to end, live money OFF — PASS

Commit: `9449390` on `feat/overnight-2026-12-24` (local only, not pushed). Migration
`0159_escrow_marketplace_completion.sql` with its byte-identical mirror
`supabase/migrations/20261001000159_escrow_marketplace_completion.sql` (`cmp` identical); additive with the four
stated, non-destructive exceptions in its header (two 0157 guards relaxed only so a dispute split can be paid, the
leakage context check widened, the API role's policy UPDATE narrowed, a definer function for brand names); forced RLS on
every new table; `0154`–`0158` untouched. Next migration: `0160`. Paddle (`explorer` / `growth` / `scale`) and
`wp.credit_ledger` untouched. **Live money stays OFF**: `live_money_enabled` defaults to `false`, cannot be set by any
route or staff role, and cannot be `true` before the founder has confirmed the numbers and a commission is set.

### Item-by-item closure

| Item (mega prompt D.1–D.5, Stage 3 brief) | Where | Done |
|---|---|---|
| Policy settings (commission, tax, auto-release 72 h, clearance 72 h, unclaimed expiry 14 d, payout cooldown 72 h, refund rule), every number `REQUIRES_FOUNDER_CONFIRMATION`; a changed number needs confirming again; live switch OFF and DB-owner only | 0159 §1 `policy_guard`, `policy.ts`, `staff-routes.ts` `/admin/v1/escrow/policy` (+ `/confirm`) | yes |
| Deposit rail: one provider-agnostic `PaymentRailAdapter`; pilot `ManualVerifiedRailAdapter` (brand bank/wallet transfer + receipt image, staff match on the statement, reference used once); future PSP adapters fail closed; Paddle untouched | `manual-rail.ts`, `deals.ts` `submitDeposit`, `staff-service.ts` `decideDeposit`, 0159 `deposit_submissions` | yes |
| Payout security: destination encrypted (AES-GCM, last 4 only shown), change needs a sign-in in the last 15 min, 72 h cooldown, security alert logged (no email), staff verify the method, payout only to the verified owner | `payouts.ts`, 0159 `payout_method_events`, 0157 `payouts_guard` | yes |
| Tables: milestones, change requests, deliverables, disputes, reviews (deal-gated, immutable), events/timeline (append-only, also the chat), invoices, deposit submissions, payout-method events | 0159 §3–§12 | yes |
| Lifecycle D.3 incl. case 14 (a change order's extra deposit before the extra work) | `deals.ts`, `settle.ts`, `order-state.ts` (0157, 289 pairs), int tests | yes |
| Jobs: 72 h auto-release with the 24 h warning, Day-14 unclaimed refund with reminders on days 2/5/10, dry-run preview, concurrency (auto-release vs dispute at the same moment: one wins, ledger whole); scheduled in the worker every 5 minutes (`escrow_timers`, system queue), each step refuses to move money while live money is off | `jobs.ts`, `apps/worker/src/schedules.ts` + `main.ts`, `/admin/v1/escrow/timers/run` (`dryRun`), int + schedule tests | yes |
| Routes: `/v1/deals/*` (brand), `/v1/creator/deals/*`, `/v1/payouts/*`; `/admin/v1/escrow/*` deposits, payouts/holds, refunds, disputes, reviews, policy, ledger reconcile, timers — RBAC (read Admin+, money decisions Super Admin with two-factor), audit on every decision, Idempotency-Key on every write | `routes.ts`, `staff-routes.ts`, `staff/permissions.ts` | yes |
| Contact details hidden in the brief, workroom messages and reviews before and after funding, logged for staff in the Contact Sharing queue, where a warning counts toward the 2026-12-14 two-warning rule; spec edge case 15 strings ("Post at 03:00 PM", "100,000 views", "2026-12-14") left alone | `portal-data.ts` `maskOrderText`, `deals.ts`, `creator-portal/staff-routes.ts`, `creator-portal.test.ts` | yes |
| Spec edge cases 7, 8, 11–15: a transfer reference used once (any letter case, at submission and again at verification), approve/auto-release vs dispute race, payable-awaiting-claim, payout-method change cooldown, partial split, change order, false positives | `deals.ts`, `settle.ts`, `payouts.ts`; `deals.int.test.ts`, `escrow.int.test.ts`, `escrow-http.int.test.ts` | yes |
| Cross-tenant negatives (spec section 11): another brand and another creator get 404 on the order, see nothing in their lists, cannot post in it, and another creator's payout balances stay at zero | `escrow-http.int.test.ts`, `deals.int.test.ts`, E2E outsider 404 | yes |
| Frontend: Unified Order Workroom (Work / Messages / Changes / Money, timeline, milestones, deposit panel, banners "Funds secured…", step dialogs), brand checkout from the creator panel, from Approach and from a campaign's creator terms, dispute and review flows, `/dashboard/orders`, `/creator/orders`, `/creator/payouts` (masked method, cooldown, history), deal reviews on the creator panel; printable invoices, receipts and the creator's payment statement (Print or save as PDF, built from text nodes only) | `components/orders/*`, `creator/Payouts.tsx`, `CreatorMarketplace.tsx`, `Approach.tsx`, `CampaignRoster.tsx`, `Dashboard.tsx`, `CreatorPortal.tsx` | yes |
| A dialog opened from inside another (checkout over Approach or the creator panel): only the newest takes Escape and Tab, so one Escape closes one dialog | `lib/modal-focus.ts` (+ test), E2E | yes |
| `/_omega_` Marketplace: Escrow & Deposits (receipts, refunds, ledger check, timers preview/run), Payouts & Holds, Disputes (split preview), Reviews (hide/show), Marketplace Policy (Live money ON/OFF banner, `REQUIRES_FOUNDER_CONFIRMATION` badges) | `staff/EscrowPages.tsx`, `staff/EscrowCasePages.tsx`, `nav.ts`, `StaffPortal.tsx` | yes |
| Tests: E2E (customer escrow phase + staff Marketplace pages), idempotency, zero-sum ledger | `scripts/e2e-customer/escrow.mjs`, `escrow-seed.ts`, `e2e-staff/journey.mjs`, `escrow/*.int.test.ts`, `deal-copy.test.ts` | yes |
| Bundle: escrow screens are lazy route chunks (`Orders` 58.9 kB); `@mushin/contracts` marked `"sideEffects": false` (pure zod schemas, no registries or `.meta()`), so schemas no page on the first load uses leave the entry chunk. The production bundle was smoke-checked through `vite preview` with every non-local request aborted: 4 public pages render, all 9 chunks import, 0 script errors | `packages/contracts/package.json`; smoke script in the job's temp folder | yes |
| Design: same tokens (`#0A0F24` / `#06B6D4` / `#0E7490` text on light), WCAG 2.2 AA (axe in E2E), 375–1440 px | as above | yes |

### Found and fixed while gating Stage 3

| # | Found by | Problem | Fix |
|---|---|---|---|
| 1 | first full customer E2E | The escrow seed used top-level `await` in a CommonJS folder and crashed | Wrapped in `main()` |
| 2 | escrow E2E | Audit check looked for the wrong target; ambiguous Message box; star ratings used `aria-label` without a role (axe `aria-prohibited-attr`) on the Workroom and the staff Reviews page | Check `target_id = orderId` + `metadata.depositId`; exact label; `role="img"` / `radiogroup` |
| 3 | escrow E2E | The page init script put the old sign-in back on every reload, so the stale sign-in check could not run | Init script sets the session only when none is stored |
| 4 | full customer E2E (axe) | Timeline chips `text-slate-500` on `bg-slate-100` at 12 px: contrast below 4.5:1 | `text-slate-600`; chips are inline blocks so wrapped text keeps its shape |
| 5 | scope re-read (D.3, D.5, section 8, 9, 11) | Escrow timers ran only from the staff console; no funded-order button in Approach or a campaign; invoices and statements not printable; spec edge case 15 strings and Creator-vs-Creator negatives not tested | Worker schedule `escrow_timers` (5 min); `FundedOrderAction` in Approach and the campaign terms drawer; `printStatement`; tests added |
| 6 | E2E of the Approach checkout | Two open dialogs both took Escape and Tab (also true before Stage 3 for the creator panel and its checkout) | `modalStack` in `useModalFocus`: only the newest dialog takes the keyboard; Escape uses `stopImmediatePropagation` |
| 7 | escrow E2E on a reused database | The fixed transfer reference `IBFT-E2E-0001` was refused as already used (the edge case 7 guard working); no test covered that refusal | E2E reference per run; int test: same reference in another letter case → 409 `reference_used` |
| 8 | screenshots at 375 px | Payment history titles cut to "E2…"; the payout method card squeezed the account title one word per line | Title on its own line on phones; 12rem basis lets the badge wrap |
| 9 | production build (+8 kB entry chunk) | `@mushin/contracts` re-exports all schemas and had no `sideEffects` flag, so every zod schema was in the entry chunk | `"sideEffects": false`: entry 817.06 → 763.15 kB (gzip 243.28 → 228.26), smoke-checked |


### Gate (final code; raw lines and exit codes)

Working tree = the Stage 3 commit's files. DB tests on the disposable cluster `127.0.0.1:54331` (fresh database
`mushin_test_stage3_full`); `:54330` and the port-5432 `postmaster.pid` untouched. Logs in the job's temp folder.

| Gate | Command | Exit | Result |
|---|---|---|---|
| Typecheck (root) | `npm run -s typecheck` | 0 | clean |
| Lint | `npm run -s lint` | 0 | clean |
| Boundaries | `npm run -s boundaries` | 0 | `✔ no dependency violations found (755 modules, 3313 dependencies cruised)` |
| Unit | `npm run -s test:unit` | 0 | `Test Files  139 passed (139)` / `Tests  1016 passed (1016)` |
| Frontend typecheck | `npx tsc --noEmit -p tsconfig.json` | 0 | clean |
| Frontend tests | `npx vitest run` | 0 | `Test Files  29 passed (29)` / `Tests  130 passed (130)` |
| Frontend production build | `NODE_ENV=production npx vite build` (after the `sideEffects` fix) | 0 | entry `index-*.js` **763.15 kB / gzip 228.26 kB** (baseline 799.17 / 238.26: −36.02 / −10.00; Stage 2 809.04 / 241.48: −45.89 / −13.22). Route chunks: Dashboard 382.53, StaffPortal 439.68, Orders 58.85, CreatorPortal 49.65 kB |
| Production bundle smoke | `vite preview` + Chrome, every non-local request aborted | 0 | 4 public pages render, 9 chunks import, 0 script errors |
| Integration (full, fresh DB) | `TEST_DATABASE_URL=…54331/mushin_test_stage3_full npx vitest run --project int` without the 4 Meilisearch files | 0 | `Test Files  103 passed \| 6 skipped (109)` / `Tests  965 passed \| 14 skipped (979)`, 4270.87 s. Skipped: the 5 live/paid-provider files and the acceptance corpus (same 6 as before). **NOT RUN**: the 4 Meilisearch files (Meilisearch stays stopped, owner rule) |
| Customer E2E | `E2E_PG_PORT=54331 npm run -s e2e:customer` | 0 | run `customer-20261226-113511-1`: main **129/0**, break-it **51/0**, after-restart **54/0**, creator **47/0**, escrow **47/0** (incl. Approach checkout + one-Escape, printable invoice, payouts stale/fresh sign-in, 375 px layout and axe on Workroom and Payouts, no console errors, no 5xx) |
| Staff E2E | `E2E_PG_PORT=54331 npm run -s e2e:staff` | 0 | run `staff-20261226-115120-1`: **81/0** (incl. the five Marketplace pages for Admin, Live money OFF banner, `REQUIRES_FOUNDER_CONFIRMATION` badge, ledger balanced) |
| Migration mirror | `cmp 0159 … 20261001000159 …` | 0 | identical |


### Limits, NOT RUN and stubs (stated, not hidden)

- **NOT RUN:** the 4 Meilisearch integration files (Meilisearch stays stopped, owner rule). Search in the E2E runs
  PostgreSQL-only.
- **By design, not live:** future PSP adapters (NayaPay / Safepay / PayFast / Raast) are typed stubs that refuse
  every call. No webhook is accepted; no money moves through an API. Payout, receipt and security-alert e-mails are
  logged only (`delivery = 'logged_only'`).
- **Live money is OFF** everywhere, including the escrow timers the worker now runs. The E2E switches it on only in
  its disposable `mushin_e2e` database, then off again.
- **Print:** "Print or save as PDF" opens a plain page and calls the browser's print. The E2E checks the page's
  content with `print()` stubbed; real printing and PDF output were not tested in this environment.
- **Nested dialogs:** the one-Escape fix covers dialogs built on `useModalFocus` (Approach, the creator-portal
  dialogs, the checkout). Panels with their own Escape handler are still closed by an Escape no dialog takes.
- Load, stress, soak, fault-injection and the whole-application inventory are Stage 4 (CP-7) work. They were not
  part of this gate.

### Founder decisions needed (NEEDS APPROVAL; nothing below is switched on)

1. Commission rate, tax withholding and every timer (auto-release, clearance, unclaimed expiry, payout cooldown):
   all `REQUIRES_FOUNDER_CONFIRMATION`; no commission is set.
2. Switching live money on: a database-owner step after the founder confirms (no route or staff role can do it).
3. The escrow deposit account shown to brands reuses the bank-transfer account already on the Billing page
   (`BankTransfer.tsx`); confirm it is the right account for marketplace deposits.
4. Money decisions (verify deposits, send payouts and refunds, resolve disputes, change the policy) are Super Admin
   with two-factor; Admin reads every queue and moderates reviews. Confirm the split.
5. Escrow terms and the Creator Agreement escrow clauses: legal text to approve (checkout shows a plain summary).
6. Payout and receipt e-mails: MUSHIN sends none yet (alerts are logged only).

### Stage 3 follow-up #1 — security review of `9449390` — PASS (`003e1ed`)

The automated review of the Stage 3 commit flagged five MEDIUM findings; a second pass flagged a sibling of the fifth.
All six are fixed in one commit with migration **0160** (`0160_escrow_reference_and_payee.sql` and its byte-identical
`supabase/migrations/20261001000160_escrow_reference_and_payee.sql`). Live money stays off.

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Delivery links stored unchecked | each link through the portal's `checkLink`: contact/payment links dropped, logged (`order_message`), noted as `[messaging link hidden]`; only the canonical https form stored; unreadable addresses refused (`reason: link`) | `deals.int.test.ts` "offer titles … delivery link is dropped and logged" |
| 2 | Offer title, usage rights and milestone titles not masked | all go through the contact masker with the brief | same test (snapshot and `order_milestones` carry no phone/e-mail) |
| 3 | Transfer reference compared case-insensitively only | one normal form (upper case, letters and digits) in the duplicate check and every ledger `external_ref` (deposit, payout, refund); 0160 `escrow.normalized_reference` + unique index `deposits_reference_once` among non-rejected receipts settles a race | "a reference is one transfer however it is typed … exactly one gets through" (2 racing brands → 1 accepted, 1 `reference_used`); unit `normalizeReference` |
| 4 | Rejection reason in the shared timeline | the event carries no body; the reason stays on the deposit row (brand only) | "a rejected receipt's reason reaches the brand, never the creator's timeline" |
| 5 | Payee = oldest of several verified owner accounts | a creator with ≠ 1 distinct verified owner account is paid by nobody: API `owner_ambiguous` (CONFLICT), held payable unchanged; 0160 `payouts_guard` counts owners | "two verified owner accounts … nobody is paid, by the API or the database" (direct insert refused: `2 verified owner accounts`) |
| 6 | (second pass) the staff payout queue still joined the oldest owner's method, so a two-owner order could show as ready | the queue joins a method only when there is exactly one owner; a two-owner order is listed under Awaiting claim with `ownerAmbiguous`, and the console says to settle the claim first | same int test, queue assertions |

Not adopted: pinning the payee when the creator accepts (no staff override exists, and a legitimate ownership change
would leave the order stuck); staff settle the claim instead.

| Gate | Exit | Summary line |
|---|---|---|
| escrow + creator-portal int (`mushin_test_s3`, :54331) | 0 | `Test Files  6 passed (6)` / `Tests  66 passed (66)` |
| db package + escrow int on a fresh database (`mushin_test_f1`; 0160 from scratch) | 0 | `Test Files  15 passed (15)` / `Tests  153 passed (153)` |
| root typecheck · lint · boundaries | 0 · 0 · 0 | — · — · `✔ no dependency violations found (756 modules, 3320 dependencies cruised)` |
| unit | 0 | `Test Files  139 passed (139)` / `Tests  1017 passed (1017)` |
| frontend tsc · vitest | 0 · 0 | — · `Test Files  29 passed (29)` / `Tests  130 passed (130)` |
| frontend production build (`NODE_ENV=production`) | 0 | `index-*.js 763.15 kB │ gzip: 228.26 kB` (unchanged) |
| customer E2E `customer-20261226-123712-1` (fixes 1–5) | 0 | main 129/0, breakit 51/0, after-restart 54/0, creator 47/0, escrow 47/0 (328/0) |
| staff E2E `staff-20261226-130822-1` (after fix 6) | **1** | `{"passed":83,"failed":1}`: the 81 checks that existed before all pass (escrow queues included); of 3 new Stage 4 role-matrix checks (uncommitted here) 2 pass and 1 **FAILS** on a pre-existing defect, below |

NOT RUN for this follow-up: the full int suite (last full run on `9449390`: 103 files / 965 tests passed); 0160 touches
only escrow tables and functions, whose tests ran above on a reused and on a fresh database. It runs in the Stage 4 gate.
The customer E2E ran before fix 6 (which changes only the staff payout queue and its console row); the staff E2E ran after.

The one staff E2E failure is not from this commit (none of its routes are in the diff). The new generated role matrix
(Stage 4, `scripts/e2e-staff/role-matrix.mjs`) found that four rate routes declare `catalogue.review.read` (every staff
role) while the database functions behind them (0146, Codex, Dec) allow only Admin and Super Admin: Support gets
**500** on `GET /admin/v1/catalogue/rate-questions`, `/rate-targets` and `/creators/:id/rate-history`, and 403 on
`/creators/:id/rates`. The console already hides these from Support. Fixed as the first Stage 4 item.


### Stage 3 follow-up #2 — security review of `003e1ed` — PASS (`bdf2c14`)

The automated review of follow-up #1 flagged two MEDIUM parser/validator differentials. Both are fixed in one commit
with migration **0161** (`0161_escrow_reference_chars.sql` and its byte-identical
`supabase/migrations/20261001000161_escrow_reference_chars.sql`). Live money stays off.

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Transfer-reference normal form differs between the API and the database for letters outside ASCII: JavaScript upper-cases `ı` to `I` and `ß` to `SS`, `escrow.normalized_reference` strips them, so `ıBFT5566` and `IBFT5566` could pass the duplicate check as two references | a reference is ASCII letters, digits, spaces and `. _ / # : -` only, with ≥ 3 letters or digits (`transferReferenceSchema` for deposit, payout, refund and dispute refund); `normalizeReference` refuses anything else and strips before it upper-cases, the database's order; 0161 adds the same character CHECKs on the three reference columns and keeps only the normal form in `ledger_postings.external_ref` (NOT VALID: existing rows not re-read, every new row checked); the Workroom checks the reference before uploading the receipt | unit: `ıBFT778899`, `straße-12345`, full-width, zero-width and `+` refused; int: `ıBFT5566` refused by the API (`reference`) and by the database (`deposit_submissions_reference_chars`) |
| 2 | The text masker had its own, shorter host list than `checkLink`: `whatsapp.com`, `m.me`, `paypal.com` or `wa%2Eme` in a note, title or usage rights stayed visible | one list, `CONTACT_HOSTS`: every word of a text is percent-decoded (up to 3 times) and checked against it, so text and links hide the same hosts and log them | unit: every host plain, `%2E`, `%252E`, as a URL and upper case is masked with its kind; ordinary text (`otherwise.com`, `instagram.com/p/abc`, "Budget 50% upfront") unchanged |

`escrow.int.test.ts` posted a raw `REF-<uuid>` straight through `escrow.post`; it now posts a normal-form reference (the
new CHECK would otherwise fire before the balance checks it means to test). Not done: showing staff the normal form
next to the reference as typed.

| Gate | Exit | Summary line |
|---|---|---|
| unit: escrow, creator-portal, contracts | 0 | `Test Files  10 passed (10)` / `Tests  146 passed (146)` |
| escrow + creator-portal int (`mushin_test_s3`, 0161 applied) | 0 | `Test Files  6 passed (6)` / `Tests  66 passed (66)` |
| db package + escrow + creator-portal int on a fresh database (`mushin_test_f2`; 0161 from scratch) | 0 | `Test Files  18 passed (18)` / `Tests  191 passed (191)` (618 s) |
| api tsc · root typecheck · lint · boundaries | 0 · 0 · 0 · 0 | — · — · — · ``✔ no dependency violations found (756 modules, 3321 dependencies cruised)`` |
| unit (full) | **1**, then 0 | `first run under load: `Test Files  3 failed | 136 passed (139)`, 4 tests **timed out** (5 s / 60 s limits: migration-mirror check, payments-closed scan, committed-tree secret scan; 117 s run); rerun idle: `Test Files  139 passed (139)` / `Tests  1019 passed (1019)` (80 s)` |
| frontend tsc · vitest | 0 · 0 | — · `Test Files  29 passed (29)` / `Tests  130 passed (130)` |
| frontend production build (`NODE_ENV=production`) | 0 | `index-*.js 763.15 kB │ gzip: 228.27 kB` |
| customer E2E `customer-20261226-140146-1` | 0 | main 129/0, breakit 51/0, after-restart 54/0, creator 47/0, escrow 47/0 (328/0) |
| staff E2E `staff-20261226-141914-1` (with the Stage 4 rate-route fix, uncommitted at the time) | 0 | `{"passed":84,"failed":0}`; role matrix: 159 staff routes, 578 refusals checked, 190 allowed reads, 186 allowed changes not called |

The unit timeouts are load, not code: the same three files pass in the idle rerun, and none of their inputs is in this
diff except the new migration mirror, which `cmp` confirmed byte-identical. NOT RUN here: the full int suite (it runs in
the Stage 4 gate).

### Stage 3 follow-up #3 — security review of `bdf2c14` — PASS (`1393c28`)

The automated review of follow-up #2 flagged two MEDIUM findings in the contact masker; both were real and are fixed.

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Overlap suppression: a match overlapping an earlier one was dropped, so the host pass masking only `7/wa.me` left `0300 123456` visible in `0300 123456 7/wa.me` (same for `sana [at] gmail [dot] com/wa.me`) | every pass keeps every match; `maskLeaks` filters by kind first, then merges overlaps into one hidden span named after its longest match; the leakage log gets every kind in the span | both examples hidden whole (`Call [phone hidden] now`); a kind left out cannot shorten one asked for |
| 2 | All-or-nothing decoding: a stray `%` made `decodeURIComponent` throw, so `wa%2Eme%` was checked undecoded | each ASCII `%XX` escape decoded on its own; every intermediate form checked (also UTF-8-decoded with look-alikes folded); a word still changing after 10 rounds is hidden as a link | `wa%2Eme%`, `100%-wa%2Eme`, 4 and 6 encoding rounds, `wa%EF%BC%8Eme` hidden; 11 rounds hidden; `100%` / `50%25` untouched |

Side effect, accepted: a contact link that also carries a long digit run now logs both kinds (the text is hidden once).

| Gate | Exit | Summary line |
|---|---|---|
| unit: creator-portal, escrow | 0 | `Test Files  3 passed (3)` / `Tests  97 passed (97)` |
| creator-portal + escrow int (`mushin_test_s3`) | 0 | `Test Files  7 passed (7)` / `Tests  72 passed (72)` (with the uncommitted Stage 4 tests in the tree) |
| root typecheck · lint (touched modules) | 0 · 0 | — |

NOT RUN for this follow-up: full unit, full int and both E2E suites; they run in the Stage 4 gate.

### Stage 3 follow-up #4 — security review of `1393c28` — PASS (`75cd631`)

Two MEDIUM decoding differentials, both real, both fixed in `contact-leakage.ts`:

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Non-ASCII escapes still went through a whole-word `decodeURIComponent`; a stray `%` made it throw, so `wa%EF%BC%8Eme%` stayed visible | every run of `%XX` escapes read as UTF-8 on its own (`Buffer`, never throws), round by round; look-alikes folded in every form | `wa%EF%BC%8Eme%`, `t%EF%BC%8Eme/x?%`, `w%D0%B0.me%` (Cyrillic) hidden |
| 2 | Decoded words were checked for hosts only: `sana%40gmail.com`, `sana%2540gmail.com`, `0300%2D1234567` stayed visible | every decoded form is also matched against the email, phone (`isPhoneLike`), handle and link patterns; a host found in any form wins the label | those three plus `%40sana.contact` hidden with the right kind |

| Gate | Exit | Summary line |
|---|---|---|
| unit: creator-portal, escrow | 0 | `Test Files  3 passed (3)` / `Tests  98 passed (98)` |
| creator-portal + escrow int (`mushin_test_s3`) | 0 | `Test Files  7 passed (7)` / `Tests  72 passed (72)` |
| root typecheck · lint (creator-portal) | 0 · 0 | — |

NOT RUN for this follow-up: full unit, full int and both E2E suites; they run in the Stage 4 gate.

### Stage 3 follow-up #5 — security review of `75cd631` — PASS (`fd0e048`)

Three MEDIUM findings, all from decoding one word at a time; all real. The masker now decodes the **whole text** round by
round with a position map back to what the person wrote (the same technique as the look-alike folding), and every pass
(host list, email, links, phone with `isPhoneLike`, handle, digit words) runs on every decoded form.

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | One kind per decoded word: a kinds filter could drop the kind it asked for | every match of every kind kept, then filtered, then merged | `0300%2D1234567%2Fsana%40gmail.com` with only emails asked for: the email is hidden; both kinds logged |
| 2 | Only the first phone candidate was validated | every match validated | `Order 12345%2D67890 call 0300%2D1234567`: the order number stays, the phone is hidden |
| 3 | A contact split over words with an encoded piece was missed | whole-text decoding | `Call 0300 %3123 4567 today` → `Call [phone hidden] today` |

| Gate | Exit | Summary line |
|---|---|---|
| unit: creator-portal, escrow | 0 | `Test Files  3 passed (3)` / `Tests  99 passed (99)` |
| creator-portal + escrow int (`mushin_test_s3`) | 0 | `Test Files  7 passed (7)` / `Tests  72 passed (72)` |
| root typecheck · lint (creator-portal) | 0 · 0 | — |

NOT RUN for this follow-up: full unit, full int and both E2E suites; they run in the Stage 4 gate.

### Stage 3 follow-up #6 — security review of `fd0e048` — PASS (`60068ab`), finding **HIGH**

The folding kept one position entry per code point while its text is indexed per UTF-16 unit: every emoji before a
contact shifted the mask one character early. Confirmed against `fd0e048` with seven emoji:
`call 0300 1234567 thanks` → `call 0300 123[phone hidden]` (most of the number visible, the word after it eaten).
The defect dates from the Stage 2 folding (`96be2d5`) and reached every pass, so it was live in Stage 2/3 masking on
this branch (local only; never pushed or deployed).

Fix: one map entry per UTF-16 unit in `foldConfusables`; the folding, every decoding round and every composed map
check `from.length === to.length === text.length` and throw on a mismatch (the text is refused, not mis-masked).
Test: emoji (skin tone, flag) written and percent-encoded before a phone, an email, a link and an encoded email, with
text after the contact → `… call [phone hidden] thanks …`.

| Gate | Exit | Summary line |
|---|---|---|
| unit: creator-portal, escrow | 0 | `Test Files  3 passed (3)` / `Tests  100 passed (100)` |
| creator-portal + escrow int (`mushin_test_s3`) | 0 | `Test Files  7 passed (7)` / `Tests  72 passed (72)` |
| root typecheck · lint (creator-portal, escrow) | 0 · 0 | — |

NOT RUN for this follow-up: full unit, full int and both E2E suites; they run in the Stage 4 gate.

## Stage 4 — CP-7 full verification (with the CP-6 admin-readiness checks) — PASS

Commits on `feat/overnight-2026-12-24` (local only, not pushed): `c765091` (generated staff role matrix; rate routes
match the database), `189825b` (tenant isolation, escrow concurrency and volume tests; payout-queue and AI-audit
fixes), `990426d` (customer E2E axe wait), `4222f76` (reports). The contact-masker security follow-ups #2–#6 of Stage 3
(`bdf2c14` … `60068ab`, logged above) were found and fixed during this stage. No migration in Stage 4 (next: `0162`).
Everything ran on the disposable cluster `127.0.0.1:54331`; `:54330`, the port-5432 `postmaster.pid`, live Supabase,
Vercel, Paddle and every provider untouched; no email, payment or paid call.

### Item-by-item closure (scope 11, 12, 17–21, 23 CP-6/CP-7, 24, 25; checklist from the scope PDF re-read)

| Item | Where | Status |
|---|---|---|
| Codex work-completion matrix (17.2) | `docs/audit/codex-work-completion-matrix.md` §6 | PASS (updated) |
| Feature / route / job / admin inventory with the status words (18.1, 24.3) | `docs/audit/01-feature-inventory-and-status.md` §8 | PASS |
| Admin role matrix CEO / Admin / Reviewer / Support / Brand / Creator, positive and negative (21.4) | `scripts/e2e-staff/role-matrix.mjs`; `admin-console-readiness.md` §7 | PASS for the roles in code; **Reviewer does not exist** (NEEDS APPROVAL) |
| Unit, int (fresh UTF-8 DB), E2E customer + staff, 1440 / 390 / 375 widths | gate below | PASS |
| Regression list (12) | `09-regression-compatibility-frontend-report.md` §4.1 | PASS (each item mapped to a test that ran) |
| Security 19.4: Brand A vs B, Creator A vs B (orders, messages, claims, audience, drafts, rates, payouts); unverified / disputed users; Support vs CEO-only; AI cannot change money or identity | `escrow-http.int.test.ts`, `portal-flow.int.test.ts`, `portal-security.int.test.ts`, role matrix, `ai-review.int.test.ts`; `03-security-audit-report.md` §5.2 | PASS |
| Dependency scan against the lockfiles | `03-security-audit-report.md` §5.3 | Done; critical/high only in dev / install tooling (vite, tar): NEEDS APPROVAL to upgrade |
| AI review 20.9 (routing, failures, budget, no secrets, prompt injection, human approval, settings, re-run history, fallback) | `03-security-audit-report.md` §5.4 | PASS (provider disabled, `AI_REVIEW_ENABLED=false`, 20.7 upload disabled, no paid call) |
| Performance 19.1: bundle; query plans on queues and escrow | `04-…` §6, `05-…` §8.2 | PASS; web vitals NOT RUN (no Preview deployment) |
| Load / stress / spike / volume 19.2 (local): escrow money path, deposit review, escrow transitions, dispute split, payout prep | `escrow-load.int.test.ts`; `05-…` §8 | PASS (service + DB level); HTTP-level load on the new routes NOT RUN |
| Reliability 19.3: DB outage mid-transaction, restore, duplicate steps, timer backlog, provider failures, API restart | `06-…` §5, `07-…` §6 | PASS; cache outage N/A (no cache), worker kill and SIGTERM NOT RUN |
| Admin 21.2 / 21.3: every route reachable by the intended role, counts reconcile, actions persist, RBAC server-side | role matrix; queue-window fix; staff E2E | PASS |
| Accessibility (axe on every page visited, keyboard, dialogs) | customer + staff E2E | PASS |

### Found and fixed in Stage 4

| # | Found by | Problem | Fix | Test |
|---|---|---|---|---|
| 1 | generated role matrix | Rate routes declared `catalogue.review.*` (every staff role), the database allows Admin+: Support got 500 on three reads (follows FUNC-005) | `catalogue.rates.read` / `.manage` (Admin+, manage with two-factor); every rate method maps 42501 to 403 (`c765091`) | staff E2E role matrix; `rates.int.test.ts` |
| 2 | 1,000-order volume run | Staff payout queue: one 300-row window held every bucket, so a waiting payout could leave Ready and counts stopped at 300 | open payouts all listed oldest first; Paid history cut separately; counts from the table; deposits and disputes oldest first (`189825b`) | queue-window test; volume run |
| 3 | AI review checklist (20.9) | Audit entries had no case version | `caseVersion` on each entry (`189825b`) | re-run test |
| 4 | five automated security reviews | Contact masker: nine Medium differentials and one **High** (each emoji before a contact moved the mask one character early) | Stage 3 follow-ups #2–#6 | `creator-portal.test.ts` |
| 5 | customer E2E (2 of 23 runs) | axe scanned the sign-up button mid-fade | the scan waits for finite animations; contrast findings print colours and ratio (`990426d`) | customer E2E rerun |

Found, not fixed (register): **SEC-010** (Low) the audience proof image is stored under the caller's own prefix before
the profile check, leaving an orphan file on a refused request; **PERF-006** (Low) no index on `escrow.orders.status`.

### Gate (final code `990426d`; raw lines and exit codes)

| Gate | Command | Exit | Result |
|---|---|---|---|
| Typecheck (root) | `npm run -s typecheck` | 0 | clean |
| Lint | `npm run -s lint` | 0 | clean |
| Boundaries | `npm run -s boundaries` | 0 | `✔ no dependency violations found (758 modules, 3326 dependencies cruised)` |
| Unit | `npm run -s test:unit` | 0 | `Test Files  139 passed (139)` / `Tests  1024 passed (1024)` (73.4 s) |
| Frontend typecheck | `npx tsc --noEmit -p tsconfig.json` | 0 | clean |
| Frontend tests | `npx vitest run` | 0 | `Test Files  29 passed (29)` / `Tests  130 passed (130)` |
| Frontend production build | `NODE_ENV=production npx vite build` | 0 | `index-14wTyNgE.js 763.15 kB │ gzip: 228.27 kB` (baseline 799.17 / 238.26) |
| Integration (full, fresh DB `mushin_test_stage4_full`, code `189825b`) | `TEST_DATABASE_URL=…54331/mushin_test_stage4_full npx vitest run --project int` without the 4 Meilisearch files | 0 | `Test Files  104 passed \| 6 skipped (110)` / `Tests  975 passed \| 14 skipped (989)`, 4,374.7 s. Skipped: the same 6 files as in Stage 3 (the 5 live / paid-provider files and the acceptance corpus); the extra file is the new `escrow-load.int.test.ts` |
| Customer E2E, first run (code `189825b`) | `E2E_PG_PORT=54331 npm run -s e2e:customer` | **1** | `customer-20261226-170333-1`: main 129/0, break-it 51/0, after-restart **53/1** (axe, sign-up button mid-fade), creator 47/0, escrow 47/0 |
| Customer E2E, after `990426d` | same | 0 | `customer-20261226-173102-1`: main **129/0**, break-it **51/0**, after-restart **54/0**, creator **47/0**, escrow **47/0** |
| Staff E2E (code `189825b`) | `E2E_PG_PORT=54331 npm run -s e2e:staff` | 0 | `staff-20261226-171936-1`: **84/0**; role matrix 159 routes, 578 refusals, 190 allowed reads, 186 allowed changes not called |
| Escrow volume | `ESCROW_LOAD_ORDERS=1000 ESCROW_LOAD_CONCURRENCY=50 … escrow-load.int.test.ts` | 0 | 1,000 orders in 125.1 s (7.99 orders/s), 3 timer runs, every order paid once, 3 postings each, ledger sum 0 |
| Database outage drill | `pg_ctl stop -m fast` mid-transaction, then `start` | 0 | write in flight rolled back; `ECONNREFUSED` in 14 ms during the outage; back in 0.9 s; same pool answers |
| Restore drill | `pg_dump -Fc` → `pg_restore --exit-on-error` | 0 | 2 s / 9 s; every count, trigger, policy, grant and the append-only ledger identical |
| Migration mirrors 0155–0161 | `cmp` | 0 | all identical |

### Limits, NOT RUN and stubs (stated, not hidden)

- **NOT RUN:** the 4 Meilisearch integration files (engine stopped, owner rule); HTTP-level load on the new routes;
  a soak over 10 minutes; web vitals (needs a Preview deployment); worker killed mid-job; SIGTERM during a request.
- Load numbers are from one laptop with one PostgreSQL; the projection (~25,000 complete orders an hour) is labelled
  as such. The manual bank-transfer rail is limited by people checking statements, not by the system.
- The axe fix addresses a flake seen in 2 of 23 runs; one clean run does not prove it gone. A future failure prints
  the measured colours.

### Founder decisions needed (NEEDS APPROVAL; nothing below is switched on)

1. Add a Reviewer staff role (the scope's matrix names one; the code has CEO, Admin and Support).
2. Let Support read creator rates (Admin and CEO only today, in the database and the console).
3. Upgrade `vite` / `tar` (critical / high advisories, development and install tooling only).
4. Remove the unused `staff.security.read` action.
5. Everything listed under Stage 3 (commission, tax, timers, live money, deposit account, money-role split, escrow
   legal text, payout e-mails) is still open.

## Stage 5 — Diagrams — PASS for the sources; C-1–C-8 and rendering NEEDS APPROVAL

Commit `25c574e` on `feat/overnight-2026-12-24` (local only, not pushed). Docs only: no code, no migration (next
`0162`). Read-only queries on the disposable cluster `:54331` (fresh `mushin_test_seed0161`, migrated 0001→0161 with
`node --import tsx packages/db/src/migrate-cli.ts --test`, no `.env` loaded; and `mushin_test_stage4_full`).

### Item-by-item closure (locked plan, Stage 5)

| Item | Result | Status |
|---|---|---|
| Update all 13 editable diagram sources to the finished code and schema | `docs/project-documentation/diagrams/` (12 `.mmd`, 1 `.puml`); see below | PASS |
| Settle doc-vs-code contradictions C-1–C-8 with the founder | each re-checked against the clean 0161 seed and the documents (table below); all still stand; they are business prices / policy, so nothing was changed | **NEEDS APPROVAL** (founder) |
| Render images once a renderer is approved | no renderer installed; not rendered | **NEEDS APPROVAL** |

### What changed in the diagrams

| File | How it was made or checked | Change |
|---|---|---|
| `state-escrow-order.mmd` | generated from `ORDER_TRANSITIONS`; all **289** pairs = `escrow.order_transition_allowed` | 28 edges labelled with the code that makes each move (brand, creator, staff, timer); `disputed → in_progress` marked "database allows, no route" |
| `state-creator-claim.mmd` | generated from `CLAIM_TRANSITIONS`; all **64** pairs = `creator.claim_transition_allowed` | 25 edges labelled; nothing in code enters `unverified` (as a move) or `auto_verified_via_anchor` (anchor-link matches go to staff), so those edges are marked |
| `erd-creator-escrow.mmd` | generated from the **44** foreign keys of the 27 `creator` / `escrow` tables at 0161 | was 13 hand-drawn edges for 0156/0157; one was wrong (`claim_tokens` points at the account that *used* it and at the profile, not at an issuing account); cardinality from unique indexes (5 partial ones explained) |
| `erd-catalogue`, `erd-workspace-billing`, `erd-workspace-work` | every drawn edge (10 / 15 / 15) checked against the foreign keys at 0161: all real | headers to 0161; Facebook platform (0158); `contact_reveals` marked retired |
| `c4-context`, `c4-container` | read against `vercel.json`, integrations, `schedules.ts` | creator portal and escrow (local), bank / wallet transfers, Google OAuth for YouTube proof (no client id live), Resend (optional); deposit receipts are kept **in Postgres** (`bytea`), proof screenshots in the private `creator-proofs` bucket; worker escrow timers |
| `dataflow.mmd` | read against `creators/service.ts`, `approach/rates.ts`, `escrow/payouts.ts`, `contact-leakage.ts` | contact reveal retired (6 Dec, `reveal_retired`); contacts decrypted server-side only to send; server-side contact masker before brands read creator text; sealed payout destinations |
| `deployment`, `modules`, `seq-catalogue-search`, `use-cases.puml` | read against the code | live still 0154 / 14 Dec code; 758 modules / 0 violations; the worker imports API modules (escrow timers); Claimed badge and claimed-only filter; use cases for creators, brands' escrow orders and the CEO / Admin / Support split from `permissions.ts`; reveal removed |

Checks: generator (job tmp `diagrams-gen.mts`) exit 0, `problems: []`. Structural check of all 13 files (job tmp
`diagrams-lint.py`: diagram type, line grammar, quotes and brackets, every id in an edge declared) exit 0 on the real
files, and it flagged each of four injected faults (bad arrow, missing ER label, undeclared node, undeclared use
case). This is not a renderer: layout and the renderers' own parsers were **not** run.

### C-1–C-8 re-checked (26 Dec, clean 0161 seed)

| # | Document says | Code / seed at 0161 | Still a contradiction |
|---|---|---|---|
| C-1 | `docs/README.md`: Rs 4,900 / 12,900 / 24,900, 2,500 / 12,000 / 35,000 credits | USD 17 / 30 / 50 (`charge_monthly_minor` 1700 / 3000 / 5000), 5,000 / 15,000 / 45,000 credits | yes |
| C-2 | Search 50, Live Discovery start 50 | `search_existing` 200 (random 50–200, `search_min_credits` 50), `find_new` 500 | yes |
| C-3 | trial 14 days, 2,500 credits | 14 days, **1,000** credits, Starter | yes |
| C-4 | annual billing not offered (OD-002) | `annual_billing_enabled = true`; yearly USD 163.20 / 288 / 480 (13.60 / 24 / 40 a month) | yes |
| C-5 | `topup_packs.validity_months` 12 | top-ups granted with `expiresAt: null` (`bank-transfer.ts`); 0045 refuses expiring top-up credit | yes |
| C-6 | "Scale (`scale`)" | plan `scale` is named "Agency" | yes |
| C-7 | `README.md` explains switching to Paddle sandbox | Paddle payments switched off by the owner until the account is verified | yes |
| C-8 | E2E matrix row 15 (fixed 25 Dec) | row now says reveal retired, 403 `reveal_retired`, no charge | resolved (listed so the change is visible) |

### Founder decisions needed (NEEDS APPROVAL)

1. C-1 to C-7: confirm the seed values are the truth (then `docs/README.md` and `README.md` are corrected in the same
   commit as the next price change, as `docs/README.md` asks), or say which value is right.
2. Approve a diagram renderer. A copy of `@mermaid-js/mermaid-cli` 12 (`mermaid` 12.1.0) is already in the local npx
   cache from 12 Oct; it was **not** run. PlantUML would need Java.

## Stage 6 — CP-8 final documents and PDFs — PASS; diagram drawings NEEDS APPROVAL

Commit `ebf3cc6` on `feat/overnight-2026-12-24` (local only, not pushed; 54 files). Docs and the two doc scripts only:
no product code, no migration (next `0162`). Read-only use of the disposable cluster `:54331`
(`mushin_test_stage4_full`, at 0161) for the generated reference docs. No `.env` read, no paid call, nothing live.

### Item-by-item closure

| Item | Result | Status |
|---|---|---|
| Update the Markdown docs to the Stage 2–5 state | `docs/project-documentation/` 00–28 and 99 (edition 0.2, 26 Dec); `docs/roles/*`; `docs/completion/RUNBOOK.md`, `TEST_REGISTER.md`, `E2E_COVERAGE_MATRIX.md`; `docs/design/FRONTEND_REQUIREMENTS.md` (ADM rows changed by the console redesign); `docs/audit/02`, `11` | PASS |
| Traceability matrix | `14-requirements-traceability-matrix.md`: BUS → FR → design → code → test → result, Stage 4 results; gaps listed | PASS |
| Generated references | `node scripts/docs/generate-reference-docs.mjs <:54331/mushin_test_stage4_full>` exit 0: 0161, 7 schemas, 145 tables, 1,565 columns, 309 routes, 165 env vars; cut text now ends with "…" (26 env notes, 1 route, 6 dictionary cells) | PASS |
| Embedded diagrams | the 13 Stage 5 sources are printed as source text under "Not rendered (NEEDS APPROVAL)" | **NEEDS APPROVAL** (renderer) |
| Real CP-7 results | Stage 4 numbers in the test register, SRS, traceability, performance and reliability docs | PASS |
| PDFs, page by page | 14 files, 434 pages, `node scripts/docs/render-pdfs.mjs` exit 0 | PASS (scope below) |

### Checks (exact results)

- `pdf-pages.py` (every page: header `v0.2 · 2026-12-26`, footer, no empty page, no leftover markup/placeholders):
  `total pages 434 problems 1`: QA p3 "�" is quoted source text (BUG-07's description), not a defect. Exit 0.
- `layout-check.py`: 25 Dec files `pages 365 heading is the last block 36`, literal `*pairs*` 23; final
  `pages 434 heading is the last block 0; heading in the last two blocks 12; literal *emphasis* 12` (all 12 inside
  diagram source code). Exit 0.
- Renderer cases (job tmp `unit/inline-cases.mjs`): `8/8 passed`, exit 0; the same cases failed on the old renderer
  (negative control, 3/3 fail earlier the same day).
- Word-count diff before/after the renderer fixes: 0 words lost in the 9 packs whose sources did not change.
- `npx eslint scripts/docs/render-pdfs.mjs scripts/docs/generate-reference-docs.mjs`: exit 0. No repo test covers
  these scripts (grep).
- By eye: 263 of 434 pages on the render before the last text corrections (all 180 of the complete edition, all of
  QA, product requirements, use cases, reliability, guides, performance, pages 1–2 of the rest), then the 9 corrected
  pages on the final render. **Not viewed by eye:** 171 pages (database pack 3–129 and pages 3+ of six smaller packs);
  same sources as the complete edition, automated checks only.

### Defects found by the page check and fixed

Renderer: `*italic*` printed with asterisks; asterisks inside code read as emphasis; 36 headings stranded at a page
bottom; file names broken mid-name in narrow cells; generated tables cut text with no mark; a `|` inside code split a
cell; 15 rows with an extra cell. Content (checked against the code): test register title and CLM-01; trials 14 days /
1,000 credits and any staff role approves (owner 30 Nov); Support decides Creator Checks and Reported Profiles with
two-factor, reads Users and Stats; security keys and the Approvals, Removal requests and Workspace access pages gone
from the console; "fresh second factor" corrected (the code checks the account has two-factor on, `staff/service.ts:56`);
lost-authenticator recovery is `npm run set-staff-password -- … --two-factor off` (runbook §5).

### Still open (NEEDS APPROVAL / founder)

1. Diagram renderer (`@mermaid-js/mermaid-cli` 12 is in the npx cache, not run).
2. Who may run the staff two-factor recovery and how identity is checked (gap report question 5).
3. Unchanged from Stages 2–5: C-1–C-7, push / Preview / live 0155–0161, worker host, PRIV-001 retention, escrow legal
   and money decisions, Reviewer role, Support reading rates, `staff.security.read`, Google OAuth client, vite/tar,
   robots/sitemap, AI review budget, Paddle.
4. Found for the audit (code, not changed here): money and staff actions are not in `TWO_FACTOR_ACTIONS`; an Admin's
   credit grant becomes an approval request that no page lists; stale "hardware key" comments in `permissions.ts`.


## Audit fixes 1–5 (28 Dec, owner request after Stage 6) — PASS for code and tests; browser E2E BLOCKED (no internet)

Local only; no migration (next `0162`); `:54330` and the port-5432 `postmaster.pid` untouched.

| # | Change |
|---|---|
| 1 | `TWO_FACTOR_ACTIONS` += `billing.bank.decide`, `billing.plan.grant`, `billing.pricing.manage`, `staff.manage`, `staff.password.reset`, `ops.account.suspend`, `approvals.request`, `approvals.decide`; "hardware key" comments replaced; refusal text generalised (`staff/routes.ts`) |
| 2 | Credit grants CEO-only: `credits.grant` request rule and `approvals.request` / `approvals.decide` now Super Admin; `AddCredits` has no Admin branch (it was already shown to the CEO only) |
| 3 | Consented workspace access removed: 8 routes (`/admin/v1/access-requests*`, `/v1/support/access-requests*`), `staffops/access.ts`, the contracts, the two permissions, the customer Settings tab and dashboard banner, their tests and E2E steps. The `wp.support_access_requests` table is kept (no destructive migration) |
| 4 | `isViewOnly` deleted |
| 5 | Comments: `TWO_FACTOR_ACTIONS`, `trials/service.ts`, `scripts/removal-review.ts` |
| 6 | Founder-only two-factor recovery rule in `docs/completion/RUNBOOK.md` §5 (Markdown only; PDFs not regenerated) |

| Check | Exit | Raw line |
|---|---|---|
| Root typecheck | 0 | `root-tsc-exit=0` |
| Lint | 0 | `lint-exit=0` |
| Boundaries | 0 | `✔ no dependency violations found (757 modules, 3320 dependencies cruised)` |
| Unit | 0 | `Test Files  139 passed (139)` / `Tests  1024 passed (1024)` |
| Frontend typecheck | 0 | `frontend-tsc-exit=0` |
| Frontend unit | 0 | `Test Files  29 passed (29)` / `Tests  130 passed (130)` |
| `NODE_ENV=production` build | 0 | `index-r8ZbZyU8.js 763.15 kB │ gzip: 228.26 kB` |
| Integration, affected (staff, staffops, ops, trials, billing, escrow, creator-portal, ai-review, rates; `:54331/mushin_test_stage4_full`) | **1** then 0 | first: `Tests  1 failed \| 283 passed (284)` (an Admin deciding a role change now gets the role 403, not `super_admin_cosign`; assertion updated); rerun of that file: `Tests  21 passed (21)` |
| Negative control (new 2FA test with the gate entries removed) | 1 (expected) | `POST …/bank-transfers/…/decision without two-factor: expected 404 to be 403`; file restored |
| Staff E2E run 1 / run 2 | **1 / 1** | `staff-20261228-143200-1`, `staff-20261228-143547-1`: no result. API log: `503 The security check is not reachable right now` (Turnstile siteverify timeout). `curl` to challenges.cloudflare.com, google.com and 1.1.1.1: exit 28/35. **BLOCKED: no internet** |
| Customer E2E | NOT RUN | needs the same Turnstile call; **BLOCKED: no internet** |

## 28 Dec scope gaps and close-out (owner requests after the audit fixes) — PASS for code and tests; browser E2E NOT RUN

Local only, branch `feat/overnight-2026-12-24`, not pushed. New migration `0162` (next `0163`), on disposable databases
on `:54331` only; `:54330` and the port-5432 `postmaster.pid` untouched. Live money stays off; Paddle SaaS billing and
`wp.credit_ledger` untouched; `AI_REVIEW_ENABLED=false`; no paid call, email or Hugging Face upload. PDFs not
regenerated (owner hold); no diagram renderer or OpenAPI generator installed.

| Commit | Content |
|---|---|
| `575a629` | Facebook search filter and Find New refusal; Creator Checks Facebook pages; Run AI review; offline evaluation set (`scripts/eval/ai-review/`) |
| `52619c9` | Custom offers and review replies (0162 + byte-identical mirror); `Mask` type moved to `orders.ts` (fixes the `deals.ts` ↔ `custom-offers.ts` cycle); a plain brand member is refused when sending an escrow offer (service and HTTP tests), and the Orders and Approach screens show a member a note instead of the form |
| `863341f` | SRS FR-46 to FR-49; traceability use-case column and FR-15/16/18/23/31 rows; 17 new diagram sources; reference docs regenerated at 0162; architecture notes renamed with headers; 0162 header comment says three columns; dependency audit in report 03 §5.3 |

| Check | Exit | Raw line |
|---|---|---|
| Root typecheck | 0 | `typecheck-exit=0` |
| Lint | 0 | `lint-exit=0` (and `eslint` on `jobs.ts` and the two escrow test files after the last edit: `eslint-exit=0`) |
| Boundaries | 0 | `✔ no dependency violations found (762 modules, 3343 dependencies cruised)` (the first run on 28 Dec found the cycle: exit 1) |
| Unit | 0 | `Test Files  140 passed (140)` / `Tests  1032 passed (1032)` |
| Frontend typecheck | 0 | `frontend-tsc-exit=0` |
| Frontend unit | 0 | `Test Files  31 passed (31)` / `Tests  136 passed (136)` |
| `NODE_ENV=production` build | 0 | `dist/assets/index-BJfrc9WO.js 763.16 kB │ gzip: 228.27 kB`, `✓ built in 12.31s` |
| Integration, full (fresh `mushin_test_s8_0162`, the 4 Meilisearch files excluded) | 0 | `Test Files  105 passed \| 6 skipped (111)` / `Tests  981 passed \| 14 skipped (995)`, `Duration  3092.69s`, `int-exit=0` |
| Integration, after the member tests and the 0162 comment fix (fresh `mushin_test_s9_0162`: env, escrow ×4, approach files and rates, uploads, idempotency) | 0 | `Test Files  9 passed (9)` / `Tests  75 passed (75)`; includes `ENV-01` (every migration applies to a new database, a second run applies nothing) and `ENV-02` (checksums match) |
| Unit, cron and idempotency (FR-31, FR-23) | 0 | `Test Files  2 passed (2)` / `Tests  11 passed (11)` |
| Migration mirrors 0158–0162 | 0 | `cmp`: all byte-identical (0162 sha256 `734cf79314a0` both after the comment fix) |
| `npm audit --omit=dev` root | 1 | `{"critical":0,"high":0,"moderate":1,"low":0,"total":1}`, 148 runtime packages: `semver 7.0.0–7.8.5` (GHSA-rfgr-cjwv-66j6) via `fastify@5.12.7`; upgrade NEEDS APPROVAL |
| `npm audit --omit=dev` frontend | 0 | `{"critical":0,"high":0,"moderate":0,"low":0,"total":0}`, 59 runtime packages |

The full run started before the member tests, the screen note and the 0162 comment fix; the targeted run on a new
database covers those. The test databases `mushin_test_s7` and `mushin_test_s8_0162` hold 0162's old checksum and
would refuse the edited file: use a new database.

Skipped in the full run (6 files, from their skip conditions): `acceptance-corpus.int` (corpus deleted 12 Nov), and
5 live-provider files (`live-eval`, `live-replay`, `live-runner`, `llm.live`, `scrapers.live`; no provider calls).

- **NOT RUN:** the 4 Meilisearch files (engine stopped, owner rule); browser E2E for the 28 Dec screens (the internet
  was back by the evening and the suites can run now, but the close-out list did not include them); HTTP-level load,
  spike and soak on the Creator Portal and escrow routes (only the 26 Dec service-level volume test exists: 1,000
  orders × 50 concurrent); PDFs of this edition.
- **BLOCKED:** AI model research and measurement (no Hugging Face token, model or budget approved).
- **NEEDS APPROVAL:** `semver` upgrade (lockfile), `vite` / `tar`, diagram renderer, OpenAPI generator, C-1–C-8.
- **Open:** PRIV-001 (account deletion and export miss creator and escrow data).

### Security follow-up: `4867fca` (review of `575a629`)

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Medium: Add Other Socials wrote the link before any do-not-re-add check; a staff-added Facebook page is never queued for collection, so a page removed on request or banned could be added back | `suppressedUrls` checked inside the transaction before any write, every platform; 409 CONFLICT | `creator-editor.int.test.ts`: suppressed Facebook and TikTok links refused, no profile, link or outbox row. Negative control with the check off: `expected [ 200, undefined ] to deeply equal [ 409, 'CONFLICT' ]` (exit 1) |

Checks: `creator-editor.int.test.ts` on fresh `mushin_test_s10_supp` `Tests  11 passed (11)` (exit 0); root typecheck 0;
eslint 0; boundaries `✔ no dependency violations found (762 modules, 3343 dependencies cruised)`; staffops unit 2/2.
**Open (founder decision):** the creator portal's `addCreatorProfile` (Stage 2) adds a creator's own unlisted account as
a hidden entry without this check; whether a creator's own claim may override their earlier removal request is a policy
question, so it was not changed.

### Security follow-up: `555fd94` (review of `4867fca`)

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Medium: the public removal form and the eraser read links with the three measured platforms only, so a staff-added Facebook page could not be named in a removal request, was never erased by one and never reached the do-not-re-add list; `4867fca`'s check had nothing to match for removal requests (bans already listed Facebook pages) | Removal requests and the eraser use `normalizeCatalogProfileUrl` (measured platforms unchanged, then Facebook); `suppress()`, the restore journal and the Drizzle type of `creator_suppressions.platform` take `facebook` (allowed by the database since 0158; no migration); form text names Facebook pages | `erasure.int.test.ts`: a request naming a Facebook page hides the creator, erasure deletes its profiles and lists the page (platform `facebook`) and its Instagram link. Negative control with Facebook links dropped: `AppError: Paste the link to your public Instagram, TikTok, YouTube or Facebook profile.` (exit 1) |

Checks (fresh `mushin_test_s11_fbrm`): erasure, editor, privacy, lifecycle, discovery and accounts int files
`Tests  52 passed (52)`; then erasure, editor, env and the database package int files `Test Files  15 passed (15)` /
`Tests  155 passed (155)`; unit `Test Files  140 passed (140)` / `Tests  1032 passed (1032)`; root typecheck 0 (the
first run failed, exit 2, on the narrow Drizzle type, fixed); eslint 0; boundaries 0; frontend typecheck 0;
`NODE_ENV=production` build 0 (`index-CxBPKW-N.js 763.18 kB │ gzip: 228.28 kB`).

### Security review of `555fd94`: SEC-011 recorded, NOT FIXED (needs a decision)

The review found that one Facebook username has several stored forms (dots are kept; Facebook ignores them), so a
removal request or a ban under one spelling misses the others. Verified: `john.smith55`, `johnsmith55` and
`John.Smith.55` normalise to three canonical links. The rule comes from Stage 2 (`96be2d5`); changing it changes how
every Facebook link is matched and needs a migration for stored links, so it was recorded (register 11 SEC-011,
`docs/OWNER_TODO.md`) and not changed. Facebook is not on live.

### SEC-011 fixed and the creator portal's do-not-re-add rules (owner decisions, 28 Dec): `70abc87`, migration 0163

Local branch only; nothing pushed, no live database or Vercel change.

| # | Decision | Done | Test |
|---|---|---|---|
| 1 | SEC-011, option 2: one Facebook comparison key, stored links unchanged | `profileMatchKey` / `facebookMatchKey` and `gcp.profile_match_key`; `urlHash` / `gcp.suppression_hash` hash the key (Instagram, TikTok, YouTube hashes unchanged); every Facebook lookup (catalogue, portal, Add Other Socials, anchor and bio-code checks, bans, reassessment, journal, two local scripts); unique index `creator_profiles_facebook_key`; `profile.php?id=` any length | unit (three spellings, tracking parameters, `profile.php?id=123`, other platforms, numeric-id limit); `profile-match-key.int.test.ts` (API and database agree); editor and erasure int tests |
| 2 | Bans block everyone; only a logged CEO lift overrides | Portal refuses a banned or unknown-origin link for every account, verified owners too; Restore of a banned creator is CEO-only (`catalogue.creator_ban_lifted`), gated on the ban entries as well as the flag (review of this change); `gcp.ban_creator_links` records a ban on a link already listed for a removal | `do-not-re-add.int.test.ts` (banned-owner claim refused, consent or not); editor int (Admin 403, CEO 200, logged; flag cleared by hand still 403) |
| 3 | Removals block staff and unverified accounts; the verified owner may re-list with recorded consent | No hidden entry for a refused link; `relist: true` from the owner records `creator.relist_consents` and security events; the account stays hidden; `creator.relist_lift` removes the removal entry only for the verified owner with that consent | `do-not-re-add.int.test.ts` (unverified and manager refused under any spelling; owner re-list visible only after verification; other accounts still refused; no lift without matching consent) |

Found and fixed while testing: `suppressedUrls` reported only the last link of several that share a hash.

Checks (cluster `:54331`, fresh `mushin_test_s12_fbkey`, all 163 migrations applied): mirror `cmp` exit 0
(sha256 `045c46bd0f06` both files, one blob `2b3bf21`); targeted int (env mirror checks, creator portal, creators,
staff ops, discovery, database package; 4 Meilisearch files excluded) `Test Files  53 passed | 4 skipped (57)` /
`Tests  485 passed | 10 skipped (495)`, int-exit=0 (skipped: acceptance corpus, three live-provider discovery files);
after the review fix, editor, staff console and portal int `Tests  25 passed (25)`; negative controls (portal check
off: 3 failed; CEO check off: `expected [ 200, undefined ] to deeply equal [ 403, 'FORBIDDEN' ]`; ban-entry check off:
`expected 200 to be 403`), all restored; unit `Test Files  140 passed (140)` / `Tests  1033 passed (1033)`; root
typecheck 0; eslint 0; boundaries `✔ no dependency violations found (764 modules, 3358 dependencies cruised)`;
frontend typecheck 0; frontend `Test Files  31 passed (31)` / `Tests  136 passed (136)`; `NODE_ENV=production`
build 0 (`index-Y505xb8A.js 763.27 kB │ gzip: 228.31 kB`). Browser (Playwright, local API and Vite on `:54331`
database `mushin_test_s12_pwremove`, no `.env`): the public removal form with
`https://m.facebook.com/John.Smith.55/?ref=bookmarks&fbclid=abc` → `POST /api/v1/public/removal-requests` 202, the
confirmation shown, the creator stored as `facebook.com/john.smith55` now `removal_requested`, request link
`https://facebook.com/john.smith.55`; no console errors. Reference docs regenerated at `70abc87` (0163).

- **NOT RUN:** a browser or component test of the claim screen's new re-list checkbox (typecheck and build only; the
  frontend has no test setup for screens that call the API); the full integration suite (targeted set only).
- **Limits (documented in SEC-011):** a `profile.php?id=` link and the username of the same page stay two keys; a
  pre-0163 Facebook entry of an already erased dotted username stays on the dotted hash (local test data only);
  `scripts/catalog/live-sync.ts` keeps the old hash until live has 0163.
- **NEEDS APPROVAL:** live migrations 0155–0163, push, deploy.

### Commit security review of `70abc87`: three findings, fixed in `5c41b15`

| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | Medium: a ban that met a removal entry before 0163 was skipped, and 0163's re-keying kept the weaker entry on conflict, so an owner could lift what was really a ban | 0163 re-keys only toward the stricter origin and records every existing ban again (`gcp.ban_creator_links`) | Staged pre-0163 rows, then 0163's exact statements: old version `t \| f` (liftable) for all three cases, new `t \| t`, `t \| t`, `f \| f` (ban, ban, unknown origin) |
| 2 | Medium: a re-listing's lift could not be undone when staff later mark the account an impersonator | `creator.relist_lifts` records each lift; `creator.relist_restore` puts it back from the impersonator decision (security event `relist_restored`) | `do-not-re-add.int.test.ts` over the staff route; control (restore off) `expected [] to deeply equal [ { …(3) } ]` |
| 3 | Medium: any account could send `relist: true`, create hidden rows and learn the link was a removal | Re-list needs an account already verified on another profile; everyone else gets the same refusal and nothing is written; the consent box shows for verified accounts only | Unverified account with `relist: true` refused, nothing written; control (rule off) `promise resolved "{ …(3) }" instead of rejecting` |

0163 edited in place (disposable test databases only; live is at 0154); mirror `cmp` exit 0, sha256 `0e2dec832966`
both files, one blob `59b366d`. Checks (fresh `mushin_test_s13_fbkey`, 163 migrations): targeted int
`Test Files  53 passed | 4 skipped (57)` / `Tests  486 passed | 10 skipped (496)`, int-exit=0; unit
`Test Files  140 passed (140)` / `Tests  1033 passed (1033)`; root typecheck 0; eslint 0; boundaries
`✔ no dependency violations found (764 modules, 3362 dependencies cruised)`; frontend typecheck 0; frontend
`Test Files  31 passed (31)` / `Tests  136 passed (136)`; `NODE_ENV=production` build 0
(`index-BtHC_9Gc.js 763.27 kB │ gzip: 228.31 kB`). Reference docs regenerated at `5c41b15`.

- **Residual (recorded in SEC-011):** a verified creator who re-lists learns the link was a removal, not a ban; someone
  who removed every account must contact support to be listed again.
- **NOT RUN:** the Playwright removal-form check was not repeated (the public form and its route did not change in
  `5c41b15`); browser test of the consent checkbox; full integration suite.

### Second commit security review (of `5c41b15`): three findings, fixed in `2bd48d6`

| # | Finding | Fix | Test (negative control) |
|---|---|---|---|
| 1 | Medium: `relist_restore` put back only the marked account's lifts; with two verified accounts on a page, marking the second left the first one's lift | `creator.relist_restore()` takes no account: every lift whose page is gone or pending again goes back | owner + manager on one page, both marked; control (5c41b15 function) `expected [] to deeply equal [ { …(2) } ]` |
| 2 | Medium: a lift put back on a link banned meanwhile was dropped (`do nothing`), so a CEO ban lift later deleted the removal | merged into the ban entry; unknown-origin entries untouched | restore then `staff_lift_ban` keeps the removal; control (`do nothing`) `expected [ { removal_request_id: null, …(1) } ] to deeply equal [ { …(2) } ]` |
| 3 | Medium: rejecting or freezing the verified claim that lifted a removal left the page visible | `undoRelistOf`: that page only goes back to hidden + pending and the removal returns; unfreeze lifts again on the recorded consent | freeze → hidden + entry back; unfreeze → visible, lift again; freeze + reject → entry stays; control (undo off) `expected [] to deeply equal [ { …(2) } ]` |

0163 edited in place (disposable test databases only); mirror `cmp` exit 0, sha256 `40575fb07071` both files. Checks on
a clean `mushin_test_s15_fbkey` (163 migrations; controls ran on `mushin_test_s14_fbkey`): the targeted integration
set, run in five pieces with one worker after the background run was stopped by the system for low memory before
any test started: creator-portal `4 passed (4)` / `47 passed (47)`; staffops + packages/db + env `18 passed (18)` /
`182 passed (182)`; creators + discovery in thirds `10 passed | 1 skipped (11)` / `84 passed | 7 skipped (91)`,
`11 passed (11)` / `78 passed (78)`, `10 passed (10)` / `98 passed (98)`; all exit 0 (489 passed, 7 skipped; the three
`.live.int` files left out, they skip). Root typecheck 0; eslint 0; boundaries
`✔ no dependency violations found (764 modules, 3362 dependencies cruised)`; unit `140 passed (140)` /
`1033 passed (1033)`. Reference docs regenerated at `2bd48d6`.

- **NOT RUN:** frontend checks (no frontend file changed since `5c41b15`, where they passed); Playwright; full
  integration suite. A claim can reach `rejected` from a verified state only through `suspended` or
  `auto_verified_via_anchor`; nothing assigns the latter today, so the direct reject path is covered by the same
  function but not by its own test.

### Third commit security review (of `2bd48d6`): two findings, fixed in `ef49c04`

| # | Finding | Fix | Test (negative control) |
|---|---|---|---|
| 1 | Medium: the undo ran only for the lifting account's own claim; freezing the manager, then the owner, left the page visible | one rule in `creator.relist_restore()` (returns the pages): a lift stands only while the consenting owner holds a verified owner claim from an active account; `undoStaleRelists` after every freeze, reject and impersonator decision hides any page still visible | owner + manager: freeze manager (page stays), freeze owner (hidden, removal back), unfreeze owner (lifted again), mark owner impersonator with the manager verified (hidden, removal back); control (2bd48d6 page-only rule) `expected [ [ false ], [] ] to deeply equal [ [ true ], [ { …(2) } ] ]` |
| 2 | Medium: a frozen or disputed claim still counted as vouching | other claims no longer count for a re-listed page | same test; control (removal back, page not hidden) `expected [ [ false ], [ { …(2) } ] ] to deeply equal [ [ true ], [ { …(2) } ] ]` |

0163 edited in place (disposable test databases only); mirror `cmp` exit 0, sha256 `e791471f478a` both files. Controls ran
on `mushin_test_s16_fbkey` and were restored (`SETOF uuid`, strict rule present; `8 passed (8)`). Checks on a clean
`mushin_test_s17_fbkey` (163 migrations), one worker, in pieces: creator-portal `4 passed (4)` / `47 passed (47)`;
staffops + packages/db + env `18 passed (18)` / `182 passed (182)`; creators + discovery `10 passed | 1 skipped (11)` /
`84 passed | 7 skipped (91)`, `11 passed (11)` / `78 passed (78)`, `10 passed (10)` / `98 passed (98)`; all exit 0 (489
passed, 7 skipped). Root typecheck 0; eslint 0; boundaries `✔ no dependency violations found (764 modules, 3362
dependencies cruised)`; unit `140 passed (140)` / `1033 passed (1033)`. Reference docs regenerated at `ef49c04`.

- **NOT RUN:** frontend checks (no frontend change since `5c41b15`); Playwright; full integration suite.

## Full re-audit, entire system test and conditional branch push (29 Dec)

Branch `feat/overnight-2026-12-24`. Disposable cluster `:54331` only; `:54330` and the port 5432 `postmaster.pid`
untouched. No live database, Vercel, email, payment, scraping or Hugging Face call.

### Fixes made during the run

| Commit | What | Found by |
|---|---|---|
| `27ca135` | Re-list consent also ends on MUSHIN account deletion and on a creator deletion request (owner's verification questions) | owner question, tests added |
| `75733cc` | Only a processed removal request ends a re-listing; undo hides removal-requested entries | commit security review of `27ca135` |
| `6ae0057` | Browser step: the public removal form takes a Facebook page link and stores the one canonical link | coverage gap |
| `fef53c2` | REL-002: claim budget counted on the claim's own transaction (no pool deadlock); stress test covers portal and escrow | load test (claim race) |
| `164c2da` | SEC-012: one person's simultaneous claim starts count once against the profile budget | commit security review of `fef53c2` |
| (this commit) | CI: placeholder `VITE_SUPABASE_*` values for the test steps of both jobs; reference docs regenerated | CI failure on `ac624ba` reproduced locally |

### Results (raw lines)

| Check | Commit | Command | Exit | Result |
|---|---|---|---|---|
| Root types | `75733cc` | `npm run -s typecheck` | 0 | no output (15 s); again 0 at `164c2da` |
| Lint | `75733cc` | `npm run -s lint` | 0 | no output (15 s); again 0 at `164c2da` |
| Boundaries | `fef53c2` | `npm run -s boundaries` | 0 | `✔ no dependency violations found (764 modules, 3367 dependencies cruised)` |
| Root unit | `164c2da` | `npm run -s test:unit` | 0 | `Test Files  140 passed (140)` · `Tests  1033 passed (1033)` (~14 s) |
| Frontend types | `75733cc` | `frontend: npx tsc --noEmit -p tsconfig.json` | 0 | no output (14 s); no frontend change since |
| Frontend unit | `75733cc` | `frontend: npx vitest run` | 0 | `Test Files  31 passed (31)` · `Tests  136 passed (136)` |
| Production build | `75733cc` | `frontend: NODE_ENV=production npx vite build` | 0 | `dist/assets/index-BtHC_9Gc.js 763.27 kB │ gzip: 228.31 kB` (baseline 238.26 kB: −9.95 kB) |
| `npm audit --omit=dev` (root) | `75733cc` | | 1 | 1 moderate (`semver`, GHSA-rfgr-cjwv-66j6, via fastify), 0 high, 0 critical; 148 prod deps |
| `npm audit --omit=dev` (frontend) | `75733cc` | | 0 | 0 vulnerabilities; 59 prod deps |
| Integration, full | `75733cc` | 113 files in 10 pieces, `--maxWorkers=1 --no-file-parallelism`, clean UTF-8 `mushin_test_full_75733cc` (163 migrations) | 0 (each piece) | 107 files passed, 6 skipped; 1001 tests passed, 14 skipped; 1,709 s in all |
| Integration, after the fixes | `164c2da` | creator-portal + rate-limit (5 files) | 0 | `Test Files  5 passed (5)` · `Tests  64 passed (64)` |
| Customer browser suite | `75733cc` + `6ae0057` | `E2E_PG_PORT=54331 npm run -s e2e:customer` | 0 | main 129/0 · break-it 51/0 · after-restart 56/0 (2 new removal checks) · creator 47/0 · escrow 47/0 |
| Customer browser suite (final) | `164c2da` (main and break-it on `fef53c2`'s API, see below) | same | 0 | `customer-20261229-005657-1`: main 129/0 · break-it 51/0, `navRetries: []` · after-restart 56/0 · creator 47/0 · escrow 47/0 (1,119 s) |
| Staff browser suite | `75733cc` | `E2E_PG_PORT=54331 npm run -s e2e:staff` | 0 | `{"label":"staff-20261229-000509-1","passed":84,"failed":0}`; role matrix 155 routes, 568 refusals, 184 allowed reads |
| Staff browser suite (final) | `164c2da` | same | 0 | `{"label":"staff-20261229-011535-1","passed":84,"failed":0}` (495 s); same role matrix |
| Load + races | `fef53c2` | `scripts/stress-test.ts --users 300 --stages 10,50,100,250 --seconds 30` on `mushin_load_disposable` | 0 | `{"raceChecks":"PASS","failed":[]}` |
| Load + races (final) | `164c2da` | same | 0 | see the load table; `{"raceChecks":"PASS","failed":[]}` (141 s) |
| Unit without the frontend values (CI's condition) | `164c2da` | `VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npx vitest run --project unit` | 1 | `Test Files  1 failed \| 139 passed (140)` (`static-routes.test.ts`); with the CI placeholders: 0, `140 passed (140)` |

- **Not run, and why:** the 4 Meilisearch files (`creators-api`, `creators/search`, `worker-side`,
  `integrations/search/meilisearch`) need a running Meilisearch (`MEILISEARCH_TEST_HOST`), which stays stopped by
  owner rule. The 6 skipped files skip by design: `acceptance-corpus` (the private eval corpus, never used by tests),
  three discovery `.live.int` files, `llm.live` and `scrapers.live` (paid live providers).
- **Final customer run:** the runner starts the API once for main and break-it (started 00:56, before `164c2da`
  was committed at 01:04) and again before after-restart (01:11). `fef53c2` and `164c2da` differ only in
  `claims.ts` and its test; main and break-it never call `/v1/creator/claims` (`grep -c`: 0 and 0; creator.mjs 3).
- **Screen widths:** desktop 1440 px for every journey; 1280 and 768 px for the main pages; 390 px for every public
  page; 375 px for the creator portal. The customer dashboard is not walked at 375 px.

### Load (one API process on the laptop, PostgreSQL on the same machine, `DATABASE_POOL_MAX` 10)

| Users | Requests (30 s) | req/s | p50 | p95 | p99 | 5xx | 4xx | Peak DB connections |
|---|---|---|---|---|---|---|---|---|
| 10 | 287 | 9 | 9 ms | 63 ms | 89 ms | 0 % | 0 | 11 |
| 50 | 1,517 | 46 | 10 ms | 58 ms | 98 ms | 0 % | 0 | 11 |
| 100 | 2,926 | 89 | 12 ms | 66 ms | 111 ms | 0 % | 0 | 11 |
| 250 | 5,022 | 150 | 386 ms | 1,252 ms | 1,649 ms | 0 % | 0 | 11 |

Final run at `164c2da`. New routes at 250 users: `GET /v1/creator/studio` p50 288 / p95 474 / p99 507 ms;
`GET /v1/deals` 288 / 469 / 491 ms; `GET /v1/deals/offers` 292 / 480 / 506 ms. Bottleneck as before: the
10-connection pool (peak 11 with the harness) and one Node process; slowest are both searches (p95 1.6–1.7 s at 250
users). Races: search (credits for 5) 7 succeeded, 13 refused, 986 of 1,000 credits spent, no negative lot; approach 1
created, 19 × 409, one thread, charged once; creator account 20 × 201, one account; claim start 10 started, 10 × 429,
one claim, none verified. Before the REL-002 fix (`75733cc` code, first run): the claim race ended with 10 × 429 and
10 requests never answered (`other: [599 × 10]`, exit 1). Escrow money
steps under concurrency are the integration file `escrow-load.int.test.ts` (40 orders at 10 at a time, 13.61
orders/s; double steps happen once; 10 disputes × 2 staff decisions at once, one decision each).

### Secret and personal-data scan (`git diff ac624ba..HEAD`, added lines; values not printed)

Private keys, AWS, GitHub, Slack, Google, Stripe/Paddle live keys, JWTs: 0. `hf_` token: 1, a fake in
`packages/integrations/src/ai-review/ai-review.test.ts:5` (`hf_TEST…`). Database URL with password: 2, both the
placeholder `postgres://user:pass@` describing an earlier scan (`docs/project/OVERNIGHT_RUN_LOG.md:34`, `:272`).
Phone numbers: 21, all placeholder sequences in tests and docs. Emails: 141 lines, test domains (`*.pk` fixtures,
`example.com`, `e2e-fixtures.mushiniq.com`, made-up `@gmail.com` inputs for the contact-leak filter). Protected
addresses: 3 documentation mentions (the owner's address in a "never modify" rule, the business address as a reply-to
example), no credential. The 14 documentation PDFs (text extracted): 0 hits. Tracked: no `.env*` (only
`.env.example`), no certificate, key or dump; no forbidden untracked item added (`live-order.test.ts` and
`design/figma/*` were tracked before `ac624ba` and are unchanged by the branch).

### Push gate and Vercel

- `vercel.json` has no `git` key. GitHub shows two Vercel commit statuses ("Deployment has completed") and a "Vercel
  Preview Comments" check on `ac624ba` (the head of remote `feat/redesign-2026-11-16`, pushed 24 Dec), with a
  per-branch Preview address: **the Vercel Git integration is connected, so pushing this branch builds a Vercel
  Preview** of it. Production is not touched by a branch push (production code is still the 14 Dec CLI deploy; Vercel
  crons run only on production). The Preview's build bundles code only (frontend `node scripts/build.mjs` = Vite; no
  migration or database step). Which database the Preview environment variables point at is not visible from here:
  if they point at the live database, opening the Preview would read and write live data against a schema without
  0155–0163. Do not open it until that is checked in Vercel → Settings → Environment Variables (Preview).
- GitHub Actions on `ac624ba`: `verify` and `supabase` failed (lint "Forbidden non-null assertion", fixed on this
  branch; and `VITE_SUPABASE_URL … must be set` from `static-routes.test.ts`, fixed in this commit). CI runs the 4
  Meilisearch files (it has a Meilisearch service); their result will show there.
- The remote is named `github` (no `origin`); the remote has no `main` branch.
