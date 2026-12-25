# Project charter

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-01 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, staff, future contributors |

Evidence labels used in this package: **Verified** (source, schema, tests or configuration in this repository),
**Owner-reported** (stated by the owner in session notes, not re-checked here), **Proposed**, **Unknown**.

## Purpose

MUSHIN helps brands and agencies find, check and contact social-media creators, starting with creators who live in
Pakistan. A customer searches a curated catalogue, opens a creator's profile, saves creators to shortlists, groups
them in campaigns and contacts them by email, paying per action with credits.

## Objectives

| ID | Objective | Status |
|---|---|---|
| BUS-01 | Sell credit-based plans to brands and agencies (Starter, Growth, Agency) | Verified: plans in `platform.plans` (migrations 0123, 0134); at least one paid Starter subscription is Owner-reported (9 Dec) |
| BUS-02 | Keep a catalogue of real, evidenced creators only (no invented creators, counts, badges or locations) | Verified as rules in code (eligibility gate `isSearchEligible`, evidence tables); catalogue size not re-measured in this run |
| BUS-03 | Charge only for value delivered (free empty searches, free repeats, quotes the customer confirms) | Verified: `apps/api/src/modules/creators/search-charge.ts`, integration tests |
| BUS-04 | Run the business with a small staff through a staff console | Verified: `/admin/v1` routes (133), staff roles CEO / admin / support |
| BUS-05 | Later: let creators claim their profiles and be paid through escrow | Foundation only, local: migrations 0156 / 0157 not on live, no screens |

## Scope

In scope (as built): customer sign-up and workspaces, catalogue search, creator profiles, contact reveal, shortlists,
campaigns, Approach emails, live discovery, creator uploads, credits and bank-transfer billing, support tickets,
notifications, staff console (users, subscriptions, payments, Creator Checks, support).

Out of scope now: public API for partners, mobile apps, payments by card (Paddle code exists, switched off by the
owner until the Paddle account is verified), escrow money movement, creator portal screens.

## Constraints (owner rules, Verified in session records and code)

- YouTube data comes only from the official YouTube Data API; no scraping around its policies.
- Creator location may be stated only from evidence, never from name, appearance, language or content.
- No paid provider spend, live database change, deploy or push without the owner's approval.
- Real customer billing and payment-provider records are never changed by engineering work.
- Meilisearch is optional and self-hosted only; PostgreSQL search is the default.

## Milestones

Release dates are not committed in the repository. Delivery history is in `docs/completion/PROGRESS.md` and the git
log; the overnight run of 24–25 Dec is in `docs/project/OVERNIGHT_RUN_LOG.md`.

## Success measures

Not yet defined by the owner (TBD): suggested measures are paid workspaces, searches that end in a saved or contacted
creator, credit refund rate and support tickets per workspace. Each needs an owner-approved target.

## Open questions

1. Which success measures and targets does the owner approve?
2. When does the creator portal (Phase 2A) and escrow (Phase 2B) move from foundation to product?

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
