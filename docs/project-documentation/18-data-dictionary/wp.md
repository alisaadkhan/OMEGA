# Data dictionary: `wp` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0162_custom_offers_and_review_replies.sql`), commit `d0cd45b`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `wp.account_opens`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `target_creator_id` | uuid | yes |  |  |  |
| `job_id` | uuid | yes |  |  |  |
| `credits` | integer | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((credits >= 0))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text])))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (workspace_id, creator_id, platform)`

## `wp.approach_files`

RLS: on (forced), 1 policies · indexes: 3 · triggers: approach_files_queue_file

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `uploaded_by` | uuid | no |  |  |  |
| `file_name` | text | no |  |  |  |
| `content_type` | text | no |  |  |  |
| `size_bytes` | integer | yes |  |  |  |
| `storage_key` | text | no |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `scan_detail` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `checked_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((char_length(file_name) >= 1) AND (char_length(file_name) <= 160)))`
- Check: `CHECK (((scan_detail IS NULL) OR (char_length(scan_detail) <= 300)))`
- Check: `CHECK (((size_bytes IS NULL) OR ((size_bytes >= 1) AND (size_bytes <= 5242880))))`
- Check: `CHECK ((content_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text, 'application/pdf'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'clean'::text, 'rejected'::text])))`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (storage_key)`

## `wp.approach_message_files`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `message_id` | uuid | no |  |  |  |
| `file_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |

- Foreign key: `FOREIGN KEY (file_id) REFERENCES wp.approach_files(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (message_id) REFERENCES wp.approach_messages(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (message_id, file_id)`

## `wp.approach_messages`

RLS: on (forced), 1 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `approach_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `direction` | text | no |  |  |  |
| `sent_by` | uuid | yes |  |  |  |
| `body` | text | no |  |  |  |
| `status` | text | no |  |  |  |
| `failure_reason` | text | yes |  |  |  |
| `provider_message_id` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(body) >= 1) AND (length(body) <= 20000)))`
- Check: `CHECK ((direction = ANY (ARRAY['out'::text, 'in'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['requested'::text, 'sent'::text, 'failed'::text, 'received'::text])))`
- Foreign key: `FOREIGN KEY (approach_id) REFERENCES wp.approaches(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (sent_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (provider_message_id)`

## `wp.approaches`

RLS: on (forced), 1 policies · indexes: 5

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `reply_token` | text | no |  | review |  |
| `subject` | text | no |  |  |  |
| `status` | text | no | `'open'::text` |  |  |
| `last_message_at` | timestamp with time zone | no | `now()` |  |  |
| `unread_replies` | integer | no | `0` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `campaign_id` | uuid | yes |  |  |  |

- Check: `CHECK (((length(subject) >= 1) AND (length(subject) <= 200)))`
- Check: `CHECK ((reply_token ~ '^[a-z0-9]{20,40}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])))`
- Check: `CHECK ((unread_replies >= 0))`
- Foreign key: `FOREIGN KEY (campaign_id) REFERENCES wp.campaigns(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (reply_token)`

## `wp.audience_jobs`

RLS: on (forced), 1 policies · indexes: 3 · triggers: audience_jobs_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `status` | text | no | `'queued'::text` |  |  |
| `outcome` | text | yes |  |  |  |
| `estimate_id` | uuid | yes |  |  |  |
| `attempts` | integer | no | `0` |  |  |
| `reservation_id` | uuid | yes |  |  |  |
| `cost` | integer | no |  |  |  |
| `credits_charged` | integer | no | `0` |  |  |
| `error_code` | text | yes |  |  |  |
| `error_message` | text | yes |  |  |  |
| `request_id` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `started_at` | timestamp with time zone | yes |  |  |  |
| `finished_at` | timestamp with time zone | yes |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((credits_charged >= 0) AND (credits_charged <= cost)))`
- Check: `CHECK (((error_code IS NULL) OR (error_code ~ '^[A-Z_]{1,40}$'::text)))`
- Check: `CHECK (((error_message IS NULL) OR (length(error_message) <= 300)))`
- Check: `CHECK (((status <> 'completed'::text) OR (outcome IS NOT NULL)))`
- Check: `CHECK ((attempts >= 0))`
- Check: `CHECK ((cost >= 0))`
- Check: `CHECK ((outcome = ANY (ARRAY['estimated'::text, 'insufficient'::text])))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'completed'::text, 'failed'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (estimate_id) REFERENCES gcp.audience_estimates(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (reservation_id) REFERENCES wp.credit_reservations(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.audience_views`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `month` | date | no |  |  |  |
| `viewed_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((EXTRACT(day FROM month) = (1)::numeric))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (viewed_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (workspace_id, creator_id, month)`

## `wp.campaign_creators`

RLS: on (forced), 1 policies · indexes: 3 · triggers: campaign_creators_quoted_fee, campaign_creators_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `campaign_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `stage` | text | no | `'identified'::text` |  |  |
| `outcome` | text | no | `'open'::text` |  |  |
| `content_status` | text | no | `'none'::text` |  |  |
| `priority` | text | no | `'med'::text` |  |  |
| `fee_minor` | bigint | yes |  |  |  |
| `fee_kind` | text | no | `'estimated'::text` |  |  |
| `due_date` | date | yes |  |  |  |
| `note` | text | no | `''::text` |  |  |
| `version` | integer | no | `1` |  |  |
| `added_by` | uuid | no |  |  |  |
| `added_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((fee_minor IS NULL) OR (fee_minor >= 0)))`
- Check: `CHECK ((content_status = ANY (ARRAY['none'::text, 'content_pending'::text, 'posted'::text, 'completed'::text])))`
- Check: `CHECK ((fee_kind = ANY (ARRAY['estimated'::text, 'quoted'::text, 'agreed'::text])))`
- Check: `CHECK ((length(note) <= 2000))`
- Check: `CHECK ((outcome = ANY (ARRAY['open'::text, 'declined'::text])))`
- Check: `CHECK ((priority = ANY (ARRAY['low'::text, 'med'::text, 'high'::text])))`
- Check: `CHECK ((stage = ANY (ARRAY['identified'::text, 'contacted'::text, 'negotiating'::text, 'confirmed'::text])))`
- Foreign key: `FOREIGN KEY (added_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (campaign_id) REFERENCES wp.campaigns(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (campaign_id, creator_id)`

## `wp.campaigns`

RLS: on (forced), 1 policies · indexes: 2 · triggers: campaigns_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `name` | text | no |  |  |  |
| `status` | text | no | `'draft'::text` |  |  |
| `platform` | text | yes |  |  |  |
| `client` | text | no | `''::text` |  |  |
| `objective` | text | no | `''::text` |  |  |
| `notes` | text | no | `''::text` |  |  |
| `budget_minor` | bigint | yes |  |  |  |
| `currency` | text | no | `'PKR'::text` |  |  |
| `start_date` | date | yes |  |  |  |
| `end_date` | date | yes |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `archived_at` | timestamp with time zone | yes |  |  |  |
| `notify_post_due` | boolean | no | `false` |  |  |

- Check: `CHECK (((budget_minor IS NULL) OR (budget_minor >= 0)))`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120)))`
- Check: `CHECK (((start_date IS NULL) OR (end_date IS NULL) OR (end_date >= start_date)))`
- Check: `CHECK (((status = 'archived'::text) = (archived_at IS NOT NULL)))`
- Check: `CHECK ((currency = 'PKR'::text))`
- Check: `CHECK ((length(client) <= 120))`
- Check: `CHECK ((length(notes) <= 4000))`
- Check: `CHECK ((length(objective) <= 1000))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'mixed'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'paused'::text, 'completed'::text, 'archived'::text])))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.catalog_search_charges`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `search_hash` | text | no |  |  |  |
| `reservation_id` | uuid | yes |  |  |  |
| `credits` | integer | no |  |  |  |
| `charged_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((credits >= 0))`
- Check: `CHECK ((search_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (reservation_id) REFERENCES wp.credit_reservations(id)`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.checkouts`

RLS: on (forced), 2 policies · indexes: 2 · triggers: checkouts_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `plan_id` | text | yes |  |  |  |
| `billing_interval` | text | yes |  |  |  |
| `topup_pack_id` | text | yes |  |  |  |
| `price_id` | text | no |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `currency` | character | no |  |  |  |
| `status` | text | no | `'open'::text` |  |  |
| `provider_checkout_id` | text | yes |  |  |  |
| `hosted_url` | text | yes |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((((kind = 'subscription'::text) AND (plan_id IS NOT NULL) AND (billing_interval IS NOT NULL) AND (topup_pack_id IS NULL)) OR ((kind = 'topup'::text) AND (topup_pack_id IS NOT NULL) AND (plan_id IS NULL) AND (billing_interval IS NULL))))`
- Check: `CHECK ((amount_minor >= 0))`
- Check: `CHECK ((billing_interval = ANY (ARRAY['month'::text, 'year'::text])))`
- Check: `CHECK ((kind = ANY (ARRAY['subscription'::text, 'topup'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['open'::text, 'paid'::text, 'failed'::text, 'expired'::text])))`
- Foreign key: `FOREIGN KEY (plan_id) REFERENCES platform.plans(id)`
- Foreign key: `FOREIGN KEY (topup_pack_id) REFERENCES platform.topup_packs(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (id)`

## `wp.contact_feedback`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `correct` | boolean | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `resolved_at` | timestamp with time zone | yes |  |  |  |

- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (workspace_id, creator_id)`

## `wp.contact_reveals`

RLS: on (forced), 1 policies · indexes: 2 · triggers: contact_reveals_minor_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `revealed_by` | uuid | no |  |  |  |
| `ledger_reservation_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (revealed_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (workspace_id, creator_id)`

## `wp.creator_import_rows`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `import_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `row_no` | integer | no |  |  |  |
| `input_url` | text | no |  |  |  |
| `canonical_url` | text | yes |  |  |  |
| `platform` | text | yes |  |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `status` | text | no |  |  |  |
| `problem` | text | yes |  |  |  |
| `declared_niche` | text | yes |  |  |  |
| `declared_country` | character | yes |  |  |  |
| `contact_id` | uuid | yes |  |  |  |

- Check: `CHECK (((declared_country IS NULL) OR (declared_country ~ '^[A-Z]{2}$'::text)))`
- Check: `CHECK (((declared_niche IS NULL) OR (length(declared_niche) <= 60)))`
- Check: `CHECK (((platform IS NULL) OR (platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text]))))`
- Check: `CHECK (((problem IS NULL) OR (length(problem) <= 200)))`
- Check: `CHECK ((length(input_url) <= 300))`
- Check: `CHECK ((row_no >= 1))`
- Check: `CHECK ((status = ANY (ARRAY['matched'::text, 'not_in_catalogue'::text, 'invalid'::text, 'duplicate'::text])))`
- Foreign key: `FOREIGN KEY (import_id) REFERENCES wp.creator_imports(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (import_id, row_no)`

## `wp.creator_imports`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `idempotency_key` | text | no |  |  |  |
| `source` | text | no |  |  |  |
| `reviewed_on` | date | yes |  |  |  |
| `file_name` | text | yes |  |  |  |
| `rows_total` | integer | no | `0` |  |  |
| `rows_matched` | integer | no | `0` |  |  |
| `rows_not_in_catalogue` | integer | no | `0` |  |  |
| `rows_invalid` | integer | no | `0` |  |  |
| `rows_duplicate` | integer | no | `0` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((file_name IS NULL) OR (length(file_name) <= 200)))`
- Check: `CHECK (((length(idempotency_key) >= 8) AND (length(idempotency_key) <= 200)))`
- Check: `CHECK (((length(source) >= 1) AND (length(source) <= 200)))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (workspace_id, idempotency_key)`

## `wp.creator_profile_reviews`

RLS: on (forced), 1 policies · indexes: 5 · triggers: creator_profile_reviews_auto_hide, staff_notify_report

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `submitted_by` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | yes |  |  |  |
| `source_mode` | text | no |  |  |  |
| `verdict` | text | no |  |  |  |
| `reason` | text | yes |  |  |  |
| `note` | text | yes |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `resolved_by_staff_id` | uuid | yes |  |  |  |
| `resolved_at` | timestamp with time zone | yes |  |  |  |
| `resolution` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((note IS NULL) OR (char_length(note) <= 500)))`
- Check: `CHECK (((platform IS NULL) OR (platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text]))))`
- Check: `CHECK (((reason IS NULL) OR (reason = ANY (ARRAY['not_individual_creator'::text, 'wrong_location'::text, 'wrong_niche'::text, 'broken_profile'::text, 'other'::text]))))`
- Check: `CHECK (((resolution IS NULL) OR (char_length(resolution) <= 500)))`
- Check: `CHECK (((status = 'pending'::text) = (resolved_at IS NULL)))`
- Check: `CHECK (((verdict = 'invalid'::text) = (reason IS NOT NULL)))`
- Check: `CHECK ((source_mode = ANY (ARRAY['db_search'::text, 'live_discovery'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'resolved'::text, 'dismissed'::text])))`
- Check: `CHECK ((verdict = ANY (ARRAY['valid'::text, 'invalid'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (resolved_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (submitted_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.creator_profile_views`

RLS: on (forced), 1 policies · indexes: 5

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `viewed_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.creator_uploads`

RLS: on (forced), 1 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `input` | text | no |  |  |  |
| `platform` | text | no |  |  |  |
| `canonical_url` | text | no |  |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `job_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(input) >= 1) AND (char_length(input) <= 300)))`
- Check: `CHECK ((char_length(canonical_url) <= 500))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (job_id) REFERENCES wp.discovery_jobs(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (workspace_id, canonical_url)`

## `wp.credit_ledger`

RLS: on (forced), 2 policies · indexes: 5 · triggers: credit_ledger_keep, credit_ledger_notify

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `amount` | integer | no |  |  |  |
| `kind` | text | no |  |  |  |
| `action` | text | yes |  |  |  |
| `lot_id` | uuid | yes |  |  |  |
| `reservation_id` | uuid | yes |  |  |  |
| `source_ref` | text | yes |  |  |  |
| `actor_user_id` | uuid | yes |  |  |  |
| `actor_staff_id` | uuid | yes |  |  |  |
| `note` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((((kind = ANY (ARRAY['grant'::text, 'reserve'::text, 'release'::text])) AND (amount > 0)) OR ((kind = ANY (ARRAY['spend'::text, 'expire'::text])) AND (amount < 0)) OR ((kind = ANY (ARRAY['refund'::text, 'adjust'::text])) AND (amount <> 0))))`
- Check: `CHECK (((kind <> ALL (ARRAY['grant'::text, 'spend'::text, 'expire'::text])) OR (lot_id IS NOT NULL)))`
- Check: `CHECK (((kind <> ALL (ARRAY['reserve'::text, 'release'::text])) OR (lot_id IS NULL)))`
- Check: `CHECK ((action = ANY (ARRAY['search_existing'::text, 'find_new'::text, 'live_creator'::text, 'reveal_contact'::text, 'refresh_data'::text, 'refresh_tiktok'::text, 'audience_estimate'::text, 'upload_creator'::text, 'open_account_small'::text, 'open_account_medium'::text, 'open_account_large'::text, 'approach_small'::text, 'approach_medium'::text, 'approach_large'::text, 'approach_xlarge'::text])))`
- Check: `CHECK ((kind = ANY (ARRAY['grant'::text, 'spend'::text, 'refund'::text, 'expire'::text, 'adjust'::text, 'reserve'::text, 'release'::text])))`
- Foreign key: `FOREIGN KEY (lot_id) REFERENCES wp.credit_lots(id)`
- Foreign key: `FOREIGN KEY (reservation_id) REFERENCES wp.credit_reservations(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (id)`

## `wp.credit_lots`

RLS: on (forced), 2 policies · indexes: 5 · triggers: credit_lots_guard_app, credit_lots_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `source` | text | no |  |  |  |
| `amount` | integer | no |  |  |  |
| `remaining` | integer | no |  |  |  |
| `expires_at` | timestamp with time zone | yes |  |  |  |
| `payment_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `period` | text | yes |  |  |  |

- Check: `CHECK ((((source = 'testing'::text) = (period IS NOT NULL)) AND ((period IS NULL) OR (period ~ '^[0-9]{4}-(0[1-9]\|1[0-2])$'::text))))`
- Check: `CHECK (((expires_at IS NOT NULL) OR (source = 'topup'::text)))`
- Check: `CHECK (((remaining >= 0) AND (remaining <= amount)))`
- Check: `CHECK (((source <> 'topup'::text) OR (expires_at IS NULL) OR (remaining = 0)))`
- Check: `CHECK ((amount > 0))`
- Check: `CHECK ((source = ANY (ARRAY['trial'::text, 'monthly'::text, 'topup'::text, 'adjustment'::text, 'testing'::text])))`
- Foreign key: `FOREIGN KEY (payment_id) REFERENCES wp.payments(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (id)`

## `wp.credit_reservations`

RLS: on (forced), 2 policies · indexes: 2 · triggers: credit_reservations_guard_app, credit_reservations_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `amount` | integer | no |  |  |  |
| `action` | text | no |  |  |  |
| `confirmed_cost` | integer | no |  |  |  |
| `status` | text | no |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `ref_type` | text | no |  |  |  |
| `ref_id` | text | no |  |  |  |
| `committed_at` | timestamp with time zone | yes |  |  |  |
| `released_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `spend_scope` | text | no | `'all'::text` |  |  |

- Check: `CHECK ((action = ANY (ARRAY['search_existing'::text, 'find_new'::text, 'live_creator'::text, 'reveal_contact'::text, 'refresh_data'::text, 'refresh_tiktok'::text, 'audience_estimate'::text, 'upload_creator'::text, 'open_account_small'::text, 'open_account_medium'::text, 'open_account_large'::text, 'approach_small'::text, 'approach_medium'::text, 'approach_large'::text, 'approach_xlarge'::text])))`
- Check: `CHECK ((amount > 0))`
- Check: `CHECK ((confirmed_cost >= 0))`
- Check: `CHECK ((spend_scope = ANY (ARRAY['all'::text, 'topup_only'::text, 'testing_only'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['held'::text, 'committed'::text, 'released'::text, 'expired'::text])))`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (id)`

## `wp.data_export_downloads`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `export_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `downloaded_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (export_id) REFERENCES wp.data_exports(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.data_exports`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `row_count` | integer | no |  |  |  |
| `content` | text | yes |  |  |  |
| `byte_size` | integer | no |  |  |  |
| `downloads` | integer | no | `0` |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `purged_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `scope_id` | uuid | yes |  |  |  |
| `scope_name` | text | yes |  |  |  |

- Check: `CHECK (((content IS NULL) = (purged_at IS NOT NULL)))`
- Check: `CHECK (((scope_name IS NULL) OR (char_length(scope_name) <= 200)))`
- Check: `CHECK ((byte_size >= 0))`
- Check: `CHECK ((downloads >= 0))`
- Check: `CHECK ((kind = ANY (ARRAY['lists'::text, 'campaigns'::text])))`
- Check: `CHECK ((row_count >= 0))`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.discovery_candidates`

RLS: on (forced), 1 policies · indexes: 6

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `job_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `candidate_key` | text | no |  |  |  |
| `source_url` | text | no |  |  |  |
| `canonical_url` | text | yes |  |  |  |
| `handle` | text | yes |  |  |  |
| `query` | text | yes |  |  |  |
| `round` | smallint | yes |  |  |  |
| `position` | smallint | yes |  |  |  |
| `occurrences` | smallint | no | `1` |  |  |
| `stage` | text | no |  |  |  |
| `decision` | text | no |  |  |  |
| `reason` | text | yes |  |  |  |
| `detail` | jsonb | no | `'{}'::jsonb` |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((("position" IS NULL) OR (("position" >= 1) AND ("position" <= 100))))`
- Check: `CHECK (((canonical_url IS NULL) OR (length(canonical_url) <= 500)))`
- Check: `CHECK (((handle IS NULL) OR (length(handle) <= 100)))`
- Check: `CHECK (((length(candidate_key) >= 1) AND (length(candidate_key) <= 500)))`
- Check: `CHECK (((length(source_url) >= 1) AND (length(source_url) <= 500)))`
- Check: `CHECK (((query IS NULL) OR (length(query) <= 300)))`
- Check: `CHECK (((reason IS NULL) OR (reason ~ '^[a-z0-9_]{1,64}$'::text)))`
- Check: `CHECK (((round IS NULL) OR ((round >= 1) AND (round <= 9))))`
- Check: `CHECK ((decision = ANY (ARRAY['pending'::text, 'delivered'::text, 'rejected'::text, 'duplicate'::text, 'skipped'::text, 'not_extracted'::text, 'unreviewed'::text, 'unverified'::text, 'failed'::text])))`
- Check: `CHECK ((jsonb_typeof(detail) = 'object'::text))`
- Check: `CHECK ((occurrences >= 1))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))`
- Check: `CHECK ((stage = ANY (ARRAY['normalization'::text, 'dedupe'::text, 'cheap_gate'::text, 'relevance'::text, 'selection'::text, 'extraction'::text, 'verification'::text, 'fit'::text, 'delivery'::text])))`
- Foreign key: `FOREIGN KEY (job_id) REFERENCES wp.discovery_jobs(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (job_id, candidate_key)`

## `wp.discovery_estimates`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `search` | jsonb | no |  |  |  |
| `max_new` | integer | no |  |  |  |
| `search_hash` | text | no |  |  |  |
| `prices` | jsonb | no |  |  |  |
| `max_credits` | integer | no |  |  |  |
| `price_version` | text | no |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `consumed_at` | timestamp with time zone | yes |  |  |  |
| `job_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(price_version) >= 1) AND (length(price_version) <= 80)))`
- Check: `CHECK ((max_credits > 0))`
- Check: `CHECK ((max_new = ANY (ARRAY[5, 10, 15, 20])))`
- Check: `CHECK ((search_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (job_id) REFERENCES wp.discovery_jobs(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.discovery_jobs`

RLS: on (forced), 1 policies · indexes: 6 · triggers: discovery_jobs_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `input_url` | text | yes |  |  |  |
| `platform` | text | yes |  |  |  |
| `handle` | text | yes |  |  |  |
| `canonical_url` | text | yes |  |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `status` | text | no | `'queued'::text` |  |  |
| `step` | text | yes |  |  |  |
| `attempts` | integer | no | `0` |  |  |
| `reservation_id` | uuid | yes |  |  |  |
| `cost` | integer | no |  |  |  |
| `credits_charged` | integer | no | `0` |  |  |
| `outcome` | text | yes |  |  |  |
| `error_code` | text | yes |  |  |  |
| `error_message` | text | yes |  |  |  |
| `request_id` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `started_at` | timestamp with time zone | yes |  |  |  |
| `finished_at` | timestamp with time zone | yes |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `search` | jsonb | yes |  |  |  |
| `max_new` | integer | yes |  |  |  |
| `search_hash` | text | yes |  |  |  |
| `prices` | jsonb | yes |  |  |  |
| `found_count` | integer | no | `0` |  |  |
| `new_count` | integer | no | `0` |  |  |
| `known_count` | integer | no | `0` |  |  |
| `progress` | jsonb | no | `'{"afterDedupe": 0, "serpResultsSeen": 0, "snippetGatePass"…` |  |  |
| `cancel_requested_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((((kind = 'live'::text) AND (search IS NOT NULL) AND (max_new IS NOT NULL) AND (search_hash IS NOT NULL) AND (prices IS NOT NULL)) OR ((kind <> 'live'::text) AND (platform IS NOT NULL) AND (handle IS NOT NULL) AND (canonical_url IS NOT NULL))))`
- Check: `CHECK (((error_message IS NULL) OR (length(error_message) <= 300)))`
- Check: `CHECK (((input_url IS NULL) OR (length(input_url) <= 500)))`
- Check: `CHECK (((length(handle) >= 1) AND (length(handle) <= 101)))`
- Check: `CHECK (((outcome IS NULL) OR (outcome = ANY (ARRAY['created'::text, 'refreshed'::text, 'reused'::text, 'succeeded'::text, 'completed_empty'::text, 'insufficient'::text, 'partial'::text, 'failed'::text, 'canceled'::text, 'expired'::text]))))`
- Check: `CHECK (((search_hash IS NULL) OR (search_hash ~ '^[0-9a-f]{64}$'::text)))`
- Check: `CHECK ((attempts >= 0))`
- Check: `CHECK ((cost >= 0))`
- Check: `CHECK ((credits_charged >= 0))`
- Check: `CHECK ((found_count >= 0))`
- Check: `CHECK ((jsonb_typeof(progress) = 'object'::text))`
- Check: `CHECK ((kind = ANY (ARRAY['add_by_url'::text, 'refresh'::text, 'live'::text])))`
- Check: `CHECK ((known_count >= 0))`
- Check: `CHECK ((length(canonical_url) <= 500))`
- Check: `CHECK ((max_new = ANY (ARRAY[5, 10, 15, 20])))`
- Check: `CHECK ((new_count >= 0))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'completed'::text, 'failed'::text])))`
- Check: `CHECK ((step = ANY (ARRAY['searching'::text, 'filtering'::text, 'fetching'::text, 'archiving'::text, 'cleaning'::text, 'assessing'::text, 'saving'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (reservation_id) REFERENCES wp.credit_reservations(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.discovery_results`

RLS: on (forced), 1 policies · indexes: 5

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `job_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `seq` | integer | no |  |  |  |
| `rank` | integer | no | `0` |  |  |
| `fit_score` | smallint | no | `0` |  |  |
| `fit_label` | text | no | `'Needs review'::text` |  |  |
| `is_new` | boolean | no |  |  |  |
| `credits` | integer | no | `0` |  |  |
| `reason` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `campaign_fit` | jsonb | yes |  |  |  |

- Check: `CHECK (((campaign_fit IS NULL) OR (jsonb_typeof(campaign_fit) = 'object'::text)))`
- Check: `CHECK (((fit_score >= 0) AND (fit_score <= 100)))`
- Check: `CHECK (((reason IS NULL) OR (length(reason) <= 200)))`
- Check: `CHECK ((credits >= 0))`
- Check: `CHECK ((fit_label = ANY (ARRAY['Best match'::text, 'Strong match'::text, 'Possible match'::text, 'Needs review'::text])))`
- Check: `CHECK ((rank >= 0))`
- Check: `CHECK ((seq > 0))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (job_id) REFERENCES wp.discovery_jobs(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (job_id, creator_id)`
- Unique: `UNIQUE (job_id, seq)`

## `wp.entitlement_usage`

RLS: on (forced), 2 policies · indexes: 1 · triggers: entitlement_usage_guard_app, entitlement_usage_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `key` | text | no |  |  |  |
| `period_start` | date | no |  |  |  |
| `count` | integer | no | `0` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((count >= 0))`
- Check: `CHECK ((key = ANY (ARRAY['audience_views'::text, 'outreach_emails'::text, 'live_runs'::text, 'uploads'::text])))`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (workspace_id, key, period_start)`

## `wp.list_members`

RLS: on (forced), 1 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `list_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `note` | text | no | `''::text` |  |  |
| `added_by` | uuid | no |  |  |  |
| `added_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((length(note) <= 1000))`
- Foreign key: `FOREIGN KEY (added_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (list_id) REFERENCES wp.lists(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (list_id, creator_id)`

## `wp.lists`

RLS: on (forced), 1 policies · indexes: 3 · triggers: lists_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `name` | text | no |  |  |  |
| `description` | text | no | `''::text` |  |  |
| `favorite` | boolean | no | `false` |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))`
- Check: `CHECK ((length(description) <= 500))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.message_templates`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `name` | text | no |  |  |  |
| `body` | text | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(body) >= 20) AND (length(body) <= 5000)))`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.notifications`

RLS: on (forced), 1 policies · indexes: 5 · triggers: staff_notify_payment_failed

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `title` | text | no |  |  |  |
| `body` | text | no | `''::text` |  |  |
| `link` | text | yes |  |  |  |
| `source_key` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `read_at` | timestamp with time zone | yes |  |  |  |
| `email_status` | text | no | `'pending'::text` | review |  |
| `email_attempts` | smallint | no | `0` | review |  |
| `emailed_at` | timestamp with time zone | yes |  | review |  |

- Check: `CHECK (((char_length(source_key) >= 1) AND (char_length(source_key) <= 200)))`
- Check: `CHECK (((char_length(title) >= 1) AND (char_length(title) <= 160)))`
- Check: `CHECK (((link IS NULL) OR (link ~ '^#/dashboard(/[a-z0-9_-]+)*$'::text)))`
- Check: `CHECK ((char_length(body) <= 1000))`
- Check: `CHECK ((email_status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'skipped'::text, 'failed'::text])))`
- Check: `CHECK ((kind ~ '^[a-z_]{3,40}$'::text))`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (user_id, source_key)`

## `wp.outreach_emails`

RLS: on (forced), 1 policies · indexes: 6 · triggers: outreach_emails_notify, outreach_emails_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `campaign_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `contact_id` | uuid | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `idempotency_key` | text | no |  |  |  |
| `recipient_hash` | text | no |  |  |  |
| `recipient_masked` | text | no |  |  |  |
| `subject` | text | no |  |  |  |
| `body` | text | no |  |  |  |
| `mode` | text | no |  |  |  |
| `status` | text | no | `'requested'::text` |  |  |
| `provider_message_id` | text | yes |  |  |  |
| `failure_reason` | text | yes |  |  |  |
| `period_start` | timestamp with time zone | no |  |  |  |
| `status_at` | timestamp with time zone | no | `now()` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `contact_source` | text | no | `'creator_contact'::text` |  |  |

- Check: `CHECK (((length(body) >= 1) AND (length(body) <= 10000)))`
- Check: `CHECK (((length(idempotency_key) >= 8) AND (length(idempotency_key) <= 200)))`
- Check: `CHECK (((length(subject) >= 1) AND (length(subject) <= 200)))`
- Check: `CHECK ((contact_source = ANY (ARRAY['creator_contact'::text, 'workspace_contact'::text])))`
- Check: `CHECK ((mode = ANY (ARRAY['test'::text, 'resend'::text])))`
- Check: `CHECK ((recipient_hash ~ '^[0-9a-f]{64}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['requested'::text, 'accepted'::text, 'delivered'::text, 'bounced'::text, 'complained'::text, 'failed'::text])))`
- Foreign key: `FOREIGN KEY (campaign_id) REFERENCES wp.campaigns(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (provider_message_id)`
- Unique: `UNIQUE (workspace_id, idempotency_key)`

## `wp.outreach_events`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `campaign_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `channel` | text | no |  |  |  |
| `outcome` | text | no |  |  |  |
| `note` | text | no | `''::text` |  |  |
| `occurred_at` | timestamp with time zone | no | `now()` |  |  |
| `logged_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((channel = ANY (ARRAY['email'::text, 'phone'::text, 'whatsapp'::text, 'instagram'::text, 'tiktok'::text, 'youtube'::text, 'other'::text])))`
- Check: `CHECK ((length(note) <= 2000))`
- Check: `CHECK ((outcome = ANY (ARRAY['attempted'::text, 'replied'::text, 'no_response'::text, 'declined'::text, 'agreed'::text])))`
- Foreign key: `FOREIGN KEY (campaign_id, creator_id) REFERENCES wp.campaign_creators(campaign_id, creator_id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (logged_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.payment_adjustments`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `payment_id` | uuid | no |  |  |  |
| `provider_adjustment_id` | text | no |  |  |  |
| `action` | text | no |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `credits_removed` | integer | no |  |  |  |
| `credits_shortfall` | integer | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((action = ANY (ARRAY['refund'::text, 'chargeback'::text])))`
- Check: `CHECK ((amount_minor >= 0))`
- Check: `CHECK ((credits_removed >= 0))`
- Check: `CHECK ((credits_shortfall >= 0))`
- Foreign key: `FOREIGN KEY (payment_id) REFERENCES wp.payments(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (provider_adjustment_id)`

## `wp.payment_proofs`

RLS: on (forced), 1 policies · indexes: 4 · triggers: payment_proofs_staff_notify

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `submitted_by` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `plan_id` | text | yes |  |  |  |
| `billing_interval` | text | yes |  |  |  |
| `topup_pack_id` | text | yes |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `currency` | character | no |  |  |  |
| `payer_reference` | text | yes |  |  |  |
| `note` | text | yes |  |  |  |
| `image` | bytea | no |  |  |  |
| `image_type` | text | no |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `decided_by_staff_id` | uuid | yes |  |  |  |
| `decided_at` | timestamp with time zone | yes |  |  |  |
| `decision_note` | text | yes |  |  |  |
| `payment_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((((kind = 'subscription'::text) AND (plan_id IS NOT NULL) AND (billing_interval IS NOT NULL) AND (topup_pack_id IS NULL)) OR ((kind = 'topup'::text) AND (topup_pack_id IS NOT NULL) AND (plan_id IS NULL) AND (billing_interval IS NULL))))`
- Check: `CHECK (((decision_note IS NULL) OR (char_length(decision_note) <= 500)))`
- Check: `CHECK (((note IS NULL) OR ((char_length(note) >= 1) AND (char_length(note) <= 500))))`
- Check: `CHECK (((octet_length(image) >= 1) AND (octet_length(image) <= 2621440)))`
- Check: `CHECK (((payer_reference IS NULL) OR ((char_length(payer_reference) >= 1) AND (char_length(payer_reference) <= 100))))`
- Check: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check: `CHECK ((amount_minor > 0))`
- Check: `CHECK ((billing_interval = ANY (ARRAY['month'::text, 'year'::text])))`
- Check: `CHECK ((image_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text])))`
- Check: `CHECK ((kind = ANY (ARRAY['subscription'::text, 'topup'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))`
- Foreign key: `FOREIGN KEY (payment_id) REFERENCES wp.payments(id)`
- Foreign key: `FOREIGN KEY (plan_id) REFERENCES platform.plans(id)`
- Foreign key: `FOREIGN KEY (submitted_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (topup_pack_id) REFERENCES platform.topup_packs(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.payments`

RLS: on (forced), 1 policies · indexes: 4 · triggers: payments_notify, payments_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `paddle_transaction_id` | text | no |  |  |  |
| `kind` | text | no |  |  |  |
| `amount_minor` | bigint | no |  |  |  |
| `currency` | character | no |  |  |  |
| `status` | text | no |  |  |  |
| `invoice_url` | text | yes |  |  |  |
| `checkout_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `refunded_minor` | bigint | no | `0` |  |  |

- Check: `CHECK ((amount_minor >= 0))`
- Check: `CHECK ((kind = ANY (ARRAY['subscription'::text, 'topup'::text])))`
- Check: `CHECK ((refunded_minor >= 0))`
- Foreign key: `FOREIGN KEY (checkout_id) REFERENCES wp.checkouts(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (paddle_transaction_id)`

## `wp.product_reviews`

RLS: on (forced), 1 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `rating` | smallint | no |  |  |  |
| `comment` | text | yes |  |  |  |
| `page` | text | yes |  |  |  |
| `status` | text | no | `'new'::text` |  |  |
| `status_changed_by` | uuid | yes |  |  |  |
| `status_changed_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((comment IS NULL) OR (length(comment) <= 2000)))`
- Check: `CHECK (((page IS NULL) OR (page ~ '^[a-z0-9_-]{1,40}$'::text)))`
- Check: `CHECK (((rating >= 1) AND (rating <= 5)))`
- Check: `CHECK ((status = ANY (ARRAY['new'::text, 'reviewed'::text, 'archived'::text])))`
- Foreign key: `FOREIGN KEY (status_changed_by) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.saved_searches`

RLS: on (forced), 1 policies · indexes: 2 · triggers: saved_searches_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `name` | text | no |  |  |  |
| `query_text` | text | no | `''::text` |  |  |
| `filters` | jsonb | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(name) >= 1) AND (length(name) <= 80)))`
- Check: `CHECK ((jsonb_typeof(filters) = 'object'::text))`
- Check: `CHECK ((length(query_text) <= 300))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.search_events`

RLS: on (forced), 1 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `backend` | text | no |  |  |  |
| `results` | integer | no |  |  |  |
| `complete` | boolean | no |  |  |  |
| `charged` | boolean | no |  |  |  |
| `has_text` | boolean | no |  |  |  |
| `filter_count` | smallint | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `niches` | _text | yes |  |  |  |
| `platform` | text | yes |  |  |  |
| `min_followers` | integer | yes |  |  |  |
| `max_followers` | integer | yes |  |  |  |

- Check: `CHECK ((backend = ANY (ARRAY['postgres'::text, 'meilisearch'::text])))`
- Check: `CHECK ((filter_count >= 0))`
- Check: `CHECK ((results >= 0))`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.subscriptions`

RLS: on (forced), 1 policies · indexes: 2 · triggers: staff_notify_subscription, subscriptions_notify, subscriptions_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `plan_id` | text | yes |  |  |  |
| `billing_interval` | text | yes |  |  |  |
| `status` | text | no | `'trialing'::text` |  |  |
| `current_period_start` | timestamp with time zone | yes |  |  |  |
| `current_period_end` | timestamp with time zone | yes |  |  |  |
| `trial_ends_at` | timestamp with time zone | yes |  |  |  |
| `trial_ending_notified_at` | timestamp with time zone | yes |  |  |  |
| `next_credit_grant_at` | timestamp with time zone | yes |  |  |  |
| `paddle_subscription_id` | text | yes |  |  |  |
| `paddle_customer_id` | text | yes |  |  |  |
| `cancel_at_period_end` | boolean | no | `false` |  |  |
| `scheduled_plan_id` | text | yes |  |  |  |
| `scheduled_interval` | text | yes |  |  |  |
| `provider_event_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((scheduled_plan_id IS NULL) = (scheduled_interval IS NULL)))`
- Check: `CHECK ((billing_interval = ANY (ARRAY['month'::text, 'year'::text])))`
- Check: `CHECK ((scheduled_interval = ANY (ARRAY['month'::text, 'year'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['trialing'::text, 'active'::text, 'past_due'::text, 'canceled'::text, 'expired'::text])))`
- Foreign key: `FOREIGN KEY (plan_id) REFERENCES platform.plans(id)`
- Foreign key: `FOREIGN KEY (scheduled_plan_id) REFERENCES platform.plans(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE RESTRICT`
- Primary key: `PRIMARY KEY (workspace_id)`
- Unique: `UNIQUE (paddle_subscription_id)`

## `wp.support_access_requests`

RLS: on (forced), 2 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `staff_id` | uuid | no |  |  |  |
| `staff_name` | text | no |  |  |  |
| `purpose` | text | no |  |  |  |
| `status` | text | no | `'requested'::text` |  |  |
| `decided_by` | uuid | yes |  |  |  |
| `decided_at` | timestamp with time zone | yes |  |  |  |
| `expires_at` | timestamp with time zone | yes |  |  |  |
| `ended_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(btrim(purpose)) >= 12) AND (char_length(btrim(purpose)) <= 500)))`
- Check: `CHECK (((status <> 'granted'::text) OR ((decided_by IS NOT NULL) AND (expires_at IS NOT NULL) AND (expires_at <= (decided_at + '01:00:00'::interval)))))`
- Check: `CHECK ((status = ANY (ARRAY['requested'::text, 'granted'::text, 'declined'::text, 'ended'::text, 'expired'::text])))`
- Foreign key: `FOREIGN KEY (decided_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.support_attachments`

RLS: on (forced), 1 policies · indexes: 3 · triggers: support_attachments_queue_file

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `ticket_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `uploaded_by_user_id` | uuid | yes |  |  |  |
| `uploaded_by_staff_id` | uuid | yes |  |  |  |
| `file_name` | text | no |  |  |  |
| `content_type` | text | no |  |  |  |
| `size_bytes` | integer | yes |  |  |  |
| `storage_key` | text | no |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `scan_detail` | text | yes |  |  |  |
| `legal_hold` | boolean | no | `false` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `checked_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((char_length(file_name) >= 1) AND (char_length(file_name) <= 160)))`
- Check: `CHECK (((scan_detail IS NULL) OR (char_length(scan_detail) <= 300)))`
- Check: `CHECK (((size_bytes IS NULL) OR ((size_bytes >= 1) AND (size_bytes <= 5242880))))`
- Check: `CHECK (((uploaded_by_user_id IS NULL) <> (uploaded_by_staff_id IS NULL)))`
- Check: `CHECK ((content_type = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'image/webp'::text, 'application/pdf'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'clean'::text, 'rejected'::text])))`
- Foreign key: `FOREIGN KEY (ticket_id) REFERENCES wp.support_tickets(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (storage_key)`

## `wp.support_messages`

RLS: on (forced), 2 policies · indexes: 2 · triggers: support_messages_first_response, support_messages_notify

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `ticket_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `author_kind` | text | no |  |  |  |
| `author_user_id` | uuid | yes |  |  |  |
| `author_staff_id` | uuid | yes |  |  |  |
| `body` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((author_kind = 'customer'::text) = (author_user_id IS NOT NULL)))`
- Check: `CHECK (((author_kind = ANY (ARRAY['staff'::text, 'internal'::text])) = (author_staff_id IS NOT NULL)))`
- Check: `CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 5000)))`
- Check: `CHECK ((author_kind = ANY (ARRAY['customer'::text, 'staff'::text, 'internal'::text])))`
- Foreign key: `FOREIGN KEY (author_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (author_user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (ticket_id) REFERENCES wp.support_tickets(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.support_ticket_events`

RLS: on (forced), 1 policies · indexes: 5

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `ticket_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `from_status` | text | yes |  |  |  |
| `to_status` | text | yes |  |  |  |
| `assignee_staff_id` | uuid | yes |  |  |  |
| `at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((kind = ANY (ARRAY['created'::text, 'status'::text, 'first_response'::text, 'assigned'::text, 'reopened'::text])))`
- Foreign key: `FOREIGN KEY (assignee_staff_id) REFERENCES staff.staff_users(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (ticket_id) REFERENCES wp.support_tickets(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.support_ticket_reads`

RLS: on (forced), 1 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `ticket_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `read_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (ticket_id) REFERENCES wp.support_tickets(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (ticket_id, user_id)`

## `wp.support_tickets`

RLS: on (forced), 1 policies · indexes: 4 · triggers: staff_notify_ticket, support_tickets_history, support_tickets_lifecycle, support_tickets_notify, support_tickets_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `created_by` | uuid | no |  |  |  |
| `subject` | text | no |  |  |  |
| `category` | text | no |  |  |  |
| `status` | text | no | `'open'::text` |  |  |
| `last_message_at` | timestamp with time zone | no | `now()` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `assigned_staff_id` | uuid | yes |  |  |  |
| `first_response_at` | timestamp with time zone | yes |  |  |  |
| `resolved_at` | timestamp with time zone | yes |  |  |  |
| `reopened_count` | integer | no | `0` |  |  |
| `last_reopened_at` | timestamp with time zone | yes |  |  |  |
| `priority` | text | no | `'medium'::text` |  |  |

- Check: `CHECK (((length(btrim(subject)) >= 1) AND (length(btrim(subject)) <= 160)))`
- Check: `CHECK ((category = ANY (ARRAY['billing'::text, 'creator_data'::text, 'discovery'::text, 'account'::text, 'feature_request'::text, 'data_removal'::text, 'other'::text, 'search'::text])))`
- Check: `CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'urgent'::text])))`
- Check: `CHECK ((reopened_count >= 0))`
- Check: `CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'waiting_on_customer'::text, 'resolved'::text, 'closed'::text])))`
- Foreign key: `FOREIGN KEY (assigned_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.trial_feedback`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `search_quality` | smallint | yes |  |  |  |
| `contact_accuracy` | smallint | yes |  |  |  |
| `ease_of_use` | smallint | yes |  |  |  |
| `saved_time` | text | yes |  |  |  |
| `would_pay` | text | yes |  |  |  |
| `preferred_plan` | text | yes |  |  |  |
| `missing_features` | text | yes |  |  |  |
| `comments` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((comments IS NULL) OR (length(comments) <= 4000)))`
- Check: `CHECK (((contact_accuracy >= 1) AND (contact_accuracy <= 5)))`
- Check: `CHECK (((ease_of_use >= 1) AND (ease_of_use <= 5)))`
- Check: `CHECK (((missing_features IS NULL) OR (length(missing_features) <= 2000)))`
- Check: `CHECK (((search_quality >= 1) AND (search_quality <= 5)))`
- Check: `CHECK ((num_nonnulls(search_quality, contact_accuracy, ease_of_use, saved_time, would_pay, preferred_plan, missing_features, comments) > 0))`
- Check: `CHECK ((saved_time = ANY (ARRAY['yes'::text, 'no'::text, 'not_sure'::text])))`
- Check: `CHECK ((would_pay = ANY (ARRAY['yes'::text, 'maybe'::text, 'no'::text])))`
- Foreign key: `FOREIGN KEY (preferred_plan) REFERENCES platform.plans(id)`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `wp.users`

RLS: on (forced), 1 policies · indexes: 1 · triggers: staff_notify_new_user, users_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no |  |  |  |
| `email` | text | no |  | review |  |
| `display_name` | text | yes |  |  |  |
| `avatar_url` | text | yes |  |  |  |
| `status` | text | no | `'active'::text` |  |  |
| `preferences` | jsonb | no | `'{}'::jsonb` |  |  |
| `deleted_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `trial_granted_at` | timestamp with time zone | yes |  |  |  |
| `legal_version` | text | yes |  |  |  |
| `legal_accepted_at` | timestamp with time zone | yes |  |  |  |
| `testing_allowance_at` | timestamp with time zone | yes |  |  |  |
| `email_confirmed_at` | timestamp with time zone | yes |  | review |  |
| `email_confirmed_for` | text | yes |  | review |  |
| `mfa_enabled` | boolean | no | `false` |  |  |
| `suspended_by_workspace` | uuid | yes |  |  |  |
| `sessions_valid_after` | timestamp with time zone | yes |  |  |  |
| `is_demo` | boolean | no | `false` |  |  |

- Check: `CHECK (((email_confirmed_at IS NULL) = (email_confirmed_for IS NULL)))`
- Check: `CHECK (((email_confirmed_for IS NULL) OR ((length(email_confirmed_for) >= 3) AND (length(email_confirmed_for) <= 320))))`
- Check: `CHECK (((legal_version IS NULL) = (legal_accepted_at IS NULL)))`
- Check: `CHECK (((legal_version IS NULL) OR ((length(legal_version) >= 4) AND (length(legal_version) <= 40))))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text, 'deleted'::text])))`
- Foreign key: `FOREIGN KEY (suspended_by_workspace) REFERENCES wp.workspaces(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`

## `wp.workspace_contacts`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `kind` | text | no | `'email'::text` |  |  |
| `value_encrypted` | text | no |  | review |  |
| `value_hash` | text | no |  |  |  |
| `masked` | text | no |  |  |  |
| `source` | text | no | `'user_provided'::text` |  |  |
| `status` | text | no | `'unverified'::text` |  |  |
| `created_by` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(masked) >= 3) AND (length(masked) <= 200)))`
- Check: `CHECK ((kind = 'email'::text))`
- Check: `CHECK ((source = ANY (ARRAY['user_provided'::text, 'imported'::text])))`
- Check: `CHECK ((status = 'unverified'::text))`
- Check: `CHECK ((value_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (workspace_id, creator_id, value_hash)`

## `wp.workspace_invitations`

RLS: on (forced), 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `workspace_id` | uuid | no |  |  |  |
| `email` | text | no |  | review |  |
| `role` | text | no |  |  |  |
| `token_hash` | text | no |  | review |  |
| `invited_by` | uuid | no |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `accepted_by` | uuid | yes |  |  |  |
| `accepted_at` | timestamp with time zone | yes |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((email = lower(email)) AND ((length(email) >= 3) AND (length(email) <= 254)) AND (email ~~ '%_@_%'::text)))`
- Check: `CHECK ((role = ANY (ARRAY['admin'::text, 'member'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'revoked'::text])))`
- Check: `CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (accepted_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (invited_by) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (token_hash)`

## `wp.workspace_members`

RLS: on (forced), 1 policies · indexes: 2 · triggers: workspace_members_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `role` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'member'::text])))`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (workspace_id, user_id)`

## `wp.workspace_suspensions`

RLS: on (forced), 1 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `suspended_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (workspace_id)`

## `wp.workspaces`

RLS: on (forced), 1 policies · indexes: 2 · triggers: workspaces_no_delete, workspaces_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `name` | text | no |  |  |  |
| `owner_user_id` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `status` | text | no | `'active'::text` |  |  |
| `deleted_at` | timestamp with time zone | yes |  |  |  |
| `testing_allowance_since` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((length(name) >= 1) AND (length(name) <= 120)))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'deleted'::text])))`
- Foreign key: `FOREIGN KEY (owner_user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`
