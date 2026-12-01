# Owner to-do list

Things only you (the owner / CEO) can do or decide. Claude reminds you of these and keeps this file up to date.
Last updated: 1 Dec 2026.

## Do soon

- [ ] **Sign in to /_omega_ and check the new admin design** (pushed 1 Dec evening as 5e3518d, no database changes). After Vercel finishes, press Ctrl+Shift+R. Check: the new font, Subscriptions, Users, Trials, Tickets (no credits; resolved tickets are read-only; View customer profile), Creator Checks ("In search" + platform filter), Stats & Usage cards, the bell, Settings (password + security key together). System Health and the Ctrl K search are gone.
- [ ] **Stored files are not in the backups** (support attachments, uploads). Logins are now included (1 Dec dump).
- [ ] **Emails (ready, needs your Gmail).** The code now sends through Gmail. Staff get an email for each new trial form and ticket; customers get one when a ticket is answered or resolved.
  1. Make a Gmail just for the app (e.g. `mushin.notifications@gmail.com`), turn on 2-Step Verification, then create an app password named "MUSHIN".
  2. On Vercel (API project) set: `NOTIFY_EMAIL_MODE=smtp`, `SMTP_USER=<that gmail>`, `SMTP_PASS=<the 16-letter app password>`, `NOTIFY_EMAIL_FROM=MUSHIN <that gmail>`, then redeploy.
  3. In the console, Settings: keep "Email me" on for whoever should get the staff emails.
  - Later, with your own domain: Resend (`NOTIFY_EMAIL_MODE=resend`) works too.
- [ ] **Pricing decisions** (see `docs/PRICING_PLAN.md`): your real monthly fixed costs, new contact-unlock and search prices, and a monthly budget for growing the catalogue.
- [ ] **Search is email-only since 1 Dec.** Only creators with an email show to customers (about 225 in the local copy). Growing the catalogue is now the main lever.
- [ ] **Decide: creator data-removal requests.** Answering them is a legal duty, and the Data Removals page was removed. Options: a "Removal requests" tab in Creator Checks (recommended), a small separate page, or by email by hand.
- [ ] **Empty the `_to_delete` folder** (`D:\New folder (2)\New folder (2)\_to_delete`): old zips and duplicate project copies, once you are happy nothing is missing.
- [ ] **Error tracking.** Nothing records the errors customers hit in their browser. A free Sentry account (or similar) would. Your call.
- [ ] **Targets.** Write down how much downtime and data loss is acceptable (for example "back within 4 hours, lose at most 1 day of data"). The audit needs these to judge backups and reliability.
- [ ] **Legal pages.** Terms and Privacy are still marked DRAFT and should be read by a lawyer before real paying customers.

## Needs money or hosting

- [ ] **Live worker.** Without it, live searches for new creators and fetching uploaded creators wait. Needs a server to run on and a monthly budget.
- [ ] **Growing the catalogue.** Finding new creators is stopped: Serper quota used up and Apify's monthly limit reached. Needs an approved budget.
- [ ] **Contact emails behind Instagram's Contact button.** A $1–2 Apify test on 20 accounts was approved but is blocked by the free Apify plan.

## Decisions still open from earlier (check if still wanted)

- [ ] 196 YouTube creators whose Pakistan location is not proven: keep or remove.
- [ ] Searches that find nothing still cost 50 credits: keep, refund, or charge less.
- [ ] Customers cannot change their sign-in email yet.
- [ ] Revoke old API keys you no longer use (e.g. the old Groq key).
- [ ] Turn on Supabase's secure password change setting.
- [ ] Trials: extension rules, how long requests are kept, and consent wording.
- [ ] Production on its own Supabase project, separate from staging.

## Done

- [x] 1 Dec: backup including logins, database updates 0109–0111, and the 30 Nov customer + admin-panel work pushed live (a1af977).

- [x] 30 Nov: live backup, database updates 0107 + 0108, staff console and customer clean-up pushed.
- [x] 30 Nov: the CEO (super admin) gives credits, changes staff roles and suspends staff alone, no second approver.
- [x] 30 Nov (local, not pushed): the owner's customer and admin-panel list (see commits 841e0ed and 6910ca4).
