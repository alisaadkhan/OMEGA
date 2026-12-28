# Data dictionary: `staff` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0162_custom_offers_and_review_replies.sql`), commit `d0cd45b`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `staff.approvals`

RLS: off · indexes: 3 · triggers: approvals_self_approval_guard

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `action_type` | text | no |  |  |  |
| `target_type` | text | no |  |  |  |
| `target_id` | text | no |  |  |  |
| `payload` | jsonb | no |  |  |  |
| `reason` | text | no |  |  |  |
| `requires_super_admin` | boolean | no |  |  |  |
| `requested_by` | uuid | no |  |  |  |
| `decided_by` | uuid | yes |  |  |  |
| `decision_note` | text | yes |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `result` | jsonb | yes |  |  |  |
| `idempotency_key` | text | no |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `decided_at` | timestamp with time zone | yes |  |  |  |
| `executed_at` | timestamp with time zone | yes |  |  |  |
| `self_approved` | boolean | no | `false` |  |  |

- Check: `CHECK (((char_length(btrim(reason)) >= 12) AND (char_length(btrim(reason)) <= 1000)))`
- Check: `CHECK (((decided_by IS NULL) OR ((decided_by <> requested_by) AND (NOT self_approved)) OR ((decided_by = requested_by) AND self_approved AND (action_type = ANY (ARRAY['credits.grant'::text, 'staff.role.change'::text, 'staff.suspend'::text])))))`
- Check: `CHECK (((decision_note IS NULL) OR (char_length(decision_note) <= 1000)))`
- Check: `CHECK (((status = 'pending'::text) OR (status = 'expired'::text) OR ((decided_by IS NOT NULL) AND (decided_at IS NOT NULL))))`
- Check: `CHECK ((action_type = ANY (ARRAY['credits.grant'::text, 'staff.role.change'::text, 'staff.suspend'::text, 'provider.cap.change'::text, 'workspace.suspend'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text, 'executed'::text, 'failed'::text])))`
- Foreign key: `FOREIGN KEY (decided_by) REFERENCES staff.staff_users(id)`
- Foreign key: `FOREIGN KEY (requested_by) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (idempotency_key)`

## `staff.audit_log`

RLS: off · indexes: 5 · triggers: staff_audit_chain

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | yes |  |  |  |
| `action` | text | no |  |  |  |
| `target_type` | text | yes |  |  |  |
| `target_id` | text | yes |  |  |  |
| `workspace_id` | uuid | yes |  |  |  |
| `metadata` | jsonb | no | `'{}'::jsonb` |  |  |
| `ip` | text | yes |  |  |  |
| `request_id` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `seq` | bigint | no |  |  |  |
| `prev_hash` | text | yes |  |  |  |
| `row_hash` | text | no |  |  |  |

- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `staff.email_log`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `template` | text | no |  |  |  |
| `send_id` | text | no |  |  |  |
| `recipient` | text | no |  |  |  |
| `sender` | text | no |  |  |  |
| `subject` | text | no |  |  |  |
| `status` | text | no |  |  |  |
| `provider` | text | no |  |  |  |
| `provider_message_id` | text | yes |  |  |  |
| `error` | text | yes |  |  |  |

- Check: `CHECK (((char_length(recipient) >= 1) AND (char_length(recipient) <= 320)))`
- Check: `CHECK (((char_length(send_id) >= 1) AND (char_length(send_id) <= 300)))`
- Check: `CHECK (((char_length(sender) >= 1) AND (char_length(sender) <= 200)))`
- Check: `CHECK (((char_length(template) >= 1) AND (char_length(template) <= 80)))`
- Check: `CHECK (((error IS NULL) OR (char_length(error) <= 500)))`
- Check: `CHECK (((provider_message_id IS NULL) OR (char_length(provider_message_id) <= 300)))`
- Check: `CHECK (((status = 'sent'::text) = (provider_message_id IS NOT NULL)))`
- Check: `CHECK ((char_length(subject) <= 300))`
- Check: `CHECK ((provider = ANY (ARRAY['resend'::text, 'smtp'::text, 'test'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['sent'::text, 'failed'::text])))`
- Primary key: `PRIMARY KEY (id)`

## `staff.enrolment_codes`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | no |  |  |  |
| `code_hash` | text | no |  |  |  |
| `issued_by` | text | no |  |  |  |
| `reason` | text | no |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `used_at` | timestamp with time zone | yes |  |  |  |
| `revoked_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(issued_by) >= 1) AND (length(issued_by) <= 200)))`
- Check: `CHECK (((length(reason) >= 1) AND (length(reason) <= 500)))`
- Check: `CHECK ((code_hash ~ '^[0-9a-f]{64}$'::text))`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (code_hash)`

## `staff.notification_emails`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `notification_id` | uuid | no |  |  |  |
| `staff_id` | uuid | no |  |  |  |
| `status` | text | no | `'pending'::text` |  |  |
| `attempts` | integer | no | `0` |  |  |
| `claimed_at` | timestamp with time zone | yes |  |  |  |
| `sent_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text])))`
- Foreign key: `FOREIGN KEY (notification_id) REFERENCES staff.notifications(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (notification_id, staff_id)`

## `staff.notification_reads`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `staff_id` | uuid | no |  |  |  |
| `notification_id` | uuid | no |  |  |  |
| `read_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (notification_id) REFERENCES staff.notifications(id) ON DELETE CASCADE`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (staff_id, notification_id)`

## `staff.notifications`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `kind` | text | no |  |  |  |
| `audience` | text | no | `'admin'::text` |  |  |
| `title` | text | no |  |  |  |
| `body` | text | no | `''::text` |  |  |
| `link` | text | yes |  |  |  |
| `source_key` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK (((length(title) >= 1) AND (length(title) <= 200)))`
- Check: `CHECK (((link IS NULL) OR (link ~ '^#[a-z]+(\?[A-Za-z0-9=&%._@-]*)?$'::text)))`
- Check: `CHECK ((audience = ANY (ARRAY['admin'::text, 'all'::text])))`
- Check: `CHECK ((kind = ANY (ARRAY['new_user'::text, 'subscription'::text, 'trial_request'::text, 'ticket'::text, 'profile_report'::text, 'creator_review'::text, 'payment_failed'::text, 'youtube_clearing'::text, 'payment_proof'::text, 'creator_reply'::text])))`
- Check: `CHECK ((length(body) <= 1000))`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (source_key)`

## `staff.staff_password_resets`

RLS: on, 1 policies · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | no |  |  |  |
| `token_hash` | text | no |  | review |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `used_at` | timestamp with time zone | yes |  |  |  |
| `ip` | text | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id) ON DELETE CASCADE`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (token_hash)`

## `staff.staff_sessions`

RLS: off · indexes: 4

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | no |  |  |  |
| `family_id` | uuid | no |  |  |  |
| `refresh_token_hash` | text | no |  | review |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `ip` | text | yes |  |  |  |
| `user_agent` | text | yes |  |  |  |
| `revoked_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (refresh_token_hash)`

## `staff.staff_users`

RLS: off · indexes: 2 · triggers: staff_users_updated_at

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `email` | text | no |  | review |  |
| `name` | text | no |  |  |  |
| `password_hash` | text | no |  | review |  |
| `totp_secret_encrypted` | text | no |  | review |  |
| `role` | text | no |  |  |  |
| `status` | text | no | `'active'::text` |  |  |
| `failed_login_count` | integer | no | `0` |  |  |
| `locked_until` | timestamp with time zone | yes |  |  |  |
| `last_login_at` | timestamp with time zone | yes |  |  |  |
| `last_totp_step` | bigint | yes |  | review |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `updated_at` | timestamp with time zone | no | `now()` |  |  |
| `totp_enabled` | boolean | no | `true` | review |  |
| `totp_pending_encrypted` | text | yes |  | review |  |
| `notify_email` | boolean | no | `true` | review |  |
| `avatar` | text | yes |  |  |  |
| `notify_muted` | _text | no | `'{}'::text[]` |  |  |
| `can_read_creator_conversations` | boolean | no | `false` |  |  |

- Check: `CHECK (((avatar IS NULL) OR ((length(avatar) <= 210000) AND (avatar ~ '^data:image/(png\|jpeg\|webp);base64,[A-Za-z0-9+/=]+$'::text))))`
- Check: `CHECK (((length(name) >= 1) AND (length(name) <= 120)))`
- Check: `CHECK ((notify_muted <@ ARRAY['new_user'::text, 'subscription'::text, 'trial_request'::text, 'ticket'::text, 'profile_report'::text, 'creator_review'::text, 'payment_failed'::text, 'youtube_clearing'::text, 'payment_proof'::text, 'creator_reply'::text]))`
- Check: `CHECK ((role = ANY (ARRAY['support'::text, 'admin'::text, 'super_admin'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text, 'suspended'::text])))`
- Primary key: `PRIMARY KEY (id)`

## `staff.step_ups`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | no |  |  |  |
| `credential_id` | uuid | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `revoked_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '00:15:00'::interval))))`
- Foreign key: `FOREIGN KEY (credential_id) REFERENCES staff.webauthn_credentials(id)`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `staff.webauthn_challenges`

RLS: off · indexes: 2

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | no |  |  |  |
| `kind` | text | no |  |  |  |
| `challenge` | text | no |  |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `used_at` | timestamp with time zone | yes |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |

- Check: `CHECK ((kind = ANY (ARRAY['registration'::text, 'authentication'::text])))`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`

## `staff.webauthn_credentials`

RLS: off · indexes: 3

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |  |
| `staff_id` | uuid | no |  |  |  |
| `credential_id` | text | no |  |  |  |
| `public_key` | text | no |  |  |  |
| `sign_count` | bigint | no | `0` |  |  |
| `transports` | _text | no | `'{}'::text[]` |  |  |
| `aaguid` | text | yes |  |  |  |
| `nickname` | text | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `last_used_at` | timestamp with time zone | yes |  |  |  |
| `revoked_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK (((length(btrim(nickname)) >= 1) AND (length(btrim(nickname)) <= 60)))`
- Foreign key: `FOREIGN KEY (staff_id) REFERENCES staff.staff_users(id)`
- Primary key: `PRIMARY KEY (id)`
- Unique: `UNIQUE (credential_id)`
