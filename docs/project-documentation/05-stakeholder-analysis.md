# Stakeholder analysis

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-05 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, staff |

| Stakeholder | Interest | Influence | Approves | Evidence |
|---|---|---|---|---|
| Founder / owner (CEO, `super_admin`) | Product direction, spend, legal exposure | Decides everything | Pushes, deploys, live migrations, spend, prices, trials | Session records, `docs/completion/DECISION_LOG.md` |
| Staff admin | Daily operations: users, subscriptions, payments, catalogue | Medium | Payment proofs, catalogue checks within their permissions | `staff/permissions.ts` |
| Support staff | Tickets, customer questions | Low | Ticket replies; refused admin-only data (403) | `docs/roles/SUPPORT_ROLE_GUIDE.md` |
| Brand / agency customers | Find and contact creators at a fair price | Medium (revenue) | Their own spend (every charge is confirmed) | customer routes |
| Creators (data subjects) | Accurate data, privacy, removal on request | Medium (legal) | Removal requests | `gcp.removal_requests` |
| Providers: Supabase, Vercel, Google (YouTube API), Apify, Serper, LLM provider, Gmail, Cloudflare, Paddle, Hugging Face | Terms of service, quotas | High (can cut access) | Their own terms | `packages/integrations/src/*` |
| Legal and tax advisers (to be engaged) | Compliance | High for escrow and data | Clearance before escrow and data expansion | Not engaged yet (Unknown) |

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
