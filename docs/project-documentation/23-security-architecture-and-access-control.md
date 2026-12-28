# Security architecture and access control

| Field | Value |
|---|---|
| Document ID | MUSHIN-DOC-23 |
| Version | 0.2 (after Stages 2–5) |
| Created / last updated | 2026-12-25 / 2026-12-26 |
| Status | Draft for owner review |
| Owner role | Engineering, security |
| Audience | Engineers, owner |

## Trust boundaries (Verified)

| Boundary | Control | Evidence |
|---|---|---|
| Browser → API (customer) | Supabase JWT checked by the customer guard; per-account rate limit; Turnstile on sign-up | `auth/customer-guard.ts`, `http/turnstile.ts` |
| Browser → API (creator, local) | Same Supabase sign-in; every `/v1/creator/*`, `/v1/deals/*` and `/v1/payouts/*` route uses the customer guard, and every write also needs an Idempotency-Key; the service checks the caller owns the claim or order (others get 404) | `creator-portal/index.ts`, `escrow/routes.ts`, `escrow-http.int.test.ts` (64 refusals) |
| Browser → API (staff) | Staff session, password + TOTP; sensitive actions (every claim decision and every escrow money step among them) are refused unless the account has two-factor on, so its sign-in used a code (not a fresh code per action); permission per action | `modules/staff/permissions.ts` (`TWO_FACTOR_ACTIONS`) |
| API → database | Tenant role with RLS for workspace data; system role for catalogue with SQL visibility filters; `creator` and `escrow` tables have RLS forced | `wp` 54/54, `creator` 12/12, `escrow` 15/15 forced |
| API → creator-supplied links (local) | Link checks: https only, allow-listed hosts, every DNS answer public, checked address pinned, at most 3 checked redirects, 5 s / 512 KB | `creator-portal/safe-fetch.ts` |
| Uploads (local) | Claim and audience screenshots: magic bytes must match the declared type, size capped, private bucket; deposit receipts in the database, at most 2.5 MB, jpeg/png/webp | `creator-portal/verification.ts`, migration 0159 |
| Public routes | Six `/v1` routes have no route-level guard: five `/v1/public/*` and the cron route, which checks a secret and answers 404 otherwise | `19-api-route-inventory.md` |
| Webhooks | Signature checks (Paddle, Resend, Gmail push) in the handlers | `modules/billing/routes.ts`, `modules/outreach`, `modules/gmail` |
| Secrets | Environment only; CI scans committed source and the built bundle | `.github/workflows/ci.yml`, `32-environment-variables.md` |
| Stored contacts | Sealed with `DATA_ENCRYPTION_KEY` (32 bytes, key id per value); staff see masked values; never shown to brands (reveal retired 6 Dec) | `creators` contact code |
| Payout destinations (local) | Sealed the same way; last 4 shown; a change needs a sign-in in the last 15 min and waits 72 h | `escrow/payouts.ts` |
| Creator and order text (local) | Server-side contact masker before any brand or creator reads it; hits logged for staff | `creator-portal/contact-leakage.ts` |

## Access control

Customer roles: owner, admin, member (`wp.workspace_members`); a sign-in can also hold the creator role (local).
Staff roles: CEO (`super_admin`), admin, support. For the local creator portal and escrow: all three read and decide
creator claims, proofs and audience data; admins also issue contact-sharing warnings, read every escrow queue,
moderate reviews and run the timers; deposits, payouts, refunds, disputes and the escrow policy are CEO-only (whether
money roles should be split is a founder decision).
The role-to-action matrix with the routes behind each action is in `docs/audit/admin-console-readiness.md`
(generated from `STAFF_PERMISSIONS`); role guides are in `docs/roles/`.

## Known gaps

SEC-001 (catalogue tables readable by the tenant role; mitigated by a guard test), SEC-003 (mock and sandbox
Paddle secrets present in production env), SEC-005 (live PostgREST grants not verified), SEC-010 (an audience proof
image is stored before the profile check, so a refused upload can leave an orphan file). Fixed on 26 Dec: SEC-007
(Support reached database refusals on rate routes), SEC-008 (HIGH: contact mask shifted by emoji), SEC-009 (contact-mask
decoding differentials). Details:
`docs/audit/03-security-audit-report.md`, `docs/audit/11-prioritized-bug-and-tech-debt-register.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | First baseline, written from the repository at branch `feat/overnight-2026-12-24` (overnight CP-8) |
| 0.2 | 2026-12-26 | Creator and escrow boundaries, roles, uploads, link checks, masking; SEC-007 to SEC-010 |
