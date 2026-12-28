# Admin and Super Admin guide

> **Updated 26 Dec 2026 (Stage 6).** Corrected against the code on branch `feat/overnight-2026-12-24`: clean addresses
> (no `#/`, owner 8 Dec), the staff console at `/_omega_` (owner 22 Nov), contact reveal retired (owner 6 Dec), hardware
> keys and passkeys removed (owner 9 Dec; staff use a password, plus an authenticator code when two-factor is on). Sections marked *local branch* describe
> the creator portal and escrow, which are built and tested locally but **not live** (not pushed, not deployed).

Who this is for: MUSHIN staff with the **Admin** (operations) or **Super Admin** (platform owner) role. Both can do
everything Support can (see SUPPORT_ROLE_GUIDE.md), including the creator checks Support has done since 30 Nov. MUSHIN
has no separate "Reviewer" role. Source of truth: `apps/api/src/modules/staff/permissions.ts` and the console menu in
`frontend/src/app/components/staff/nav.ts`.

## Sign in and two-factor

- Sign in at `/_omega_` with your password, and the authenticator code when two-factor is on (it is on for accounts
  made before 9 Dec; **Settings** turns it on or off). Admins land on the **Overview**.
- Hardware security keys and passkeys were removed on 9 Dec (owner). Viewing needs only the role. Creator Checks
  changes, rate catalogue changes, Creator Inbox replies and, on the local branch, claim, demographics, contact-sharing
  and every Marketplace decision need a sign-in with two-factor, and since 28 Dec so do suspensions, password resets, bank-transfer decisions, plan grants, prices, credit grants and staff changes (`TWO_FACTOR_ACTIONS` in
  `apps/api/src/modules/staff/permissions.ts`); without it the API answers `403 two_factor_required`.

## Admin sections

| Section | Admin work (Super Admin where marked) |
|---|---|
| **Overview** | Platform health; retry or cancel a discovery job (with a reason); provider status and spend against each cap, pause or resume a provider (audited); send a test alert. |
| **Users** | What Support sees, plus suspend or restore an account (with a reason). Adding credits and assigning a plan: Super Admin only (since 28 Dec; Admins have no credit button and the API refuses them). |
| **Subscriptions** | Subscription totals and bank-transfer receipts. Approving or rejecting a transfer and changing prices: Super Admin. |
| **Tickets** | Everything Support does, plus assigning tickets to anyone. |
| **YouTube Creators** | Channels waiting for a refresh and who asked; **Refresh now** (official API only, a daily cap per staff member, audited). |
| **Creator Checks**, **Reported Profiles** | As Support (country, organisation, possible minor, reports; two-factor; the Facebook filter, Claimed chip, Facebook pages in Add Other Socials and **Run AI review** since 28 Dec), plus removing a creator from the catalogue. |
| **Staff Team** | Read the staff directory; reset a Support member's password (the CEO resets Admins). Adding staff, changing a role and suspending: Super Admin, in one step, audited. |
| **Activity Log** | Search the tamper-evident audit log of every staff action. |
| **Outreach** | Every creator approached and by whom; the message content: Super Admin. |
| **Rate Questions** | The creator rate catalogue and rate questions (changes need two-factor). |
| **Creator Inbox** | The creator mailbox list; opening a message and replying: Super Admin, with two-factor. |
| **Emails** | Preview every email and send a test to yourself. |

Data-removal requests from the public form have no console page: the owner reviews them with `npm run removal-review`
(`scripts/removal-review.ts`), and a named creator is hidden from every customer surface as soon as the request arrives.

## Reported Profiles (customer reports)

Each open flag shows the creator, the reason, the customer's note, where it was reported (database search or Live
Discovery), how many open flags and confirmations the creator has, and never who reported it. Write a short note (what
was done or why), then:

- **Resolve:** the problem is fixed (for example the country was set in Creator Checks).
- **Exclude as…** a celebrity, brand, shop, media outlet, fan page or company: the creator gets a staff account type,
  leaves search after re-indexing, and neither the rules nor the AI review ever change it back.
- **Dismiss:** the report was wrong.

Every decision is recorded in the audit log (`catalogue.flag_resolve`, `catalogue.flag_exclude`,
`catalogue.flag_dismiss`).

## Super Admin only

- **Staff management:** create staff accounts (one-time password and authenticator secret shown once for a hand-over),
  change roles and suspend accounts, in one step on Staff Team (audited; no second person since 29 Nov).
- **Trial feedback:** read what trial users said. Approving, rejecting and looking up trials is open to every staff
  role (owner, 30 Nov).
- **Support performance:** response and resolution times per staff member.

## Catalogue operations (run by the operations owner, not from the console)

These run as scripts against the local catalogue and, after approval, staging:

- **Order of a full re-verification:** evidence backfill → reassessment → AI account-type review
  (`scripts/catalog/backfill-evidence.ts`, `reassess-catalogue.ts`, `ai-review.ts`). The reassessment can be rerun at
  any time without undoing AI or staff decisions.
- **Owner account-type decisions:** `docs/completion/seed/owner-account-types-2026-11-15.json`, applied as staff
  decisions by the reassessment.
- **Catalogue sync to staging:** `scripts/catalog/load-staging.ts` then `sync-avatars.ts` (dry run first; staging only).
  The dry run executes everything and rolls back, so its counts are exact. Rules (`live-sync.ts`): fresher data wins,
  staff decisions and confirmed countries on staging are kept, local staff account types always apply, identity merges
  are replayed with `platform.merge_creator`, no YouTube API data older than 30 days is copied (and the retention function
  runs in the same transaction), contacts are never copied. A new creator is held back while its AI assessment (and so
  its minor check) is pending, and a new 100K+ account of undecided type waits for the AI account check.
- **Growing the catalogue:** `build.ts discover` (Live Discovery grid), `build.ts expand` (Instagram profiles that
  Pakistani creators link to or mention), `youtube-candidates.ts` then `build.ts seed --manifest` (YouTube channel search
  through the official API, region PK; known and under-10K channels skipped). Then `build.ts reassess` completes AI
  assessments left pending by rate limits (would-be-searchable creators first), `reassess-catalogue.ts --apply` applies
  the rules, and `ai-review.ts` checks 100K+ accounts.
- **YouTube 20-day refresh without a worker:** `scripts/catalog/youtube-refresh.ts` (about 3 quota units per channel),
  then the staging sync. The worker does this daily once it runs.
- **Retention:** YouTube API data older than 30 days is cleared daily by the worker (`platform.expire_youtube_api_data`);
  raw provider answers expire on their own schedule.
- **Exports for the owner:** `scripts/catalog/export-catalogue.ts` (qualified and disqualified accounts; contact details
  and YouTube data: never committed).

## Creator portal queues (*local branch*, 26 Dec)

- **Creator Claims** (all staff): claims waiting for review, with the proof (screenshot, code, link) and the
  look-alike handle and protected-minor checks. Approve or refuse; each decision is audited.
- **Demographics** (all staff): audiences reported by creators, with the proof screenshot; approve or refuse.
- **Contact Sharing** (read: all staff; warn or dismiss: Admin and Super Admin): phone numbers, emails, handles and
  messaging links the masker hid in creator and order text. A warning counts toward the 2026-12-14 two-warning rule.

## Marketplace (*local branch*, 26 Dec; live money OFF)

| Page | Admin | Super Admin |
|---|---|---|
| Escrow & Deposits: waiting receipts, refunds, ledger check, timers preview / run | read, run timers | verify or refuse a deposit (match it against the bank statement first), confirm refunds |
| Payouts & Holds | read | verify payout methods, confirm payouts after sending the transfer by hand |
| Disputes | read | settle: full release, full refund, or a split (preview first) |
| Reviews | hide / show | hide / show |
| Marketplace Policy | read | change numbers; each shows `REQUIRES_FOUNDER_CONFIRMATION` until the founder confirms |

The **Live money** banner stays OFF: no page or role can switch it on. While it is off every money step refuses, so
no real deposit, refund or payout can happen. Whether money decisions should be split between people is a founder
decision.

An order created from a creator's **custom offer** (28 Dec) is an ordinary order: it appears on these pages like any
other, and the offer itself (terms, who accepted, when) is on the order's timeline.
