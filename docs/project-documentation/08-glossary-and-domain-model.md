# Glossary and domain model

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-08 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Everyone |

## Glossary

| Term | Meaning | Where |
|---|---|---|
| Workspace | A customer account; owns credits, lists, campaigns; has members with roles owner / admin / member | `wp.workspaces`, `wp.workspace_members` |
| Credit lot | A batch of credits from a plan cycle, top-up, trial, testing grant or adjustment, with an expiry | `wp.credit_lots` |
| Credit ledger | Append-only record of every credit grant, spend and refund (a trigger refuses updates and deletes) | `wp.credit_ledger` |
| Reservation | Credits held for an action while it runs, then settled or released | `wp.credit_reservations` |
| Quote / confirmed cost | The most an action may cost, shown to and confirmed by the customer before it runs | search, discovery, Approach routes |
| Catalogue | The global creator database shared by all workspaces | `gcp` schema |
| Creator / profile | A person (creator) and their accounts on platforms (profiles) | `gcp.creators`, `gcp.creator_profiles` |
| Search document | The searchable projection of a creator, rebuilt by the indexer | `gcp.creator_search_documents` |
| Eligible / searchable | Shown in search: active, has an email, niche and location, individual creator with medium/high confidence, followers above 0 | `isSearchEligible` (`apps/api/src/modules/creators/visibility.ts`) |
| Contact reveal | Paying to see a creator's sealed contact value | `wp.contact_reveals` |
| Shortlist (list) | A saved group of creators | `wp.lists` |
| Campaign | A brand project with creators, stages, fees and Approach threads | `wp.campaigns`, `wp.campaign_creators` |
| Approach | An email thread from a workspace to a creator, sent from the Approach mailbox | `wp.approaches`, `wp.approach_messages` |
| Live discovery (Find new) | A paid job that looks for creators not yet in the catalogue | `wp.discovery_jobs` |
| Creator Checks | Staff screens that review catalogue entries | staff routes under `/admin/v1` |
| Removal request | A public request to remove a creator; leads to a suppression | `gcp.removal_requests`, `gcp.creator_suppressions` |
| Claim (creator portal) | A creator's claim to a catalogue profile (foundation only) | `creator.claims` |
| Escrow order | A brand-to-creator paid job with deposit and payout (foundation only) | `escrow.orders` |

## Domain model

The relationships are drawn from foreign keys in `diagrams/erd-workspace-billing.mmd`, `diagrams/erd-workspace-work.mmd`,
`diagrams/erd-catalogue.mmd` and `diagrams/erd-creator-escrow.mmd`. Database tables are not object-oriented classes; the diagrams show
tables and their keys.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
