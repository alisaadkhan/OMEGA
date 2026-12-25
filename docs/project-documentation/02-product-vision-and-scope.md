# Product vision and scope

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-02 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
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
| Creator | Data subject today (public removal form); portal user later | Verified: `POST /v1/public/removal-requests`; portal = foundation only |

## Value proposition

Real creators with evidence, filtered by niche, city and audience size, with an email address on file; prices shown
before every charge; nothing charged for a search that finds nobody.

## Goals and non-goals

Goals (as built): catalogue search and profiles, shortlists, campaigns, Approach email threads, bank-transfer
billing, staff review of creators and payments.

Non-goals (now): self-serve card payments, public partner API, scraping YouTube outside its API, inventing data to
fill the catalogue, AI-written claims about a creator without evidence.

## Product boundaries and roadmap themes

| Theme | State |
|---|---|
| Catalogue quality (eligibility, niches, contactability) | Built; continuous |
| Creator portal (claim, verify, edit profile) | Phase 2A: schema + API foundation, local only |
| Escrow (brand deposits, creator payouts) | Phase 2B: schema + ledger foundation, local only; legal and tax review needed |
| AI review of creators (Hugging Face) | Built but disabled: no token, no approved budget |
| Worker hosting (queues, schedules) | Not hosted live; daily cron fallback. Recommendation: `docs/readiness/worker-hosting.md` |

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
