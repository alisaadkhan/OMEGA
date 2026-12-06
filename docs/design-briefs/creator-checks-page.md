# Creator Checks page: design brief

For redesigning `/_omega_#checks`. It lists **what is on the page today**, what each element shows or does, who may
use it, and the **new parts** you asked for (Approach / email the creator, linked accounts). Every value shown comes
from MUSHIN's database; nothing on this page is invented or estimated.

Roles: **Support** can look at everything but change nothing. **Admin** and **CEO** can change creators.

---

## 1. Page header

| Element | Shows / does |
|---|---|
| Eyebrow "Moderation & provenance" | Small label above the title (optional in your design). |
| Title "Creator Checks" | Page name. |
| Sub-line | "Every creator MUSHIN holds: check locations, account types and reports, and edit any detail." |
| Waiting-for-a-check card | "N creators waiting for a check" = location not proven + looks like a brand + possible minor + not assessed. Second line: "N reported by customers · N creators in all". |

## 2. Reported banner (only when there are reports)

Red strip: "N creators were reported by customers. Reported creators are marked in red in every list."
Button **Show reported creators** jumps to the Reported tab.

## 3. Category tabs (one row, each with its count)

| Tab | Holds |
|---|---|
| In search | Every creator customers can find right now (since 1 Dec: only creators with an email). |
| Qualifies | Meets every rule and has an email or phone. |
| Not reachable | Qualifies but has no email or phone. |
| Doesn't qualify | Fails a rule. Opens a **Problem** filter row (below). |
| Follower count unknown | Numbers need a refresh before deciding. |
| Location not proven | Pakistan not proven for the profile. |
| Looks like a brand | Probably a business, not a person. |
| Not assessed yet | AI/rules have not run yet. |
| Possible minor | Kept away from customers until cleared. |
| Reported by customers | A customer reported something. Red when non-zero. |
| Contact reported wrong | A customer said the email/phone was wrong. |
| Hidden by staff | Hidden on purpose by staff. |
| Trash | Restorable for 45 days, then erased. |
| All | Everything not in Trash. |

Under the tabs: one plain sentence explaining the open tab (texts in `creatorTypes.ts`, FILTER_HELP).

## 4. Filter rows

- **Platform:** All platforms · Instagram · TikTok · YouTube (logo + name).
- **Problem** (only on "Doesn't qualify"): one chip per reason with its count: under 10,000 followers, follower count
  unknown, follower count older than 90 days, no post in 90 days, not an own profile link, profile not found, private
  profile, possible minor, not an individual creator, country unknown, conflicting country, not in Pakistan, country
  evidence out of date, only location unproven. "Every problem" clears it.
- **Still qualifies, but missing** (on "Qualifies" / "Not reachable"): Niche not identified · City not known ·
  Not reachable (no email or phone) · Not assessed yet.

## 5. Creator list (left column, 50 per page)

- Search box: "Search by name or @handle…".
- Each row: photo (initials if none), name, blue tick if verified, `@handle · followers`, one line saying what needs
  attention first (reported reasons → trash/hidden → possible minor → looks like an organisation → why it doesn't
  qualify → country unknown → otherwise niche · city).
- Right side of a row: red flag with report count, or "Hidden" chip.
- Reported rows have a red left edge; the selected row a cyan one. Hover: slight slide and photo zoom.
- Footer: total count, "Page X of Y", previous/next.
- States: loading skeleton, error with Retry, "No creator matches".

## 6. Creator editor (right column)

Top: photo, name, platform logos of every profile MUSHIN holds, **In customer search / Not in search** badge and why
("Customers can't find this creator: …").

**Profiles block:** one row per profile (Instagram/TikTok/YouTube): handle, followers, country status and its source,
bio, **Open** (opens the real profile in a new tab; staff only). Links found in bios show as large logo buttons.

**Edit form (Admin/CEO):** Creator name · City · Country (code) + **Proof for the country (a link or a note)** ("Never
from a name, a face or a language: only from a source you can point to.") · Main niche (list of 24) · Account type
(Individual creator, Celebrity, Brand, Business/store, Company, Media, Fan page, Not decided) · Note for the Activity
Log (optional) · **Save Profile Changes**.

**Contacts block:** every email/phone with its status (Not verified / Marked right / Marked wrong / Contact reported
wrong) and source. Buttons **Right** / **Wrong**; add a contact (type, value, reason, "Confirmed with the creator").

**Actions:** Hide from customers / Unhide · Mark as Person (Return to Search) · Clear Age Flag · Move to Trash ·
Trash and Ban · Restore (with "Reason for restoring").

"Support staff can look; Admins make changes."

---

## 7. NEW: Approach (email the creator)

Requested 6 Dec. Customers no longer see a creator's email, phone or profile links; staff still do.

**On this page (staff):**
- Button **Approach** in the editor, enabled when the creator has a usable email.
- Opens a composer: To (the creator's email, shown to staff), From ("MUSHIN" sender), Subject, Message, optional
  "on behalf of" customer account, **Send**. Shows the last emails sent to this creator (date, who sent, subject,
  delivered / bounced / replied when known).
- Disabled with a reason when: no usable email, the creator unsubscribed, or email sending is not set up yet.

**For customers (search card / profile):** **Approach** replaces "Unlock contact". The customer writes a message;
MUSHIN sends it to the creator; replies go to the customer's own email (the creator's address is never shown).
Price, monthly limit and the opt-out line follow the plan rules.

States to design: sending, sent, failed (with reason), limit reached, not set up.

## 8. NEW: Linked accounts

When MUSHIN knows a creator's other accounts (from bios or links), the editor shows one button per platform
(Instagram / TikTok / YouTube). Staff open them free. Customers open them from the creator profile; each other account
opens in its own card **side by side** (left and right) and costs 100 / 200 / 300 credits by the creator's size
(under 100K / 100K–1M / over 1M; your numbers to confirm). Each account is checked by the same rules before it shows.

## 9. Empty / error / loading

Every list and block needs: loading skeleton, error with Retry, and an empty message that says what would appear.
