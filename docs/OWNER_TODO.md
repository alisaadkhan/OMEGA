# Owner to-do list

Things only you (the owner / CEO) can do or decide. Claude reminds you of these and keeps this file up to date.
Last updated: 29 Dec 2026.

## Overnight run 24-25 Dec: waiting for you (details: `docs/project/OVERNIGHT_RUN_LOG.md`)

All work is on the branch `feat/overnight-2026-12-24`, one commit per checkpoint. On 29 Dec, after every local check
passed (`docs/project/SEQUENTIAL_RUN_LOG.md`, "Full re-audit … (29 Dec)"), the branch was pushed to GitHub (`9a70c86`). **Then, on the owner's
"then live it" (29 Dec): LIVE.** Backup `backups/live-before-0155-0163-20261229.dump`; migrations 0155–0163 rehearsed
on a restored copy of that backup, then applied to the live database (163 migrations, all checksums match; users,
ledger, creators, profiles, suppressions and workspaces unchanged); `9a70c86` deployed to Production with the Vercel
CLI (`omega-hra2m66zz`, www.mushiniq.com, health OK). Roll back with `vercel rollback` to `omega-jdtpcbw71` (14 Dec)
if needed; the database change stays (the old code does not use the new tables). Escrow money, AI review and Paddle
stay off. Next migration: 0164.

- [ ] **Review the branch on GitHub.** Each checkpoint is one commit; the run log lists them. GitHub's CI runs on it
  (it also runs the 4 Meilisearch test files that stay off locally).
- [ ] **Before opening the branch's Vercel Preview:** Vercel is connected to the GitHub repository, so the push builds
  a Preview of the branch (`omega-api-git-feat-overnight-2026-12-24-…vercel.app`). Check Vercel → Settings →
  Environment Variables → Preview: if its database is the live one, the Preview runs the new code against a live
  database without migrations 0155–0163, so do not open or share it. Production is unchanged.
- [ ] **Live migrations 0155 to 0163** (search document source time, creator portal, escrow, Facebook, escrow fixes,
  custom offers and review replies, the Facebook username key and re-listing). Applied only to disposable test
  databases. Each needs your OK and a backup first. 0163 stops if two stored Facebook pages are one username; merge
  them first. After 0163 is live, `scripts/catalog/live-sync.ts` switches to the new do-not-re-add hash (one line).
- [ ] **Check the live site is not a development build (PERF-005, found 25 Dec).** A plain local build makes React's
  development bundle (about 30% more JavaScript); with `NODE_ENV=production` it is normal. Make sure Vercel's build
  settings and any `.env` used for builds do not set `NODE_ENV` to anything but `production`.
- [ ] **Worker hosting** (discovery, refresh and audience jobs wait on live): pick a host and a budget
  (`docs/readiness/worker-hosting.md`).
- [ ] **AI review (Hugging Face)** is built and off: it needs a token, a model and a monthly budget from you. Since
  28 Dec there is a test set of 26 made-up cases (`scripts/eval/ai-review/`) to measure a model before anyone relies on
  it; running it needs the same token and a call limit you approve. A second person should also label those cases.
- [ ] **Documentation PDFs** in `docs/project-documentation/pdf/` are the 26 Dec edition. On 28 Dec you asked me not
  to regenerate them yet; tell me when.
- [ ] **Escrow (Phase 2B)** stays a foundation until legal, tax and licence advice; commission and tax rates are yours.
- [ ] **Settle the documentation contradictions** in `docs/project-documentation/99-traceability-and-gap-report.md`
  (old rupee prices in `docs/README.md`, annual billing, an unused top-up validity value).
- [ ] Smaller approvals: robots.txt and sitemap, vite/tar patch upgrades, removing the unused `staff.security.read`
  permission, a renderer for the documentation diagrams, letting the Approach dialog close on Escape (UX-A11Y-01),
  the `semver` upgrade under `fastify` (one moderate advisory, 28 Dec), an OpenAPI generator.
- [x] **Removed creators coming back through the creator portal (decided 28 Dec, done locally `70abc87`):** a ban
  blocks everyone, its verified owner too, until you lift it (Creator Checks Restore on a banned creator is now
  CEO-only and logged as "ban lifted"). A removal the person asked for blocks staff and unverified accounts; its owner,
  once verified on another of their accounts, can tick "I asked MUSHIN to remove it and want it listed again", which is
  recorded, and the account stays hidden until it is verified too. Nothing is created for a refused link. If staff
  later freeze, reject or mark that owner's claim an impersonator, the page is hidden and the removal goes back on the
  list, even if a manager is also verified on it (`5c41b15`, `2bd48d6`, `ef49c04`). The same happens when that owner
  deletes their MUSHIN account, asks for their creator data to be deleted, or a newer removal request for the page is
  processed (`27ca135`, `75733cc`). Someone who removed every account must contact support to be listed again.
- [x] **Two creator-portal bugs found by the 29 Dec load test, fixed locally:** ten claim starts at the same moment
  stopped the whole API answering (REL-002, `fef53c2`), and one person's simultaneous starts could use up a profile's
  claim budget for an hour (SEC-012, `164c2da`). Neither was ever deployed.
- [x] **Facebook links with dots (SEC-011, decided 28 Dec, fixed locally `70abc87`, migration 0163):** every
  spelling of one Facebook username is now one page for matching, removals and bans; stored links are unchanged.
  Known limit: a `profile.php?id=` link and the username of the same page cannot be matched without asking Facebook.
- [ ] **Know this about the customer browser tests (25 Dec):** they had been stopping half-way, unseen, since about 6 Dec
  (the runner reported success anyway). Both are fixed locally; the full customer suite now passes 232/0. One stall on
  the free-trial page ("Checking your sign-in...") happened once and has no cause yet (TEST-008); it may be a real
  bug for customers, so it is worth a look before the next release.

## Do soon

- [ ] **Creator Portal / Facebook database changes start at migration `0155`** (24 Dec). `0154` is already taken by
  `0154_fix_rate_inquiry_claim_conflict.sql`. Adding Facebook also needs the `gcp.creator_profiles_platform_check`
  rule changed (today it allows only instagram, tiktok, youtube). Full audit: `docs/audit/` (verdict CONDITIONAL GO).
  **Update 25 Dec:** local migrations 0155-0157 now use those numbers, so the next new one is `0158`.
- [ ] **Check the per-IP request limit on Vercel (24 Dec audit, PERF-004):** `RATE_LIMIT_MAX_REQUESTS` (requests per
  `RATE_LIMIT_WINDOW_MS`, default 120 per 60,000 ms) applies to every request from one IP address, signed in or not
  (`apps/api/src/rate-limit/plugin.ts:23`). An office or a mobile network that shares one address shares that limit.
  **Fixed locally 25 Dec (CP-2, not deployed):** signed-in requests now count per account.

- [x] **Passkeys removed (LIVE 9 Dec, 4f2b9ca).** No passkey sign-in, adding or confirming. Signed in with the right role is enough for every console action (your choice); Creator Checks changes still need the two-factor sign-in. This also fixes "failed to send test email" (it was a 403 asking for the passkey).
- [x] **Prices are $17 / $30 / $50 a month (LIVE 9 Dec, database update 0134, backup `backups/live-before-0134-seed-20261209.dump`).** Annual: $13.60 / $24 / $40 a month. Credits unchanged.
- [ ] **When card payments come back:** change the Paddle prices to $17 / $30 / $50 (and $163.20 / $288 / $480 a year), or checkout will charge the old amounts.
- [x] **12 demo customers on live (9 Dec).** Fictional people and companies with real-looking work addresses (for example hira@noorandclay.pk), no photos, email notices off, nobody can sign in as them: 9 trials, 2 trials that end at the next daily job, and Hira Siddiqui (Noor & Clay Skincare) on Starter, paid $17 by bank transfer. These addresses may belong to real domains: MUSHIN never emails them, but don't send them anything by hand. To remove all of them before launch: `node --import tsx scripts/seed-realistic-users.ts --remove --apply` (Claude can run it; they become 'Deleted' accounts and the $17 stays in payment history). Their activity (9 Dec, `scripts/seed-demo-activity.ts`, backup `backups/live-before-demo-activity-20261209.dump`): 47 searches, 25-55% of their credits used, profiles opened, contacts revealed, lists, 13 campaigns and outreach logged by hand (nothing sent), dated from when they joined through 15 Dec, so dates after today show early. The credit history keeps this even if the accounts are removed.
- [ ] **Fix the staff email sender on Vercel (found 9 Dec, urgent).** Every staff email on live failed with "validation_error": the sender ("From") shown in Emails → Sent emails is `https://omega-api-kappa.vercel.app/`, a web address. One of `NOTIFY_EMAIL_FROM_STAFF` (most likely), `NOTIFY_EMAIL_FROM` or `NOTIFY_EMAIL_FROM_CREATORS` holds the site address. Set it to an email address such as `MUSHIN Alerts <alerts@mail.mushiniq.com>`, or delete it. Redeploy. From the next push, a sender that is not an email address is ignored and the main sender is used instead, but if `NOTIFY_EMAIL_FROM` itself is wrong, no email can go out until it is fixed.
- [ ] **Add a passkey to your CEO account (9 Dec).** Every change in the console (plans, prices, test emails, approvals) asks for a passkey check, and your account has none, so those buttons fail. Console → Settings → Password & key → add a passkey on your phone or laptop. Only you can do this.
- [ ] **Approach testing mode (LIVE 9 Dec, waiting for your Vercel setting).** On Vercel set `APPROACH_TEST_RECIPIENT=alisaad75878@gmail.com`: every email meant for a creator (Approach, follow-ups, staff messages to creators, Email creators) then goes to you, with "[TEST, for <creator>]" in the subject. Remove it to email creators for real. Until it is set, a pushed build emails real creators.
- [x] **New Approach is LIVE (9 Dec, pushed 15776f1; database update 0133 applied after backup `backups/live-before-0133-20261209.dump`; live has 133; prices 100/250/500/750 approved by you).** Approach asks which campaign (or makes "Untitled N"), adds the creator, and opens that campaign's Messages with a new email addressed to them, like a mailbox. Price by the creator's size: under 100K followers 100 credits, 100K to 500K 250, 500K to 1M 500, 1M and over 750 (I picked these bands; change them in Subscriptions → Edit plans & credit costs). Replies are free. Say "push" to send it live with 0133.
- [ ] **Put your own profile photo back (9 Dec).** Testing the photo upload replaced it with a blue square: Settings → Personal profile → Change photo.
- [ ] **Live search (scraping) cannot finish on live:** there is no worker running for the live site, so a Find New Creators run would stay queued with its credits on hold. I did not start one. Decide whether to run a worker (it needs a host that stays on) before testing live search.

- [x] **Bank transfer payments and the Outreach page (LIVE 8 Dec, database update 0130 applied after a backup).** Customers see your HBL QR and account details on Billing, pay, and attach the receipt photo. You get a bell alert and an email naming who sent it and for what; open Subscriptions → Bank transfer receipts, look at the photo and press Approve (needs your hardware key) or Reject with a reason. The customer is emailed either way. Admins see receipts but only you decide. Top-ups by bank are included; the trial cannot buy top-ups (same as card). New page Team & Logs → Outreach shows every creator approached, by whom, the messages and replies.
- [ ] **Instant Approach replies with Gmail push (built 8 Dec, off until you set it up).** Without it, replies still arrive when someone opens Approach and in the daily job. With your app Gmail signed in at console.cloud.google.com:
  1. Create a project (e.g. `mushin-mail`). Enable **Gmail API** and **Cloud Pub/Sub API**.
  2. Pub/Sub → Topics → Create topic `gmail-replies`. On the topic, Permissions → Add principal `gmail-api-push@system.gserviceaccount.com` with role **Pub/Sub Publisher**.
  3. IAM → Service accounts → Create `gmail-push` (no roles needed). Copy its email.
  4. Pub/Sub → Subscriptions → Create: topic `gmail-replies`, delivery **Push**, endpoint `https://<your site>/api/webhooks/gmail`, tick **Enable authentication**, service account `gmail-push`, audience = the same endpoint URL.
  5. APIs & Services → OAuth consent screen (External, add your app Gmail as test user, then **Publish** so the token does not expire after 7 days) → Credentials → Create OAuth client (Desktop). Then get a refresh token for scope `https://www.googleapis.com/auth/gmail.readonly` (Claude can walk you through the one-time sign-in).
  6. On Vercel set: `GMAIL_PUSH_AUDIENCE` (the endpoint URL), `GMAIL_PUSH_SERVICE_ACCOUNT` (the gmail-push email), `GMAIL_PUBSUB_TOPIC` (`projects/<project-id>/topics/gmail-replies`), `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN`. Redeploy. The daily job starts the watch and renews it (Gmail watches last 7 days). Free at MUSHIN's volume.
- [ ] **Check every email in the console:** /_omega_ → Emails (Admins and CEO). Each one shows with sample details; "Send me a test" sends it to your own staff address.
- [x] **7 Dec evening work is live** (pushed 065000b; database 0124 to 0129 applied after backup `backups/live-before-0124-0128-20261207.dump`; live has 129). Messages in campaigns, Your creators page, search 50 to 200 credits, outreach templates and Email creators, fewer Creator Checks tabs, audit fixes.
- [ ] **Outreach emails need your Gmail on Vercel** (see "Emails" below): without `SMTP_USER` and `SMTP_PASS` the Email creators and Approach buttons say sending is not switched on.
- [ ] **Supabase sends sign-up and reset emails itself:** paste the templates (below), and set your Gmail under Supabase → Authentication → SMTP Settings. Supabase's own sender allows only a few emails an hour.
- [ ] **Optional: `TURNSTILE_HOSTNAMES`** on Vercel (e.g. `mushin.site,omega-api-kappa.vercel.app`) makes the Cloudflare check accept only your own sites.
- [ ] **Serper key is used up:** remove or replace `SERPER_API_KEY` in your local `.env` (live has none). Finding new creators stops at the Google step until a key with searches is set.
- [ ] **mushin.site does not answer yet** (7 Dec check): the site works at omega-api-kappa.vercel.app. Point the domain at Vercel when ready.
- [x] **6 Dec work is live, with database updates 0112 to 0122 (7 Dec).** Backup first: backups/live-before-0112-0122-20261207.dump; live now has 122 migrations. Card changes pushed 0bb71a6.
- [ ] **Finish moving to www.mushiniq.com (8 Dec).** The site already opens there. Still to do, in this order:
  1. **Cloudflare → Turnstile → your widget → Hostnames:** add `mushiniq.com` and `www.mushiniq.com`. Until then the security check on sign-up, sign-in and staff sign-in fails there (Cloudflare error 110200). Since 8 Dec it says so with a Retry button instead of "Verifying..." forever.
  2. **Vercel (omega-api → Settings → Environment Variables):** `APP_URL=https://www.mushiniq.com` (email links, and staff passkeys: everyone, you included, adds their passkey or hardware key again on the new address); `NOTIFY_EMAIL_FROM=MUSHIN <hello@mail.mushiniq.com>` once `mail.mushiniq.com` is verified in Resend; `NOTIFY_EMAIL_FROM_CREATORS=MUSHIN Outreach <outreach@mail.mushiniq.com>`; `NOTIFY_EMAIL_FROM_STAFF=MUSHIN Alerts <alerts@mail.mushiniq.com>`; `NOTIFY_EMAIL_REPLY_TO=saad@mushiniq.com` (replies to MUSHIN emails go to you); `TURNSTILE_HOSTNAMES=www.mushiniq.com,mushiniq.com` (a security-check token from any other site is refused). Redeploy.
  3. **Supabase → Authentication → URL Configuration:** Site URL `https://www.mushiniq.com`; add `https://www.mushiniq.com/**` to Redirect URLs. Then **Emails → Templates:** paste the 4 changed files again (confirmation, recovery, magic link, email change; see the item below). Their links now open `www.mushiniq.com/auth/confirm` (clean addresses, no `#`), which works in any browser, not only the one that signed up. The `/**` redirect rule matters: sign-up and password-reset links now come back to `/confirmed` and `/reset-password`, and Supabase refuses addresses that are not on the list. **SMTP settings:** to send these from your domain, use Resend (host `smtp.resend.com`, port 465, user `resend`, password = your Resend API key, sender `no-reply@mail.mushiniq.com`).
  4. Make `mushiniq.com` (without www) forward to `www.mushiniq.com` in Vercel → Domains (today it does not answer).
- [x] **Cloudflare Turnstile is on** (7 Dec): sign-up, sign-in, free trial, remove-my-data, staff sign-in and staff password reset.
- [ ] **"Error sending recovery email" on Forgot password (seen 8 Dec).** Supabase sends that email itself, and this message means its email sender (SMTP) refused it. Look in Supabase → Logs → Auth for the line with the reason. Usual causes: the SMTP password is wrong or expired, or the sender address is not on a domain verified in Resend (must end in `@mail.mushiniq.com`). Fix the SMTP settings from step 3 above, then try Forgot password again. MUSHIN's own emails are listed in the staff console under Emails → Sent emails; Supabase's are not.
- [ ] **Paste the new sign-up and password emails into Supabase** (6 Dec). In the Supabase dashboard for the live project: Authentication → Emails → Templates. For each one, paste the file from `supabase/templates/` and set the subject:
  - Confirm signup → `confirmation.html`, "Confirm your MUSHIN email"
  - Reset password → `recovery.html`, "Reset your MUSHIN password"
  - Magic link → `magic_link.html`, "Your MUSHIN sign-in link"
  - Change email address → `email_change.html`, "Confirm your new MUSHIN email"
  - Reauthentication → `reauthentication.html`, "Your MUSHIN verification code"
  - Security notifications (email changed, password changed) → `email_changed_notification.html` and `password_changed_notification.html`, and switch both on.
- [ ] **Check the legal pages' claims** (Terms, Refund Policy, Privacy). They now use your text. Two promises need to be true before paid launch: account data removed within 30 days of deletion, and Paddle as the live payment provider.
- [ ] **Email must be on for three new things:** Approach (emailing creators and showing their replies), staff "Forgot password" and staff notifications. Use the Gmail steps below. Approach also reads replies from that Gmail by IMAP, so turn on IMAP in Gmail settings.
- [ ] **Daily YouTube refresh on live** runs in the daily job only when Vercel has `YOUTUBE_API_CALLS=on` and `YOUTUBE_API_KEY`. If automatic refreshes fail, the reason is in the Vercel log of the daily job, and the channels move to "Approaching the limit" on the YouTube Creators page. It refreshes for about 200 seconds a day, so the Vercel function limit must be at least 300 seconds (the default on current Vercel plans).
- [ ] **Staff "Forgot password" works only for staff who have two-factor sign-in on.** Others get an email telling them to ask an Admin or you. A mailbox alone can't reset a staff password.
- [ ] **Decide: a staff button to cancel a customer's subscription?** Customers can already cancel themselves in Credits & Billing.
- [ ] **In the console, set "Find new" to 500 credits and "Each new creator" to 0** (Settings, prices), as you decided for live search.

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

- [ ] **Live worker (decision open).** Without it, live searches for new creators, customer refreshes, opening a creator's not-yet-read account and fetching uploaded creators that are new to MUSHIN are refused on live. Options: a small worker server (about $5–7 a month), or running these jobs inside Vercel requests (free but slower, with time limits).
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

- [x] 8 Dec: payments now apply on live without a worker. Before, a Paddle payment would have been recorded but never given its plan or credits. Fixed, tested and pushed (7ecdc23). Still run one real checkout and refund before opening payments.
- [x] 8 Dec: as-built documentation and feasibility report written in the sibling folder `MUSHIN_AS_BUILT_DOCUMENTATION_2026-12-08` (not in the repo). Open items found there: trial length (0123 says 7 days / 1,000 credits, earlier decision said 14 days / 2,500), live-search price (flat 500 or 500 + 10 per creator), seat and export plan limits not enforced, error tracking (#20), backup keys (#22). **Decided 8 Dec:** trial 14 days / 1,000 credits (database update 0131); live search stays 500 + 10 per creator found; no team invites or exports, so seat and export limits stay unused (nothing on the plan cards promises them).

- [x] 1 Dec: backup including logins, database updates 0109–0111, and the 30 Nov customer + admin-panel work pushed live (a1af977).

- [x] 30 Nov: live backup, database updates 0107 + 0108, staff console and customer clean-up pushed.
- [x] 30 Nov: the CEO (super admin) gives credits, changes staff roles and suspends staff alone, no second approver.
- [x] 30 Nov (local, not pushed): the owner's customer and admin-panel list (see commits 841e0ed and 6910ca4).
