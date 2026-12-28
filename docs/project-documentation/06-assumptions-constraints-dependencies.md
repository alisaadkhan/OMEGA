# Assumptions, constraints, dependencies and decisions

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-06 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, engineers |

## Assumptions (to confirm)

| ID | Assumption | Status |
|---|---|---|
| A-1 | Customers accept paying by bank transfer with a proof upload while card payments are off | Owner-reported |
| A-2 | A creator with at least 10,000 followers on an own profile and an email on file is worth listing | Owner decision (eligibility rule, 16 Oct; email-only catalogue, 9-10 Dec) |
| A-3 | Supabase free/low tiers hold current load (about 15 session-pooler clients in all) | Verified as a configured limit in `README.md`; capacity at growth Unknown |
| A-4 | Brands will pay a creator by bank or wallet transfer and upload the receipt, and staff can match each receipt against the statement | Proposed (Stage 3 pilot rail `manual_verified`); founder to confirm the deposit account |
| A-5 | A creator can prove a profile is theirs by email to the address on file, a one-time code in a DM or bio, a screenshot, or a link from an already verified profile, with staff deciding every unclear case | Proposed (Stage 2); OAuth proof only for YouTube and only with a Google client id |

## Constraints

See `01-project-charter.md` (owner rules). Technical: Node 22.12+, PostgreSQL (Supabase), Vercel serverless API,
files under 500 lines, module boundaries enforced by dependency-cruiser.

## Dependencies

Supabase (auth, database, storage incl. the private `creator-proofs` bucket), Vercel (hosting, cron), YouTube Data API,
Apify, Serper, an OpenAI-compatible LLM endpoint, Gmail SMTP/IMAP, Cloudflare Turnstile. Optional or off: Paddle,
Hugging Face, Meilisearch, Resend, Google OAuth for YouTube claims. Escrow deposits and payouts depend on ordinary bank
and wallet transfers made by people (no payment API).

## Decisions

Decisions taken and waiting are kept in one place: `docs/completion/DECISION_LOG.md` (canonical, see
`docs/README.md`). Decisions waiting from the 24-25 Dec overnight run are listed in
`docs/project/OVERNIGHT_RUN_LOG.md` and in `99-traceability-and-gap-report.md`; those from Stages 2–5 (26 Dec:
commission, tax, timers, deposit account, money roles, escrow legal text, payout emails, Reviewer role, renderer) in
`docs/project/SEQUENTIAL_RUN_LOG.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Escrow and claim assumptions; storage bucket and optional providers; Stage 2–5 decisions |
