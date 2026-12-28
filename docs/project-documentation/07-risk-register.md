# Risk register

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-07 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, staff, engineers |

Project and business risks. Individual defects and technical debt are tracked, with evidence and fix status, in
`docs/audit/11-prioritized-bug-and-tech-debt-register.md` (canonical); the risks below cite their IDs.
Likelihood and impact are qualitative (L/M/H) and are this document's judgement (Proposed) until the owner agrees.

| ID | Risk | L | I | Severity | Mitigation | Owner role | Status |
|---|---|---|---|---|---|---|---|
| RISK-01 | No background worker in production: discovery, refresh and audience jobs wait; only the daily cron runs | H | M | High | Host the worker (`docs/readiness/worker-hosting.md`); REL-001 | Owner | Open, NEEDS APPROVAL (host and spend) |
| RISK-02 | Live code older than the live schema; local work (CP-1 to CP-7, Stages 2–5, migrations 0155–0161) not deployed | H | M | High | Review, push and deploy through the owner's release gate; OPS-001 | Owner | Open, NEEDS APPROVAL |
| RISK-03 | Personal-data and platform-terms exposure from catalogue collection | M | H | High | Legal review; removal requests and suppressions (built); evidence-only location rule | Owner + counsel | Open |
| RISK-04 | Escrow money moves before licence, tax or commission decisions | L (blocked) | H | High | Escrow is built locally but live money is OFF: `live_money_enabled = false`, settable only by the database owner after the founder confirms every number; every money step refuses while it is off | Owner + counsel | Controlled: BLOCKED by design |
| RISK-05 | Provider dependency: Apify, Serper, LLM or YouTube quota loss stops catalogue growth | M | M | Medium | Provider pause switch (`packages/integrations/src/pause.ts`), budgets, official YouTube API only | Owner | Open |
| RISK-06 | Single API process saturates near 66-70 requests/s locally; p95 5 s at 250 users | M | M | Medium | Measure on Vercel before marketing pushes; PERF-001/003 | Engineering | Open |
| RISK-07 | No error tracking in production | M | M | Medium | Add error tracking (OBS-001) | Engineering | Open, NEEDS APPROVAL (vendor) |
| RISK-08 | Deploys by CLI from one laptop; CI results not verified | M | M | Medium | Use CI as a release gate (MAINT-001) | Owner | Open |
| RISK-09 | Development-server advisories (vite critical, tar high) | L | M | Low | Patch-level upgrades assessed (SEC-002) | Engineering | Open, NEEDS APPROVAL |
| RISK-10 | Bank-transfer review load and payment disputes | M | M | Medium | Staff review with proof images; Paddle once verified | Owner | Open |
| RISK-12 | The live site may serve React's development build if the build environment sets `NODE_ENV` (seen locally, PERF-005): about 30% more JavaScript to download and run | M | M | Medium | Owner checks the build env and the live bundle | Owner | Open |
| RISK-13 | A brand uploads a fake or reused transfer receipt | M | H | High | Staff match each receipt against the bank statement before an order is funded; a transfer reference is accepted once (any letter case); CEO-only with two-factor | Owner | Controlled (pilot rail), Open for staffing |
| RISK-14 | A payout goes to a changed or stolen payout account | L | H | Medium | Destination sealed at rest, last 4 shown; changes need a recent sign-in, wait 72 h, are logged and verified by staff; payout only to the verified owner | Owner | Controlled (tested) |
| RISK-15 | Brands and creators swap contact details to go around escrow and the platform | M | M | Medium | Server-side contact masker on bios, briefs, messages and reviews (incl. spelled-out, look-alike and percent-encoded forms; SEC-008/009 fixed); strikes, staff warnings and the 2026-12-14 two-warning rule | Engineering + staff | Controlled; masking can never be complete |
| RISK-16 | Someone claims a creator profile that is not theirs | M | H | High | Proof tiers, look-alike handle checks, rate limits, token revoke at the 3rd mismatch, staff review of every unclear case; protected-minor gate | Staff | Controlled (tested) |
| RISK-11 | Customer E2E break-it pass: a first sidebar click right after the dashboard loads was ignored once (25 Dec) | L | L | Low | Logged retry in the harness; investigate the dashboard first render (TEST-003) | Engineering | Open |

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | RISK-02/04 updated for Stages 2–5; RISK-13 to RISK-16 (escrow and claims) |
