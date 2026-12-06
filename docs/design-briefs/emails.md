# Every email MUSHIN sends: design brief

For designing the email templates. **Status** says what exists today:

- **Sent today** – built; it goes out once email sending is turned on (Gmail or Resend, see OWNER_TODO). Until then it
  only appears in the bell.
- **Supabase** – sent by the sign-in service (Supabase); its template is edited in the Supabase dashboard.
- **To build** – not built yet.

Every email needs: the MUSHIN logo, one heading, a short body, one button, and a footer ("Turn these emails off in
Settings" for customers and staff; an unsubscribe link for emails to creators).

## A. Account and sign-in (customers)

| Email | When | Status |
|---|---|---|
| Confirm your email | Right after sign-up; button confirms the address | Supabase |
| Confirmation email again | "Resend email" on the check-your-inbox screen | Supabase |
| Reset your password | "Forgot password" | Supabase |
| Verification code (6 digits) | Only if you want code-based sign-in instead of links | To build (Supabase supports it) |
| Your email address was changed | Changing the sign-in email (not possible yet) | To build |

## B. Customer: plan, credits, payments

| Email | Subject today | Status |
|---|---|---|
| Plan purchased | "Your <plan> plan is active" | Sent today |
| Plan added by MUSHIN | "MUSHIN added the <plan> plan to your account" | Sent today |
| Credits added | "Credits were added to your account" | Sent today |
| Credits running low | "Your credits are running low" | Sent today |
| Credits almost used up | "Your credits are almost used up" | Sent today |
| Payment failed | "Your payment did not go through" | Sent today |
| Subscription canceled | "Your subscription was canceled" | Sent today |
| Receipt / invoice | after each payment | Paddle (the payment provider) |

## C. Customer: free trial

| Email | Status |
|---|---|
| Trial request received ("We got your request, we'll call you") | To build |
| Free trial started (after approval) | Sent today |
| Free trial ends soon | Sent today |
| Free trial has ended | Sent today |

## D. Customer: support and searches

| Email | Status |
|---|---|
| Support replied ("Support replied: <subject>") | Sent today |
| Support request resolved / closed | Sent today |
| Ticket received ("We got your request") | To build |
| Live search finished / could not finish (credits returned) | Sent today |
| Uploaded creators ready | To build |
| "Was this contact right?" reminder | To build (optional) |

## E. Staff (CEO, Admins, Support)

Each staff member can turn these off in Settings; Support only gets tickets.

| Email | Status |
|---|---|
| New user signed up | Sent today |
| Someone bought a subscription | Sent today |
| New trial request (form submitted) | Sent today (sent at once since 1 Dec) |
| New ticket / new customer message on a ticket | Sent today |
| Profile reported by a customer | Sent today |
| Creator hidden after reports: needs review | Sent today |
| Payment failed for a customer | To build |
| YouTube channels about to be cleared (day 27+) | To build (with the YouTube Creators page) |
| Staff password reset (forgot password) | To build (requested 6 Dec) |
| Your staff password was changed by an admin | To build (requested 6 Dec) |

## F. Creators (people in the catalogue)

| Email | Status |
|---|---|
| Approach: a brand's message sent through MUSHIN (replies go to the brand) | Built as "outreach"; to wire to the new Approach button |
| Data removal request received / processed | Removal requests exist; confirmation emails to build |

Rules for emails to creators: a clear sender, the brand's name, an unsubscribe link, MUSHIN's postal address, and no
email to anyone who unsubscribed or whose address bounced.
