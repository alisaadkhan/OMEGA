# Data dictionary: `gcp` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0162_custom_offers_and_review_replies.sql`), commit `d0cd45b`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `gcp.audience_estimates`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `method_version` | text | no |  |  |  |
| `outcome` | text | no |  |  |  |
| `result` | jsonb | no |  |  |  |
| `collected_at` | timestamp with time zone | no |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `quota_units` | integer | no | `0` |  |  |
| `cost_usd` | numeric | no | `0` |  |  |
| `duration_ms` | integer | no | `0` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(method_version) >= 1) AND (length(method_version) <= 60)))`
- Check: `CHECK ((cost_usd >= (0)::numeric))`
- Check: `CHECK ((duration_ms >= 0))`
- Check: `CHECK ((expires_at > collected_at))`
- Check: `CHECK ((jsonb_typeof(result) = 'object'::text))`
- Check: `CHECK ((outcome = ANY (ARRAY['estimated'::text, 'insufficient'::text])))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))`
- Check: `CHECK ((quota_units >= 0))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Primary key: `PRIMARY KEY (id)`

## `gcp.contact_checks`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `contact_id` | uuid | no |  |  |  |
| `creator_id` | uuid | no |  |  |  |
| `requested_by_workspace_id` | uuid | yes |  |  |  |
| `method` | text | no |  |  |  |
| `result` | text | no |  |  |  |
| `detail` | text | no |  |  |  |
| `checked_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((method = 'format_domain_mx'::text))`
- Check: `CHECK ((result = ANY (ARRAY['domain_ok'::text, 'invalid'::text, 'check_failed'::text])))`
- Foreign key: `FOREIGN KEY (contact_id) REFERENCES gcp.creator_contacts(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `gcp.creator_attribute_evidence`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `attribute` | text | no |  |  |  |
| `value` | text | no |  |  |  |
| `source` | text | no |  |  |  |
| `status` | text | no |  |  |  |
| `evidence` | text | no |  |  |  |
| `payload_id` | uuid | yes |  |  |  |
| `observed_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(value) >= 1) AND (length(value) <= 80)))`
- Check: `CHECK ((attribute = ANY (ARRAY['city'::text, 'country'::text, 'niche'::text, 'language'::text])))`
- Check: `CHECK ((length(evidence) <= 300))`
- Check: `CHECK ((source = ANY (ARRAY['profile_text'::text, 'post_text'::text, 'platform_registration'::text, 'ai_assessment'::text, 'display_name'::text, 'account_category'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['supported'::text, 'weak'::text, 'conflicting'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (payload_id) REFERENCES platform.raw_payloads(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`

## `gcp.creator_contacts`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `value_encrypted` | text | no |  | review |  |
| `value_hash` | text | no |  |  |  |
| `masked` | text | no |  |  |  |
| `trust` | text | no | `'unverified'::text` |  |  |
| `source` | text | no |  |  |  |
| `first_seen_at` | timestamp with time zone | no | `now()` |  |  |
| `last_seen_at` | timestamp with time zone | no | `now()` |  |  |
| `last_verified_at` | timestamp with time zone | yes |  |  |  |
| `status` | text | no | `'unverified'::text` |  |  |
| `checked_at` | timestamp with time zone | yes |  |  |  |
| `check_detail` | text | yes |  |  |  |

- Check: `CHECK ((kind = ANY (ARRAY['email'::text, 'phone'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['unverified'::text, 'domain_ok'::text, 'invalid'::text, 'verified'::text])))`
- Check: `CHECK ((trust = ANY (ARRAY['verified'::text, 'likely'::text, 'unverified'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (creator_id, kind, value_hash)`

## `gcp.creator_lifecycle_events`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `profile_id` | uuid | yes |  |  |  |
| `kind` | text | no |  |  |  |
| `from_state` | text | yes |  |  |  |
| `to_state` | text | no |  |  |  |
| `reason` | text | no |  |  |  |
| `source` | text | no |  |  |  |
| `action` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(action) >= 1) AND (length(action) <= 120)))`
- Check: `CHECK (((length(reason) >= 1) AND (length(reason) <= 300)))`
- Check: `CHECK (((length(to_state) >= 1) AND (length(to_state) <= 60)))`
- Check: `CHECK ((kind = ANY (ARRAY['availability'::text, 'retention'::text, 'location'::text, 'removal'::text, 'eligibility'::text, 'identity'::text])))`
- Check: `CHECK ((source = ANY (ARRAY['enrichment'::text, 'refresh_job'::text, 'lifecycle_sweep'::text, 'retention_job'::text, 'staff'::text, 'backfill'::text])))`
- Primary key: `PRIMARY KEY (id)`

## `gcp.creator_links`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `url` | text | no |  |  |  |
| `source` | text | no |  |  |  |
| `first_seen_at` | timestamp with time zone | no | `now()` |  |  |
| `last_seen_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((length(url) <= 300))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text, 'website'::text])))`
- Check: `CHECK ((source = ANY (ARRAY['bio'::text, 'profile_link'::text, 'video_description'::text, 'post_caption'::text, 'youtube_channel_description'::text, 'manual'::text, 'manual_staff_link'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (creator_id, url)`

## `gcp.creator_profiles`

RLS: off · indexes: 4 · triggers: creator_profiles_updated_at, creator_profiles_youtube_last_post

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `platform` | text | no |  |  |  |
| `handle` | text | no |  |  |  |
| `canonical_url` | text | no |  |  |  |
| `followers` | integer | yes |  |  |  |
| `following` | integer | yes |  |  |  |
| `posts` | integer | yes |  |  |  |
| `engagement_rate` | double precision | yes |  |  |  |
| `avg_likes` | integer | yes |  |  |  |
| `avg_comments` | integer | yes |  |  |  |
| `avg_views` | integer | yes |  |  |  |
| `bio` | text | yes |  |  |  |
| `followers_updated_at` | timestamp with time zone | yes |  |  |  |
| `engagement_updated_at` | timestamp with time zone | yes |  |  |  |
| `audience_updated_at` | timestamp with time zone | yes |  |  |  |
| `last_scraped_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `last_post_at` | timestamp with time zone | yes |  |  |  |
| `availability` | text | no | `'available'::text` |  |  |
| `availability_checked_at` | timestamp with time zone | yes |  |  |  |
| `missing_since` | timestamp with time zone | yes |  |  |  |
| `country` | text | yes |  |  |  |
| `country_source` | text | yes |  |  |  |
| `country_status` | text | no | `'unknown'::text` |  |  |
| `country_reason` | text | yes |  |  |  |
| `country_confidence` | text | yes |  |  |  |
| `country_checked_at` | timestamp with time zone | yes |  |  |  |
| `median_views` | integer | yes |  |  |  |
| `median_engagement_rate` | double precision | yes |  |  |  |
| `performance_views_sample` | smallint | yes |  |  |  |
| `performance_engagement_sample` | smallint | yes |  |  |  |
| `performance_format` | text | yes |  |  |  |
| `performance_from` | timestamp with time zone | yes |  |  |  |
| `performance_to` | timestamp with time zone | yes |  |  |  |
| `performance_at` | timestamp with time zone | yes |  |  |  |
| `post_locations` | _text | yes |  |  |  |
| `pakistani_diaspora` | boolean | yes |  |  |  |
| `avatar_url` | text | yes |  |  |  |
| `avatar_key` | text | yes |  |  |  |
| `merged_from_creator_id` | uuid | yes |  |  |  |
| `verified` | boolean | no | `false` |  |  |
| `caption_country_evidence` | text | yes |  |  |  |
| `posts_per_week` | double precision | yes |  |  |  |
| `posting_measured_at` | timestamp with time zone | yes |  |  |  |
| `engagement_per_view` | double precision | yes |  |  |  |
| `added_via` | text | no | `'catalogue'::text` |  |  |
| `canonical_platform_id` | text | yes |  |  |  |
| `pending_creator_verification` | boolean | no | `false` |  |  |

- Check: `CHECK ((((country_status = ANY (ARRAY['pakistan'::text, 'foreign'::text])) AND (country IS NOT NULL) AND (country_source IS NOT NULL)) OR ((country_status = ANY (ARRAY['unknown'::text, 'conflicting'::text])) AND (country IS NULL) AND (country_source IS NULL))))`
- Check: `CHECK (((NOT pending_creator_verification) OR (added_via = 'creator'::text)))`
- Check: `CHECK (((avatar_key IS NULL) OR (char_length(avatar_key) <= 300)))`
- Check: `CHECK (((avatar_url IS NULL) OR (char_length(avatar_url) <= 2000)))`
- Check: `CHECK (((bio IS NULL) OR (length(bio) <= 2000)))`
- Check: `CHECK (((caption_country_evidence IS NULL) OR (char_length(caption_country_evidence) <= 300)))`
- Check: `CHECK (((char_length(canonical_platform_id) >= 1) AND (char_length(canonical_platform_id) <= 100)))`
- Check: `CHECK (((country IS NULL) OR (country ~ '^[A-Z]{2}$'::text)))`
- Check: `CHECK (((country_confidence IS NULL) OR (country_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))))`
- Check: `CHECK (((country_reason IS NULL) OR (length(country_reason) <= 300)))`
- Check: `CHECK (((country_source IS NULL) OR (country_source = ANY (ARRAY['creator_confirmed'::text, 'creator_stated'::text, 'platform_declared'::text, 'public_record'::text, 'linked_profile'::text]))))`
- Check: `CHECK (((engagement_per_view IS NULL) OR ((engagement_per_view > (0)::double precision) AND (engagement_per_view <= (100)::double precision))))`
- Check: `CHECK (((engagement_rate >= (0)::double precision) AND (engagement_rate <= (100)::double precision)))`
- Check: `CHECK (((engagement_rate IS NULL) OR (engagement_rate > (0)::double precision)))`
- Check: `CHECK (((length(handle) >= 1) AND (length(handle) <= 100)))`
- Check: `CHECK (((median_engagement_rate IS NULL) OR (median_engagement_rate > (0)::double precision)))`
- Check: `CHECK (((median_engagement_rate IS NULL) OR (median_engagement_rate >= (0)::double precision)))`
- Check: `CHECK (((median_views IS NULL) OR (median_views >= 0)))`
- Check: `CHECK (((performance_engagement_sample IS NULL) OR ((performance_engagement_sample >= 0) AND (performance_engagement_sample <= 50))))`
- Check: `CHECK (((performance_format IS NULL) OR (performance_format = ANY (ARRAY['reel'::text, 'video'::text]))))`
- Check: `CHECK (((performance_views_sample IS NULL) OR ((performance_views_sample >= 0) AND (performance_views_sample <= 50))))`
- Check: `CHECK (((post_locations IS NULL) OR (cardinality(post_locations) <= 30)))`
- Check: `CHECK (((posts_per_week IS NULL) OR (posts_per_week >= (0)::double precision)))`
- Check: `CHECK ((added_via = ANY (ARRAY['catalogue'::text, 'creator'::text, 'staff'::text, 'brand_url'::text])))`
- Check: `CHECK ((availability = ANY (ARRAY['available'::text, 'temporarily_unavailable'::text, 'missing_unconfirmed'::text, 'not_found'::text, 'private'::text])))`
- Check: `CHECK ((avg_comments >= 0))`
- Check: `CHECK ((avg_likes >= 0))`
- Check: `CHECK ((avg_views >= 0))`
- Check: `CHECK ((country_status = ANY (ARRAY['pakistan'::text, 'foreign'::text, 'unknown'::text, 'conflicting'::text])))`
- Check: `CHECK ((followers >= 0))`
- Check: `CHECK ((following >= 0))`
- Check: `CHECK ((length(canonical_url) <= 500))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text])))`
- Check: `CHECK ((posts >= 0))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (platform, canonical_url)`

## `gcp.creator_search_documents`

RLS: off · indexes: 20

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `creator_id` | uuid | no |  |  |  |
| `display_name` | text | no |  |  |  |
| `name_variants` | _text | no | `'{}'::text[]` |  |  |
| `primary_handle` | text | no |  |  |  |
| `handles` | _text | no | `'{}'::text[]` |  |  |
| `platforms` | _text | no | `'{}'::text[]` |  |  |
| `city` | text | yes |  |  |  |
| `country` | text | yes |  |  |  |
| `niches` | _text | no | `'{}'::text[]` |  |  |
| `tags` | _text | no | `'{}'::text[]` |  |  |
| `bio` | text | no | `''::text` |  |  |
| `followers` | bigint | yes |  |  |  |
| `engagement_rate` | double precision | yes |  |  |  |
| `verified` | boolean | no | `false` |  |  |
| `authenticity_score` | smallint | yes |  |  |  |
| `has_contact` | boolean | no | `false` |  |  |
| `followers_updated_epoch` | bigint | yes |  |  |  |
| `updated_epoch` | bigint | no |  |  |  |
| `search_text` | text | no |  |  |  |
| `search_vector` | tsvector | no |  |  |  |
| `eligible` | boolean | no | `false` |  |  |
| `eligible_until_epoch` | bigint | yes |  |  |  |
| `eligibility_version` | text | yes |  |  |  |
| `eligibility_reasons` | _text | no | `'{}'::text[]` |  |  |
| `eligibility_flags` | _text | no | `'{}'::text[]` |  |  |
| `qualifying_platforms` | _text | no | `'{}'::text[]` |  |  |
| `search_eligible` | boolean | no | `false` |  |  |
| `search_qualifying_platforms` | _text | no | `'{}'::text[]` |  |  |
| `source_changed_us` | bigint | yes |  |  |  |

- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (creator_id)`

## `gcp.creator_suppressions`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `url_hash` | text | no |  |  |  |
| `platform` | text | no |  |  |  |
| `removal_request_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `banned_creator_id` | uuid | yes |  |  |  |

- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text])))`
- Check: `CHECK ((url_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (banned_creator_id) REFERENCES gcp.creators(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (removal_request_id) REFERENCES gcp.removal_requests(id)`
- Primary key: `PRIMARY KEY (url_hash)`

## `gcp.creators`

RLS: off · indexes: 4 · triggers: creators_updated_at, staff_notify_creator_review

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `display_name` | text | no |  |  |  |
| `primary_handle` | text | no |  |  |  |
| `primary_platform` | text | no |  |  |  |
| `avatar_url` | text | yes |  |  |  |
| `city` | text | yes |  |  |  |
| `country` | character | yes |  |  |  |
| `niches` | _text | no | `'{}'::text[]` |  |  |
| `tags` | _text | no | `'{}'::text[]` |  |  |
| `name_variants` | _text | no | `'{}'::text[]` |  |  |
| `verified` | boolean | no | `false` |  |  |
| `authenticity_score` | smallint | yes |  |  |  |
| `fake_follower_pct` | double precision | yes |  |  |  |
| `ai_summary` | text | yes |  |  |  |
| `ai_summary_model` | text | yes |  |  |  |
| `ai_summary_at` | timestamp with time zone | yes |  |  |  |
| `ai_summary_source_hash` | text | yes |  |  |  |
| `ai_summary_failed_at` | timestamp with time zone | yes |  |  |  |
| `is_minor` | boolean | no | `false` |  |  |
| `minor_override_by_staff_id` | uuid | yes |  |  |  |
| `minor_override_reason` | text | yes |  |  |  |
| `status` | text | no | `'active'::text` |  |  |
| `merged_into_id` | uuid | yes |  |  |  |
| `last_enriched_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `minor_reason` | text | yes |  |  |  |
| `minor_flagged_at` | timestamp with time zone | yes |  |  |  |
| `assessment_status` | text | yes |  |  |  |
| `avatar_key` | text | yes |  |  |  |
| `niche_main` | text | yes |  |  |  |
| `niche_status` | text | yes |  |  |  |
| `niche_confidence` | text | yes |  |  |  |
| `niche_assessed_at` | timestamp with time zone | yes |  |  |  |
| `platform_country` | character | yes |  |  |  |
| `stated_country` | character | yes |  |  |  |
| `confirmed_country` | character | yes |  |  |  |
| `country_source` | text | yes |  |  |  |
| `country_confidence` | text | yes |  |  |  |
| `country_checked_at` | timestamp with time zone | yes |  |  |  |
| `public_country` | character | yes |  |  |  |
| `public_country_source` | text | yes |  |  |  |
| `public_country_at` | timestamp with time zone | yes |  |  |  |
| `organisation_category` | text | yes |  |  |  |
| `organisation_override_by_staff_id` | uuid | yes |  |  |  |
| `organisation_override_reason` | text | yes |  |  |  |
| `niche_source` | text | yes |  |  |  |
| `niche_posts_assessed` | integer | yes |  |  |  |
| `account_type` | text | yes |  |  |  |
| `account_type_source` | text | yes |  |  |  |
| `account_type_confidence` | text | yes |  |  |  |
| `account_type_evidence` | text | yes |  |  |  |
| `account_type_assessed_at` | timestamp with time zone | yes |  |  |  |
| `hidden_by_staff_id` | uuid | yes |  |  |  |
| `hidden_reason` | text | yes |  |  |  |
| `hidden_at` | timestamp with time zone | yes |  |  |  |
| `trashed_at` | timestamp with time zone | yes |  |  |  |
| `trashed_by_staff_id` | uuid | yes |  |  |  |
| `trash_reason` | text | yes |  |  |  |
| `trash_banned` | boolean | no | `false` |  |  |
| `reports_reviewed_at` | timestamp with time zone | yes |  |  |  |
| `exclusive_workspace_id` | uuid | yes |  |  |  |
| `exclusive_until` | timestamp with time zone | yes |  |  |  |
| `rate_per_video_pkr` | integer | yes |  |  |  |
| `rate_updated_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((account_type IS NULL) OR (account_type = ANY (ARRAY['INDIVIDUAL_CREATOR'::text, 'CELEBRITY_PUBLIC_FIGURE'::text, 'COMPANY_CORPORATE'::text, 'BRAND_ACCOUNT'::text, 'BUSINESS_STORE'::text, 'MEDIA_PUBLICATION'::text, 'FAN_PAGE_AGGREGATOR'::text, 'UNKNOWN'::text]))))`
- Check: `CHECK (((account_type_confidence IS NULL) OR (account_type_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))))`
- Check: `CHECK (((account_type_evidence IS NULL) OR (char_length(account_type_evidence) <= 300)))`
- Check: `CHECK (((account_type_source IS NULL) OR (account_type_source = ANY (ARRAY['platform_category'::text, 'rules'::text, 'ai'::text, 'staff'::text]))))`
- Check: `CHECK (((ai_summary IS NULL) OR (length(ai_summary) <= 600)))`
- Check: `CHECK (((authenticity_score >= 0) AND (authenticity_score <= 100)))`
- Check: `CHECK (((avatar_key IS NULL) OR (length(avatar_key) <= 300)))`
- Check: `CHECK (((city IS NULL) OR (length(city) <= 80)))`
- Check: `CHECK (((country IS NULL) OR (country ~ '^[A-Z]{2}$'::text)))`
- Check: `CHECK (((country_source IS NULL) OR (country_source = ANY (ARRAY['creator_confirmed'::text, 'creator_stated'::text, 'platform_declared'::text, 'public_record'::text, 'linked_profile'::text]))))`
- Check: `CHECK (((fake_follower_pct >= (0)::double precision) AND (fake_follower_pct <= (100)::double precision)))`
- Check: `CHECK (((hidden_reason IS NULL) OR (char_length(hidden_reason) <= 500)))`
- Check: `CHECK (((length(display_name) >= 1) AND (length(display_name) <= 200)))`
- Check: `CHECK (((length(primary_handle) >= 1) AND (length(primary_handle) <= 100)))`
- Check: `CHECK (((minor_override_by_staff_id IS NULL) OR (minor_override_reason IS NOT NULL)))`
- Check: `CHECK (((minor_reason IS NULL) OR (length(minor_reason) <= 300)))`
- Check: `CHECK (((niche_main IS NULL) OR (niche_status = 'classified'::text)))`
- Check: `CHECK (((niche_posts_assessed IS NULL) OR ((niche_posts_assessed >= 0) AND (niche_posts_assessed <= 50))))`
- Check: `CHECK (((niche_source IS NULL) OR (niche_source = ANY (ARRAY['bio_identified'::text, 'post_estimated'::text]))))`
- Check: `CHECK (((organisation_category IS NULL) OR (char_length(organisation_category) <= 80)))`
- Check: `CHECK (((organisation_override_by_staff_id IS NULL) OR (organisation_override_reason IS NOT NULL)))`
- Check: `CHECK (((organisation_override_reason IS NULL) OR (char_length(organisation_override_reason) <= 500)))`
- Check: `CHECK (((public_country IS NULL) OR (public_country ~ '^[A-Z]{2}$'::text)))`
- Check: `CHECK (((public_country_source IS NULL) OR (length(public_country_source) <= 500)))`
- Check: `CHECK (((rate_per_video_pkr >= 0) AND (rate_per_video_pkr <= 100000000)))`
- Check: `CHECK (((status = 'merged'::text) = (merged_into_id IS NOT NULL)))`
- Check: `CHECK (((trash_reason IS NULL) OR (char_length(trash_reason) <= 500)))`
- Check: `CHECK ((assessment_status = ANY (ARRAY['assessed'::text, 'pending'::text, 'insufficient_data'::text])))`
- Check: `CHECK ((confirmed_country ~ '^[A-Z]{2}$'::text))`
- Check: `CHECK ((country_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text])))`
- Check: `CHECK ((niche_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text])))`
- Check: `CHECK ((niche_status = ANY (ARRAY['classified'::text, 'variety'::text, 'unknown'::text])))`
- Check: `CHECK ((platform_country ~ '^[A-Z]{2}$'::text))`
- Check: `CHECK ((primary_platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text])))`
- Check: `CHECK ((stated_country ~ '^[A-Z]{2}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'merged'::text, 'removal_requested'::text, 'erased'::text, 'hidden'::text, 'trashed'::text])))`
- Foreign key: `FOREIGN KEY (hidden_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (merged_into_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (minor_override_by_staff_id) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (trashed_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `gcp.enrichment_snapshots`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `verdict` | text | no |  |  |  |
| `authenticity_score` | smallint | yes |  |  |  |
| `evidence_breakdown` | jsonb | no | `'[]'::jsonb` |  |  |
| `audience` | jsonb | yes |  |  |  |
| `model_version` | text | no |  |  |  |
| `confidence` | double precision | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((authenticity_score >= 0) AND (authenticity_score <= 100)))`
- Check: `CHECK (((authenticity_score IS NULL) OR (jsonb_array_length(evidence_breakdown) > 0)))`
- Check: `CHECK (((confidence >= (0)::double precision) AND (confidence <= (1)::double precision)))`
- Check: `CHECK ((jsonb_typeof(evidence_breakdown) = 'array'::text))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `gcp.profile_metric_snapshots`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `profile_id` | uuid | no |  |  |  |
| `followers` | integer | yes |  |  |  |
| `following` | integer | yes |  |  |  |
| `posts` | integer | yes |  |  |  |
| `engagement_rate` | double precision | yes |  |  |  |
| `avg_likes` | integer | yes |  |  |  |
| `avg_comments` | integer | yes |  |  |  |
| `avg_views` | integer | yes |  |  |  |
| `raw_payload_id` | uuid | yes |  |  |  |
| `captured_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((engagement_rate >= (0)::double precision) AND (engagement_rate <= (100)::double precision)))`
- Check: `CHECK ((avg_comments >= 0))`
- Check: `CHECK ((avg_likes >= 0))`
- Check: `CHECK ((avg_views >= 0))`
- Check: `CHECK ((followers >= 0))`
- Check: `CHECK ((following >= 0))`
- Check: `CHECK ((posts >= 0))`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `gcp.removal_requests`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `urls` | _text | no |  |  |  |
| `creator_id` | uuid | yes |  |  |  |
| `requester_email_encrypted` | text | yes |  | review |  |
| `reason` | text | yes |  |  |  |
| `status` | text | no | `'received'::text` |  |  |
| `staff_note` | text | yes |  |  |  |
| `handled_by_staff_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `processed_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((cardinality(urls) >= 1) AND (cardinality(urls) <= 3)))`
- Check: `CHECK (((reason IS NULL) OR (length(reason) <= 500)))`
- Check: `CHECK (((staff_note IS NULL) OR (length(staff_note) <= 300)))`
- Check: `CHECK ((status = ANY (ARRAY['received'::text, 'processed'::text, 'rejected'::text])))`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id)`
- Foreign key: `FOREIGN KEY (handled_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
