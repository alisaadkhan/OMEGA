# Customer (brand and agency) guide

> **Updated 26 Dec 2026 (Stage 6).** Corrected against the code on branch `feat/overnight-2026-12-24`: clean addresses
> on www.mushiniq.com (no `#/`, owner 8 Dec), contact reveal retired (owner 6 Dec: you reach a creator through Approach,
> which never shows the address). Sections marked *local branch* describe creator orders through escrow and the creator
> portal, which are built and tested locally but **not live** (not pushed, not deployed).

Who this is for: people at brands and agencies who use MUSHIN to find Pakistani creators. Customer accounts are
separate from staff accounts: they sign in at the customer login, never at the Staff Portal.

## Team roles

Every customer belongs to a team (workspace) with one of three roles. The API enforces each limit; the screens only
hide what a role cannot do.

| Role | Can do |
|---|---|
| **Owner** | Everything below, plus: invite admins, remove admins, transfer ownership, delete the team. Exactly one per team. |
| **Admin** | Everything a member can, plus: rename the team, invite and remove members, manage billing and credits, export the whole team, grant or end staff support access. |
| **Member** | Search, Find New Creators, open profiles, Approach creators by email (credits), shortlists and campaigns, review or flag creators, support tickets; export only the shortlists and campaigns they created. |

## 1. Create an account and confirm your email

1. Open **www.mushiniq.com → Create an account** (`/signup`): name, work email, password, and accept the Terms.
2. You see **"Check your email"** with your address. Open the link in the email. If it did not arrive, use
   **Resend** (available again after 45 seconds).
3. The link opens `/confirmed`, signs you in and takes you straight to the dashboard with a welcome message. Opened in
   another browser, it confirms the address and asks you to sign in.

Until the email is confirmed you cannot reach the dashboard, search, shortlists or campaigns: the app keeps you on the
login page, and the API refuses every request from an unconfirmed account (`403 email_not_verified`; it checks the
sign-in service's own record, not your browser). An expired or used link says so and offers a new one.

## 2. Sign in

- **Customer login:** `/login` (email and password; **Forgot password?** sends a reset link).
- MUSHIN staff sign in only at `/_omega_`, never at the customer login. A staff account does not sign
  in here, and a customer account does not sign in there.
- An invitation link (`/invite/…`) joins the invited email to the team after sign-in or sign-up.

## 3. Find creators

**Search & Discovery** has two modes:

| | Search Existing Creators (database search) | Find New Creators (Live Discovery) |
|---|---|---|
| What it searches | MUSHIN's checked catalogue of eligible Pakistani creators | The platforms live, for creators MUSHIN does not have yet |
| Price | A small fixed credit price per search; the next page and repeats are free | A quote first (platforms and credits); credits are reserved, then settled; a failed run returns them |
| Results | Only eligible creators (10,000+ followers, Pakistani, active, individual creators) | Each card says **New** or **Already in MUSHIN**, with why it fits |

**Filters:** Platform, Niche, Follower band, Engagement rate, Authenticity, Verified only, Has contact, Fresh only. The
Niche filter shows 15 groups (for example *Fashion & Beauty*, *Education & Finance*, *Comedy & Entertainment*); a group
searches every niche in it, so no creator of a covered niche is missed. Active filters show as removable chips;
**Clear all** and **Reset filters** start over. You can also type a request in plain words and ask MUSHIN to read it:
the AI reading only suggests filters, which you apply. It shows what it understood: each suggested filter is marked
**you said** (written in your request) or **inferred** (deduced by the AI, check it), the topics it noted (not filters:
the search matches the words you typed), and anything that is **not a filter**, such as a campaign purpose ("to promote
a new phone"): results are not ranked for it, so check each profile's recent content for fit. Applying a reading keeps
the filters you already set unless the reading replaces them.

Results say which filters the search ran with (**Filters applied**), and warn if you changed filters on screen since.
An empty search lists every condition it combined; removing one usually brings results, and nothing is changed until
you do.

## 4. Creator profiles

Cards show the photo, platform, name and handle, niche, follower count, engagement rate (median per follower over
recent posts; "—" when it cannot be measured, never 0), contact state and freshness. **View Profile** opens the full
profile with a tab per platform, the evidence behind country and niche, and **Update info** (a paid refresh).

**Contacts:** the card says whether an email or mobile is listed ("Email & mobile available", "Email available ·
Verified/Unverified", "Mobile available", "Collab route in bio", "Not publicly listed") and where it was found. The value itself is never
shown (paid reveal retired 6 Dec); use **Approach** to email the creator from MUSHIN, priced before you confirm.

## 5. Review or flag a creator

Every card and every profile has a small **flag** button (**Review**). It opens a short form:

- **Valid creator:** confirms the profile is right. Counted for the review team; nothing else changes.
- **Report an issue:** choose a reason (*Not an individual creator (brand or celebrity)*, *Wrong location / not
  Pakistani*, *Wrong niche*, *Broken or outdated profile*, *Other*), add a note if useful, and send.

Reports from database search and from Live Discovery go to MUSHIN's review team. A second report on the same creator
updates your first one while it is open. Your name is not shown to the review team.

## 6. Shortlists, campaigns and exports

- **Shortlists:** save creators from cards or profiles; add notes; compare.
- **Campaigns:** add creators, track each one's stage, and send outreach where enabled.
- **Exports:** owners and admins export everything; members export the shortlists and campaigns they created. Every
  download is recorded.

## 7. Credits, plans and support

- **Credits & billing** (account menu): balance, plan, top-ups and history. Billing changes need an owner or admin.
- **Support** (account menu): open a ticket (category and priority), follow the thread, attach images or PDFs, and
  reply. Staff answer in the same thread; you see *New reply* until you open it.
- **Settings:** profile, team members and invitations, staff support access (owner/admin), data export and account
  deletion.

## 8. Paid work with a creator through escrow (*local branch*, 26 Dec; custom offers and replies 28 Dec)

1. On a creator's profile (or from Approach, or a campaign's creator terms) choose **Send funded offer**: the work, the
   price and the deadline. Creators with a **Claimed** badge have proved the profile is theirs.
2. When the creator accepts, pay the amount by bank or wallet transfer to MUSHIN's account, with the order's reference,
   and send a photo of the receipt (jpeg, png or webp, at most 2.5 MB). MUSHIN staff match it against the statement; the order
   then shows "Funds secured with MUSHIN — safe to produce."
3. The creator delivers in the order's **Workroom** (Work, Messages, Changes, Money). **Approve** it, ask for a revision,
   or open a dispute. If you do nothing, the work is approved automatically 72 hours after delivery (you are warned
   24 hours before).
4. After the order is finished you can leave a review; reviews cannot be edited. The creator can post one public reply
   under your review, also never edited.
5. A creator can also send you a **custom offer** inside an Approach conversation (title, what they will deliver,
   price, days, revisions). The workspace owner or an admin sees the breakdown (commission, tax, what the creator
   receives), ticks the terms and presses **Accept and create order**, or **Decline**. Accepting creates an ordinary
   order with exactly those terms, which the creator then accepts, and you pay the deposit as in step 2.

Contact details written in briefs, messages or reviews are hidden automatically. Money is held by MUSHIN until approval;
**live money is OFF** on the local branch, so no real transfer is made. Commission, tax and timers are not final.

## 9. If you are a creator (*local branch*, 26 Dec)

Choose **Creator** on `/signup` or `/login` (the same sign-in can also be a brand). Accept the Creator Agreement, then
claim your profile: by the email MUSHIN has on file, a one-time code in a DM or your bio, a screenshot, or (YouTube)
signing in with Google when MUSHIN has set that up. Until your claim is verified your edits stay drafts; follower and
engagement numbers are measured by MUSHIN and cannot be edited. Your pages: Profile, Rates, Audience, Past work,
Messages, Orders and Payouts. A new payout account becomes usable 72 hours after you add it.

In **Messages**, inside a brand's conversation, you can **Send a custom offer** (one open offer per conversation;
withdraw it while the brand has not answered). If the brand accepts, an order appears under Orders for you to accept.
After a finished order you can reply once, publicly, to the brand's review; the reply cannot be edited. Custom offers
open only once MUSHIN turns escrow payments on.

