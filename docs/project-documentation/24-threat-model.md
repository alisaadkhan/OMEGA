# Threat model (STRIDE)

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-24 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Engineering, security |
| Audience | Engineers, owner |

Assets: credit balances and the ledger; creator contact values; customer personal data; staff accounts; provider
keys and budgets; the catalogue's integrity; on the local branch also escrow money and its ledger, payout
destinations, creator claims (who owns a profile) and proof images. Entry points: `19-api-route-inventory.md`
(309 routes), webhooks, the daily cron and the worker's escrow timers, file uploads (support, Approach, payment
proofs, claim and audience screenshots, deposit receipts), creator-supplied links, provider responses. Trust boundaries:
`23-security-architecture-and-access-control.md` and `diagrams/dataflow.mmd`.

| # | STRIDE | Threat | Existing mitigation (Verified) | Residual risk |
|---|---|---|---|---|
| T1 | Spoofing | Forged customer token | JWT verification; forged tokens charged to the IP bucket | Low |
| T2 | Spoofing | Stolen staff password | TOTP at sign-in; sensitive actions refused for an account without two-factor (no fresh code per action; bank approvals, plan grants and staff changes are not in that list) | Low-medium (no hardware keys; passkeys removed by owner) |
| T3 | Spoofing | Fake webhook | Paddle signature, Resend svix signature, Google-signed token for Gmail push | Low |
| T4 | Tampering | Overspending credits with parallel requests | Workspace credit lock; append-only ledger; load race 20 parallel searches: 0 negative lots | Low |
| T5 | Tampering | Changing a price between quote and charge | Confirmed cost must equal the listed price, else 409 | Low |
| T6 | Tampering | Older catalogue snapshot overwriting a newer one | Source change time on search documents (0155, local only) | Medium on live until 0155 ships |
| T7 | Repudiation | Disputed charges or staff actions | Ledger with references; staff audit records | Low |
| T8 | Information disclosure | Cross-workspace reads | RLS on all `wp` tables; break-it cross-workspace checks | Low |
| T9 | Information disclosure | Probing the catalogue with no credits | Pre-check refuses unpaid searches before running (402) | Low |
| T10 | Information disclosure | Hidden or minor creators reachable through catalogue tables (SEC-001) | SQL visibility filters + guard test | Medium (defence in one layer) |
| T11 | Information disclosure | Live PostgREST exposing tables (SEC-005) | Not verified in this run | Unknown: NEEDS a live read-only check by the owner |
| T12 | Denial of service | Request floods from one address or account | Per-IP and per-account limits in PostgreSQL | Medium: one API process saturates near 70 req/s |
| T13 | Denial of service / cost | Provider budget drain | Budgets, pause switch, confirmed quotes | Low |
| T14 | Elevation of privilege | Support reaching admin data | Per-action permissions; 403 (FUNC-005 fixed locally) | Low |
| T15 | Elevation / injection | HTML or SQL in names and searches | Text rendering (E2E SEC-9 XSS check), parameterised SQL (SEC-8) | Low |
| T16 | Injection via model output | LLM text treated as instructions or markup | Model answers parsed into fixed fields; AI review off (`AI_REVIEW_ENABLED=false`); review audit carries a case version (AI-001 fixed) | Low while off |
| T17 | Spoofing (local) | Claiming someone else's creator profile | Proof tiers; email proof only to the confirmed address; look-alike handle check sends to staff; tokens hashed, revoked at the 3rd mismatch; claim 10/h, verify 20/h; protected-minor gate | Low-medium (staff judgement on screenshots) |
| T18 | Tampering (local) | Fake or reused deposit receipt | Staff match against the statement; reference unique per kind (any letter case); CEO with two-factor | Medium (manual check) |
| T19 | Tampering (local) | Paying an order twice or racing approve against dispute | Order row locked for every step; state moves checked in code and database; balanced postings; 1,000×50 load and races: no double payment, ledger sum 0 | Low |
| T20 | Tampering (local) | Redirecting a payout | Sealed destination, recent sign-in, 72 h cooldown, staff verify, owner-only payout | Low |
| T21 | Information disclosure (local) | Contact details passed in bios, briefs, messages or reviews | Server-side masker incl. spelled-out, look-alike and percent-encoded forms (SEC-008/009 fixed); strikes and staff warnings | Medium (masking can never be complete) |
| T22 | Information disclosure (local) | One brand or creator reading another's order, claim or payouts | Ownership checks answer 404; RLS forced; 64 cross-tenant refusals tested | Low |
| T23 | Server-side request forgery (local) | A creator-supplied link aimed at internal addresses | https, host allow-list, every DNS answer public, pinned address, checked redirects, size and time caps | Low |
| T24 | Elevation of privilege (local) | Switching live money on, or Support deciding money | No route or role can set `live_money_enabled`; money steps CEO-only with two-factor; Support gets 403 (SEC-007 fixed) | Low |

Assumptions that drive the ranking: the API is internet-facing, multi-tenant, and operated by a small staff.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creator portal and escrow threats T17 to T24; 309 routes |
