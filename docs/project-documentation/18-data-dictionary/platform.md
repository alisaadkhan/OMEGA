# Data dictionary: `platform` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0162_custom_offers_and_review_replies.sql`), commit `d0cd45b`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `platform.alert_deliveries`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `key` | text | no |  |  |  |
| `severity` | text | no |  |  |  |
| `last_sent_at` | timestamp with time zone | no |  |  |  |
| `resolved_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((key ~ '^[a-z0-9_]{1,60}$'::text))`
- Check: `CHECK ((severity = ANY (ARRAY['warning'::text, 'critical'::text])))`
- Primary key: `PRIMARY KEY (key)`

## `platform.alert_events`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `key` | text | no |  |  |  |
| `severity` | text | no |  |  |  |
| `message` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `sent_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((length(message) >= 1) AND (length(message) <= 300)))`
- Check: `CHECK ((key ~ '^[a-z0-9_]{1,60}$'::text))`
- Check: `CHECK ((severity = ANY (ARRAY['warning'::text, 'critical'::text])))`
- Primary key: `PRIMARY KEY (id)`

## `platform.billing_schedule`

RLS: on (forced), 2 policies · indexes: 2 · triggers: billing_schedule_guard_app

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `job` | text | no |  |  |  |
| `due_at` | timestamp with time zone | no |  |  |  |

- Check: `CHECK ((job = ANY (ARRAY['release_abandoned'::text, 'expire_lots'::text, 'end_trials'::text, 'trial_notices'::text, 'monthly_grants'::text, 'scheduled_changes'::text, 'reconcile'::text, 'mock_renewals'::text, 'comp_period_end'::text, 'testing_allowance'::text])))`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (workspace_id, job)`

## `platform.billing_settings`

RLS: off · indexes: 1 · triggers: billing_settings_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | boolean | no | `true` |  |  |
| `trial_days` | integer | no |  |  |  |
| `trial_credits` | integer | no |  |  |  |
| `trial_plan_id` | text | no |  |  |  |
| `reservation_ttl_minutes` | integer | no |  |  |  |
| `meter_amber_pct` | integer | no |  |  |  |
| `meter_red_pct` | integer | no |  |  |  |
| `trial_ending_notice_days` | integer | no |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `annual_billing_enabled` | boolean | no | `false` |  |  |
| `testing_monthly_credits` | integer | no | `500` |  |  |
| `trial_entitlements` | jsonb | yes |  |  |  |
| `search_min_credits` | integer | no | `50` |  |  |

- Check: `CHECK (((meter_amber_pct >= 0) AND (meter_amber_pct <= 100)))`
- Check: `CHECK (((meter_red_pct >= 0) AND (meter_red_pct <= 100)))`
- Check: `CHECK (((testing_monthly_credits >= 0) AND (testing_monthly_credits <= 100000)))`
- Check: `CHECK (((trial_entitlements IS NULL) OR ((trial_entitlements ?& ARRAY['audienceViewsPerMonth'::text, 'outreachEmailsPerMonth'::text, 'campaignLimit'::text, 'listLimit'::text, 'listMemberLimit'::text, 'liveRunLimit'::text, 'uploadLimit'::text, 'seatLimit'::text, 'exportRowsPerMonth'::text, 'export'::text]) AND ((trial_entitlements - ARRAY['audienceViewsPerMonth'::text, 'outreachEmailsPerMonth'::text, 'campaignLimit'::text, 'listLimit'::text, 'listMemberLimit'::text, 'liveRunLimit'::text, 'uploadLimit'::text, 'seatLimit'::text, 'exportRowsPerMonth'::text, 'export'::text]) = '{}'::jsonb) AND (jsonb_typeof((trial_entitlements -> 'export'::text)) = 'boolean'::text) AND (jsonb_typeof((trial_entitlements -> 'audienceViewsPerMonth'::text)) = ANY (ARRAY['number'::text, 'null'::text])) AND (jsonb_t…`
- Check: `CHECK ((reservation_ttl_minutes > 0))`
- Check: `CHECK ((search_min_credits >= 1))`
- Check: `CHECK ((trial_credits > 0))`
- Check: `CHECK ((trial_days > 0))`
- Check: `CHECK ((trial_ending_notice_days >= 0))`
- Check: `CHECK (id)`
- Foreign key: `FOREIGN KEY (trial_plan_id) REFERENCES platform.plans(id)`
- Primary key: `PRIMARY KEY (id)`

## `platform.conduct_warnings`

RLS: on (forced), 1 policies · indexes: 3 · triggers: conduct_warnings_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `user_id` | uuid | no |  |  |  |
| `leakage_event_id` | uuid | no |  |  |  |
| `warning_number` | smallint | no |  |  |  |
| `issued_by_staff_id` | uuid | no |  |  |  |
| `reason` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((char_length(btrim(reason)) >= 3) AND (char_length(btrim(reason)) <= 500)))`
- Check: `CHECK (((warning_number >= 1) AND (warning_number <= 50)))`
- Foreign key: `FOREIGN KEY (issued_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (leakage_event_id) REFERENCES platform.leakage_events(id)`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (leakage_event_id)`
- Unique: `UNIQUE (user_id, warning_number)`

## `platform.creator_rate_history`

RLS: on, 0 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `rate_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `action` | text | no |  |  |  |
| `snapshot` | jsonb | no |  |  |  |
| `actor_staff_id` | uuid | yes |  |  |  |
| `recorded_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((action = ANY (ARRAY['insert'::text, 'update'::text, 'delete'::text])))`
- Foreign key: `FOREIGN KEY (actor_staff_id) REFERENCES staff.staff_users(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `platform.creator_rates`

RLS: on (forced), 2 policies · indexes: 4 · triggers: creator_rates_ceo_source_guard, creator_rates_history

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `origin` | text | no |  |  |  |
| `service` | text | no |  |  |  |
| `amount` | numeric | no |  |  |  |
| `currency` | text | no |  |  |  |
| `deliverables` | text | no | `''::text` |  |  |
| `terms` | text | no | `''::text` |  |  |
| `internal_notes` | text | yes |  |  |  |
| `publication_status` | text | no | `'draft'::text` |  |  |
| `inquiry_id` | uuid | yes |  |  |  |
| `creator_submitted_at` | timestamp with time zone | yes |  |  |  |
| `created_by` | uuid | yes |  |  |  |
| `updated_by` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `amount_label` | text | yes |  |  |  |

- Check: `CHECK (((amount >= (0)::numeric) AND (amount <= (100000000)::numeric)))`
- Check: `CHECK (((amount_label IS NULL) OR (length(amount_label) <= 200)))`
- Check: `CHECK (((internal_notes IS NULL) OR (length(internal_notes) <= 4000)))`
- Check: `CHECK (((length(btrim(service)) >= 1) AND (length(btrim(service)) <= 100)))`
- Check: `CHECK (((origin <> 'creator'::text) OR ((internal_notes IS NULL) AND (creator_submitted_at IS NOT NULL))))`
- Check: `CHECK ((currency ~ '^[A-Z]{3}$'::text))`
- Check: `CHECK ((length(deliverables) <= 4000))`
- Check: `CHECK ((length(terms) <= 4000))`
- Check: `CHECK ((origin = ANY (ARRAY['admin'::text, 'creator'::text, 'legacy'::text])))`
- Check: `CHECK ((publication_status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])))`
- Foreign key: `FOREIGN KEY (created_by) REFERENCES staff.staff_users(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (inquiry_id) REFERENCES platform.rate_inquiries(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (updated_by) REFERENCES staff.staff_users(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`

## `platform.credit_action_costs`

RLS: off · indexes: 1 · triggers: credit_action_costs_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `action` | text | no |  |  |  |
| `credits` | integer | no |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((action = ANY (ARRAY['search_existing'::text, 'find_new'::text, 'live_creator'::text, 'reveal_contact'::text, 'refresh_data'::text, 'refresh_tiktok'::text, 'audience_estimate'::text, 'upload_creator'::text, 'open_account_small'::text, 'open_account_medium'::text, 'open_account_large'::text, 'approach_small'::text, 'approach_medium'::text, 'approach_large'::text, 'approach_xlarge'::text])))`
- Check: `CHECK ((credits >= 0))`
- Primary key: `PRIMARY KEY (action)`

## `platform.email_suppressions`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `recipient_hash` | text | no |  |  |  |
| `reason` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((reason = ANY (ARRAY['bounced'::text, 'complained'::text, 'unsubscribed'::text])))`
- Check: `CHECK ((recipient_hash ~ '^[0-9a-f]{64}$'::text))`
- Primary key: `PRIMARY KEY (recipient_hash)`

## `platform.email_webhook_events`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `provider_event_id` | text | no |  |  |  |
| `event_type` | text | no |  |  |  |
| `received_at` | timestamp with time zone | no | `now()` |  |  |

- Primary key: `PRIMARY KEY (provider_event_id)`

## `platform.enrichment_settings`

RLS: off · indexes: 1 · triggers: enrichment_settings_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | boolean | no | `true` |  |  |
| `raw_retention_days` | integer | no |  |  |  |
| `refresh_min_age_hours` | integer | no |  |  |  |
| `reuse_window_minutes` | integer | no |  |  |  |
| `recent_posts` | integer | no |  |  |  |
| `tiktok_recent_videos` | integer | no |  |  |  |
| `min_posts_for_score` | integer | no |  |  |  |
| `growth_min_days` | integer | no |  |  |  |
| `score_band` | integer | no |  |  |  |
| `stuck_job_minutes` | integer | no |  |  |  |
| `engagement_benchmarks` | jsonb | no |  |  |  |
| `model_version` | text | no |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((growth_min_days >= 1) AND (growth_min_days <= 365)))`
- Check: `CHECK (((min_posts_for_score >= 1) AND (min_posts_for_score <= 50)))`
- Check: `CHECK (((raw_retention_days >= 1) AND (raw_retention_days <= 3650)))`
- Check: `CHECK (((recent_posts >= 3) AND (recent_posts <= 50)))`
- Check: `CHECK (((refresh_min_age_hours >= 0) AND (refresh_min_age_hours <= 720)))`
- Check: `CHECK (((reuse_window_minutes >= 0) AND (reuse_window_minutes <= 1440)))`
- Check: `CHECK (((score_band >= 0) AND (score_band <= 25)))`
- Check: `CHECK (((stuck_job_minutes >= 5) AND (stuck_job_minutes <= 1440)))`
- Check: `CHECK (((tiktok_recent_videos >= 3) AND (tiktok_recent_videos <= 50)))`
- Check: `CHECK (id)`
- Primary key: `PRIMARY KEY (id)`

## `platform.idempotency_keys`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `workspace_id` | uuid | no |  |  |  |
| `key` | text | no |  |  |  |
| `request_hash` | text | no |  |  |  |
| `response_status` | integer | yes |  |  |  |
| `response_body` | jsonb | yes |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Primary key: `PRIMARY KEY (workspace_id, key)`

## `platform.inbox_messages`

RLS: on (forced), 0 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `message_id` | text | no |  |  |  |
| `direction` | text | no |  |  |  |
| `kind` | text | no |  |  |  |
| `address_encrypted` | text | no |  | review |  |
| `address_hash` | text | no |  | review |  |
| `from_name` | text | yes |  |  |  |
| `subject` | text | no | `''::text` |  |  |
| `body` | text | no | `''::text` |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `in_reply_to` | uuid | yes |  |  |  |
| `staff_id` | uuid | yes |  |  |  |
| `received_at` | timestamp with time zone | no | `now()` |  |  |
| `read_at` | timestamp with time zone | yes |  |  |  |
| `rate_send_id` | uuid | yes |  |  |  |

- Check: `CHECK (((from_name IS NULL) OR (length(from_name) <= 200)))`
- Check: `CHECK (((length(message_id) >= 1) AND (length(message_id) <= 300)))`
- Check: `CHECK ((address_hash ~ '^[0-9a-f]{64}$'::text))`
- Check: `CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])))`
- Check: `CHECK ((kind = ANY (ARRAY['rate_reply'::text, 'catalogue_reply'::text, 'other'::text, 'staff_reply'::text])))`
- Check: `CHECK ((length(body) <= 40000))`
- Check: `CHECK ((length(subject) <= 500))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (in_reply_to) REFERENCES platform.inbox_messages(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (rate_send_id) REFERENCES platform.rate_catalogue_sends(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (message_id)`

## `platform.leakage_events`

RLS: on (forced), 1 policies · indexes: 3 · triggers: leakage_events_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `actor` | text | no |  |  |  |
| `user_id` | uuid | no |  |  |  |
| `workspace_id` | uuid | yes |  |  |  |
| `context` | text | no |  |  |  |
| `context_id` | uuid | yes |  |  |  |
| `kinds` | _text | no |  |  |  |
| `masked_excerpt` | text | no |  |  |  |
| `status` | text | no | `'pending_review'::text` |  |  |
| `reviewed_by_staff_id` | uuid | yes |  |  |  |
| `reviewed_at` | timestamp with time zone | yes |  |  |  |
| `review_reason` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((cardinality(kinds) >= 1) AND (cardinality(kinds) <= 5)))`
- Check: `CHECK (((reviewed_by_staff_id IS NULL) = (reviewed_at IS NULL)))`
- Check: `CHECK (((status = 'pending_review'::text) = (reviewed_by_staff_id IS NULL)))`
- Check: `CHECK ((actor = ANY (ARRAY['brand'::text, 'creator'::text])))`
- Check: `CHECK ((char_length(masked_excerpt) <= 600))`
- Check: `CHECK ((char_length(review_reason) <= 500))`
- Check: `CHECK ((context = ANY (ARRAY['approach_message'::text, 'creator_reply'::text, 'creator_bio'::text, 'portfolio'::text, 'order_message'::text, 'order_review'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending_review'::text, 'warning_issued'::text, 'dismissed'::text])))`
- Foreign key: `FOREIGN KEY (reviewed_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `platform.niches`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | text | no |  |  |  |
| `label` | text | no |  |  |  |
| `sort_order` | integer | no |  |  |  |
| `active` | boolean | no | `true` |  |  |

- Check: `CHECK ((id ~ '^[a-z_]+$'::text))`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (label)`

## `platform.outbox`

RLS: off · indexes: 2 · triggers: outbox_notify

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `event_type` | text | no |  |  |  |
| `aggregate_type` | text | no |  |  |  |
| `aggregate_id` | text | no |  |  |  |
| `workspace_id` | uuid | yes |  |  |  |
| `payload` | jsonb | no | `'{}'::jsonb` |  |  |
| `request_id` | text | yes |  |  |  |
| `attempts` | integer | no | `0` |  |  |
| `last_error` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `published_at` | timestamp with time zone | yes |  |  |  |

- Primary key: `PRIMARY KEY (id)`

## `platform.plans`

RLS: off · indexes: 1 · triggers: plans_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | text | no |  |  |  |
| `name` | text | no |  |  |  |
| `monthly_credits` | integer | no |  |  |  |
| `display_currency` | character | no | `'PKR'::bpchar` |  |  |
| `display_monthly_minor` | bigint | no |  |  |  |
| `display_yearly_monthly_minor` | bigint | no |  |  |  |
| `charge_currency` | character | no | `'USD'::bpchar` |  |  |
| `charge_monthly_minor` | bigint | no |  |  |  |
| `charge_yearly_minor` | bigint | no |  |  |  |
| `entitlements` | jsonb | no |  |  |  |
| `paddle_price_ids` | jsonb | no |  |  |  |
| `sort_order` | integer | no |  |  |  |
| `active` | boolean | no | `true` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((entitlements ?& ARRAY['audienceViewsPerMonth'::text, 'outreachEmailsPerMonth'::text, 'campaignLimit'::text, 'listLimit'::text, 'listMemberLimit'::text, 'liveRunLimit'::text, 'uploadLimit'::text, 'seatLimit'::text, 'exportRowsPerMonth'::text, 'export'::text]) AND ((entitlements - ARRAY['audienceViewsPerMonth'::text, 'outreachEmailsPerMonth'::text, 'campaignLimit'::text, 'listLimit'::text, 'listMemberLimit'::text, 'liveRunLimit'::text, 'uploadLimit'::text, 'seatLimit'::text, 'exportRowsPerMonth'::text, 'export'::text]) = '{}'::jsonb) AND (jsonb_typeof((entitlements -> 'export'::text)) = 'boolean'::text) AND (jsonb_typeof((entitlements -> 'audienceViewsPerMonth'::text)) = ANY (ARRAY['number'::text, 'null'::text])) AND (jsonb_typeof((entitlements -> 'outreachEmailsPerMonth'::text)) =…`
- Check: `CHECK ((charge_monthly_minor >= 0))`
- Check: `CHECK ((charge_yearly_minor >= 0))`
- Check: `CHECK ((display_monthly_minor >= 0))`
- Check: `CHECK ((display_yearly_monthly_minor >= 0))`
- Check: `CHECK ((id = ANY (ARRAY['explorer'::text, 'growth'::text, 'scale'::text])))`
- Check: `CHECK ((monthly_credits > 0))`
- Primary key: `PRIMARY KEY (id)`

## `platform.process_heartbeats`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `process` | text | no |  |  |  |
| `beat_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((process = 'worker'::text))`
- Primary key: `PRIMARY KEY (process)`

## `platform.provider_calls`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `provider` | text | no |  |  |  |
| `operation` | text | no |  |  |  |
| `model` | text | yes |  |  |  |
| `tokens_in` | integer | yes |  | review |  |
| `tokens_out` | integer | yes |  | review |  |
| `units` | numeric | yes |  |  |  |
| `cost_usd` | numeric | no | `0` |  |  |
| `latency_ms` | integer | no |  |  |  |
| `status` | text | no |  |  |  |
| `error_code` | text | yes |  |  |  |
| `workspace_id` | uuid | yes |  |  |  |
| `job_id` | text | yes |  |  |  |
| `request_id` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `key_slot` | smallint | yes |  |  |  |

- Check: `CHECK (((key_slot IS NULL) OR ((key_slot >= 1) AND (key_slot <= 20))))`
- Check: `CHECK ((status = ANY (ARRAY['ok'::text, 'error'::text])))`
- Primary key: `PRIMARY KEY (id)`

## `platform.provider_controls`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `provider` | text | no |  |  |  |
| `paused` | boolean | no | `false` |  |  |
| `reason` | text | yes |  |  |  |
| `changed_by` | uuid | yes |  |  |  |
| `changed_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((NOT paused) OR ((char_length(btrim(COALESCE(reason, ''::text))) >= 12) AND (char_length(btrim(COALESCE(reason, ''::text))) <= 500))))`
- Check: `CHECK ((provider = ANY (ARRAY['apify'::text, 'serper'::text, 'llm'::text, 'youtube'::text])))`
- Foreign key: `FOREIGN KEY (changed_by) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (provider)`

## `platform.provider_reservations`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `provider` | text | no |  |  |  |
| `amount` | numeric | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `released_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((amount > (0)::numeric))`
- Check: `CHECK ((expires_at > created_at))`
- Check: `CHECK ((provider = ANY (ARRAY['apify'::text, 'serper'::text])))`
- Primary key: `PRIMARY KEY (id)`

## `platform.provider_runs`

RLS: off · indexes: 4 · triggers: provider_runs_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `provider` | text | no |  |  |  |
| `run_key` | text | no |  |  |  |
| `actor` | text | no |  |  |  |
| `external_run_id` | text | yes |  |  |  |
| `status` | text | no | `'starting'::text` |  |  |
| `job_id` | uuid | yes |  |  |  |
| `workspace_id` | uuid | yes |  |  |  |
| `cost_usd` | numeric | yes |  |  |  |
| `cost_recorded` | boolean | no | `false` |  |  |
| `started_at` | timestamp with time zone | no | `now()` |  |  |
| `finished_at` | timestamp with time zone | yes |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(run_key) >= 8) AND (length(run_key) <= 300)))`
- Check: `CHECK (((status = ANY (ARRAY['starting'::text, 'running'::text])) = (finished_at IS NULL)))`
- Check: `CHECK ((provider = 'apify'::text))`
- Check: `CHECK ((status = ANY (ARRAY['starting'::text, 'running'::text, 'succeeded'::text, 'failed'::text, 'aborted'::text, 'unknown'::text])))`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (run_key)`

## `platform.provider_status`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `provider` | text | no |  |  |  |
| `configured` | boolean | no |  |  |  |
| `detail` | jsonb | no | `'{}'::jsonb` |  |  |
| `quota_used` | numeric | yes |  |  |  |
| `quota_limit` | numeric | yes |  |  |  |
| `quota_unit` | text | yes |  |  |  |
| `quota_source` | text | yes |  |  |  |
| `check_error` | text | yes |  |  |  |
| `checked_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((((quota_used IS NULL) = (quota_limit IS NULL)) AND ((quota_limit IS NULL) = (quota_unit IS NULL))))`
- Check: `CHECK (((check_error IS NULL) OR (check_error ~ '^[a-z0-9_]{1,40}$'::text)))`
- Check: `CHECK (((quota_limit IS NULL) OR (quota_limit >= (0)::numeric)))`
- Check: `CHECK (((quota_source IS NULL) OR (length(quota_source) <= 120)))`
- Check: `CHECK (((quota_unit IS NULL) OR (quota_unit = ANY (ARRAY['usd'::text, 'searches'::text]))))`
- Check: `CHECK (((quota_used IS NULL) OR (quota_used >= (0)::numeric)))`
- Check: `CHECK ((provider ~ '^[a-z]{2,20}$'::text))`
- Primary key: `PRIMARY KEY (provider)`

## `platform.rate_catalogue_sends`

RLS: on (forced), 0 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `recipient_hash` | text | no |  |  |  |
| `subject` | text | no |  |  |  |
| `body` | text | no |  |  |  |
| `rates_snapshot` | jsonb | no |  |  |  |
| `reply_token` | text | no |  | review |  |
| `status` | text | no |  |  |  |
| `provider_message_id` | text | yes |  |  |  |
| `error_code` | text | yes |  |  |  |
| `staff_id` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `sent_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((length(body) <= 40000))`
- Check: `CHECK ((length(subject) <= 500))`
- Check: `CHECK ((recipient_hash ~ '^[0-9a-f]{64}$'::text))`
- Check: `CHECK ((reply_token ~ '^[a-z0-9]{20,40}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'failed'::text, 'unknown'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (reply_token)`

## `platform.rate_inquiries`

RLS: on (forced), 1 policies · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `reply_token` | text | no |  | review |  |
| `status` | text | no | `'sending'::text` |  |  |
| `sent_at` | timestamp with time zone | no | `now()` |  |  |
| `replied_at` | timestamp with time zone | yes |  |  |  |
| `reply_body` | text | yes |  |  |  |
| `message_ids` | _text | no | `'{}'::text[]` |  |  |
| `priced_at` | timestamp with time zone | yes |  |  |  |
| `priced_by` | uuid | yes |  |  |  |
| `follow_up_count` | integer | no | `0` |  |  |
| `last_sent_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((follow_up_count >= 0))`
- Check: `CHECK ((length(reply_body) <= 40000))`
- Check: `CHECK ((reply_token ~ '^[a-z0-9]{20,40}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'failed'::text, 'replied'::text, 'priced'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (creator_id)`
- Unique: `UNIQUE (reply_token)`

## `platform.rate_inquiry_followups`

RLS: on (forced), 0 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `inquiry_id` | uuid | no |  |  |  |
| `attempt` | integer | no |  |  |  |
| `sent_at` | timestamp with time zone | no | `now()` |  |  |
| `status` | text | no | `'sending'::text` |  |  |

- Check: `CHECK ((attempt > 0))`
- Check: `CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'failed'::text])))`
- Foreign key: `FOREIGN KEY (inquiry_id) REFERENCES platform.rate_inquiries(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (inquiry_id, attempt)`

## `platform.rate_limit_counters`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `bucket` | text | no |  |  |  |
| `key_hash` | text | no |  |  |  |
| `window_start` | timestamp with time zone | no |  |  |  |
| `hits` | integer | no |  |  |  |

- Check: `CHECK ((bucket ~ '^[a-zA-Z]{1,32}$'::text))`
- Check: `CHECK ((hits > 0))`
- Check: `CHECK ((key_hash ~ '^[0-9a-f]{64}$'::text))`
- Primary key: `PRIMARY KEY (bucket, key_hash, window_start)`

## `platform.raw_payloads`

RLS: off · indexes: 5

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `provider` | text | no |  |  |  |
| `platform` | text | no |  |  |  |
| `canonical_url` | text | no |  |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `job_id` | uuid | yes |  |  |  |
| `storage_key` | text | no |  |  |  |
| `bytes` | integer | no |  |  |  |
| `sha256` | text | no |  |  |  |
| `fetched_at` | timestamp with time zone | no | `now()` |  |  |
| `delete_after` | timestamp with time zone | no |  |  |  |

- Check: `CHECK ((bytes >= 0))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))`
- Check: `CHECK ((provider = ANY (ARRAY['apify'::text, 'youtube'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (storage_key)`

## `platform.reassessment_runs`

RLS: on, 1 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `version` | text | no |  |  |  |
| `cursor_id` | uuid | yes |  |  |  |
| `processed` | integer | no | `0` |  |  |
| `changed` | integer | no | `0` |  |  |
| `started_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `finished_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((char_length(version) >= 1) AND (char_length(version) <= 80)))`
- Check: `CHECK ((changed >= 0))`
- Check: `CHECK ((processed >= 0))`
- Primary key: `PRIMARY KEY (version)`

## `platform.schema_migrations`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `name` | text | no |  |  |  |
| `checksum` | text | no |  |  |  |
| `applied_at` | timestamp with time zone | no | `now()` |  |  |

- Primary key: `PRIMARY KEY (name)`

## `platform.search_settings`

RLS: off · indexes: 1 · triggers: search_settings_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | boolean | no | `true` |  |  |
| `weight_text` | integer | no | `35` |  |  |
| `weight_filters` | integer | no | `25` |  |  |
| `weight_engagement` | integer | no | `15` |  |  |
| `weight_authenticity` | integer | no | `15` |  |  |
| `weight_freshness` | integer | no | `10` |  |  |
| `label_best` | integer | no | `80` |  |  |
| `label_strong` | integer | no | `65` |  |  |
| `label_possible` | integer | no | `50` |  |  |
| `fresh_current_days` | integer | no | `7` |  |  |
| `fresh_aging_days` | integer | no | `30` |  |  |
| `candidate_pool` | integer | no | `200` |  |  |
| `page_size` | integer | no | `24` |  |  |
| `few_results` | integer | no | `8` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((candidate_pool >= 10) AND (candidate_pool <= 1000)))`
- Check: `CHECK (((label_best > label_strong) AND (label_strong > label_possible)))`
- Check: `CHECK (((page_size >= 1) AND (page_size <= 100)))`
- Check: `CHECK ((few_results >= 0))`
- Check: `CHECK ((fresh_aging_days > 0))`
- Check: `CHECK ((fresh_aging_days > fresh_current_days))`
- Check: `CHECK ((fresh_current_days > 0))`
- Check: `CHECK ((weight_authenticity >= 0))`
- Check: `CHECK ((weight_engagement >= 0))`
- Check: `CHECK ((weight_filters >= 0))`
- Check: `CHECK ((weight_freshness >= 0))`
- Check: `CHECK ((weight_text >= 0))`
- Check: `CHECK (id)`
- Primary key: `PRIMARY KEY (id)`

## `platform.serper_cache`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `query_hash` | text | no |  |  |  |
| `query` | text | no |  |  |  |
| `results` | jsonb | no |  |  |  |
| `fetched_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((length(query) <= 400))`
- Check: `CHECK ((query_hash ~ '^[0-9a-f]{64}$'::text))`
- Primary key: `PRIMARY KEY (query_hash)`

## `platform.storage_deletions`

RLS: on, 0 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `bucket` | text | no |  |  |  |
| `storage_key` | text | no |  |  |  |
| `queued_at` | timestamp with time zone | no | `now()` |  |  |

- Primary key: `PRIMARY KEY (id)`

## `platform.summary_requests`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `creator_id` | uuid | no |  |  |  |
| `source_hash` | text | no |  |  |  |
| `requested_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (creator_id, source_hash)`

## `platform.topup_packs`

RLS: off · indexes: 2 · triggers: topup_packs_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | text | no |  |  |  |
| `credits` | integer | no |  |  |  |
| `display_currency` | character | no | `'PKR'::bpchar` |  |  |
| `display_price_minor` | bigint | no |  |  |  |
| `charge_currency` | character | no | `'USD'::bpchar` |  |  |
| `charge_price_minor` | bigint | no |  |  |  |
| `validity_months` | integer | yes |  |  |  |
| `paddle_price_id` | text | no |  |  |  |
| `active` | boolean | no | `true` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((charge_price_minor >= 0))`
- Check: `CHECK ((credits > 0))`
- Check: `CHECK ((display_price_minor >= 0))`
- Check: `CHECK ((validity_months > 0))`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (paddle_price_id)`

## `platform.trial_requests`

RLS: off · indexes: 3 · triggers: staff_notify_trial_request, trial_requests_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `contact_name` | text | no |  |  |  |
| `business_name` | text | no |  |  |  |
| `email` | text | yes |  | review |  |
| `phone` | text | yes |  | review |  |
| `callback_window` | text | no |  |  |  |
| `use_case` | text | yes |  |  |  |
| `consent_text` | text | no |  |  |  |
| `consent_at` | timestamp with time zone | no |  |  |  |
| `status` | text | no | `'new'::text` |  |  |
| `contacted_by` | uuid | yes |  |  |  |
| `contacted_at` | timestamp with time zone | yes |  |  |  |
| `workspace_id` | uuid | yes |  |  |  |
| `decided_by` | uuid | yes |  |  |  |
| `decided_at` | timestamp with time zone | yes |  |  |  |
| `decision_note` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((decision_note IS NULL) OR (length(decision_note) <= 500)))`
- Check: `CHECK (((email IS NOT NULL) OR (phone IS NOT NULL)))`
- Check: `CHECK (((email IS NULL) OR ((length(email) <= 254) AND (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text))))`
- Check: `CHECK (((length(btrim(business_name)) >= 1) AND (length(btrim(business_name)) <= 160)))`
- Check: `CHECK (((length(btrim(contact_name)) >= 1) AND (length(btrim(contact_name)) <= 120)))`
- Check: `CHECK (((length(consent_text) >= 1) AND (length(consent_text) <= 500)))`
- Check: `CHECK (((phone IS NULL) OR (phone ~ '^\+?[0-9][0-9 ()-]{6,19}$'::text)))`
- Check: `CHECK (((status <> 'approved'::text) OR (workspace_id IS NOT NULL)))`
- Check: `CHECK (((status = ANY (ARRAY['approved'::text, 'rejected'::text])) = ((decided_at IS NOT NULL) AND (decided_by IS NOT NULL))))`
- Check: `CHECK (((use_case IS NULL) OR (length(use_case) <= 1000)))`
- Check: `CHECK ((callback_window = ANY (ARRAY['morning'::text, 'afternoon'::text, 'evening'::text, 'anytime'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['new'::text, 'contacted'::text, 'approved'::text, 'rejected'::text])))`
- Foreign key: `FOREIGN KEY (contacted_by) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (decided_by) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (workspace_id) REFERENCES wp.workspaces(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`

## `platform.webhook_events`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `provider` | text | no |  |  |  |
| `provider_event_id` | text | no |  |  |  |
| `event_type` | text | no |  |  |  |
| `payload` | jsonb | no |  |  |  |
| `received_at` | timestamp with time zone | no | `now()` |  |  |
| `processed_at` | timestamp with time zone | yes |  |  |  |
| `error` | text | yes |  |  |  |

- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (provider, provider_event_id)`
