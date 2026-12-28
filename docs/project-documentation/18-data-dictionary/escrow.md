# Data dictionary: `escrow` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0162_custom_offers_and_review_replies.sql`), commit `d0cd45b`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `escrow.custom_offers`

RLS: on (forced), 1 policies · indexes: 5 · triggers: custom_offers_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `approach_id` | uuid | no |  |  |  |
| `brand_workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `created_by_user_id` | uuid | no |  |  |  |
| `title` | text | no |  |  |  |
| `brief` | text | no | `''::text` |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `currency` | text | no | `'PKR'::text` |  |  |
| `due_days` | integer | no |  |  |  |
| `revisions_allowed` | integer | no | `1` |  |  |
| `status` | text | no | `'sent'::text` |  |  |
| `order_id` | uuid | yes |  |  |  |
| `decided_by_user_id` | uuid | yes |  |  |  |
| `decided_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((amount_minor > 0) AND (amount_minor <= '1000000000000'::bigint)))`
- Check: `CHECK (((char_length(title) >= 3) AND (char_length(title) <= 200)))`
- Check: `CHECK (((due_days >= 1) AND (due_days <= 365)))`
- Check: `CHECK (((revisions_allowed >= 0) AND (revisions_allowed <= 10)))`
- Check: `CHECK (((status = 'accepted'::text) = (order_id IS NOT NULL)))`
- Check: `CHECK (((status = 'sent'::text) = (decided_at IS NULL)))`
- Check: `CHECK ((char_length(brief) <= 4000))`
- Check: `CHECK ((currency = 'PKR'::text))`
- Check: `CHECK ((status = ANY (ARRAY['sent'::text, 'withdrawn'::text, 'declined'::text, 'accepted'::text])))`
- Foreign key: `FOREIGN KEY (approach_id) REFERENCES wp.approaches(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (brand_workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (created_by_user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (decided_by_user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (order_id)`

## `escrow.deposit_submissions`

RLS: on (forced), 1 policies · indexes: 3 · triggers: deposits_guard, deposits_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `submitted_by_user_id` | uuid | no |  |  |  |
| `transfer_reference` | text | no |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `receipt` | bytea | no |  |  |  |
| `receipt_type` | text | no |  |  |  |
| `status` | text | no | `'submitted'::text` |  |  |
| `reviewed_by_staff_id` | uuid | yes |  |  |  |
| `reviewed_at` | timestamp with time zone | yes |  |  |  |
| `review_note` | text | yes |  |  |  |
| `posting_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(review_note) >= 3) AND (char_length(review_note) <= 1000)))`
- Check: `CHECK (((char_length(transfer_reference) >= 3) AND (char_length(transfer_reference) <= 200)))`
- Check: `CHECK (((octet_length(receipt) >= 1) AND (octet_length(receipt) <= 2621440)))`
- Check: `CHECK (((reviewed_at IS NULL) = (reviewed_by_staff_id IS NULL)))`
- Check: `CHECK (((status <> 'verified'::text) OR (posting_id IS NOT NULL)))`
- Check: `CHECK (((status = 'submitted'::text) = (reviewed_at IS NULL)))`
- Check: `CHECK ((amount_minor > 0))`
- Check: `CHECK ((receipt_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['submitted'::text, 'verified'::text, 'rejected'::text])))`
- Check: `CHECK ((transfer_reference ~ '^[A-Za-z0-9 ._/#:-]+$'::text)) NOT VALID`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (posting_id) REFERENCES escrow.ledger_postings(id)`
- Foreign key: `FOREIGN KEY (reviewed_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (submitted_by_user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`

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
- Check: `CHECK ((external_ref ~ '^[A-Z0-9]{3,200}$'::text)) NOT VALID`
- Check: `CHECK ((kind = ANY (ARRAY['deposit'::text, 'hold_for_claim'::text, 'claim_resolved'::text, 'release'::text, 'hold_payable'::text, 'payable_resolved'::text, 'payout'::text, 'refund'::text])))`
- Foreign key: `FOREIGN KEY (created_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (idempotency_key)`

## `escrow.order_change_requests`

RLS: on (forced), 1 policies · indexes: 2 · triggers: change_requests_guard, change_requests_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `requested_by_role` | text | no |  |  |  |
| `requested_by_user_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `description` | text | no |  |  |  |
| `new_due_at` | timestamp with time zone | yes |  |  |  |
| `extra_amount_minor` | bigint | no | `0` |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `responded_by_user_id` | uuid | yes |  |  |  |
| `responded_at` | timestamp with time zone | yes |  |  |  |
| `funding_order_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(description) >= 3) AND (char_length(description) <= 2000)))`
- Check: `CHECK (((extra_amount_minor >= 0) AND (extra_amount_minor <= '100000000000'::bigint)))`
- Check: `CHECK (((funding_order_id IS NULL) OR (status = 'accepted'::text)))`
- Check: `CHECK (((kind <> 'deadline'::text) OR (new_due_at IS NOT NULL)))`
- Check: `CHECK (((kind <> 'price'::text) OR (extra_amount_minor > 0)))`
- Check: `CHECK (((status = 'pending'::text) = (responded_at IS NULL)))`
- Check: `CHECK ((kind = ANY (ARRAY['scope'::text, 'deadline'::text, 'price'::text])))`
- Check: `CHECK ((requested_by_role = ANY (ARRAY['brand'::text, 'creator'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'withdrawn'::text])))`
- Foreign key: `FOREIGN KEY (funding_order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (requested_by_user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (responded_by_user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.order_deliverables`

RLS: on (forced), 1 policies · indexes: 2 · triggers: deliverables_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `milestone_id` | uuid | yes |  |  |  |
| `submitted_by_user_id` | uuid | no |  |  |  |
| `note` | text | no |  |  |  |
| `links` | _text | no | `'{}'::text[]` |  |  |
| `revision_round` | integer | no | `0` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(note) >= 1) AND (char_length(note) <= 4000)))`
- Check: `CHECK (((revision_round >= 0) AND (revision_round <= 10)))`
- Check: `CHECK ((cardinality(links) <= 10))`
- Foreign key: `FOREIGN KEY (milestone_id) REFERENCES escrow.order_milestones(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (submitted_by_user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.order_disputes`

RLS: on (forced), 1 policies · indexes: 2 · triggers: disputes_guard, disputes_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `opened_by_role` | text | no |  |  |  |
| `opened_by_user_id` | uuid | no |  |  |  |
| `reason` | text | no |  |  |  |
| `details` | text | no |  |  |  |
| `order_status_before` | text | no |  |  |  |
| `status` | text | no | `'open'::text` |  |  |
| `resolution` | text | yes |  |  |  |
| `creator_share_minor` | bigint | yes |  |  |  |
| `refund_reference` | text | yes |  |  |  |
| `resolution_note` | text | yes |  |  |  |
| `resolved_by_staff_id` | uuid | yes |  |  |  |
| `resolved_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(details) >= 10) AND (char_length(details) <= 4000)))`
- Check: `CHECK (((char_length(refund_reference) >= 3) AND (char_length(refund_reference) <= 200)))`
- Check: `CHECK (((char_length(resolution_note) >= 3) AND (char_length(resolution_note) <= 2000)))`
- Check: `CHECK (((resolution IS DISTINCT FROM 'split'::text) OR (creator_share_minor > 0)))`
- Check: `CHECK (((resolution IS NULL) OR (resolution = 'full_release'::text) OR (refund_reference IS NOT NULL)))`
- Check: `CHECK (((status = 'resolved'::text) = ((resolution IS NOT NULL) AND (resolved_by_staff_id IS NOT NULL) AND (resolved_at IS NOT NULL) AND (resolution_note IS NOT NULL))))`
- Check: `CHECK ((creator_share_minor >= 0))`
- Check: `CHECK ((opened_by_role = ANY (ARRAY['brand'::text, 'creator'::text])))`
- Check: `CHECK ((reason = ANY (ARRAY['not_delivered'::text, 'not_as_agreed'::text, 'late'::text, 'payment'::text, 'other'::text])))`
- Check: `CHECK ((refund_reference ~ '^[A-Za-z0-9 ._/#:-]+$'::text)) NOT VALID`
- Check: `CHECK ((resolution = ANY (ARRAY['full_release'::text, 'full_refund'::text, 'split'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text])))`
- Foreign key: `FOREIGN KEY (opened_by_user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (resolved_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.order_events`

RLS: on (forced), 1 policies · indexes: 2 · triggers: order_events_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `order_id` | uuid | no |  |  |  |
| `actor` | text | no |  |  |  |
| `actor_id` | uuid | yes |  |  |  |
| `kind` | text | no |  |  |  |
| `body` | text | yes |  |  |  |
| `detail` | jsonb | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((actor = 'system'::text) OR (actor_id IS NOT NULL)))`
- Check: `CHECK (((detail IS NULL) OR ((jsonb_typeof(detail) = 'object'::text) AND (octet_length((detail)::text) <= 8000))))`
- Check: `CHECK ((actor = ANY (ARRAY['brand'::text, 'creator'::text, 'staff'::text, 'system'::text])))`
- Check: `CHECK ((char_length(body) <= 4000))`
- Check: `CHECK ((kind ~ '^[a-z_]{2,60}$'::text))`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.order_invoices`

RLS: on (forced), 1 policies · indexes: 3 · triggers: order_invoices_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `number` | text | no | `('MUSHIN-ESC-'::text \|\| lpad((nextval('escrow.invoice_seq…` |  |  |
| `kind` | text | no |  |  |  |
| `lines` | jsonb | no |  |  |  |
| `total_minor` | bigint | no |  |  |  |
| `currency` | text | no | `'PKR'::text` |  |  |
| `issued_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((jsonb_typeof(lines) = 'array'::text) AND (octet_length((lines)::text) <= 8000)))`
- Check: `CHECK ((currency = 'PKR'::text))`
- Check: `CHECK ((kind = ANY (ARRAY['deposit_receipt'::text, 'commission_invoice'::text, 'creator_statement'::text])))`
- Check: `CHECK ((total_minor >= 0))`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (number)`
- Unique: `UNIQUE (order_id, kind)`

## `escrow.order_milestones`

RLS: on (forced), 1 policies · indexes: 2 · triggers: milestones_guard, milestones_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `position` | smallint | no |  |  |  |
| `title` | text | no |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `due_at` | timestamp with time zone | yes |  |  |  |
| `status` | text | no | `'open'::text` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((("position" >= 0) AND ("position" <= 19)))`
- Check: `CHECK (((char_length(title) >= 2) AND (char_length(title) <= 160)))`
- Check: `CHECK ((amount_minor > 0))`
- Check: `CHECK ((status = ANY (ARRAY['open'::text, 'delivered'::text, 'approved'::text])))`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (order_id, "position")`

## `escrow.order_reviews`

RLS: on (forced), 1 policies · indexes: 2 · triggers: reviews_guard, reviews_no_delete

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `order_id` | uuid | no |  |  |  |
| `reviewer_role` | text | no |  |  |  |
| `reviewer_user_id` | uuid | no |  |  |  |
| `rating` | smallint | no |  |  |  |
| `comment` | text | no | `''::text` |  |  |
| `status` | text | no | `'visible'::text` |  |  |
| `moderated_by_staff_id` | uuid | yes |  |  |  |
| `moderated_at` | timestamp with time zone | yes |  |  |  |
| `moderation_reason` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `reply` | text | yes |  |  |  |
| `replied_at` | timestamp with time zone | yes |  |  |  |
| `replied_by_user_id` | uuid | yes |  |  |  |

- Check: `CHECK ((((reply IS NULL) = (replied_at IS NULL)) AND ((reply IS NULL) = (replied_by_user_id IS NULL))))`
- Check: `CHECK (((char_length(moderation_reason) >= 3) AND (char_length(moderation_reason) <= 500)))`
- Check: `CHECK (((char_length(reply) >= 1) AND (char_length(reply) <= 1000)))`
- Check: `CHECK (((moderated_at IS NULL) = (moderated_by_staff_id IS NULL)))`
- Check: `CHECK (((rating >= 1) AND (rating <= 5)))`
- Check: `CHECK (((reply IS NULL) OR (reviewer_role = 'brand'::text)))`
- Check: `CHECK ((char_length(comment) <= 2000))`
- Check: `CHECK ((reviewer_role = ANY (ARRAY['brand'::text, 'creator'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['visible'::text, 'hidden'::text])))`
- Foreign key: `FOREIGN KEY (moderated_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (replied_by_user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (reviewer_user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (order_id, reviewer_role)`

## `escrow.orders`

RLS: on (forced), 2 policies · indexes: 4 · triggers: orders_guard, orders_no_delete, orders_terms_guard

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
| `creator_accepted_at` | timestamp with time zone | yes |  |  |  |
| `parent_order_id` | uuid | yes |  |  |  |
| `refund_requested_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((commission_bps >= 0) AND (commission_bps <= 5000)))`
- Check: `CHECK (((gross_minor > 0) AND (gross_minor <= '100000000000'::bigint)))`
- Check: `CHECK (((jsonb_typeof(contract_snapshot) = 'object'::text) AND (octet_length((contract_snapshot)::text) <= 100000)))`
- Check: `CHECK (((revisions_allowed >= 0) AND (revisions_allowed <= 10)))`
- Check: `CHECK (((tax_bps >= 0) AND (tax_bps <= 5000)))`
- Check: `CHECK ((commission_minor >= 0))`
- Check: `CHECK ((currency = 'PKR'::text))`
- Check: `CHECK ((gross_minor = ((commission_minor + tax_minor) + net_minor)))`
- Check: `CHECK ((net_minor >= 0))`
- Check: `CHECK ((parent_order_id IS DISTINCT FROM id))`
- Check: `CHECK ((revisions_used <= revisions_allowed))`
- Check: `CHECK ((revisions_used >= 0))`
- Check: `CHECK ((status = ANY (ARRAY['draft'::text, 'offer_sent'::text, 'awaiting_deposit'::text, 'funded'::text, 'funded_awaiting_claim'::text, 'expired_unclaimed'::text, 'in_progress'::text, 'delivered'::text, 'revision_requested'::text, 'completed'::text, 'completed_payout_on_hold'::text, 'clearing'::text, 'payout_queued'::text, 'paid'::text, 'disputed'::text, 'refunded'::text, 'cancelled'::text])))`
- Check: `CHECK ((tax_minor >= 0))`
- Foreign key: `FOREIGN KEY (brand_workspace_id) REFERENCES wp.workspaces(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (parent_order_id) REFERENCES escrow.orders(id)`
- Primary key: `PRIMARY KEY (id)`

## `escrow.payout_method_events`

RLS: on (forced), 1 policies · indexes: 2 · triggers: payout_method_events_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_account_id` | uuid | no |  |  |  |
| `payout_method_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `recipient_hash` | text | yes |  |  |  |
| `delivery` | text | no | `'logged_only'::text` |  |  |
| `staff_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((delivery = 'logged_only'::text))`
- Check: `CHECK ((kind = ANY (ARRAY['added'::text, 'verified'::text, 'revoked'::text])))`
- Check: `CHECK ((recipient_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (creator_account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (payout_method_id) REFERENCES escrow.payout_methods(id)`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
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
| `receipt` | bytea | yes |  |  |  |
| `receipt_type` | text | yes |  |  |  |

- Check: `CHECK (((char_length(transfer_reference) >= 3) AND (char_length(transfer_reference) <= 200)))`
- Check: `CHECK (((receipt IS NULL) = (receipt_type IS NULL)))`
- Check: `CHECK (((receipt IS NULL) OR ((octet_length(receipt) >= 1) AND (octet_length(receipt) <= 2621440))))`
- Check: `CHECK (((status <> 'sent'::text) OR ((transfer_reference IS NOT NULL) AND (confirmed_by_staff_id IS NOT NULL))))`
- Check: `CHECK ((amount_minor > 0))`
- Check: `CHECK ((receipt_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text])))`
- Check: `CHECK ((transfer_reference ~ '^[A-Za-z0-9 ._/#:-]+$'::text)) NOT VALID`
- Foreign key: `FOREIGN KEY (confirmed_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (order_id) REFERENCES escrow.orders(id)`
- Foreign key: `FOREIGN KEY (payout_method_id) REFERENCES escrow.payout_methods(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (order_id)`

## `escrow.policy_settings`

RLS: on (forced), 1 policies · indexes: 1 · triggers: policy_guard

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
| `refund_policy` | text | no | `'full_refund_before_start'::text` |  |  |
| `live_money_enabled` | boolean | no | `false` |  |  |
| `founder_confirmed_at` | timestamp with time zone | yes |  |  |  |
| `founder_confirmed_by_staff_id` | uuid | yes |  |  |  |

- Check: `CHECK (((NOT live_money_enabled) OR ((founder_confirmed_at IS NOT NULL) AND (creator_commission_bps IS NOT NULL))))`
- Check: `CHECK (((auto_release_hours >= 48) AND (auto_release_hours <= 168)))`
- Check: `CHECK (((clearance_window_hours >= 0) AND (clearance_window_hours <= 720)))`
- Check: `CHECK (((creator_commission_bps >= 0) AND (creator_commission_bps <= 5000)))`
- Check: `CHECK (((founder_confirmed_at IS NULL) = (founder_confirmed_by_staff_id IS NULL)))`
- Check: `CHECK (((payout_method_cooldown_hours >= 24) AND (payout_method_cooldown_hours <= 336)))`
- Check: `CHECK (((tax_withholding_bps >= 0) AND (tax_withholding_bps <= 5000)))`
- Check: `CHECK (((unclaimed_expiry_days >= 1) AND (unclaimed_expiry_days <= 60)))`
- Check: `CHECK ((id = 1))`
- Check: `CHECK ((pilot_payment_mode = 'manual_verified'::text))`
- Check: `CHECK ((refund_policy = 'full_refund_before_start'::text))`
- Foreign key: `FOREIGN KEY (founder_confirmed_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (updated_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
