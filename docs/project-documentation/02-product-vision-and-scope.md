# Product vision and scope

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-02 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, designers, engineers |

## Problem

Brands in Pakistan find creators by hand: browsing social apps, asking agencies, guessing follower quality and
hunting for a contact address. MUSHIN replaces that with a searchable catalogue of checked creators and a paid,
tracked way to contact them.

## Target users

| User class | Description | Evidence |
|---|---|---|
| Brand or agency customer | Signs up, owns or joins a workspace, spends credits | Verified: `wp.workspaces`, `wp.workspace_members` |
| Workspace owner | Buys plans and top-ups, manages members | Verified: role checks in identity and billing modules |
| Staff: CEO (super_admin), admin, support | Run the business in the `/_omega_` console | Verified: `apps/api/src/modules/staff/permissions.ts` |
| Creator | Data subject on live (public removal form); portal user on the local branch: claims a profile, keeps it current, takes escrow orders, gets paid | Verified: `POST /v1/public/removal-requests`; `/v1/creator/*` and `/creator/*` (local, Stage 2–3) |

## Value proposition

Real creators with evidence, filtered by niche, city and audience size, with an email address on file; prices shown
before every charge; nothing charged for a search that finds nobody. On the local branch: a Claimed badge for creators
who proved the profile is theirs, and paid work held in escrow until the brand approves it.

## Goals and non-goals

Goals (live): catalogue search and profiles, shortlists, campaigns, Approach email threads, bank-transfer billing,
staff review of creators and payments. Goals (local branch, built and tested): creator claims with staff review,
creator profile drafts, rate cards and audience proof, escrow orders with a double-entry ledger, staff money queues.

Non-goals (now): self-serve card payments, public partner API, scraping YouTube outside its API, inventing data to
fill the catalogue, AI-written claims about a creator without evidence, showing a creator's contact details to a
brand (reveal retired 6 Dec; contact details in creator text are masked), moving real money before the founder's
decisions.

## Product boundaries and roadmap themes

| Theme | State |
|---|---|
| Catalogue quality (eligibility, niches, contactability) | Built; continuous |
| Creator portal (claim, verify, edit profile, rates, audience, messages) | Built end to end on the local branch (Stage 2, `96be2d5`); not live |
| Escrow (brand deposits, work, approval, disputes, payouts) | Built end to end on the local branch (Stage 3, `9449390`), live money OFF; commission, tax, timers and legal text need the founder |
| AI review of creators (Hugging Face) | Built but disabled: `AI_REVIEW_ENABLED=false`, no token, no approved budget; code-diff upload disabled |
| Worker hosting (queues, schedules) | Not hosted live; daily cron fallback. Recommendation: `docs/readiness/worker-hosting.md` |

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creator portal and escrow built locally; reveal retired; Stage 6 |
