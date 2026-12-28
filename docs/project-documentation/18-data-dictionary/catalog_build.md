# Data dictionary: `catalog_build` schema

Generated 2026-12-28 from the disposable test database (migrations up to `0162_custom_offers_and_review_replies.sql`), commit `d0cd45b`, by
`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the
database catalogue (Verified). "Sensitive?" is a name-based flag for review, not a classification (Proposed).
Long defaults, comments and checks are cut and end with "…"; the migration files hold the full text.

## `catalog_build.spend_reservations`

RLS: off · indexes: 1

| Column | Type | Null | Default | Sensitive? | Comment |
|---|---|---|---|---|---|
| `id` | bigint | no | `nextval('catalog_build.spend_reservations_id_seq'::regclass)` |  |  |
| `amount` | numeric | no |  |  |  |
| `created_at` | timestamp with time zone | no | `now()` |  |  |
| `expires_at` | timestamp with time zone | no |  |  |  |
| `released_at` | timestamp with time zone | yes |  |  |  |

- Check: `CHECK ((amount >= (0)::numeric))`
- Primary key: `PRIMARY KEY (id)`
