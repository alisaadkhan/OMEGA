# Requirements traceability matrix

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-14 |
| Version | 0.3 (scope gaps, 28 Dec) |
| Created / last updated | 2026-12-25 / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Owner, testers |

Chain: business objective → requirement → use case (`diagrams/use-cases.puml`; user stories are in `docs/readiness/acceptance-matrix.md`) → design element → implementation → test → result. Results are from the
Stage 4 verification of 26 Dec on code `189825b` / `990426d` (`docs/project/SEQUENTIAL_RUN_LOG.md`) unless stated;
all local, disposable databases on `:54331`. Customer E2E 328/0, staff E2E 84/0, integration 104 files / 975 tests
(6 files / 14 tests skipped; the 4 Meilisearch files NOT RUN), unit 139 files / 1,024 tests. The older, broader matrix
`docs/completion/REQUIREMENTS_TRACEABILITY.md` and `docs/readiness/traceability.csv` remain the historical record.

| BUS | Requirement | Use case | Design | Implementation | Test | Result |
|---|---|---|---|---|---|---|
| BUS-01 | FR-19, FR-21, FR-22 | UC8, UC11 | `diagrams/erd-workspace-billing.mmd` | `modules/billing`, `modules/trials` | billing + trials int tests; staff E2E | PASS (int suite, staff 84/0) |
| BUS-01 | FR-20 | UC8 | `diagrams/c4-context.mmd` (Paddle off) | `integrations/src/payments` | `billing/payments-closed.test.ts` | PASS; feature off by owner |
| BUS-02 | FR-06, FR-27 | UC2, UC12 | `diagrams/erd-catalogue.mmd` | `creators/visibility.ts`, removal routes | eligibility tests, visibility guard | PASS |
| BUS-03 | FR-07, FR-08, FR-09 | UC2 | `diagrams/seq-catalogue-search.mmd` | `creators/search-charge.ts` | credits int tests; search race | PASS (race: 8 paid, 12 refused, 0 negative lots) |
| BUS-03 | FR-11, FR-14, FR-17 | UC5, UC6 | `diagrams/erd-workspace-work.mmd`, `diagrams/dataflow.mmd` | contact, approach, discovery modules | module int tests; Approach race; E2E row 15 | PASS (race: 1 thread of 20; reveal refused `reveal_retired`, no charge) |
| BUS-04 | FR-28, FR-29, FR-30 | UC10, UC11 | `diagrams/use-cases.puml` | `modules/staff`, `modules/staffops` | staff int tests; staff E2E | PASS (84/0; role matrix 159 routes, 578 refusals) |
| BUS-02/03 | FR-01 to FR-05, FR-10, FR-12, FR-13, FR-24 to FR-26 | UC1, UC2, UC4, UC9 | `diagrams/c4-container.mmd` | identity, creators, lists, campaigns, support, notifications | int tests; customer E2E | PASS: customer E2E main 129/0, break-it 51/0, after-restart 54/0; integration suite without the 4 Meilisearch files |
| BUS-05 | FR-33, FR-35, FR-36, FR-37 | UC13, UC14, UC17 | `diagrams/erd-creator-escrow.mmd`, `diagrams/state-creator-claim.mmd` (64 pairs checked) | `modules/creator-portal`, 0156, 0158 | creator-portal unit and int tests; customer E2E `creator` | PASS locally (E2E creator 47/0); not on live |
| BUS-05 | FR-38 | UC14, UC15, UC16 | `diagrams/dataflow.mmd` (masker) | `creator-portal/contact-leakage.ts` | 100 unit tests incl. emoji and encoded forms | PASS locally (SEC-008 HIGH and SEC-009 found and fixed 26 Dec) |
| BUS-02/05 | FR-39 | UC2 | `diagrams/seq-catalogue-search.mmd` | `creators/service.ts`, `creator.claimed_creator_ids`, 0158 | price-filter backend int test; E2E `creator` | PASS locally |
| BUS-05 | FR-34, FR-40 to FR-43 | UC15, UC16 | `diagrams/state-escrow-order.mmd` (289 pairs checked), `diagrams/erd-creator-escrow.mmd` | `modules/escrow`, 0157, 0159–0162 | escrow int tests; 1,000×50 load; races; outage and restore drills; E2E `escrow` | PASS locally (E2E escrow 47/0, ledger sum 0); real money NOT RUN (live money OFF by design) |
| BUS-04/05 | FR-44, FR-45 | UC18, UC19 | `diagrams/use-cases.puml` | `escrow/staff-service.ts`, `staff/permissions.ts`, 0159 `policy_guard` | `escrow-http.int.test.ts` (68 refusals); staff E2E Marketplace pages | PASS locally |
| — | FR-32 | UC10 | `diagrams/c4-context.mmd` (HF off), `diagrams/seq-hf-inference.mmd` | `modules/ai-review` | ai-review int test | PASS with provider stubbed; live BLOCKED |
| BUS-05 | FR-46 | UC15, UC16 | `diagrams/activity-deposit-escrow.mmd`, `diagrams/class-domain.mmd` | `escrow/custom-offers.ts`, 0162 | `custom-offers.int.test.ts` (4), `escrow-http.int.test.ts` custom-offer routes | PASS locally (28 Dec, 0162 test copy); browser E2E NOT RUN (no internet for the human check on 28 Dec); real money NOT RUN (live money OFF) |
| BUS-05 | FR-47 | UC16 | `diagrams/class-domain.mmd` | `escrow/deals.ts` `replyToReview`, 0162 `reviews_guard` | `custom-offers.int.test.ts` (reply once, masked, never edited, brand reviews only) | PASS locally (28 Dec); browser E2E NOT RUN |
| BUS-02/04 | FR-48 | UC2, UC6, UC10 | `diagrams/seq-catalogue-search.mmd` | `SearchModule.tsx`, `FindNewDialog.tsx`, `staffops/creator-editor.ts` | `search-mapping.test.ts`, `find-new-facebook.test.ts`, `creator-editor.int.test.ts` (11) | PASS locally (28 Dec); browser E2E NOT RUN |
| BUS-04 | FR-49 | UC10 | `diagrams/activity-ai-review.mmd`, `diagrams/state-ai-review-outcome.mmd` | `staff/AiReviewCard.tsx` `AiReviewRun`, `scripts/eval/ai-review/` | `ai-review-run.test.ts` (2), `score.test.ts` (7), offline set check 26/26 within the cap | PASS for the code; model quality NOT RUN (BLOCKED: token, model, budget) |
| BUS-03 | FR-15 | UC5 | `diagrams/erd-workspace-work.mmd` (`approach_message_files`) | `approach/files.ts` | `approach/files.int.test.ts` (7) | PASS locally: 7/7 passed, 0 skipped (28 Dec full int run, fresh `mushin_test_s8_0162`: 105 files / 981 tests passed, 6 files / 14 tests skipped, exit 0; again 28 Dec on `mushin_test_s9_0162`) |
| BUS-03 | FR-16 | UC5 | none drawn (rate tables are not in an ERD) | `approach/rates.ts` | `approach/rates.int.test.ts` (14) | PASS locally: 14/14 passed, 0 skipped (28 Dec full int run, fresh `mushin_test_s8_0162`: 105 files / 981 tests passed, 6 files / 14 tests skipped, exit 0; again on `mushin_test_s9_0162`) |
| BUS-01/03 | FR-18 | UC7 | none drawn | `discovery/uploads.ts` | `discovery/uploads.int.test.ts` (9) | PASS locally: 9/9 passed, 0 skipped (28 Dec full int run, fresh `mushin_test_s8_0162`: 105 files / 981 tests passed, 6 files / 14 tests skipped, exit 0; again on `mushin_test_s9_0162`) |
| — | FR-23 | none (cross-cutting) | none drawn | `platform/idempotency.ts` | `platform/idempotency.test.ts` (5, unit), `platform/idempotency.int.test.ts` (5), escrow retried-offer test | PASS locally: unit 5/5, int 5/5, 0 skipped (28 Dec full int run, fresh `mushin_test_s8_0162`: 105 files / 981 tests passed, 6 files / 14 tests skipped, exit 0; unit run 28 Dec, exit 0) |
| BUS-01 | FR-31 | none (no actor) | `diagrams/c4-container.mmd` (Vercel Cron 22:00 UTC), `diagrams/dataflow.mmd` | `modules/cron` | `cron/cron.test.ts` (6, unit, job runner stubbed) | PASS locally: 6/6 passed, 0 skipped (unit run 28 Dec, exit 0); the live cron itself was not called (no live access) |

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
| 0.3 | 2026-12-28 | FR-46 to FR-49 (custom offers, review replies, Facebook in search and Creator Checks, Run AI review and its evaluation set); 68 cross-tenant refusals; FR-15, FR-16, FR-18, FR-23 and FR-31 traced with the 28 Dec run results; a brand member's escrow offer refused (API and screen) |
