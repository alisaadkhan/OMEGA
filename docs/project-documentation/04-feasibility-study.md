# Feasibility study

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-04 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Founder / product owner, with engineering |
| Audience | Owner, advisers |

This is not legal advice. Every legal item below needs qualified review in Pakistan (and wherever customers or
providers are based).

| Area | Finding | Evidence | Confidence |
|---|---|---|---|
| Technical | The as-built system works end to end on a disposable stack: customer browser suite 232/0 (main 127, break-it 51, after-restart 54) after 13 runs on 25 Dec that removed checks for retired features, staff console 62/0 (re-run 25 Dec), integration suite on PostgreSQL only | `docs/project/OVERNIGHT_RUN_LOG.md` (CP-6, CP-7) | High for the tested paths |
| Technical: scale | Measured locally: 0 server errors up to 250 simulated users; p95 41-48 ms at 10-50 users, 951 ms at 100, 5,032 ms at 250 (one API process, one laptop) | `28-performance-and-capacity-test-plan.md` | Medium: not production hardware |
| Operational | Background worker is not hosted live; a daily cron does billing and data-expiry work instead. Queued jobs (discovery, refresh, audience) need a worker host | `vercel.json` cron, `docs/readiness/worker-hosting.md` | High |
| Operational | Bank-transfer payments need staff to review proofs; volume limit is staff time | `wp.payment_proofs`, staff payments routes | High |
| Economic | Provider spend is capped per call class and gated by owner approval; actual monthly cost is not in the repository | `packages/integrations/src/llm/budget.ts`, owner rule | Unknown amounts |
| Schedule | No committed dates in the repository; Phase 2A/2B are foundations only | `docs/architecture/creator-portal-phase-2a.md`, `docs/architecture/escrow-phase-2b.md` | High |
| Legal: personal data | The catalogue holds personal data of creators (names, handles, contact emails sealed at rest). Applicability of Pakistan's electronic-crime and data-protection rules (for example PECA 2016; a personal data protection bill has been in preparation) must be confirmed by counsel | `18-data-dictionary/gcp.md`, `25-privacy-and-data-protection.md` | Requires review |
| Legal: platform terms | Instagram/TikTok data via Apify public-profile actors; YouTube via the official API only. Provider and platform terms need review | `packages/integrations/src/scrapers/` | Requires review |
| Legal: escrow | Holding brand money for creators may need a licence or a licensed partner (payments regulation), plus tax treatment of commission | `docs/architecture/escrow-phase-2b.md` | Requires review: BLOCKED until then |
| Organisational | One owner acting as CEO with staff roles; engineering done with AI agents under owner rules | staff roles, session records | Owner-reported |

## Alternatives

Buy a creator database (dependency on coverage and price); partner with an agency (lower margin, faster start);
keep the current build-own approach (as built).

## Conclusion

**Conditionally feasible.** The catalogue-and-credits product is feasible and running. Conditions: host the worker
(or accept cron-only operation), settle the legal questions above before scaling data collection, and do not start
escrow money movement before legal, tax and licensing clearance.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
