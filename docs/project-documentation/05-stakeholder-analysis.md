# Stakeholder analysis

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-05 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, staff |

| Stakeholder | Interest | Influence | Approves | Evidence |
|---|---|---|---|---|
| Founder / owner (CEO, `super_admin`) | Product direction, spend, legal exposure | Decides everything | Pushes, deploys, live migrations, spend, prices, trials | Session records, `docs/completion/DECISION_LOG.md` |
| Staff admin | Daily operations: users, subscriptions, payments, catalogue | Medium | Payment proofs, catalogue checks within their permissions | `staff/permissions.ts` |
| Support staff | Tickets, customer questions | Low | Ticket replies; refused admin-only data (403) | `docs/roles/SUPPORT_ROLE_GUIDE.md` |
| Brand / agency customers | Find and contact creators at a fair price; on the local branch, pay creators safely through escrow | Medium (revenue) | Their own spend (every charge is confirmed), escrow offers, approvals and disputes | customer routes, `/v1/deals/*` |
| Creators (data subjects; portal users on the local branch) | Accurate data, privacy, removal on request; control of their own profile, rates and payouts | Medium (legal) | Removal requests; their claims, profile drafts, offers and payout method | `gcp.removal_requests`, `/v1/creator/*` |
| Providers: Supabase, Vercel, Google (YouTube API; OAuth for YouTube claim proof, no client id live), Apify, Serper, LLM provider, Gmail, Resend (optional), Cloudflare, Paddle, Hugging Face; banks and wallets for manual transfers | Terms of service, quotas | High (can cut access) | Their own terms | `packages/integrations/src/*`, `diagrams/c4-context.mmd` |
| Legal and tax advisers (to be engaged) | Compliance | High for escrow and data | Clearance before live escrow money, the escrow terms and data expansion | Not engaged yet (Unknown) |

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creators as portal users; brand escrow; new providers; Stage 6 |
