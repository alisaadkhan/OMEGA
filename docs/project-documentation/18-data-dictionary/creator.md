# Data dictionary: `creator` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0163_facebook_match_key_and_relist.sql`), commit `ef49c04`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `creator.accounts`

RLS: on (forced), 2 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `user_id` | uuid | no |  |  |  |
| `status` | text | no | `'active'::text` |  |  |
| `agreement_version` | text | yes |  |  |  |
| `agreement_accepted_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `availability` | text | no | `'available'::text` |  |  |
| `notify_claim_attempts` | boolean | no | `true` |  |  |
| `notify_messages` | boolean | no | `true` |  |  |
| `deletion_requested_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((agreement_version IS NULL) = (agreement_accepted_at IS NULL)))`
- Check: `CHECK ((availability = ANY (ARRAY['available'::text, 'busy'::text, 'paused'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (user_id)`

## `creator.claim_tokens`

RLS: on (forced), 1 policies · indexes: 3 · triggers: claim_tokens_attempt_guard, claim_tokens_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `token_hash` | bytea | no |  | review |  |
| `profile_id` | uuid | no |  |  |  |
| `email_hash` | text | no |  | review |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `expires_at` | timestamp with time zone | no | `(now() + '14 days'::interval)` |  |  |
| `used_at` | timestamp with time zone | yes |  |  |  |
| `used_by_account_id` | uuid | yes |  |  |  |
| `attempt_count` | integer | no | `0` |  |  |
| `last_attempt_at` | timestamp with time zone | yes |  |  |  |
| `revoked_at` | timestamp with time zone | yes |  |  |  |
| `revoke_reason` | text | yes |  |  |  |

- Check: `CHECK (((attempt_count >= 0) AND (attempt_count <= 10)))`
- Check: `CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '14 days'::interval))))`
- Check: `CHECK (((revoked_at IS NULL) = (revoke_reason IS NULL)))`
- Check: `CHECK (((used_at IS NULL) = (used_by_account_id IS NULL)))`
- Check: `CHECK ((email_hash ~ '^[0-9a-f]{64}$'::text))`
- Check: `CHECK ((octet_length(token_hash) = 32))`
- Check: `CHECK ((revoke_reason = ANY (ARRAY['too_many_attempts'::text, 'owner_request'::text, 'staff'::text, 'superseded'::text])))`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id)`
- Foreign key: `FOREIGN KEY (used_by_account_id) REFERENCES creator.accounts(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (token_hash)`

## `creator.claims`

RLS: on (forced), 2 policies · indexes: 4 · triggers: claims_guard, claims_minor_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `account_id` | uuid | no |  |  |  |
| `profile_id` | uuid | no |  |  |  |
| `relationship` | text | no | `'owner'::text` |  |  |
| `state` | text | no | `'unverified'::text` |  |  |
| `method` | text | yes |  |  |  |
| `anchor_claim_id` | uuid | yes |  |  |  |
| `state_reason` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((state <> 'auto_verified_via_anchor'::text) OR ((method = 'tier3a_anchor_link'::text) AND (anchor_claim_id IS NOT NULL))))`
- Check: `CHECK (((state <> ALL (ARRAY['verified_anchor'::text, 'auto_verified_via_anchor'::text])) OR (method IS NOT NULL)))`
- Check: `CHECK ((anchor_claim_id IS DISTINCT FROM id))`
- Check: `CHECK ((char_length(state_reason) <= 500))`
- Check: `CHECK ((method = ANY (ARRAY['tier1_email'::text, 'tier2_oauth'::text, 'tier3a_anchor_link'::text, 'tier3b_dm'::text, 'tier3c_bio_code'::text, 'tier3d_screenshot'::text])))`
- Check: `CHECK ((relationship = ANY (ARRAY['owner'::text, 'authorized_manager'::text])))`
- Check: `CHECK ((state = ANY (ARRAY['unverified'::text, 'pending_review'::text, 'verified_anchor'::text, 'linked_pending'::text, 'auto_verified_via_anchor'::text, 'disputed_claim'::text, 'rejected'::text, 'suspended'::text])))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (anchor_claim_id) REFERENCES creator.claims(id)`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (account_id, profile_id)`

## `creator.demographics`

RLS: on (forced), 2 policies · indexes: 2 · triggers: demographics_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `profile_id` | uuid | no |  |  |  |
| `account_id` | uuid | no |  |  |  |
| `status` | text | no | `'self_reported'::text` |  |  |
| `breakdown` | jsonb | no |  |  |  |
| `proof_storage_key` | text | yes |  |  |  |
| `proof_content_type` | text | yes |  |  |  |
| `reviewed_by_staff_id` | uuid | yes |  |  |  |
| `reviewed_at` | timestamp with time zone | yes |  |  |  |
| `review_note` | text | yes |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((proof_storage_key IS NULL) = (proof_content_type IS NULL)))`
- Check: `CHECK (((status <> 'pending_verification'::text) OR (proof_storage_key IS NOT NULL)))`
- Check: `CHECK (((status <> ALL (ARRAY['verified'::text, 'rejected'::text])) OR ((reviewed_by_staff_id IS NOT NULL) AND (reviewed_at IS NOT NULL))))`
- Check: `CHECK ((char_length(review_note) <= 500))`
- Check: `CHECK ((octet_length((breakdown)::text) <= 8000))`
- Check: `CHECK ((proof_content_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text])))`
- Check: `CHECK ((proof_storage_key ~ '^[a-z0-9/_.-]{1,200}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['self_reported'::text, 'pending_verification'::text, 'verified'::text, 'rejected'::text])))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (reviewed_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (profile_id)`

## `creator.portfolio_items`

RLS: on (forced), 2 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `creator_id` | uuid | no |  |  |  |
| `account_id` | uuid | no |  |  |  |
| `kind` | text | no | `'creator_added'::text` |  |  |
| `order_id` | uuid | yes |  |  |  |
| `title` | text | no |  |  |  |
| `url` | text | yes |  |  |  |
| `platform` | text | yes |  |  |  |
| `description` | text | yes |  |  |  |
| `position` | smallint | no | `0` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((("position" >= 0) AND ("position" <= 99)))`
- Check: `CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 120)))`
- Check: `CHECK (((kind = 'mushin_order'::text) = (order_id IS NOT NULL)))`
- Check: `CHECK (((url ~ '^https://'::text) AND (char_length(url) <= 500)))`
- Check: `CHECK ((char_length(description) <= 1000))`
- Check: `CHECK ((kind = ANY (ARRAY['creator_added'::text, 'mushin_order'::text])))`
- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text, 'website'::text])))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`

## `creator.profile_drafts`

RLS: on (forced), 2 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `claim_id` | uuid | no |  |  |  |
| `field` | text | no |  |  |  |
| `value` | jsonb | no |  |  |  |
| `status` | text | no | `'draft'::text` |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((field = ANY (ARRAY['bio'::text, 'languages'::text, 'city'::text, 'country'::text, 'niches'::text, 'rates'::text, 'demographics'::text, 'portfolio'::text, 'availability'::text, 'brand_safety'::text])))`
- Check: `CHECK ((octet_length((value)::text) <= 20000))`
- Check: `CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'published'::text, 'discarded'::text])))`
- Foreign key: `FOREIGN KEY (claim_id) REFERENCES creator.claims(id)`
- Primary key: `PRIMARY KEY (id)`

## `creator.public_profiles`

RLS: on (forced), 2 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `creator_id` | uuid | no |  |  |  |
| `account_id` | uuid | no |  |  |  |
| `bio` | text | yes |  |  |  |
| `languages` | _text | no | `'{}'::text[]` |  |  |
| `city` | text | yes |  |  |  |
| `country` | text | yes |  |  |  |
| `niches` | _text | no | `'{}'::text[]` |  |  |
| `brand_safety` | _text | no | `'{}'::text[]` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((cardinality(brand_safety) <= 12))`
- Check: `CHECK ((cardinality(languages) <= 6))`
- Check: `CHECK ((cardinality(niches) <= 3))`
- Check: `CHECK ((char_length(bio) <= 1000))`
- Check: `CHECK ((char_length(city) <= 60))`
- Check: `CHECK ((country ~ '^[A-Z]{2}$'::text))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (creator_id)`

## `creator.rate_cards`

RLS: on (forced), 2 policies · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `creator_id` | uuid | no |  |  |  |
| `account_id` | uuid | no |  |  |  |
| `tiers` | jsonb | no |  |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((jsonb_typeof(tiers) = 'array'::text) AND (jsonb_array_length(tiers) <= 12) AND (octet_length((tiers)::text) <= 20000)))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (creator_id) REFERENCES gcp.creators(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (creator_id)`

## `creator.relist_consents`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `account_id` | uuid | no |  |  |  |
| `profile_id` | uuid | yes |  |  |  |
| `url_hash` | text | no |  |  |  |
| `consent_version` | text | no |  |  |  |
| `consented_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(consent_version) >= 1) AND (length(consent_version) <= 40)))`
- Check: `CHECK ((url_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id) ON DELETE SET NULL`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (account_id, profile_id)`

## `creator.relist_lifts`

RLS: on (forced), 1 policies · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `account_id` | uuid | no |  |  |  |
| `profile_id` | uuid | yes |  |  |  |
| `url_hash` | text | no |  |  |  |
| `platform` | text | no |  |  |  |
| `removal_request_id` | uuid | no |  |  |  |
| `lifted_at` | timestamp with time zone | no | `now()` |  |  |
| `restored_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text, 'facebook'::text])))`
- Check: `CHECK ((url_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id) ON DELETE SET NULL`
- Foreign key: `FOREIGN KEY (removal_request_id) REFERENCES gcp.removal_requests(id)`
- Primary key: `PRIMARY KEY (id)`

## `creator.security_events`

RLS: on (forced), 1 policies · indexes: 2 · triggers: security_events_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `kind` | text | no |  |  |  |
| `profile_id` | uuid | yes |  |  |  |
| `claim_id` | uuid | yes |  |  |  |
| `recipient_hash` | text | yes |  |  |  |
| `delivery` | text | no | `'logged_only'::text` |  |  |
| `detail` | jsonb | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((detail IS NULL) OR (octet_length((detail)::text) <= 4000)))`
- Check: `CHECK ((delivery = 'logged_only'::text))`
- Check: `CHECK ((kind = ANY (ARRAY['claim_email_mismatch'::text, 'claim_conflict'::text, 'impersonator_marked'::text, 'manager_request'::text, 'suppressed_link_refused'::text, 'relist_consented'::text, 'relist_completed'::text, 'relist_restored'::text])))`
- Check: `CHECK ((recipient_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (claim_id) REFERENCES creator.claims(id)`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id)`
- Primary key: `PRIMARY KEY (id)`

## `creator.verification_attempts`

RLS: on (forced), 1 policies · indexes: 4 · triggers: verification_attempts_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `account_id` | uuid | yes |  |  |  |
| `claim_id` | uuid | yes |  |  |  |
| `profile_id` | uuid | yes |  |  |  |
| `method` | text | no |  |  |  |
| `result` | text | no |  |  |  |
| `detail` | text | yes |  |  |  |
| `source_url` | text | yes |  |  |  |
| `storage_key` | text | yes |  |  |  |
| `content_type` | text | yes |  |  |  |
| `evidence` | jsonb | yes |  |  |  |
| `reviewed_by_staff_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((account_id IS NOT NULL) OR (reviewed_by_staff_id IS NOT NULL)))`
- Check: `CHECK (((evidence IS NULL) OR (octet_length((evidence)::text) <= 8000)))`
- Check: `CHECK (((method <> 'staff_decision'::text) OR (reviewed_by_staff_id IS NOT NULL)))`
- Check: `CHECK (((source_url ~ '^https://'::text) AND (char_length(source_url) <= 500)))`
- Check: `CHECK (((storage_key IS NULL) = (content_type IS NULL)))`
- Check: `CHECK ((char_length(detail) <= 500))`
- Check: `CHECK ((content_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text])))`
- Check: `CHECK ((method = ANY (ARRAY['tier1_email'::text, 'tier2_oauth'::text, 'tier3a_anchor_link'::text, 'tier3b_dm'::text, 'tier3c_bio_code'::text, 'tier3d_screenshot'::text, 'staff_decision'::text])))`
- Check: `CHECK ((result = ANY (ARRAY['passed'::text, 'failed'::text, 'pending_review'::text, 'email_mismatch'::text, 'conflict'::text, 'rate_limited'::text, 'unavailable'::text, 'blocked_minor'::text, 'lookalike_handle'::text, 'shared_link_hub'::text, 'approved'::text, 'rejected'::text, 'frozen'::text, 'impersonator'::text])))`
- Check: `CHECK ((storage_key ~ '^[a-z0-9/_.-]{1,200}$'::text))`
- Foreign key: `FOREIGN KEY (account_id) REFERENCES creator.accounts(id)`
- Foreign key: `FOREIGN KEY (claim_id) REFERENCES creator.claims(id)`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id)`
- Foreign key: `FOREIGN KEY (reviewed_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `creator.verification_codes`

RLS: on (forced), 1 policies · indexes: 2 · triggers: verification_codes_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `claim_id` | uuid | no |  |  |  |
| `method` | text | no |  |  |  |
| `code_hash` | bytea | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `expires_at` | timestamp with time zone | no | `(now() + '48:00:00'::interval)` |  |  |
| `used_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '48:00:00'::interval))))`
- Check: `CHECK ((method = ANY (ARRAY['tier3b_dm'::text, 'tier3c_bio_code'::text])))`
- Check: `CHECK ((octet_length(code_hash) = 32))`
- Foreign key: `FOREIGN KEY (claim_id) REFERENCES creator.claims(id)`
- Primary key: `PRIMARY KEY (id)`

## `creator.verification_proofs`

RLS: on (forced), 1 policies · indexes: 2 · triggers: verification_proofs_append_only

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `claim_id` | uuid | no |  |  |  |
| `method` | text | no |  |  |  |
| `platform_account_id` | text | yes |  |  |  |
| `provider_subject_hash` | text | yes |  |  |  |
| `evidence_url` | text | yes |  |  |  |
| `reviewed_by_staff_id` | uuid | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((evidence_url ~ '^https://'::text) AND (char_length(evidence_url) <= 500)))`
- Check: `CHECK (((method <> 'tier2_oauth'::text) OR ((platform_account_id IS NOT NULL) AND (provider_subject_hash IS NOT NULL))))`
- Check: `CHECK (((method <> 'tier3a_anchor_link'::text) OR (evidence_url IS NOT NULL)))`
- Check: `CHECK (((method <> ALL (ARRAY['tier3b_dm'::text, 'tier3d_screenshot'::text])) OR (reviewed_by_staff_id IS NOT NULL)))`
- Check: `CHECK ((char_length(platform_account_id) <= 200))`
- Check: `CHECK ((method = ANY (ARRAY['tier1_email'::text, 'tier2_oauth'::text, 'tier3a_anchor_link'::text, 'tier3b_dm'::text, 'tier3c_bio_code'::text, 'tier3d_screenshot'::text])))`
- Check: `CHECK ((provider_subject_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (claim_id) REFERENCES creator.claims(id)`
- Foreign key: `FOREIGN KEY (reviewed_by_staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
