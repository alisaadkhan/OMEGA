# Privacy and data protection assessment

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-25 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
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
| Creator contact values | Creators | `gcp.creator_contacts` (sealed) | Approach (sent server-side; paid reveal retired 6 Dec) | Sealed at rest; never shown to brands; not included in customer exports |
| Approach emails | Customers, creators | `wp.approach_messages` | Outreach | Not stated (Unknown) |
| Creator portal account, claims, drafts, public profile, rates, portfolio (local) | Creators | `creator.*` | Claim and run a creator profile | Not stated; account deletion does not reach them (PRIV-001) |
| Claim proofs: codes (hashed), screenshots, verification attempts with IP data, security events (local) | Creators, claimants | `creator.verification_*`, `creator.security_events`, private bucket `creator-proofs` | Prove ownership, stop impersonation | Not stated (Unknown: owner decision) |
| Audience demographics and proof screenshots (local) | Creators | `creator.demographics`, `creator-proofs` | Show brands a creator's audience | Not stated (Unknown) |
| Escrow orders, messages, deliverables, disputes, reviews, invoices (local) | Brands, creators | `escrow.*` | Paid work between a brand and a creator | Not stated; financial records may need a legal retention period (counsel) |
| Deposit receipts (local) | Brands | `escrow.deposit_submissions.receipt` | Staff match against the statement | Not stated (Unknown) |
| Payout destinations (local) | Creators | `escrow.payout_methods` (sealed, last 4 shown) | Pay the creator | Sealed at rest; not stated (Unknown) |

Processors (from `packages/integrations`): Supabase, Vercel, Google (YouTube API, Gmail; OAuth for YouTube claims,
no client id live), Apify, Serper, an LLM provider, Cloudflare; Resend optional; Paddle and Hugging Face off.
Data-processing agreements: Unknown (owner).

Finding PRIV-001 (26 Dec, read from code and a database at 0161): account deletion (`platform.delete_account`, from
migration 0035) anonymises the `wp.users` row and erases workspaces, but does not touch the `creator` or `escrow`
schemas, and the privacy export does not include them. A creator who deletes their account keeps their creator
account, claims, drafts, public profile, demographics, sealed payout method and proof files. Local branch only (these
schemas are not live). Fix needs a decision on what escrow records must be kept for legal reasons.

## Open questions for counsel and owner

1. Lawful basis for holding creators' public data and contact emails, and the notice given to creators.
2. Retention periods for payment proofs, support content and Approach emails.
3. Whether sending creator data to an LLM provider for niche assessment needs a processing agreement.
4. Cross-border transfer (providers outside Pakistan).
5. Retention for claim proofs, security events with IP data, deposit receipts and escrow records; what account
   deletion must erase and what escrow must keep (PRIV-001).
6. Notice to creators who claim a profile (the Creator Agreement version is recorded; its text is a draft).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creator portal and escrow data categories; PRIV-001; reveal retired |
