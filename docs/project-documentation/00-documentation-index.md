# MUSHIN project documentation: index

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-00 |
| Version | 0.3 (scope gaps, 28 Dec) |
| Created / last updated | 2026-12-25 / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Everyone |

This package is the 25 Dec 2026 documentation baseline, updated on 26 Dec (Stage 6) for the creator portal and
escrow built on the local branch (Stages 2–3), the Stage 4 verification results and the Stage 5 diagrams. It **links** to existing canonical documents instead of
copying them (`docs/README.md` names the canonical source per subject). Status: **Created** (new here),
**Generated** (by `scripts/docs/generate-reference-docs.mjs`), **Linked** (existing document is the source),
**Partial**, **Omitted** (with reason). Nothing planned is described as built.

| # | Document | Status | Location |
|---|---|---|---|
| 01 | Project charter | Created | `01-project-charter.md` |
| 02 | Product vision and scope | Created | `02-product-vision-and-scope.md` |
| 03 | Business case | Created (no invented figures) | `03-business-case.md` |
| 04 | Feasibility study | Created | `04-feasibility-study.md` |
| 05 | Stakeholder analysis | Created | `05-stakeholder-analysis.md` |
| 06 | Assumptions, constraints, dependencies, decisions | Created + Linked | `06-assumptions-constraints-dependencies.md`, `docs/completion/DECISION_LOG.md` |
| 07 | Risk register | Created | `07-risk-register.md` (defects: `docs/audit/11-prioritized-bug-and-tech-debt-register.md`) |
| 08 | Glossary and domain model | Created | `08-glossary-and-domain-model.md` |
| 09 | Product requirements | Linked | `docs/design/FRONTEND_REQUIREMENTS.md`, `02-product-vision-and-scope.md` |
| 10 | Software requirements specification | Created (as built) | `10-software-requirements-specification.md` |
| 11 | Use cases | Partial | `diagrams/use-cases.puml` (19 use cases incl. creator portal and escrow), activity and sequence diagrams (`diagrams/activity-*`, `diagrams/seq-*`), `docs/roles/` guides |
| 12 | User stories and acceptance criteria | Linked | `docs/readiness/acceptance-matrix.md`, `docs/completion/E2E_COVERAGE_MATRIX.md` |
| 13 | Business processes and workflows | Partial | activity diagrams `diagrams/activity-*.mmd` (claim, verification, deposit and escrow, dispute, payout, AI review; 28 Dec), `diagrams/seq-catalogue-search.mmd`, `diagrams/state-creator-claim.mmd`, `diagrams/state-escrow-order.mmd` (generated from the code), `docs/completion/SYSTEM_AUDIT_AND_MECHANICS_REPORT.md` |
| 14 | Requirements traceability matrix | Created + Linked | `14-requirements-traceability-matrix.md`, `docs/completion/REQUIREMENTS_TRACEABILITY.md` |
| 15 | System architecture | Created | `15-system-architecture.md` |
| 16 | Architecture decision records | Linked | `docs/readiness/adr-0001-target-architecture.md`, `docs/completion/DECISION_LOG.md` |
| 17 | Database design | Created | `17-database-design.md` |
| 18 | Data dictionary | Generated | `18-data-dictionary/` (7 schemas, 146 tables, 1,584 columns at 0162) |
| 19 | API specification | Generated (inventory; no OpenAPI file) | `19-api-route-inventory.md` (307 routes at 0162) |
| 20 | Integration specification | Linked | `docs/completion/TECHNOLOGY_INVENTORY.md`, `diagrams/c4-context.mmd` |
| 21 | UI/UX and navigation | Linked | `docs/design/FIGMA_UI_SPEC.md`, `docs/design/FRONTEND_REQUIREMENTS.md` |
| 22 | Data flow and classification | Partial | `diagrams/dataflow.mmd`, `25-privacy-and-data-protection.md` |
| 23 | Security architecture and access control | Created + Linked | `23-security-architecture-and-access-control.md`, `docs/audit/admin-console-readiness.md` |
| 24 | Threat model | Created | `24-threat-model.md` |
| 25 | Privacy and data protection | Created (facts only; legal review needed) | `25-privacy-and-data-protection.md` |
| 26 | QA and test strategy | Linked | `docs/completion/TEST_REGISTER.md`, `docs/audit/02-functional-and-e2e-report.md` |
| 27 | Test plan and test cases | Linked | `docs/completion/E2E_COVERAGE_MATRIX.md`, `docs/completion/TEST_REGISTER.md` |
| 28 | Performance and capacity | Created + Linked | `28-performance-and-capacity-test-plan.md`, `docs/audit/04-*`, `docs/audit/05-*` |
| 29 | Reliability and resilience | Linked | `docs/audit/06-reliability-and-resilience-report.md` |
| 30 | Accessibility | Partial | axe checks in the customer E2E (`scripts/e2e-customer/journey.mjs`); no standalone audit |
| 31 | Development and contribution | Linked | `README.md`, `docs/readiness/local-setup.md` |
| 32 | Environment and configuration | Generated | `32-environment-variables.md` (165 names, no values) |
| 33 | CI/CD and release | Linked | `.github/workflows/ci.yml`, `docs/completion/RELEASE_READINESS.md` |
| 34 | Deployment and rollback | Linked | `docs/completion/RUNBOOK.md` |
| 35 | Operations and troubleshooting | Linked | `docs/completion/RUNBOOK.md`, `docs/readiness/worker-operator-runbook.md` |
| 36 | Observability and alerting | Linked | `docs/audit/10-infrastructure-observability-prod-readiness.md` (no error tracking: OBS-001) |
| 37 | Backup and disaster recovery | Linked | `docs/completion/RUNBOOK.md` section 3, `scripts/ops/restore-drill.sh` |
| 38 | Incident response | Partial | `docs/completion/RUNBOOK.md` section 5 (provider pause and incidents); no severity scheme |
| 39 | Maintenance and technical debt | Linked | `docs/audit/11-prioritized-bug-and-tech-debt-register.md` |
| 40 | Release notes and change log | Linked | `docs/completion/PROGRESS.md`, git history |
| 41 | End-user guide | Linked | `docs/roles/USER_ROLE_GUIDE.md` |
| 42 | Administrator guide | Linked | `docs/roles/ADMIN_AND_STAFF_ROLES_GUIDE.md` |
| 43 | Support and FAQ | Linked | `docs/roles/SUPPORT_ROLE_GUIDE.md` |
| — | Public API developer guide | Omitted | No public or partner API exists |
| — | Traceability and gap report | Created | `99-traceability-and-gap-report.md` |

Creator portal, escrow and AI designs: `docs/architecture/creator-identity-verification.md`,
`docs/architecture/creator-escrow-marketplace.md`, `docs/architecture/ai-review.md`. Diagrams (editable sources):
`diagrams/` (29 Mermaid, 1 PlantUML; register against scope §22.2 in `15-system-architecture.md`), 13 checked against
the code at 0161 on 26 Dec and 17 against 0162 on 28 Dec; not rendered (no renderer approved). The PDFs in `pdf/` are
edition 0.2 (26 Dec) and do not include the 28 Dec changes. Run log of Stages 2–6: `docs/project/SEQUENTIAL_RUN_LOG.md`.
PDFs: `pdf/` (see `pdf/README.md` for what was rendered and the visual QA result).

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Stage 6: every document updated after Stages 2–5; generated references at 0161 |
| 0.3 | 2026-12-28 | Scope gaps: references at 0162, 17 diagram sources, architecture documents renamed and rewritten, FR-46 to FR-49; PDFs not regenerated |
