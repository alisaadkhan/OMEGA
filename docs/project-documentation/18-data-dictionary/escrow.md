# Data dictionary: `escrow` schema

Generated 2026-12-25 from the disposable test database (migrations up to `0157_escrow_foundation.sql`), commit `6b6b217`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).

## `escrow.ledger_entries`

RLS: on (forced), 2 policies · indexes: 2 · triggers: ledger_entries_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `posting_id` | uuid | no |  |  |  |
| `order_id` | uuid | no |  |  |  |
| `account` | text | no |  |  |  |
| `delta_minor` | bigint | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((account = ANY (ARRAY['brand_deposit'::text, 'escrow_hold'::text, 'escrow_awaiting_claim'::text, 'platform_commission'::text, 'tax_withheld'::text, 'creator_payable'::text, 'payable_awaiting_claim'::text, 'payout_disbursed'::text, 'brand_refund'::text])))`
- Check: `CHECK ((delta_minor <> 0))`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (posting_id) REFERENCES escrow.ledger_postings(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.ledger_postings`

RLS: on (forced), 2 policies · indexes: 4 · triggers: ledger_postings_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `idempotency_key` | text | no |  |  |  |
| `external_ref` | text | yes |  |  |  |
| `created_by_staff_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(external_ref) >= 3) AND (char_length(external_ref) <= 200)))`
- Check: `CHECK (((char_length(idempotency_key) >= 8) AND (char_length(idempotency_key) <= 200)))`
- Check: `CHECK (((kind <> ALL (ARRAY['deposit'::text, 'payout'::text, 'refund'::text])) OR (external_ref IS NOT NULL)))`
- Check: `CHECK ((kind = ANY (ARRAY['deposit'::text, 'hold_for_claim'::text, 'claim_resolved'::text, 'release'::text, 'hold_payable'::text, 'payable_resolved'::text, 'payout'::text, 'refund'::text])))`
- Foreign key: `FOREIGN KEY (created_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (idempotency_key)`

## `escrow.orders`

RLS: on (forced), 2 policies · indexes: 3 · triggers: orders_guard, orders_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `brand_workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `currency` | text | no | `'PKR'::text` |  |  |
| `gross_minor` | bigint | no |  |  |  |
| `commission_bps` | integer | no |  |  |  |
| `tax_bps` | integer | no |  |  |  |
| `commission_minor` | bigint | no |  |  |  |
| `tax_minor` | bigint | no |  |  |  |
| `net_minor` | bigint | no |  |  |  |
| `contract_snapshot` | jsonb | no |  |  |  |
| `status` | text | no | `'draft'::text` |  |  |
| `revisions_allowed` | integer | no | `1` |  |  |
| `revisions_used` | integer | no | `0` |  |  |
| `delivered_at` | timestamp with time zone | yes |  |  |  |
| `auto_complete_at` | timestamp with time zone | yes |  |  |  |
| `clearance_at` | timestamp with time zone | yes |  |  |  |
| `claim_expires_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((commission_bps >= 0) AND (commission_bps <= 5000)))`
- Check: `CHECK (((gross_minor > 0) AND (gross_minor <= '100000000000'::bigint)))`
- Check: `CHECK (((jsonb_typeof(contract_snapshot) = 'object'::text) AND (octet_length((contract_snapshot)::text) <= 100000)))`
- Check: `CHECK (((revisions_allowed >= 0) AND (revisions_allowed <= 10)))`
- Check: `CHECK (((tax_bps >= 0) AND (tax_bps <= 5000)))`
- Check: `CHECK ((commission_minor >= 0))`
- Check: `CHECK ((currency = 'PKR'::text))`
- Check: `CHECK ((gross_minor = ((commission_minor + tax_minor) + net_minor)))`
- Check: `CHECK ((net_minor >= 0))`
- Check: `CHECK ((revisions_used <= revisions_allowed))`
- Check: `CHECK ((revisions_used >= 0))`
- Check: `CHECK ((status = ANY (ARRAY['draft'::text, 'offer_sent'::text, 'awaiting_deposit'::text, 'funded'::text, 'funded_awaiting_claim'::text, 'expired_unclaimed'::text, 'in_progress'::text, 'delivered'::text, 'revision_requested'::text, 'completed'::text, 'completed_payout_on_hold'::text, 'clearing'::text, 'payout_queued'::text, 'paid'::text, 'disputed'::text, 'refunded'::text, 'cancelled'::text])))`
- Check: `CHECK ((tax_minor >= 0))`
- Foreign key: `FOREIGN KEY (brand_workspace_id) REFERENCES wp.workspaces(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.payout_methods`

RLS: on (forced), 1 policies · indexes: 2 · triggers: payout_methods_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_account_id` | uuid | no |  |  |  |
| `rail` | text | no |  |  |  |
| `account_identifier_enc` | bytea | no |  | review |  |
| `identifier_last4` | text | no |  |  |  |
| `account_title` | text | no |  |  |  |
| `verified_at` | timestamp with time zone | yes |  |  |  |
| `verified_by_staff_id` | uuid | yes |  |  |  |
| `cooldown_until` | timestamp with time zone | no |  |  |  |
| `revoked_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(account_title) >= 2) AND (char_length(account_title) <= 120)))`
- Check: `CHECK (((octet_length(account_identifier_enc) >= 16) AND (octet_length(account_identifier_enc) <= 512)))`
- Check: `CHECK (((verified_at IS NULL) = (verified_by_staff_id IS NULL)))`
- Check: `CHECK ((identifier_last4 ~ '^[0-9A-Za-z]{2,4}$'::text))`
- Check: `CHECK ((rail = ANY (ARRAY['raast'::text, 'ibft'::text, 'jazzcash'::text, 'easypaisa'::text, 'nayapay'::text])))`
- Foreign key: `FOREIGN KEY (creator_account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (verified_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.payouts`

RLS: on (forced), 1 policies · indexes: 2 · triggers: payouts_guard, payouts_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `payout_method_id` | uuid | no |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `status` | text | no | `'queued'::text` |  |  |
| `transfer_reference` | text | yes |  |  |  |
| `confirmed_by_staff_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(transfer_reference) >= 3) AND (char_length(transfer_reference) <= 200)))`
- Check: `CHECK (((status <> 'sent'::text) OR ((transfer_reference IS NOT NULL) AND (confirmed_by_staff_id IS NOT NULL))))`
- Check: `CHECK ((amount_minor > 0))`
- Check: `CHECK ((status = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text])))`
- Foreign key: `FOREIGN KEY (confirmed_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (payout_method_id) REFERENCES escrow.payout_methods(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (order_id)`

## `escrow.policy_settings`

RLS: on (forced), 1 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | smallint | no | `1` |  |  |
| `creator_commission_bps` | integer | yes |  |  |  |
| `tax_withholding_bps` | integer | no | `0` |  |  |
| `auto_release_hours` | integer | no | `72` |  |  |
| `clearance_window_hours` | integer | no | `72` |  |  |
| `unclaimed_expiry_days` | integer | no | `14` |  |  |
| `payout_method_cooldown_hours` | integer | no | `72` |  |  |
| `pilot_payment_mode` | text | no | `'manual_verified'::text` |  |  |
| `updated_by_staff_id` | uuid | yes |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((auto_release_hours >= 48) AND (auto_release_hours <= 168)))`
- Check: `CHECK (((clearance_window_hours >= 0) AND (clearance_window_hours <= 720)))`
- Check: `CHECK (((creator_commission_bps >= 0) AND (creator_commission_bps <= 5000)))`
- Check: `CHECK (((payout_method_cooldown_hours >= 24) AND (payout_method_cooldown_hours <= 336)))`
- Check: `CHECK (((tax_withholding_bps >= 0) AND (tax_withholding_bps <= 5000)))`
- Check: `CHECK (((unclaimed_expiry_days >= 1) AND (unclaimed_expiry_days <= 60)))`
- Check: `CHECK ((id = 1))`
- Check: `CHECK ((pilot_payment_mode = 'manual_verified'::text))`
- Foreign key: `FOREIGN KEY (updated_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
