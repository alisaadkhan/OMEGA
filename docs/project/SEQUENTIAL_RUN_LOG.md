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
| 3 | CP-5 escrow marketplace, end to end, live money off | NOT STARTED | — |
| 4 | CP-7 full verification and test campaign | NOT STARTED | — |
| 5 | Diagrams | NOT STARTED | — |
| 6 | CP-8 final documents and PDFs | NOT STARTED | — |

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
