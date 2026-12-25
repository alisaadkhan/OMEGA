# Security architecture and access control

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-23 |
| Version | 0.1 (first baseline) |
| Created / last updated | 2026-12-25 / 2026-12-25 |
| Status | Draft for owner review |
| Owner role | Engineering, security |
| Audience | Engineers, owner |

## Trust boundaries (Verified)

| Boundary | Control | Evidence |
|---|---|---|
| Browser → API (customer) | Supabase JWT checked by the customer guard; per-account rate limit; Turnstile on sign-up | `auth/customer-guard.ts`, `http/turnstile.ts` |
| Browser → API (staff) | Staff session, password + TOTP, fresh second factor for sensitive actions, permission per action | `modules/staff/permissions.ts` |
| API → database | Tenant role with RLS for workspace data; system role for catalogue with SQL visibility filters | `wp` RLS on 54/54 tables |
| Public routes | Six `/v1` routes have no route-level guard: five `/v1/public/*` and the cron route, which checks a secret and answers 404 otherwise | `19-api-route-inventory.md` |
| Webhooks | Signature checks (Paddle, Resend, Gmail push) in the handlers | `modules/billing/routes.ts`, `modules/outreach`, `modules/gmail` |
| Secrets | Environment only; CI scans committed source and the built bundle | `.github/workflows/ci.yml`, `32-environment-variables.md` |
| Stored contacts | Sealed with `DATA_ENCRYPTION_KEY` (32 bytes, key id per value); staff see masked values | `creators` contact code |

## Access control

Customer roles: owner, admin, member (`wp.workspace_members`). Staff roles: CEO (`super_admin`), admin, support.
The role-to-action matrix with the routes behind each action is in `docs/audit/admin-console-readiness.md`
(generated from `STAFF_PERMISSIONS`); role guides are in `docs/roles/`.

## Known gaps

SEC-001 (catalogue tables readable by the tenant role; mitigated by a guard test), SEC-003 (mock and sandbox
Paddle secrets present in production env), SEC-005 (live PostgREST grants not verified). Details:
`docs/audit/03-security-audit-report.md`, `docs/audit/11-prioritized-bug-and-tech-debt-register.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
