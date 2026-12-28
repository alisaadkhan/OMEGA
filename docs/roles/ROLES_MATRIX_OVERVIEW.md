# Roles matrix

> **Updated 26 Dec 2026 (Stage 6).** Corrected against the code on branch `feat/overnight-2026-12-24`: clean addresses
> (no `#/`, owner 8 Dec), the staff console at `/_omega_` (owner 22 Nov), contact reveal retired (owner 6 Dec), hardware
> keys and passkeys removed (owner 9 Dec; staff use a password, plus an authenticator code when two-factor is on). Sections marked *local branch* describe
> the creator portal and escrow, which are built and tested locally but **not live** (not pushed, not deployed).

Two separate kinds of account: **customers** (brand and agency teams; Supabase sign-in, email confirmation required; on
the local branch the same sign-in can also hold the **creator** role) and **staff** (MUSHIN employees; own accounts,
password plus an authenticator code when two-factor is on). Customer roles never
grant staff permissions, and staff accounts do not sign in as customers. The API enforces every row; the screens follow.

Sources: customer limits in `apps/api/src/modules/*/service.ts` (owner/admin checks); staff permissions in
`apps/api/src/modules/staff/permissions.ts`.

## Routes (frontend, clean addresses since 8 Dec; old `#/` links are rewritten on load)

| Route | Who | Notes |
|---|---|---|
| `/` landing, `/terms` `/privacy` `/refunds` `/creator-data`, `/free-trial`, `/remove-my-data` | Anyone | Public |
| `/signup`, `/login` (with a Brand / Creator choice on the local branch), `/forgot`, `/reset-password`, `/confirmed`, `/invite/…` | Customers, creators | `/confirmed` lands confirmed users in the dashboard |
| `/dashboard` (search, Live Discovery, shortlists, campaigns, messages, orders on the local branch, account pages) | Signed-in customers with a **confirmed email** | Otherwise sent to `/login` |
| `/creator`, `/creator/claim`, `/creator/{profile,rates,demographics,portfolio,messages,orders,payouts,settings}` | Signed-in creators (*local branch*) | Creator Agreement first; edits stay drafts until a claim is verified |
| `/_omega_` (staff sign-in and console) | Staff | `/admin` and `/staff` are unknown routes (owner 22 Nov) |

## Customer roles

| Capability | Owner | Admin | Member |
|---|:-:|:-:|:-:|
| Search, Find New Creators, profiles | ✓ | ✓ | ✓ |
| Reveal contacts | retired 6 Dec (refused, no charge) | | |
| Approach a creator by email (credits; the address is never shown) | ✓ | ✓ | ✓ |
| Escrow orders: send an offer, upload the deposit receipt, approve, ask for changes, dispute, review (*local branch*) | ✓ | ✓ | ✓ |
| Review / flag creators | ✓ | ✓ | ✓ |
| Shortlists and campaigns | ✓ | ✓ | ✓ |
| Export | everything | everything | own shortlists / campaigns |
| Support tickets | ✓ | ✓ | ✓ |
| Billing, plans, credits | ✓ | ✓ | — |
| Rename team, invite / remove members | ✓ | ✓ | — |
| Invite / remove admins, transfer ownership, delete team | ✓ | — | — |
| Grant / end staff support access | ✓ | ✓ | — |

## Staff roles

| Capability (permission) | Support | Admin | Super Admin |
|---|:-:|:-:|:-:|
| Overview, alerts, jobs, workspaces (read) | ✓ | ✓ | ✓ |
| Users: a customer account's plan, credits, people and activity (read); Stats & Usage | ✓ | ✓ | ✓ |
| Support tickets: read, reply, notes, priority, assign to self | ✓ | ✓ | ✓ |
| Assign tickets to others | — | ✓ | ✓ |
| Consented read-only workspace access (API only; the customer grants it in Settings) | ✓ | ✓ | ✓ |
| Trial requests: read, record a call-back, approve or reject (owner 30 Nov; audited) | ✓ | ✓ | ✓ |
| Creator Checks and Reported Profiles: read and decide (country, organisation, minor; resolve / exclude / dismiss; owner 30 Nov; two-factor for changes) | ✓ | ✓ | ✓ |
| Remove a creator from the catalogue | — | ✓ | ✓ |
| Retry / cancel jobs, provider controls, alert test | — | ✓ | ✓ |
| Suspend or restore a customer account; read Subscriptions and bank-transfer receipts | — | ✓ | ✓ |
| YouTube Creators refresh, Outreach log, Creator Inbox list, Emails preview, Rate Questions (two-factor for rate changes) | — | ✓ | ✓ |
| Removal requests (API; the owner reviews public requests with `scripts/removal-review.ts`) | — | ✓ | ✓ |
| Audit log, staff directory | — | ✓ | ✓ |
| Approvals: request, decide (API; no console page since 29 Nov) | — | ✓ | ✓ |
| Product reviews (API) | — | ✓ | ✓ |
| Staff management, trial feedback, support performance | — | — | ✓ |
| Approve or reject a bank transfer, assign a plan, change prices; read Outreach and Inbox content, reply in the Inbox (two-factor) | — | — | ✓ |
| Creator claims, proofs and audience data: read and decide (*local branch*; decisions need a sign-in with two-factor) | ✓ | ✓ | ✓ |
| Contact Sharing: read (*local branch*) | ✓ | ✓ | ✓ |
| Contact Sharing: warn or dismiss (*local branch*, two-factor) | — | ✓ | ✓ |
| Marketplace: read Escrow & Deposits, Payouts & Holds, Disputes, Reviews, Policy; hide / show reviews; run timers (*local branch*, two-factor for changes) | — | ✓ | ✓ |
| Marketplace money: verify deposits, confirm payouts and refunds, settle disputes, change the policy (*local branch*, two-factor) | — | — | ✓ |
| Live money switch | nobody: database owner only, after the founder confirms the numbers | | |
| Second factor | Two-factor (authenticator code) is on for accounts created before 9 Dec and can be turned on or off in Settings. Changes marked "two-factor" are refused (`403 two_factor_required`) unless this sign-in used the code. Hardware keys and passkeys were removed on 9 Dec | | |
