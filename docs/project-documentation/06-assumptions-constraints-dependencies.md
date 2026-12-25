# Assumptions, constraints, dependencies and decisions

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-06 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, engineers |

## Assumptions (to confirm)

| ID | Assumption | Status |
|---|---|---|
| A-1 | Customers accept paying by bank transfer with a proof upload while card payments are off | Owner-reported |
| A-2 | A creator with at least 10,000 followers on an own profile and an email on file is worth listing | Owner decision (eligibility rule, 16 Oct; email-only catalogue, 9-10 Dec) |
| A-3 | Supabase free/low tiers hold current load (about 15 session-pooler clients in all) | Verified as a configured limit in `README.md`; capacity at growth Unknown |

## Constraints

See `01-project-charter.md` (owner rules). Technical: Node 22.12+, PostgreSQL (Supabase), Vercel serverless API,
files under 500 lines, module boundaries enforced by dependency-cruiser.

## Dependencies

Supabase (auth, database, storage), Vercel (hosting, cron), YouTube Data API, Apify, Serper, an OpenAI-compatible LLM
endpoint, Gmail SMTP/IMAP, Cloudflare Turnstile. Optional or off: Paddle, Hugging Face, Meilisearch.

## Decisions

Decisions taken and waiting are kept in one place: `docs/completion/DECISION_LOG.md` (canonical, see
`docs/README.md`). Decisions waiting from the 24-25 Dec overnight run are listed in
`docs/project/OVERNIGHT_RUN_LOG.md` and in `99-traceability-and-gap-report.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
