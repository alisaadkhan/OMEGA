# 12 — Remediation Plan, Acceptance Criteria & Verdict

## Verdict: **CONDITIONAL GO**

The code is sound: type checks, lint and dependency boundaries are clean, the full integration suite passes (916 passed,
3 known expected fails, 0 unexpected failures), the credit ledger cannot be altered, and no 5xx appeared at any load
level. Production is held back by **operations**, not code: no background worker (REL-001) and a two-week drift between
the live schema, the live build and the pushed branch (OPS-001). Clear those two and the current pilot scale is
supported.

## Phase 1 — Launch blockers (owner approval needed for each)

| Step | Action | Acceptance criteria | Rollback |
|---|---|---|---|
| 1.1 | Apply `0154_fix_rate_inquiry_claim_conflict.sql` live with the standard wrapper (advisory lock + ledger insert) | live `platform.schema_migrations` latest = `0154…`; `rates.int.test.ts` passes locally against a restored copy first | `create or replace` the 0153 version of the function (in `0153_rate_labels_followups.sql`); full restore from `backups/live-2026-12-24-pre-0154.dump` |
| 1.2 | Commit the 0154 migration pair and the 4 uncommitted edits (by exact path), push, deploy `feat/redesign-2026-11-16` to a **Preview**, smoke-test sign-in, search, lists, Approach, staff inbox, then promote | Preview: `/health/ready` 200; one search, one list add, one staff inbox open succeed; no 5xx in function logs for 30 min after promotion | `vercel rollback` to the 14 Dec deployment |
| 1.3 | Run the worker on an always-on host (REL-001) | worker heartbeat < 300 s in `/health/ready`; a test Find New Creators request leaves `queued` within 2 min; Approach replies appear without opening the page | stop the host; cron fallback continues |

## Phase 2 — Before scaling (P1)

| ID | Action | Acceptance criteria |
|---|---|---|
| FUNC-003 | Make the fictional E2E catalogue pass the search gate | `select count(*) from gcp.creator_search_documents where search_eligible` > 0 on a fresh template; `npm run e2e:customer` passes |
| COMP-001 | Run browser E2E (customer + staff) with axe | both suites green; axe: 0 serious/critical |
| PERF-004 | Count signed-in requests against the `user` bucket | load test from one IP with 50 signed-in users at 40 req/s → 0 `429` |
| SEC-001 | Visibility rule at the database (view/RLS) or a guard test | test: a hidden + possible-minor fixture is absent from every catalogue read endpoint |
| SEC-002 | vite ≥ 6.4.6, refresh lockfile | `npm audit` shows no critical/high |
| SEC-005 | Owner confirms Supabase exposed schemas and `anon` grants | screenshot or query output recorded in `docs/audit/` |
| OBS-001 | Error tracking on API + SPA | a forced test error appears with its request ID within 1 min |
| FUNC-002 | Range labels on cards/lists/campaigns; filter on min/max | a creator with only "100k–250k" shows that label on the search card and matches a 150k filter |
| PERF-001 | Load test on a Preview deployment (owner-approved, capped) | p95 < 1 s at 100 concurrent users; 0 5xx |
| MAINT-001 | Deploy only from CI-built pushed commits | the production deployment's commit SHA = a green CI run |

## Phase 3 — Planned (P2) and backlog (P3)

A11Y-001 (two lines), UX-001 (robots/sitemap/OG), UX-003 (retry), A11Y-002, PERF-002 (split + visible hero; Lighthouse
mobile LCP < 2.5 s), TEST-001 (timeouts), TEST-002 (harness races), FUNC-001 (Meilisearch price filter), PERF-003,
FUNC-004 (with the next Search change), SEC-003.

Added 26 Dec (Stage 4): **SEC-010** — check the profile before storing an audience proof image (acceptance: a refused
upload leaves no file in storage); **PERF-006** — partial indexes on `escrow.orders` waiting statuses (acceptance: the
timers and payout queue use an index scan at 50,000 orders, `EXPLAIN (ANALYZE)` recorded).

## Founder decisions required

1. Approve hosting for the worker (cost) — REL-001.
2. Approve applying 0154 live and the Preview → Production promotion — OPS-001.
3. Trial policy: keep "Apply for Early Access" only, or add self-serve sign-up in the hero (zero-result searches are
   already free) — CRO audit §7.
4. Whether to change the search card contract while Search is frozen — FUNC-002.
5. For Phase 2A/2B (creator portal, escrow): migration numbering starts at `0155`; Facebook needs a constraint change;
   escrow needs a licensed payment partner, commission %, withholding-tax position and SBP/FBR structure before code.
   *Update 26 Dec:* both are now built on the local branch (0157–0161, bank-transfer rail with staff verification,
   no provider integration); the partner, commission, tax and SBP/FBR questions are still open before any live use
   (Stage 5 conflicts C-1–C-8).
6. Add a **Reviewer** staff role (the scope's role matrix names one; the code has CEO, Admin and Support) — NEEDS APPROVAL.
7. Let **Support read creator rates** (today Admin and CEO only, in the database and the console) — NEEDS APPROVAL.
8. Upgrade **vite** / **tar** (critical / high advisories in development and install tooling, SEC-002) — NEEDS APPROVAL.
9. Remove the unused `staff.security.read` action — NEEDS APPROVAL.

## Capacity statement

- **Measured (local, one process, CPU shared with the test suite):** ~66 req/s ceiling; p95 140 ms at 50 users, 875 ms at
  100 users, 6.0 s at 250 users; 0 errors; memory stable over a 10-minute soak.
- **Projected (not measured):** one process ≈ 80–200 simultaneously active users; Vercel scales out instances, so the
  next limit is Supabase pooler connections (instances × 10).
- **Not verified:** production limits, cold starts, 24 h soak, live pooler limits.
