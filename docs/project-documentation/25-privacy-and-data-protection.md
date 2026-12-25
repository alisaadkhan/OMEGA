# Privacy and data protection assessment

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-25 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, counsel |

Legal conclusions require qualified review. This document lists facts found in the repository.

| Data category | Subjects | Where | Purpose | Retention / deletion (Verified) |
|---|---|---|---|---|
| Account data (email, name) | Customers | `wp.users`, Supabase Auth | Sign-in, billing, notices | Account deletion in privacy self-service (`identity/privacy.ts`) |
| Workspace content (lists, campaigns, notes) | Customers | `wp` schema | The service itself | Workspace export and deletion |
| Payment proofs (images) | Customers | `wp.payment_proofs`, storage | Bank-transfer review | Not stated in code (Unknown: owner decision) |
| Support messages and attachments | Customers | `wp.support_*` | Support | Not stated (Unknown) |
| Creator public profile data | Creators | `gcp.creators`, `gcp.creator_profiles` | Catalogue | Removal requests suppress; YouTube API data cleared after 30 days |
| Creator contact values | Creators | `gcp.creator_contacts` (sealed) | Paid reveal, Approach | Sealed at rest; not included in customer exports |
| Approach emails | Customers, creators | `wp.approach_messages` | Outreach | Not stated (Unknown) |

Processors (from `packages/integrations`): Supabase, Vercel, Google (YouTube API, Gmail), Apify, Serper, an
LLM provider, Cloudflare; Paddle and Hugging Face off. Data-processing agreements: Unknown (owner).

## Open questions for counsel and owner

1. Lawful basis for holding creators' public data and contact emails, and the notice given to creators.
2. Retention periods for payment proofs, support content and Approach emails.
3. Whether sending creator data to an LLM provider for niche assessment needs a processing agreement.
4. Cross-border transfer (providers outside Pakistan).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
