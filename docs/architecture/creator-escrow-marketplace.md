# Creator escrow marketplace (scope Parts C and D)

| Field | Value |
|---|---|
| Document ID | MUSHIN-ARCH-02 |
| Version | 0.2 |
| Created / last updated | 2026-12-25 (CP-5 `95f9003`, as `escrow-phase-2b.md`) / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Engineers, CEO (money decisions), owner |

Status, 28 Dec 2026: **built locally** on `feat/overnight-2026-12-24` (Stage 3, migrations 0157 and 0159–0162), tested
on the disposable cluster `127.0.0.1:54331`, **not** on staging or live. **Live money is OFF**: the API refuses every
money step (deposit, release, payout, refund) and every new offer while `escrow.policy_settings.live_money_enabled` is
false, and the database refuses to set it true until the founder has confirmed the policy numbers and a commission
rate exists. No route or staff role can turn it on. Paddle SaaS billing (`explorer`, `growth`, `scale`) and
`wp.credit_ledger` are untouched. Formerly `escrow-phase-2b.md` (the 25 Dec foundation note).

## How a deal runs

1. A brand sends an offer from a creator's profile (`/v1/deals`), or accepts a creator's **custom offer** from the
   Approach conversation (0162, scope C.4.7). Either way the order holds the terms, milestones (1 to 20, adding up to
   the amount), revisions and a contract snapshot that never change.
2. The creator accepts. An unclaimed creator's order can be funded and held for them (`funded_awaiting_claim`).
3. The brand transfers the deposit and uploads the reference and receipt; the CEO matches it against the bank
   statement (`escrow.deposits.decide`, two-factor). The reference is used once however it is typed.
4. The creator works and delivers in the Workroom (append-only deliveries, chat on the order timeline, contact details
   masked). The brand approves or asks for one of the allowed revisions. A change of scope is a new linked order,
   funded before the extra work.
5. Approval (or the auto-release timer) releases escrow into commission, tax and the creator's payable. After the
   clearance window, the CEO sends the payout by hand to the creator's verified payout method and record the reference.
6. Either side can open a dispute, which freezes the timers; the CEO settles it as a full release, a full refund or a
   partial split, each as balanced postings.
7. Once the work is complete each side can leave one review; the creator can reply once to the brand's review (0162);
   staff may hide a review, never edit it.

## State machine

`apps/api/src/modules/escrow/order-state.ts` `ORDER_TRANSITIONS` equals `escrow.order_transition_allowed` (0157); the
integration test compares all 289 pairs. Drawing: `docs/project-documentation/diagrams/state-escrow-order.mmd`.

```
draft ─► offer_sent ─► awaiting_deposit ─► funded ─► in_progress ─► delivered ─► completed ─► clearing ─► payout_queued ─► paid
            │                │   └─► funded_awaiting_claim ─► funded            │   ▲  │          └─► completed_payout_on_hold ─► clearing
            ▼                ▼                └─► expired_unclaimed ─► refunded  ▼   │  └─► revision_requested ─► delivered
        cancelled        cancelled                                       disputed ─► in_progress │ completed │ refunded
funded ─► refunded (before work starts)        funded / in_progress / delivered / revision_requested ─► disputed
```

The database also checks the money behind each step: `funded` needs the full deposit in a hold, `paid` needs
everything owed paid, `refunded` needs the refund posted. The table alone can never move money.

## Ledger (double entry, whole paisa)

`escrow.ledger_postings` and `escrow.ledger_entries` (0157), written only through `escrow.post`. Each posting has at
least two entries that sum to zero, so every order sums to zero; postings are serialised per order; the same
idempotency key returns the first posting and is refused for anything different; a bank or provider reference is used
once per kind, compared in one normal form (0160, 0161); the ledger is append-only for every role, the owner included.

| Bucket | Meaning |
|---|---|
| `brand_deposit` | money the brand sent (negative: it came from outside) |
| `escrow_hold` | held for an accepted order |
| `escrow_awaiting_claim` | held for a creator who has not claimed and accepted yet |
| `creator_payable` | released, owed to a creator who can be paid |
| `payable_awaiting_claim` | released, owed to a creator with no verified owner account yet |
| `platform_commission` | MUSHIN revenue |
| `tax_withheld` | withheld for the tax authority |
| `payout_disbursed` | sent to the creator |
| `brand_refund` | sent back to the brand |

| Posting | Entries |
|---|---|
| deposit | `brand_deposit` −gross, `escrow_hold` or `escrow_awaiting_claim` +gross |
| claim resolved | `escrow_awaiting_claim` −gross, `escrow_hold` +gross |
| release | `escrow_hold` −gross, `creator_payable` or `payable_awaiting_claim` +net, `platform_commission` +commission, `tax_withheld` +tax |
| payable resolved | `payable_awaiting_claim` −net, `creator_payable` +net |
| payout | `creator_payable` −amount, `payout_disbursed` +amount |
| refund | `escrow_hold` or `escrow_awaiting_claim` −amount, `brand_refund` +amount |

The holding buckets never go below zero, so nothing is released, paid or refunded twice and no refund can follow a
release. A payout equals what the order owes the creator (the net, or a dispute split's share) and goes only to a
verified, unrevoked payout method past its cooldown, owned by the creator's **only** verified owner account (0160).
Plain bank details sent by email can never be paid.

## Unclaimed creators and timers

`apps/api/src/modules/escrow/jobs.ts`. The worker runs them every 5 minutes (`system.escrow_timers`,
`apps/worker/src/schedules.ts`) wherever a worker runs (no worker runs for production today); an Admin or the CEO can
also press **Run timers** in `/_omega_` (`escrow.timers.run`), and `dryRun` rolls everything back and reports what
would happen. Each order is handled in its own transaction under its row lock.

| Timer | Rule |
|---|---|
| Unclaimed expiry | a deposit held for a creator who has not claimed and accepted within `unclaimed_expiry_days` (14) moves to `expired_unclaimed`; the CEO then refunds the brand by hand (`refunded`) |
| Payable awaiting claim | money released for a creator with no verified owner account stays held; it is never paid to unverified details |
| Auto-release | a delivery the brand neither approves nor disputes is approved after `auto_release_hours` (72), with a 24-hour notice on the timeline |
| Clearance | a completed order waits `clearance_window_hours` before the payout queue |
| Disputes | freeze every timer on the order |

Notices are timeline entries only; MUSHIN sends no email for them yet.

## Policy (`escrow.policy_settings`, one row)

| Setting | Value | State |
|---|---|---|
| `creator_commission_bps` | unset | **NEEDS FOUNDER DECISION**; offers need it |
| `tax_withholding_bps` | 0 | basis NEEDS legal / FBR review; code applies it after commission |
| `auto_release_hours` | 72 (48–168) | spec default |
| `clearance_window_hours` | 72 (0–720) | placeholder, founder to confirm |
| `unclaimed_expiry_days` | 14 | spec default |
| `payout_method_cooldown_hours` | 72 (24–336) | spec default |
| `refund_policy` | `full_refund_before_start` | the only value |
| `pilot_payment_mode` | `manual_verified` | the only value |
| `live_money_enabled` | false | a founder-approved database change; needs `founder_confirmed_at` and a commission |

Changing any number clears the founder's confirmation, so no number can change while live money is on (0159 §1).
The CEO (`escrow.policy.manage`, two-factor) edits the numbers in `/_omega_`; `live_money_enabled` is not in that form.

## Payment rail: swap guide (Phase 2C)

All money steps go through `PaymentRailAdapter` (`apps/api/src/modules/escrow/manual-rail.ts`): `createDepositIntent`,
`verifyDeposit`, `initiatePayout`, `verifyPayout`, `processRefund`, `handleWebhook`. Each returns the balanced posting
for `escrow.post`; nothing reports a payment that did not happen. The pilot uses `ManualVerifiedRailAdapter`; future
providers are typed stubs that refuse every call.

To add NayaPay Business, Safepay, PayFast or Raast:

1. The owner signs with the provider and confirms the legal structure (checklist below). Nothing before that.
2. Implement the adapter in its own file; keep `escrow.post` the only writer and the postings above unchanged.
3. Verify webhooks by signature and treat each as untrusted input; map the provider's id to `externalRef` so the
   once-only reference rule still holds; replay-safe by the idempotency key.
4. Add the mode to `pilot_payment_mode` in a new migration (with its Supabase mirror) and choose the adapter by mode
   in `railFor`. Keep the manual rail for refunds the provider cannot do.
5. Test against the provider's sandbox only; live keys are server secrets, never in the database.
6. Never route creator payouts through Paddle.

## Migration checklist

| Migration | What | Where applied |
|---|---|---|
| 0154 | rate-inquiry claim conflict fix | **live** (24 Dec) and local |
| 0155 | search document source time | local `:54331` only |
| 0156 | creator portal foundation (claims, proofs, tokens, drafts) | local only |
| 0157 | escrow foundation (orders, ledger, payout methods) | local only |
| 0158 | creator portal completion (Facebook, attempts, codes, public profile, leaks, minors) | local only |
| 0159 | escrow completion (policy, milestones, changes, deliveries, disputes, reviews, timeline, invoices, deposits) | local only |
| 0160 | one transfer reference form; payout to the only verified owner | local only |
| 0161 | reference alphabet | local only |
| 0162 | custom offers, review replies | local only |

Each has a byte-identical mirror in `supabase/migrations/20261001000NNN_*.sql`. Applying 0155–0162 anywhere but the
disposable cluster **NEEDS APPROVAL**; apply them in order, with a backup first, as for 0154.

0162 is additive: one new table (`escrow.custom_offers`, with its guard trigger and the definer read
`escrow.approach_for_offer`), three nullable reply columns on `escrow.order_reviews` and a replaced
`escrow.reviews_guard`; code from before it never reads them. Undoing it would take a new forward migration
that drops them, which deletes every custom offer and reply: **NEEDS APPROVAL**, after a backup. Sending a custom
offer needs live money on (`requireLiveMoney`), so on live the feature does nothing until the founder confirms the
policy.

## Environment variables

Escrow has none of its own: live money, the rail and every number are database settings. It uses
`DATA_ENCRYPTION_KEY` (payout account numbers are stored encrypted; only the last 4 digits are readable). The creator
side uses `CREATOR_CLAIM_LINKS`, `CREATOR_BIO_FETCH` and `YOUTUBE_OAUTH_CLIENT_ID` / `_SECRET`
(`docs/project-documentation/32-environment-variables.md`).

## Founder pre-launch checklist (legal, tax, configuration)

None of these is decided by code; each blocks live money.

- [ ] Legal structure reviewed by counsel: MUSHIN as escrow agent versus principal reseller; whether SBP rules on
      holding customer funds apply, and with which licensed partner.
- [ ] FBR position: withholding tax rate and its basis (gross or after commission); invoices for the pass-through fee
      versus MUSHIN's commission (`escrow.order_invoices` keeps them apart).
- [ ] Commission rate (`creator_commission_bps`).
- [ ] Clearance window and auto-release hours confirmed.
- [ ] The bank account that receives deposits, and who in staff verifies statements and sends payouts.
- [ ] Creator Agreement and escrow terms published (the 2026-12-14 Terms stay as they are until then).
- [ ] Google OAuth consent screen app name and branding, if YouTube sign-in (Tier 2) is used.
- [ ] Paddle stays for SaaS plans only; creator money never goes through it.
- [ ] Then: confirm the policy as the founder in the database and set `live_money_enabled` (a reviewed, approved change).

## Where the code is

| Part | File |
|---|---|
| Money split (BigInt paisa), PKR parsing | `apps/api/src/modules/escrow/money.ts` |
| Lifecycle | `order-state.ts` |
| Posting builders | `postings.ts` |
| Rail contract and manual rail | `manual-rail.ts` |
| Offers, acceptance, milestones, changes, deliveries, disputes, reviews, replies | `deals.ts`, `orders.ts`, `workroom.ts` |
| Custom offers | `custom-offers.ts` |
| Deposits, release, payout, refund, dispute settlement | `settle.ts`, `payouts.ts` |
| Timers | `jobs.ts` |
| Policy | `policy.ts` |
| Routes (brand, creator, staff) | `routes.ts`, `staff-routes.ts`, `staff-service.ts` |
| Screens | `frontend/src/app/components/orders/`, `dashboard/CreatorMarketplace.tsx`, `staff/` escrow pages |

## Tests

`escrow.test.ts` (unit: splits sum exactly, lifecycle, every posting balances); `escrow.int.test.ts`,
`deals.int.test.ts`, `custom-offers.int.test.ts`, `escrow-http.int.test.ts`, `escrow-load.int.test.ts` (`:54331`):
289 lifecycle pairs, orders reconcile to zero including disputes and splits, idempotency and reference reuse, refund
after release and double payout refused, append-only ledger, cross-tenant answers on every route, concurrency. Current
counts are in `docs/project-documentation/14-requirements-traceability-matrix.md`.

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | Foundation note `escrow-phase-2b.md` (CP-5) |
| 0.2 | 2026-12-28 | Renamed and rewritten: deal flow incl. custom offers and review replies (0162), state machine, ledger, timers, policy, PaymentRailAdapter guide, migration checklist, founder pre-launch checklist |
