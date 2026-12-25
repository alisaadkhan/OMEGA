# Data dictionary: `creator` schema

Generated 2026-12-25 from the disposable test database (migrations up to `0157_escrow_foundation.sql`), commit `6b6b217`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).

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

- Check: `CHECK (((agreement_version IS NULL) = (agreement_accepted_at IS NULL)))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))`
- Foreign key: `FOREIGN KEY (user_id) REFERENCES wp.users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (user_id)`

## `creator.claim_tokens`

RLS: on (forced), 1 policies · indexes: 2 · triggers: claim_tokens_guard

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

- Check: `CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '14 days'::interval))))`
- Check: `CHECK (((used_at IS NULL) = (used_by_account_id IS NULL)))`
- Check: `CHECK ((email_hash ~ '^[0-9a-f]{64}$'::text))`
- Check: `CHECK ((octet_length(token_hash) = 32))`
- Foreign key: `FOREIGN KEY (profile_id) REFERENCES gcp.creator_profiles(id)`
- Foreign key: `FOREIGN KEY (used_by_account_id) REFERENCES creator.accounts(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (token_hash)`

## `creator.claims`

RLS: on (forced), 2 policies · indexes: 4 · triggers: claims_guard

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
