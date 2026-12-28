# Project charter

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-01 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, staff, future contributors |

Evidence labels used in this package: **Verified** (source, schema, tests or configuration in this repository),
**Owner-reported** (stated by the owner in session notes, not re-checked here), **Proposed**, **Unknown**.

## Purpose

MUSHIN helps brands and agencies find, check and contact social-media creators, starting with creators who live in
Pakistan. A customer searches a curated catalogue, opens a creator's profile, saves creators to shortlists, groups
them in campaigns and contacts them by email, paying per action with credits. On the local branch (not live) creators
can also claim their profile, keep it up to date and take paid work from brands through escrow.

## Objectives

| ID | Objective | Status |
|---|---|---|
| BUS-01 | Sell credit-based plans to brands and agencies (Starter, Growth, Agency) | Verified: plans in `platform.plans` (migrations 0123, 0134); at least one paid Starter subscription is Owner-reported (9 Dec) |
| BUS-02 | Keep a catalogue of real, evidenced creators only (no invented creators, counts, badges or locations) | Verified as rules in code (eligibility gate `isSearchEligible`, evidence tables); catalogue size not re-measured in this run |
| BUS-03 | Charge only for value delivered (free empty searches, free repeats, quotes the customer confirms) | Verified: `apps/api/src/modules/creators/search-charge.ts`, integration tests |
| BUS-04 | Run the business with a small staff through a staff console | Verified: `/admin/v1` routes (160 on the local branch, `19-api-route-inventory.md`), staff roles CEO / admin / support |
| BUS-05 | Let creators claim their profiles and be paid through escrow | Built and tested on the local branch (Stage 2 `96be2d5`, Stage 3 `9449390`, migrations 0155–0162 not on live); live money OFF until the founder confirms commission, tax and timers |

## Scope

In scope (live, 14 Dec code): customer sign-up and workspaces, catalogue search, creator profiles, shortlists,
campaigns, Approach emails, live discovery, creator uploads, credits and bank-transfer billing, support tickets,
notifications, staff console (users, subscriptions, payments, Creator Checks, support). Contact reveal was retired by
the owner on 6 Dec; brands reach creators through Approach, which never shows the address.

In scope, local branch only (not pushed, not deployed): the creator portal (claim and verify, profile, rates,
audience, past work, messages, payouts), brand escrow orders (offer, deposit by bank transfer with a receipt, work,
approve, revise, dispute, review) and the staff queues for both (`/_omega_`).

Out of scope now: public API for partners, mobile apps, payments by card (Paddle code exists, switched off by the
owner until the Paddle account is verified), real escrow money movement (live money OFF; no real transfer, refund or
payout has been made).

## Constraints (owner rules, Verified in session records and code)

- YouTube data comes only from the official YouTube Data API; no scraping around its policies.
- Creator location may be stated only from evidence, never from name, appearance, language or content.
- No paid provider spend, live database change, deploy or push without the owner's approval.
- Real customer billing and payment-provider records are never changed by engineering work.
- Meilisearch is optional and self-hosted only; PostgreSQL search is the default.

## Milestones

Release dates are not committed in the repository. Delivery history is in `docs/completion/PROGRESS.md` and the git
log; the overnight run of 24–25 Dec is in `docs/project/OVERNIGHT_RUN_LOG.md`, and Stages 2–6 of 26 Dec are in
`docs/project/SEQUENTIAL_RUN_LOG.md`.

## Success measures

Not yet defined by the owner (TBD): suggested measures are paid workspaces, searches that end in a saved or contacted
creator, credit refund rate and support tickets per workspace. Each needs an owner-approved target.

## Open questions

1. Which success measures and targets does the owner approve?
2. When do the creator portal and escrow go live (push, live migrations 0155–0162, deploy), and with which commission,
   tax handling, timers and deposit account? Each is a founder decision (`docs/project/SEQUENTIAL_RUN_LOG.md`).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creator portal and escrow built locally (Stages 2–3); reveal retired; route count; Stage 6 |
