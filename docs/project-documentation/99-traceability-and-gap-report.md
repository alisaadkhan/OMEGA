# Traceability and gap report

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-99 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Owner |

## 1. Contradictions found (owner to settle)

| # | Where | Says | Repository evidence says | Proposed resolution |
|---|---|---|---|---|
| C-1 | `docs/README.md` price table (2026-10-21) | Plans in rupees: Rs 4,900 / 12,900 / 24,900 with 2,500 / 12,000 / 35,000 credits | Seed after 157 migrations: USD 17 / 30 / 50 with 5,000 / 15,000 / 45,000 credits (0123, 0134) | Owner confirms the seed; update the table in the same commit as any price change, as `docs/README.md` itself requires |
| C-2 | `docs/README.md` action costs | Search 50; Live Discovery start 50 | `search_existing` 200 (a random 50-200, 0127); `find_new` 500 | As C-1 |
| C-3 | `docs/README.md` trial | 14 days, 2,500 credits | 14 days, 1,000 credits (0131) | As C-1 |
| C-4 | `docs/README.md` annual billing | Not offered (OD-002) | `annual_billing_enabled = true` (0123); `docs/OWNER_TODO.md` (9 Dec) lists annual prices USD 13.60 / 24 / 40 a month as live | Owner confirms; then mark OD-002 superseded |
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
| Retention periods (payment proofs, support, Approach) | Not in code | Owner decision with counsel |

## 3. Owner questions

1. Confirm C-1 to C-7.
2. Approve (or not): push, Vercel Preview, live migrations 0155-0157, worker host and spend, error tracking, AI
   review token and budget, escrow legal review, robots/sitemap, vite/tar upgrades.
3. Approve success targets (NFR-PERF, NFR-AVAIL).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
