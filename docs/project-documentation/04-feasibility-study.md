# Feasibility study

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-04 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Founder / product owner, with engineering |
| Audience | Owner, advisers |

This is not legal advice. Every legal item below needs qualified review in Pakistan (and wherever customers or
providers are based).

| Area | Finding | Evidence | Confidence |
|---|---|---|---|
| Technical | The as-built system, including the local creator portal and escrow, works end to end on a disposable stack (Stage 4, 26 Dec, commit `990426d`): customer browser suite 328/0 (main 129, break-it 51, after-restart 54, creator 47, escrow 47), staff console 84/0, full integration suite 104 files / 975 tests passed (6 files / 14 tests skipped: live or paid-provider checks and the acceptance corpus; the 4 Meilisearch files NOT RUN, engine stopped by owner rule), unit 139 files / 1,024 tests | `docs/project/SEQUENTIAL_RUN_LOG.md` (Stage 4), `docs/audit/09-*` | High for the tested paths |
| Technical: scale | Measured locally: 0 server errors up to 250 simulated users; p95 41-48 ms at 10-50 users, 951 ms at 100, 5,032 ms at 250 (one API process, one laptop). Escrow: 1,000 orders through the whole flow by 50 at once, 7.99 orders/s, ledger balanced, no double payment; a database outage mid-write rolled back cleanly; a dump-and-restore drill gave an identical database | `28-performance-and-capacity-test-plan.md`, `docs/audit/05-*`, `docs/audit/06-*` | Medium: not production hardware |
| Operational | Background worker is not hosted live; a daily cron does billing and data-expiry work instead. Queued jobs (discovery, refresh, audience) need a worker host | `vercel.json` cron, `docs/readiness/worker-hosting.md` | High |
| Operational | Bank-transfer payments need staff to review proofs; volume limit is staff time | `wp.payment_proofs`, staff payments routes | High |
| Economic | Provider spend is capped per call class and gated by owner approval; actual monthly cost is not in the repository | `packages/integrations/src/llm/budget.ts`, owner rule | Unknown amounts |
| Schedule | No committed dates in the repository. Creator portal and escrow are built and tested on the local branch; going live needs the push, live migrations 0155–0162 and a deploy, each the owner's approval | `docs/project/SEQUENTIAL_RUN_LOG.md`, `docs/architecture/creator-identity-verification.md`, `docs/architecture/creator-escrow-marketplace.md` | High |
| Legal: personal data | The catalogue holds personal data of creators (names, handles, contact emails sealed at rest). Applicability of Pakistan's electronic-crime and data-protection rules (for example PECA 2016; a personal data protection bill has been in preparation) must be confirmed by counsel | `18-data-dictionary/gcp.md`, `25-privacy-and-data-protection.md` | Requires review |
| Legal: platform terms | Instagram/TikTok data via Apify public-profile actors; YouTube via the official API only. Provider and platform terms need review | `packages/integrations/src/scrapers/` | Requires review |
| Legal: escrow | Holding brand money for creators may need a licence or a licensed partner (payments regulation), plus tax treatment of commission and the escrow terms shown to brands and creators. The code keeps live money OFF (`escrow.policy_settings.live_money_enabled = false`, settable by the database owner only, and only after the founder confirms the numbers) | `docs/architecture/creator-escrow-marketplace.md`, migration 0159 | Requires review: live money BLOCKED until then |
| Organisational | One owner acting as CEO with staff roles; engineering done with AI agents under owner rules | staff roles, session records | Owner-reported |

## Alternatives

Buy a creator database (dependency on coverage and price); partner with an agency (lower margin, faster start);
keep the current build-own approach (as built).

## Conclusion

**Conditionally feasible.** The catalogue-and-credits product is feasible and running. Conditions: host the worker
(or accept cron-only operation), settle the legal questions above before scaling data collection, and do not start
escrow money movement before legal, tax and licensing clearance. The creator portal can go live separately from escrow
money (claims, profiles and rates need no money flow).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Stage 4 results; escrow load, outage and restore drills; creator portal and escrow built locally |
