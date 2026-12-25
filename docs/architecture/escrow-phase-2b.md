# Marketplace escrow — Phase 2B foundation (overnight CP-5, 25 Dec 2026)

Status: **foundation only, local only.** Migration 0157 is applied to the disposable test cluster (127.0.0.1:54331)
and **not** to staging or live. No route, job, screen or payment rail uses it; no money can move. Paddle SaaS billing
(explorer / growth / scale) and `wp.credit_ledger` are untouched.

## What exists

| Part | Where |
|---|---|
| `escrow` schema: `policy_settings`, `orders`, `ledger_postings`, `ledger_entries`, `payout_methods`, `payouts`; `escrow.post`, `escrow.balance`, `escrow.order_transition_allowed` | `packages/db/migrations/0157_escrow_foundation.sql` (+ mirror `supabase/migrations/20261001000157_…`, byte-identical) |
| Integer money split (BigInt), PKR text → paisa | `apps/api/src/modules/escrow/money.ts` |
| Order lifecycle (= database table) | `apps/api/src/modules/escrow/order-state.ts` |
| Balanced posting builders (deposit, claim hold, release, payable hold, payout, refund) | `apps/api/src/modules/escrow/postings.ts` |
| `ManualVerifiedRailAdapter` (pilot: staff-confirmed manual transfers only) | `apps/api/src/modules/escrow/manual-rail.ts` |

## Rules the database enforces

- **Integer paisa**, gross ≤ PKR 1 billion, `gross = commission + tax + net`, currency PKR.
- **Orders** start as drafts; parties, amounts, contract snapshot and allowed revisions never change (a change request
  table comes later); orders are never deleted; status follows one lifecycle table; each revision request uses exactly
  one revision and never more than allowed.
- **Money behind each step**: `funded` needs the full deposit in escrow (or in the awaiting-claim hold for an
  unclaimed creator); `paid` needs the payout posted; `refunded` needs the refund posted.
- **Ledger**: append-only for every role (owner included); written only through `escrow.post` (the API role cannot
  insert rows directly); each posting has ≥ 2 entries of whole paisa that sum to zero, so every order sums to zero;
  postings are serialised per order (row lock); the same idempotency key returns the first posting and is refused for
  anything different; a bank / provider reference is used once per kind; holding buckets (`escrow_hold`,
  `escrow_awaiting_claim`, `creator_payable`, `payable_awaiting_claim`) never go below zero, so nothing is released,
  paid or refunded twice and no refund can follow a release.
- **Payout methods**: account number stored encrypted by the API (only the last 4 readable); a new method always
  waits the policy cooldown (72 h) whatever the caller sends; the cooldown can't be shortened; a destination never
  changes (a new method starts a new cooldown); one active method per creator account; verified by a named staff
  member.
- **Payouts** (one per order, the order's exact net): only to a verified, unrevoked method past its cooldown, owned by
  a creator account holding a **verified owner claim** on that creator (0156). Plain bank details sent by email can
  never be paid. `sent` needs a transfer reference and the confirming staff member.
- **Access**: forced RLS; only the API's system role reads and writes; signed-in users get nothing until brand and
  creator views are built.

## Policy (seeded row)

| Setting | Value | Note |
|---|---|---|
| `creator_commission_bps` | **unset** | NEEDS OWNER DECISION; orders need it |
| `tax_withholding_bps` | 0 | basis (gross or after commission) NEEDS legal / FBR review; code proposes after commission |
| `auto_release_hours` | 72 (48–168) | spec default |
| `clearance_window_hours` | 72 (0–720) | placeholder, owner to confirm |
| `unclaimed_expiry_days` | 14 | spec default (reminders on days 2 / 5 / 10 not built) |
| `payout_method_cooldown_hours` | 72 (24–336) | spec default |
| `pilot_payment_mode` | `manual_verified` | the only allowed value |

## Tests (Verified, 25 Dec)

- `escrow.test.ts` (unit, 19): split sums exactly for 350 amount/rate combinations, rounding, invalid input, PKR parsing,
  lifecycle finality and refund/payout gates, every posting balances, a whole order nets to zero, manual rail.
- `escrow.int.test.ts` (54331, 9): all 289 lifecycle pairs equal in SQL and code; a full order with a revision
  reconciles to exactly zero; unbalanced / single / fractional / unknown-account postings refused; idempotency,
  reference reuse, refund-after-release and double payout refused; append-only and no direct inserts; immutable
  orders; payout refused for unverified method, cooldown, non-owner and wrong amount, allowed when safe; app role
  sees nothing; policy defaults.

## Not done

Brand checkout / deposit capture, offers and custom-offer builder, milestones, change requests, deliverables,
disputes, reviews, invoices, timers (auto-release, reminders, expiry), notifications, `/creator` wallet and payout
screens, `/_omega_` escrow and payout queues, reconciliation report, any real rail. Applying 0157 anywhere but the
disposable cluster **NEEDS APPROVAL**; so do the commission rate, tax basis and clearance window.
