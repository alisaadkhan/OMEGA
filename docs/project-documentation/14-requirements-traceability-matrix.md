# Requirements traceability matrix

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-14 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Owner, testers |

Chain: business objective → requirement → design element → implementation → test → result. Results are from
the 24-25 Dec overnight run unless stated (`docs/project/OVERNIGHT_RUN_LOG.md`). The older, broader matrix
`docs/completion/REQUIREMENTS_TRACEABILITY.md` and `docs/readiness/traceability.csv` remain the historical record.

| BUS | Requirement | Design | Implementation | Test | Result |
|---|---|---|---|---|---|
| BUS-01 | FR-19, FR-21, FR-22 | `diagrams/erd-workspace-billing.mmd` | `modules/billing`, `modules/trials` | billing + trials int tests; staff E2E | PASS (int suite, staff 62/62) |
| BUS-01 | FR-20 | `diagrams/c4-context.mmd` (Paddle off) | `integrations/src/payments` | `billing/payments-closed.test.ts` | PASS; feature off by owner |
| BUS-02 | FR-06, FR-27 | `diagrams/erd-catalogue.mmd` | `creators/visibility.ts`, removal routes | eligibility tests, visibility guard | PASS |
| BUS-03 | FR-07, FR-08, FR-09 | `diagrams/seq-catalogue-search.mmd` | `creators/search-charge.ts` | credits int tests; search race | PASS (race: 8 paid, 12 refused, 0 negative lots) |
| BUS-03 | FR-11, FR-14, FR-17 | `diagrams/erd-workspace-work.mmd` | contact, approach, discovery modules | module int tests; Approach race | PASS (race: 1 thread of 20) |
| BUS-04 | FR-28, FR-29, FR-30 | `diagrams/use-cases.puml` | `modules/staff`, `modules/staffops` | staff int tests; staff E2E | PASS (62/62) |
| BUS-02/03 | FR-01 to FR-05, FR-10, FR-12, FR-13, FR-24 to FR-26 | `diagrams/c4-container.mmd` | identity, creators, lists, campaigns, support, notifications | int tests; customer E2E | Pass: customer E2E 232/0 on 25 Dec (run 13); integration suite without the 4 Meilisearch files |
| BUS-05 | FR-33 | `diagrams/erd-creator-escrow.mmd`, `diagrams/state-creator-claim.mmd` | `modules/creator-portal`, 0156 | creator-portal tests | PASS locally; not on live |
| BUS-05 | FR-34 | `diagrams/state-escrow-order.mmd` | `modules/escrow`, 0157 | escrow tests | PASS locally; money flows NOT RUN (not built) |
| — | FR-32 | `diagrams/c4-context.mmd` (HF off) | `modules/ai-review` | ai-review int test | PASS with provider stubbed; live BLOCKED |

## Gaps found by the trace

- **Untested in a browser:** creator portal and escrow have no screens (Foundation).
- **No owner-approved targets:** NFR-PERF-01, NFR-PERF-02, NFR-AVAIL-01 (TBD).
- **Requirement without a running host:** FR-17 needs the worker; on live only the daily cron runs (REL-001).
- **Older requirement sets** (`docs/completion/REQUIREMENTS_GAP_CHECK.md`) were not re-traced line by line in this
  run (NOT RUN).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
