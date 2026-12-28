# `/_omega_` staff console — readiness audit (overnight CP-6, 25 Dec 2026)

Mode: **offline + local**. Static cross-checks of the code at the overnight branch's working tree, plus the staff
browser suite run against the disposable cluster (127.0.0.1:54331, synthetic data, no remote calls). Nothing on
staging or live was read or changed. Spec reference: §21 (admin inventory, real implementation, configuration
integrity, role matrix, acceptance).

## 1. Inventory against spec §21.1

| Spec area | In the console today | Status |
|---|---|---|
| Overview / operational dashboard | Overview, Stats | present |
| Users, roles, workspaces, account status | Users (account drawer, suspension, password reset), Subscriptions, Trials, Staff Team | present |
| Creator Checks, incomplete records, data quality | Creator Checks (8 tabs), Reported Profiles | present |
| Email / outreach, inbound replies, follow-ups | Outreach, Rate Questions, Creator Inbox, Emails | present |
| Catalogue refresh, API quotas, provider health | YouTube Creators; provider usage via `/admin/v1/ops/providers` | present (provider view is Admin-only) |
| Background jobs, retries, failed jobs | `/admin/v1/ops/jobs` (+ retry / cancel) | present |
| Activity / security audit events | Activity Log (hash-chained `staff.audit_log`, SEC-10) | present |
| AI Review settings, provider health | Settings → AI review (read-only status, CP-3); Creator Checks inspector → **Run AI review** (28 Dec) | **partial**: status and a per-creator run; history is the Activity Log (`ai_review.requested`); no separate AI queue; OFF until the owner configures it |
| Creator Claims, disputes, impersonation reports | Creator Claims (Stage 2) | present (25 Dec: missing) |
| Anchor-link provenance / auto-verification audit | Creator Claims: each claim's method, proof and attempts log, with the link-back result in words | present (25 Dec: missing) |
| Demographics verification | Demographics (Stage 2) | present (25 Dec: missing) |
| Reviews, portfolio moderation, appeals | Reviews (hide, never edit; Stage 3); Contact Sharing (leak flags, warnings) | partial: no portfolio moderation queue or appeals screen (25 Dec: missing) |
| Escrow, deposits, receipts, reconciliation, ledger integrity | Escrow & Deposits (receipts, verification, ledger reconcile; Stage 3) | present (25 Dec: missing) |
| Payouts and payout cooldown | Payouts & Holds (Stage 3) | present (25 Dec: missing) |
| Disputes and resolution | Disputes (full release, full refund, split; Stage 3) | present (25 Dec: missing) |
| Marketplace policy / founder-confirmation settings | Marketplace Policy (CEO edits, founder confirmation; Stage 3) | present; commission still unset and live money OFF (25 Dec: missing) |
| Feature flags, webhooks, integration settings | provider controls (`ops.providers.control`), webhooks are server config | partial |
| Deployment / runtime health, monitoring links | `/health/ready`; no in-console link list | partial |

On 25 Dec the Phase 2A / 2B operator screens were missing; Stages 2 and 3 built them (statuses above updated on 28 Dec
from `frontend/src/app/components/staff/nav.ts`). No dead menu entries were found then or now, so nothing is a fake
control.

## 2. Real implementation behind every control (§21.2)

| Check | Result (Verified, static) |
|---|---|
| Console calls to `/admin/v1/*` | **99** distinct paths in `frontend/src` (`adminRequest`) |
| Server routes under `/admin/v1/*` | **135** |
| Calls with no server route | **0** (the scan flagged 2: two-factor enable / disable, which are registered in a loop over two base paths, `staff/routes.ts:144`; checked by hand) |
| Non-sign-in admin routes without a staff guard | **0** (the scan flagged removal-request approve / reject, which use the shared `staffOnly = requireStaff("creators.removal.review")`; checked by hand). Open by design: login, TOTP, refresh, logout, forgot / reset password, which verify their own tokens |
| Permission names used by routes but missing from the table | **0** |
| Permissions in the table never checked anywhere | **1**: `staff.security.read` (grants nothing; dead config, left for the owner to remove) |
| Server-side RBAC | every guarded route runs `requireStaff(action)` → token check, active-staff check, role check, 2FA for every action in `TWO_FACTOR_ACTIONS` (Creator Checks, rates, inbox replies, portal and escrow decisions, and since 28 Dec every money and staff change) (`staff/routes.ts:65–82`). The frontend menu only hides links (`nav.ts` comment) |

Browser evidence (reachable by role, real data, actions persist, success / failure states): see §5.

## 3. Configuration integrity (§21.3)

| Check | Result |
|---|---|
| Provider credentials in server secrets, not DB fields | Verified for AI review (`HF_TOKEN` env only, status says Set / Not set), LLM, Apify, YouTube, SMTP / Resend (all `config-schema.ts` env values) |
| Secret status shows presence only | Verified for AI review (unit + int tests assert the token never appears in any answer) |
| Marketplace policy stored centrally, typed, validated | Verified in schema: `escrow.policy_settings` one row, range checks; commission **unset** so it cannot silently become final policy |
| Founder-confirmation values marked | commission, tax basis, clearance window flagged NEEDS OWNER DECISION in `docs/architecture/creator-escrow-marketplace.md` |
| Setting changes logged with before / after | Verified for escrow policy (28 Dec): `PUT /admin/v1/escrow/policy` (`escrow.policy.manage`, CEO with two-factor) writes `escrow.policy.updated` with the reason and the whole policy before and after, and a changed number clears the founder's confirmation (`escrow-http.int.test.ts`); founder confirmation writes `escrow.policy.founder_confirmed`. AI settings have no route: they are deployment env, changed only by a deploy |
| Feature flags with safe defaults | `AI_REVIEW_ENABLED=false`, `YOUTUBE_API_CALLS=off`, email modes `off` by default (Verified in `config-schema.ts`) |

## 4. Role-to-capability matrix (§21.4)

Generated from `apps/api/src/modules/staff/permissions.ts` (rows corrected by hand on 28 Dec for audit findings 1–3: approvals are CEO-only, money and staff changes need 2FA, workspace access removed) (the only source of staff permissions). Roles in code:
`super_admin` (shown as **CEO**), `admin`, `support`. There is **no separate Reviewer role** in code: reviewing is done
by Support / Admin per action. Brand (workspace roles) and Creator (0156 `creator.accounts`) roles never grant any staff
action (`can()` checks staff roles only). "Checked in" lists the server files that enforce each action.

| Action | CEO (super_admin) | Admin | Support | 2FA | Checked in |
|---|---|---|---|---|---|
| `ai_review.request` | ✔ | ✔ | ✔ |  | ai-review/index.ts |
| `ai_review.status.read` | ✔ | ✔ | — |  | ai-review/index.ts |
| `analytics.read` | ✔ | ✔ | ✔ |  | insights/index.ts |
| `approvals.decide` | ✔ | — | — | yes | staffops/index.ts |
| `approvals.read` | ✔ | ✔ | — |  | staffops/index.ts |
| `approvals.request` | ✔ | — | — | yes | staffops/index.ts |
| `billing.bank.decide` | ✔ | — | — | yes | ops/bank-outreach.ts |
| `billing.bank.read` | ✔ | ✔ | — |  | ops/bank-outreach.ts |
| `billing.plan.grant` | ✔ | — | — | yes | ops/accounts.ts |
| `billing.pricing.manage` | ✔ | — | — | yes | ops/pricing.ts |
| `catalogue.review.decide` | ✔ | ✔ | ✔ | yes | staffops/creator-editor-routes.ts, staffops/index.ts |
| `catalogue.review.read` | ✔ | ✔ | ✔ |  | staffops/creator-editor-routes.ts, staffops/index.ts |
| `creators.removal.read` | ✔ | ✔ | — |  | creators/routes.ts |
| `creators.removal.review` | ✔ | ✔ | — |  | creators/routes.ts, staffops/creator-editor-routes.ts |
| `feedback.read` | ✔ | ✔ | — |  | insights/index.ts |
| `feedback.review` | ✔ | ✔ | — |  | insights/index.ts |
| `ops.account.read` | ✔ | ✔ | ✔ |  | ops/accounts.ts |
| `ops.account.suspend` | ✔ | ✔ | — | yes | ops/accounts.ts |
| `ops.activity.read` | ✔ | ✔ | ✔ |  | ops/index.ts |
| `ops.alerts.read` | ✔ | ✔ | ✔ |  | staffops/index.ts |
| `ops.alerts.test` | ✔ | ✔ | — |  | staffops/index.ts |
| `ops.emails.read` | ✔ | ✔ | — |  | staffops/email-preview.ts |
| `ops.emails.test` | ✔ | ✔ | — |  | staffops/email-preview.ts |
| `ops.inbox.content.read` | ✔ | — | — |  | staffops/index.ts |
| `ops.inbox.read` | ✔ | ✔ | — |  | staffops/index.ts |
| `ops.inbox.reply` | ✔ | — | — | yes | staffops/index.ts |
| `ops.jobs.cancel` | ✔ | ✔ | — |  | staffops/index.ts |
| `ops.jobs.read` | ✔ | ✔ | ✔ |  | ops/index.ts |
| `ops.jobs.retry` | ✔ | ✔ | — |  | staffops/index.ts |
| `ops.outreach.content.read` | ✔ | — | — |  | ops/bank-outreach.ts |
| `ops.outreach.read` | ✔ | ✔ | — |  | ops/bank-outreach.ts |
| `ops.overview.read` | ✔ | ✔ | ✔ |  | creators/routes.ts, ops/health.ts, ops/index.ts |
| `ops.providers.control` | ✔ | ✔ | — |  | staffops/index.ts |
| `ops.providers.read` | ✔ | ✔ | — |  | ops/index.ts, ops/integrations.ts, staffops/index.ts |
| `ops.subscriptions.read` | ✔ | ✔ | — |  | ops/accounts.ts, ops/pricing.ts |
| `ops.workspaces.read` | ✔ | ✔ | ✔ |  | ops/index.ts |
| `ops.youtube.read` | ✔ | ✔ | — |  | staffops/youtube.ts |
| `ops.youtube.refresh` | ✔ | ✔ | — |  | staffops/youtube.ts |
| `staff.audit.read` | ✔ | ✔ | — |  | ops/index.ts, staffops/index.ts |
| `staff.list` | ✔ | ✔ | — |  | staffops/index.ts |
| `staff.manage` | ✔ | — | — | yes | staffops/index.ts |
| `staff.me.read` | ✔ | ✔ | ✔ |  | staff/routes.ts |
| `staff.notifications.read` | ✔ | ✔ | ✔ |  | staffops/staff-notifications.ts |
| `staff.password.reset` | ✔ | ✔ | — | yes | staff/routes.ts, staff/service.ts |
| `staff.profile.manage` | ✔ | ✔ | ✔ |  | staffops/staff-avatar.ts |
| `staff.security.read` | ✔ | ✔ | ✔ |  | **not used** |
| `staff.two_factor.manage` | ✔ | ✔ | ✔ |  | staff/routes.ts |
| `support.performance.read` | ✔ | — | — |  | insights/index.ts |
| `support.tickets.assign` | ✔ | ✔ | — |  | staffops/index.ts |
| `support.tickets.assign_self` | ✔ | ✔ | ✔ |  | staffops/index.ts |
| `support.tickets.note` | ✔ | ✔ | ✔ |  | staffops/index.ts |
| `support.tickets.read` | ✔ | ✔ | ✔ |  | ops/index.ts, staffops/index.ts |
| `support.tickets.reply` | ✔ | ✔ | ✔ |  | ops/index.ts, staffops/index.ts |
| `trials.contact` | ✔ | ✔ | ✔ |  | trials/index.ts |
| `trials.decide` | ✔ | ✔ | ✔ |  | trials/index.ts |
| `trials.feedback.read` | ✔ | — | — |  | trials/index.ts |
| `trials.read` | ✔ | ✔ | ✔ |  | trials/index.ts |

Positive and negative tests: 45 `403` assertions across 16 integration files (e.g. `staffops/creator-editor`,
`ops/*`, `ai-review`), plus `staff/primitives.test.ts` for the role table. Not every one of the 59 actions has its own
negative test; a generated "every route refuses every role not in its list" test is the recommended next step
(Proposed).

## 5. Browser evidence (staff suite, disposable cluster)

`npm run e2e:staff` with `E2E_PG_PORT=54331` (synthetic template rebuilt from migrations up to 0157, Cloudflare's public
always-pass Turnstile test keys, email in test mode, no paid providers). Logs: `audit-logs/cp6-e2e-staff*.log`, results
JSON in `%TEMP%/mushin-e2e-staff/`.

| Run | Result | What it showed |
|---|---|---|
| 1 | 60 pass / 2 fail | **Real defect:** Support opening Creator Checks got HTTP **500** from `GET /admin/v1/catalogue/creators/:id/rates`; the database refuses Support (`platform.staff_creator_rates`, 0142, Admin/CEO only), and the read path did not map that refusal (the save path did). Second failure: contact add (below). |
| 2 | after the fix: **no 5xx**; 1 fail | Fix: `approach/rates.ts` maps SQLSTATE 42501 to 403 on the read path too. New test in `rates.int.test.ts` ("Support is refused the rate catalogue with a 403"): file 14/14 pass. |
| 3 | crashed at sign-in | Not a code defect: the API's Turnstile verification call to Cloudflare timed out (8 s, `503 PROVIDER_UNAVAILABLE`); Cloudflare answered normally 1.6 s later. |
| 4 | **61 pass / 1 fail** | The contact-add check printed `toast=true`, list still "No email or phone yet". The API log shows the add saved (200) and the list reload finished ~0.4 s later, after the check had already read the list once: a **harness race**, not a product defect. Fix: the check now waits for the masked address (`scripts/e2e-staff/journey.mjs`). |
| 5 | **62 pass / 0 fail** | After both fixes: no 5xx, no uncaught page errors, every check green. |

Run 4 by area (pass / fail): portals 4/0 · accessibility (axe, WCAG 2.2 A/AA, serious + critical) 25/0 · staff sign-in
with password + authenticator and role-exact menus 4/0 · security settings 4/0 · users, subscriptions, bank receipts,
outreach 5/0 · overview API grid 1/0 · bell 1/0 · trials 1/0 · Creator Checks 4/1 · reported profiles 4/0 · audit log 1/0
· eligibility card 1/0 · role refusals (Support gets 403 on staff management, audit log, provider controls) 2/0 ·
support tickets 2/0 · health (no 5xx, no uncaught page errors) 2/0.

What this proves and what it does not:
- **Reachable by role:** both roles are offered exactly their sections and the API refuses Support where the matrix says
  so (Verified, browser + API).
- **Real data, actions persist:** account panel, credits, plan, receipts, flags, tickets and the audit trail read and
  write the database (Verified for the actions the suite drives).
- **Not covered by the browser suite:** Admin (non-CEO) role as its own persona, provider pause/resume, job retry /
  cancel, suspension, removal requests, YouTube Creators, Rate Questions and Creator Inbox (covered by integration
  tests only, §4), and every Phase 2A / 2B screen (not built).

## 6. Acceptance summary (§21.5)

| Criterion | Status |
|---|---|
| Every console control is backed by a real route and guarded on the server | **PASS** (§2: 0 missing routes, 0 unguarded) |
| Configuration integrity (no dead permissions, no unknown names) | **PARTIAL**: 1 unused permission (`staff.security.read`), removal needs owner OK |
| Role matrix documented and enforced | **PASS** (26 Dec): generated positive and negative test on every guarded route (§7) |
| Browser suite green on a disposable copy | **PASS**: run 5, **62 pass / 0 fail** (`audit-logs/cp6-e2e-staff-5.log`) |
| Marketplace operator screens (claims, escrow, payouts, disputes, policy) | **PASS** (26 Dec): built in Stage 2 (Creator Claims, Contact Sharing) and Stage 3 (Escrow & Deposits, Payouts & Holds, Refunds, Disputes, Reviews, Policy); staff E2E 84/0 drives them |

## 7. Generated role matrix (Stage 4, 26 Dec)

`scripts/e2e-staff/role-matrix.mjs`, run by the staff E2E against the live local API (`staff-20261226-141914-1`).
It reads every `/admin/v1` route and its staff action from the code and the allowed roles from `permissions.ts`, so a
new route or action is in the matrix without anyone editing it. Roles: **CEO** (`super_admin`), **Admin**,
**Support**, a **Brand** token, a **Creator** token and **no token**. There is no Reviewer role in code: review work is
done by Support or Admin per action; adding one is **NEEDS APPROVAL**.

| Check | Result |
|---|---|
| Every `/admin/v1` route outside the 7 sign-in routes has a known staff action (an options variable or a handler-level `can()` counted) | PASS: 166 routes, 159 guarded |
| Every declared action is used by a route or a handler | PASS except `staff.security.read` (known, unused; removal **NEEDS APPROVAL**) |
| A refused staff role gets 403 `FORBIDDEN` (not a two-factor prompt that hides the refusal); Brand, Creator and no token get 401 | PASS: **578 refusals** checked |
| An allowed role's reads answer without 401/403/5xx | PASS: **190 reads** |
| Allowed changes are not called (nothing is written) | 186 skipped by design; their positive paths are the integration tests and the E2E journeys |

First run (`staff-20261226-130822-1`): **FAIL** on four rate routes (Support got 500 from three reads and 403 from the
editor read; SEC-007). The routes now use `catalogue.rates.read` / `catalogue.rates.manage` (Admin and CEO, matching
the database and the console menu); the headline creator price (`PUT …/creators/:id/rate`, Creator Checks) stays on
`catalogue.review.decide`. If the owner wants Support to read rates, that is a database and console change
(**NEEDS APPROVAL**). Second run: **84 pass / 0 fail**. Results per run: `%TEMP%/mushin-e2e-staff/role-matrix-<label>.json`.

