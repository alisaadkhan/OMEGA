# Threat model (STRIDE)

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-24 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering, security |
| Audience | Engineers, owner |

Assets: credit balances and the ledger; creator contact values; customer personal data; staff accounts; provider
keys and budgets; the catalogue's integrity. Entry points: `19-api-route-inventory.md` (249 routes), webhooks,
the daily cron, file uploads (support, Approach, payment proofs), provider responses. Trust boundaries:
`23-security-architecture-and-access-control.md` and `diagrams/dataflow.mmd`.

| # | STRIDE | Threat | Existing mitigation (Verified) | Residual risk |
|---|---|---|---|---|
| T1 | Spoofing | Forged customer token | JWT verification; forged tokens charged to the IP bucket | Low |
| T2 | Spoofing | Stolen staff password | TOTP at sign-in; fresh second factor for sensitive actions | Low-medium (no hardware keys; passkeys removed by owner) |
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
| T16 | Injection via model output | LLM text treated as instructions or markup | Model answers parsed into fixed fields; AI review off | Low while off |

Assumptions that drive the ranking: the API is internet-facing, multi-tenant, and operated by a small staff.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
