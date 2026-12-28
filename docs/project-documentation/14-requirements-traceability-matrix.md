# Requirements traceability matrix

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-14 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Owner, testers |

Chain: business objective → requirement → design element → implementation → test → result. Results are from the
Stage 4 verification of 26 Dec on code `189825b` / `990426d` (`docs/project/SEQUENTIAL_RUN_LOG.md`) unless stated;
all local, disposable databases on `:54331`. Customer E2E 328/0, staff E2E 84/0, integration 104 files / 975 tests
(6 files / 14 tests skipped; the 4 Meilisearch files NOT RUN), unit 139 files / 1,024 tests. The older, broader matrix
`docs/completion/REQUIREMENTS_TRACEABILITY.md` and `docs/readiness/traceability.csv` remain the historical record.

| BUS | Requirement | Design | Implementation | Test | Result |
|---|---|---|---|---|---|
| BUS-01 | FR-19, FR-21, FR-22 | `diagrams/erd-workspace-billing.mmd` | `modules/billing`, `modules/trials` | billing + trials int tests; staff E2E | PASS (int suite, staff 84/0) |
| BUS-01 | FR-20 | `diagrams/c4-context.mmd` (Paddle off) | `integrations/src/payments` | `billing/payments-closed.test.ts` | PASS; feature off by owner |
| BUS-02 | FR-06, FR-27 | `diagrams/erd-catalogue.mmd` | `creators/visibility.ts`, removal routes | eligibility tests, visibility guard | PASS |
| BUS-03 | FR-07, FR-08, FR-09 | `diagrams/seq-catalogue-search.mmd` | `creators/search-charge.ts` | credits int tests; search race | PASS (race: 8 paid, 12 refused, 0 negative lots) |
| BUS-03 | FR-11, FR-14, FR-17 | `diagrams/erd-workspace-work.mmd`, `diagrams/dataflow.mmd` | contact, approach, discovery modules | module int tests; Approach race; E2E row 15 | PASS (race: 1 thread of 20; reveal refused `reveal_retired`, no charge) |
| BUS-04 | FR-28, FR-29, FR-30 | `diagrams/use-cases.puml` | `modules/staff`, `modules/staffops` | staff int tests; staff E2E | PASS (84/0; role matrix 159 routes, 578 refusals) |
| BUS-02/03 | FR-01 to FR-05, FR-10, FR-12, FR-13, FR-24 to FR-26 | `diagrams/c4-container.mmd` | identity, creators, lists, campaigns, support, notifications | int tests; customer E2E | PASS: customer E2E main 129/0, break-it 51/0, after-restart 54/0; integration suite without the 4 Meilisearch files |
| BUS-05 | FR-33, FR-35, FR-36, FR-37 | `diagrams/erd-creator-escrow.mmd`, `diagrams/state-creator-claim.mmd` (64 pairs checked) | `modules/creator-portal`, 0156, 0158 | creator-portal unit and int tests; customer E2E `creator` | PASS locally (E2E creator 47/0); not on live |
| BUS-05 | FR-38 | `diagrams/dataflow.mmd` (masker) | `creator-portal/contact-leakage.ts` | 100 unit tests incl. emoji and encoded forms | PASS locally (SEC-008 HIGH and SEC-009 found and fixed 26 Dec) |
| BUS-02/05 | FR-39 | `diagrams/seq-catalogue-search.mmd` | `creators/service.ts`, `creator.claimed_creator_ids`, 0158 | price-filter backend int test; E2E `creator` | PASS locally |
| BUS-05 | FR-34, FR-40 to FR-43 | `diagrams/state-escrow-order.mmd` (289 pairs checked), `diagrams/erd-creator-escrow.mmd` | `modules/escrow`, 0157, 0159–0161 | escrow int tests; 1,000×50 load; races; outage and restore drills; E2E `escrow` | PASS locally (E2E escrow 47/0, ledger sum 0); real money NOT RUN (live money OFF by design) |
| BUS-04/05 | FR-44, FR-45 | `diagrams/use-cases.puml` | `escrow/staff-service.ts`, `staff/permissions.ts`, 0159 `policy_guard` | `escrow-http.int.test.ts` (64 refusals); staff E2E Marketplace pages | PASS locally |
| — | FR-32 | `diagrams/c4-context.mmd` (HF off) | `modules/ai-review` | ai-review int test | PASS with provider stubbed; live BLOCKED |

## Gaps found by the trace

- **Creator portal and escrow** are tested in the browser on the local stack only (E2E `creator` and `escrow` phases);
  never on a Preview or live (not pushed, not deployed).
- **Privacy:** account deletion and export do not cover the creator and escrow schemas (PRIV-001, found 26 Dec).
- **NOT RUN (26 Dec):** the 4 Meilisearch files, HTTP-level load on the new routes, a soak over 10 minutes, web
  vitals, a worker killed mid-job, SIGTERM during a request.
- **No owner-approved targets:** NFR-PERF-01, NFR-PERF-02, NFR-AVAIL-01 (TBD).
- **Requirement without a running host:** FR-17 needs the worker; on live only the daily cron runs (REL-001).
- **Older requirement sets** (`docs/completion/REQUIREMENTS_GAP_CHECK.md`) were not re-traced line by line in this
  run (NOT RUN).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Stage 4 results; FR-35 to FR-45; creator portal and escrow tested in the browser locally; PRIV-001 |
