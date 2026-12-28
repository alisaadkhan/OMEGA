# Support role guide

> **Updated 26 Dec 2026 (Stage 6).** Corrected against the code on branch `feat/overnight-2026-12-24`: clean addresses
> (no `#/`, owner 8 Dec), the staff console at `/_omega_` (owner 22 Nov), contact reveal retired (owner 6 Dec), hardware
> keys and passkeys removed (owner 9 Dec; staff use a password, plus an authenticator code when two-factor is on). Sections marked *local branch* describe
> the creator portal and escrow, which are built and tested locally but **not live** (not pushed, not deployed).

Who this is for: MUSHIN staff with the **Support** role, the base staff role. Support answers customers, watches the
system and, since 30 Nov (owner), also does the creator checks and approves trials. It changes no money, plans, credits
or staff accounts. Source of truth: `apps/api/src/modules/staff/permissions.ts` and the menu in
`frontend/src/app/components/staff/nav.ts`.

## Sign in to the Staff Portal

1. Open `/_omega_`. It is marked **staff access only**; customers are sent to the customer login.
2. Enter your staff email and password, then the 6-digit code from your authenticator app when two-factor is on (it is
   on for accounts made before 9 Dec; **Settings** turns it on or off; each code works once). Wrong passwords pause sign-in for 15 minutes after five attempts.
3. You land on **Tickets**. Staff accounts are created by a Super Admin, who hands over the one-time password
   and authenticator secret out of band.

## Console sections Support can open

| Section | What Support does there |
|---|---|
| **Tickets** (landing page) | Read and answer customer tickets (below). |
| **Overview** | Platform health at a glance: open tickets, pending removals, running and stuck discovery jobs, eligibility coverage (counts only; sending a test alert is Admin). |
| **Users** | Look up a customer account: plan, credits, people and activity, read only (owner, 30 Nov). Credits, plans and suspensions are Admin and the CEO. |
| **Creator Checks** | Decide a creator's country, organisation, age and the other checks (owner, 30 Nov). Changes need a sign-in with two-factor and are audited; removing a creator from the catalogue is Admin. Since 28 Dec: filter by Facebook; a **Claimed** chip marks creators with a verified owner; **Add Other Socials** can record a Facebook page (staff-added, never collected by MUSHIN); **Run AI review** gives an advisory second opinion, labelled AI-assisted, when the owner has switched AI review on (otherwise it says why the case stays manual). The AI answer never changes the record: you decide, with the usual actions. |
| **Reported Profiles** | Customer reports on creator profiles, with reason, note and source: resolve, exclude or dismiss (two-factor, audited). |
| **Creator Claims**, **Demographics**, **Contact Sharing** | The creator portal queues (*local branch*), below. |
| **Trials** | Founder-assisted trial call-back requests: record a call back, approve or reject the trial (owner, 30 Nov; audited). The feedback tab is the CEO's. |
| **Stats & Usage** | Usage statistics, read only. |
| **Settings** | Your own password, two-factor, signed-in devices, photo and notification setting. |

Consented workspace access was removed on 28 Dec (audit): staff had no page to ask for it.

## Working a ticket

1. **Open** a ticket from the queue (urgent first, then most recent). The thread shows the customer's messages, staff
   replies and internal notes; attachments are scanned before they can be downloaded.
2. **Assign it to yourself** so others know you have it (assigning someone else is Admin).
3. **Reply:** the customer sees it in their Support page; replies are signed with your staff name. Use an
   **internal note** for anything the customer must not see.
4. **Status:** move it as the work progresses:
   `open → in_progress` (you are on it) `→ waiting_on_customer` (you asked them something) `→ resolved` (answered;
   the customer can reopen) `→ closed` (finished). A customer reply reopens a resolved ticket.
5. **Priority:** set low, medium, high or urgent when the customer's choice does not fit.

## Escalating

- **Wrong creator data** (country, minor, brand or celebrity counted as a creator): fix it in **Creator Checks** (a
  sign-in with two-factor), and note what you changed on the ticket. If the creator must leave the catalogue, ask an
  Admin.
- **A failed or stuck job, provider trouble, refunds or credit questions:** assign to an Admin with an internal note.
- **Data removal requests** from creators: point them to the public form at `/remove-my-data`; the owner reviews those
  requests outside the console (`npm run removal-review`), and the named creator is hidden as soon as the request arrives.
- **Bugs:** record the request id (shown in error messages) in an internal note and escalate to an Admin.

## What Support cannot do (the API refuses it)

Remove a creator from the catalogue, retry or cancel jobs, control providers, read the audit log or the staff
directory, manage staff, review removal requests, approve high-impact actions, change credits, plans or suspensions,
read or change creator rate catalogues (403), open Outreach, the Creator Inbox or Emails, issue contact-sharing
warnings, or open any Marketplace page (*local branch*). These need Admin or Super Admin.

## Creator portal queues Support can work (*local branch*, 26 Dec)

Support reads and decides **Creator Claims** and **Demographics**, and reads **Contact Sharing**. Each decision needs a
sign-in with two-factor and is audited. Refuse a claim when the proof does not clearly show the creator controls the
account; a look-alike handle or a possible minor always goes to a careful review.
