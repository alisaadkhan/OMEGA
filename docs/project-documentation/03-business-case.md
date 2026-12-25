# Business case

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-03 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Founder / product owner |
| Audience | Owner, investors (after owner review) |

No revenue, cost or return figures are invented here. Prices are the database seed after all 157 migrations
(Verified on a freshly migrated disposable database, 25 Dec).

## Revenue model (Verified seed values)

| Plan (id) | Price per month | Credits per month | Notes |
|---|---|---|---|
| Starter (`explorer`) | USD 17.00 | 5,000 | 1 seat, 5 lists, 3 campaigns |
| Growth (`growth`) | USD 30.00 | 15,000 | 3 seats, exports |
| Agency (`scale`) | USD 50.00 | 45,000 | 10 seats |

Active top-ups: 2,500 credits USD 19, 8,000 credits USD 49, 20,000 credits USD 99. Top-up credits never expire:
the code grants them without an expiry (`billing/bank-transfer.ts`, `billing/webhooks.ts`) and a database check refuses an
expiring top-up lot with credits left (0045). The seed column `validity_months = 12` (0123) is stale and unused. Older
never-expiring packs (1,000 / 5,000 / 15,000) are inactive. Trial: approval only, 14 days, 1,000 credits.

| Action | Credits |
|---|---|
| Catalogue search | random 50 to 200, drawn by the server; empty searches and repeats within 30 minutes free |
| Live discovery run (Find new) | 500, plus 10 per new creator delivered |
| Contact reveal | 5 |
| Data refresh | 50 |
| Audience estimate | 5 |
| Upload a creator | 200 |
| Open account (small / medium / large) | 100 / 200 / 300 |
| Approach email (small / medium / large / extra large) | 100 / 250 / 500 / 750 |

## Costs (categories only)

Hosting (Vercel, Supabase), provider calls (Apify, Serper, LLM, YouTube quota), email (Gmail), domain, staff time.
Amounts are the owner's records, not in the repository (Unknown here).

## Alternatives considered

Agencies and manual search (status quo); generic global creator databases (weak Pakistan coverage is the owner's
premise, Owner-reported, not measured here); building on a third-party creator API (dependency and cost risk).

## Business risks

Catalogue coverage and freshness; provider terms and quotas; payment collection by bank transfer (manual review
load); legal questions on personal data and on escrow (see 04 and 07).

## Open questions

Contradictions with older documents that the owner must settle are listed in
`99-traceability-and-gap-report.md` (prices in rupees in `docs/README.md`, annual billing flag, the unused top-up `validity_months` value).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
