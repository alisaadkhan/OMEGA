# MUSHIN subscription plan: credits, prices and costs

Written 1 Dec 2026 for the owner. Every cost below is measured from MUSHIN's own provider bills
(`platform.provider_calls` in the local catalogue copy, Oct–Nov 2026). Nothing is estimated unless it says so.
Plan figures are from the local copy; check live under Subscriptions → Edit plans & credit costs before deciding.

## 1. What a credit is worth today

| Plan | Price charged | Credits / month | Value of 1 credit |
|---|---|---|---|
| Starter | $18 (shown as Rs 4,900) | 2,500 | $0.0072 |
| Growth | $46 (Rs 12,900) | 12,000 | $0.0038 |
| Scale | $89 (Rs 24,900) | 35,000 | $0.0025 |

Payment fee (Paddle's standard rate, about 5% + $0.50 per payment; check your contract): Starter keeps ≈ $16.60, Growth ≈ $43.20, Scale ≈ $84.05.

## 2. What each action costs MUSHIN vs what the customer pays

| Action | Credits | MUSHIN's real cost per use | Customer pays (Starter / Scale) |
|---|---|---|---|
| Search the database | 50 | ≈ $0 (our own database and search index) | $0.36 / $0.13 |
| Unlock a contact | 5 | $0 | $0.04 / $0.01 |
| Refresh a creator | 50 | average $0.0018, worst $0.02 (TikTok) | $0.36 / $0.13 |
| Upload a creator | 200 | average $0.0018, worst $0.02 | $1.44 / $0.51 |
| Find new creators (live) | 50 + 10 per new creator (TikTok at least 100) | average $0.009 a run, worst $0.20 | from $0.36 / $0.13 |

Measured unit costs: Instagram profile read $0.0028, TikTok profile read $0.021, Google search (Serper) $0.001,
one AI check $0.0002–0.0004, YouTube free (Google quota, 10,000 units a day).

**Every action makes money on its own.** Even the worst live run ($0.20) costs less than what the cheapest plan charges
for it. Per-use costs are not the risk.

## 3. Where the money really goes

1. **Fixed monthly bills** (you know these; fill them in): Vercel, Supabase, the search server, domain and email,
   Apify plan, Serper plan. These are paid whether or not anyone signs up.
2. **Growing the catalogue.** Most profiles we read do not qualify. Measured: of 1,375 Instagram profiles read,
   261 qualified and **49 have an email**; YouTube 3,715 → 711 → **170**; TikTok 85 → 22 → **6**.
   One new Instagram creator with an email costs about **$0.10** (28 profile reads + AI checks + searches);
   one YouTube creator about **$0.02**.
3. **Catalogue size now matters most.** Since 1 Dec, search shows only creators with an email. The local copy has
   about **225 such creators** (live will differ). That is the product customers pay for, so growing it is the
   best use of money.

## 4. Break-even

Customers needed each month = your fixed monthly bills ÷ what a plan keeps after the payment fee.
Example only (replace with your real total): with $150 a month in fixed bills you need 10 Starter, 4 Growth or 2 Scale
customers. Per-use provider costs at that size stay under $5 a month.

## 5. Recommendations (your decision)

1. **Keep the three plans and their credits.** 2,500 credits = about 40 searches plus 100 contact unlocks a month,
   enough for a small brand to try properly.
2. **Raise "Unlock a contact" from 5 to 20–25 credits.** Search is now email-only, so the contact is what customers
   come for, and 5 credits ($0.01–0.04) is far below its value. Searches could drop to 30–40 credits to balance it.
3. **Keep "Find new creators" as it is** (quoted first, nothing charged if nothing is found, TikTok minimum 100).
4. **Spend first on the catalogue**, not on cheaper plans: about $50 of Apify credit adds roughly 500 Instagram
   creators with an email at the measured rate (more on YouTube, which is nearly free).
5. **Annual plans** were not approved earlier; offer them only when you decide (e.g. 2 months free).

## 6. Still to decide

- Your real fixed monthly costs (section 4).
- New contact and search prices (recommendation 2).
- A monthly budget for catalogue growth (recommendation 4).
