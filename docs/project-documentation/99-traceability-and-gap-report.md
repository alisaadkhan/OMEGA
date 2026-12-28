# Traceability and gap report

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-99 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Owner |

## 1. Contradictions found (owner to settle)

Re-checked on 26 Dec against a freshly migrated database at 0161 and the documents named below: all seven still stand
(migrations 0158–0161 changed no price, cost, trial or plan); C-8 stays resolved. They are business prices and policy,
so nothing was changed: **NEEDS APPROVAL** (founder).

| # | Where | Says | Repository evidence says | Proposed resolution |
|---|---|---|---|---|
| C-1 | `docs/README.md` price table (2026-10-21) | Plans in rupees: Rs 4,900 / 12,900 / 24,900 with 2,500 / 12,000 / 35,000 credits | Seed after 161 migrations: USD 17 / 30 / 50 with 5,000 / 15,000 / 45,000 credits (0123, 0134) | Owner confirms the seed; update the table in the same commit as any price change, as `docs/README.md` itself requires |
| C-2 | `docs/README.md` action costs | Search 50; Live Discovery start 50 | `search_existing` 200 (a random 50-200, 0127); `find_new` 500 | As C-1 |
| C-3 | `docs/README.md` trial | 14 days, 2,500 credits | 14 days, 1,000 credits (0131) | As C-1 |
| C-4 | `docs/README.md` annual billing | Not offered (OD-002) | `annual_billing_enabled = true` (0123); yearly USD 163.20 / 288 / 480 in the seed; `docs/OWNER_TODO.md` (9 Dec) lists annual prices USD 13.60 / 24 / 40 a month as live | Owner confirms; then mark OD-002 superseded |
| C-5 | `platform.topup_packs.validity_months` | 12 for the three active packs (0123) | Code grants top-ups without expiry; a check refuses expiring top-up lots with credits (0045) | Set the column to null in a future migration (Proposed; not done: no live change) |
| C-6 | Plan naming | `docs/README.md`: "Scale (`scale`)" | Seed name for id `scale` is "Agency" | Use "Agency" in documents |
| C-7 | `README.md` billing section | Describes switching to Paddle sandbox | Owner turned Paddle payments off until the account is verified | Add a note when the owner next changes billing |
| C-8 | `docs/completion/E2E_COVERAGE_MATRIX.md` row 15 | Said contact reveal was fully covered by the browser journey | Reveal was retired on 6 Dec; the browser step had been failing unseen since then (TEST-005) | **Corrected 25 Dec** in that row; listed here so the change is visible |

## 2. Evidence gaps

| Gap | Why | Needed |
|---|---|---|
| Live catalogue counts, live grants (SEC-005) | No live reads in this run (owner rule) | A read-only live check approved by the owner |
| Production performance | Only laptop measurements | Preview or staging load test (needs approval) |
| Rendered diagrams | No Mermaid or PlantUML renderer installed; installing one needs approval | Owner approves a renderer, or renders the `.mmd` / `.puml` sources elsewhere |
| OpenAPI file | Schemas are zod contracts; no generator installed | Approve a zod-to-OpenAPI generator, or keep the route inventory |
| Retention periods (payment proofs, support, Approach; claim proofs, security events, deposit receipts, escrow records) | Not in code | Owner decision with counsel |
| Account deletion and export for creator and escrow data (PRIV-001) | Found 26 Dec; local branch only | Decision on what escrow must keep, then a fix and a test per table |
| Meilisearch integration files, HTTP-level load on the new routes, long soak, web vitals, worker kill / SIGTERM | NOT RUN (engine stopped by owner rule; no Preview) | Owner approves a Preview and, if wanted, starting Meilisearch for one run |
| Escrow with real money | Live money OFF by design | Licence, tax and commission decisions, then a founder-confirmed policy |

## 3. Owner questions

1. Confirm C-1 to C-7.
2. Approve (or not): push, Vercel Preview, live migrations 0155–0161, worker host and spend, error tracking, AI
   review token and budget, escrow legal review, robots/sitemap, vite/tar upgrades, a diagram renderer.
3. Approve success targets (NFR-PERF, NFR-AVAIL).
4. Stage 2–4 decisions (`docs/project/SEQUENTIAL_RUN_LOG.md`): commission, tax, timers, live money, deposit account,
   money-role split, escrow legal text, payout emails, Reviewer role, Support reading rates, removing
   `staff.security.read`, Google OAuth client for YouTube claims, retention (PRIV-001).
5. Who may run the out-of-band recovery for a staff member who lost their authenticator app (no in-app recovery since
   9 Dec; `npm run set-staff-password -- … --two-factor off` with database credentials; `docs/completion/RUNBOOK.md`
   §5), and how their identity is checked first.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | C-1 to C-8 re-checked at 0161; new evidence gaps (PRIV-001, NOT RUN items); Stage 2–4 decisions |
