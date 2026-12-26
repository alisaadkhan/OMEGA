-- Creator portal completion (Stage 2, CP-4, 26 Dec). Additive: widened checks, new columns with defaults, new tables,
-- one stricter function body. Nothing in 0154–0157 is dropped or loosened.
--
--   * Facebook as the fourth catalogue platform. Facebook data comes only from the creator, MUSHIN staff or a submitted
--     URL; the scraping and job tables (raw payloads, discovery and audience jobs, audience estimates, brand uploads)
--     keep their three platforms, so no collection job can ever exist for Facebook.
--   * Claim tokens: attempts, revocation; consumption refuses revoked tokens.
--   * Every verification attempt logged (append-only); one-time codes stored as hashes; security events written to a
--     logged-only sink (nothing is sent).
--   * A creator-submitted extra account stays hidden from brands until verified.
--   * Creator-published public profile, demographics (self-reported until staff verify), portfolio.
--   * Contact-leak events and the 2026-12-14 conduct warnings (issued by staff only, append-only).
--   * Protected minors: no claim on a protected minor becomes verified without a staff-reviewed proof.

-- 1. Facebook ---------------------------------------------------------------------------------------------------------
alter table gcp.creators drop constraint creators_primary_platform_check,
  add constraint creators_primary_platform_check check (primary_platform in ('instagram', 'tiktok', 'youtube', 'facebook'));
alter table gcp.creator_profiles drop constraint creator_profiles_platform_check,
  add constraint creator_profiles_platform_check check (platform in ('instagram', 'tiktok', 'youtube', 'facebook'));
alter table gcp.creator_links drop constraint creator_links_platform_check,
  add constraint creator_links_platform_check check (platform in ('instagram', 'tiktok', 'youtube', 'facebook', 'website'));
alter table gcp.creator_suppressions drop constraint creator_suppressions_platform_check,
  add constraint creator_suppressions_platform_check check (platform in ('instagram', 'tiktok', 'youtube', 'facebook'));
alter table wp.creator_profile_views drop constraint creator_profile_views_platform_check,
  add constraint creator_profile_views_platform_check check (platform in ('instagram', 'tiktok', 'youtube', 'facebook'));
alter table wp.account_opens drop constraint account_opens_platform_check,
  add constraint account_opens_platform_check check (platform in ('instagram', 'tiktok', 'youtube', 'facebook'));
alter table wp.creator_profile_reviews drop constraint creator_profile_reviews_platform_check,
  add constraint creator_profile_reviews_platform_check check (platform is null or platform in ('instagram', 'tiktok', 'youtube', 'facebook'));
alter table wp.creator_import_rows drop constraint creator_import_rows_platform_check,
  add constraint creator_import_rows_platform_check check (platform is null or platform in ('instagram', 'tiktok', 'youtube', 'facebook'));

-- How a social account entered the catalogue, and the platform's own account id (a numeric Facebook profile id, an
-- OAuth-proven channel id). A creator-submitted account is hidden from brands until a verified claim exists on it.
alter table gcp.creator_profiles
  add column added_via text not null default 'catalogue' check (added_via in ('catalogue', 'creator', 'staff', 'brand_url')),
  add column canonical_platform_id text check (char_length(canonical_platform_id) between 1 and 100),
  add column pending_creator_verification boolean not null default false,
  add constraint creator_profiles_pending_only_creator check (not pending_creator_verification or added_via = 'creator');
create unique index creator_profiles_platform_account_id on gcp.creator_profiles (platform, canonical_platform_id)
  where canonical_platform_id is not null;

-- 2. Creator accounts: availability and alert preferences -------------------------------------------------------------
alter table creator.accounts
  add column availability text not null default 'available' check (availability in ('available', 'busy', 'paused')),
  add column notify_claim_attempts boolean not null default true,
  add column notify_messages boolean not null default true,
  add column deletion_requested_at timestamptz;

-- 3. Claim tokens: attempts and revocation -----------------------------------------------------------------------------
alter table creator.claim_tokens
  add column attempt_count integer not null default 0 check (attempt_count between 0 and 10),
  add column last_attempt_at timestamptz,
  add column revoked_at timestamptz,
  add column revoke_reason text check (revoke_reason in ('too_many_attempts', 'owner_request', 'staff', 'superseded')),
  add constraint claim_tokens_revoke_reason check ((revoked_at is null) = (revoke_reason is null));
create index claim_tokens_profile on creator.claim_tokens (profile_id, created_at desc);

create function creator.claim_tokens_attempt_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if new.attempt_count < old.attempt_count or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'token attempts only grow and a revocation is final' using errcode = 'check_violation';
  end if;
  if new.used_at is not null and old.used_at is null and new.revoked_at is not null then
    raise exception 'a revoked claim token cannot be used' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger claim_tokens_attempt_guard before update on creator.claim_tokens for each row execute function creator.claim_tokens_attempt_guard();

-- Same contract as 0156, one more condition: a revoked token is never consumed.
create or replace function creator.consume_claim_token(p_hash bytea, p_account uuid) returns table (profile_id uuid, email_hash text)
  language sql volatile set search_path = pg_catalog as $$
  update creator.claim_tokens t set used_at = now(), used_by_account_id = p_account
  where t.token_hash = p_hash and t.used_at is null and t.revoked_at is null and t.expires_at > now()
  returning t.profile_id, t.email_hash
$$;

-- 4. Verification attempts (append-only audit) and one-time codes -------------------------------------------------------
create table creator.verification_attempts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references creator.accounts (id),
  claim_id uuid references creator.claims (id),
  profile_id uuid references gcp.creator_profiles (id),
  method text not null check (method in ('tier1_email', 'tier2_oauth', 'tier3a_anchor_link', 'tier3b_dm', 'tier3c_bio_code', 'tier3d_screenshot', 'staff_decision')),
  result text not null check (result in (
    'passed', 'failed', 'pending_review', 'email_mismatch', 'conflict', 'rate_limited', 'unavailable', 'blocked_minor',
    'lookalike_handle', 'shared_link_hub', 'approved', 'rejected', 'frozen', 'impersonator')),
  detail text check (char_length(detail) <= 500),
  source_url text check (source_url ~ '^https://' and char_length(source_url) <= 500),
  -- Private proof (a screenshot) in the private creator-proofs bucket; never a public URL.
  storage_key text check (storage_key ~ '^[a-z0-9/_.-]{1,200}$'),
  content_type text check (content_type in ('image/png', 'image/jpeg', 'image/webp')),
  evidence jsonb check (evidence is null or octet_length(evidence::text) <= 8000),
  reviewed_by_staff_id uuid references staff.staff_users (id),
  created_at timestamptz not null default now(),
  check (account_id is not null or reviewed_by_staff_id is not null),
  check (method <> 'staff_decision' or reviewed_by_staff_id is not null),
  check ((storage_key is null) = (content_type is null))
);
create index verification_attempts_claim on creator.verification_attempts (claim_id, created_at desc);
create index verification_attempts_account on creator.verification_attempts (account_id, created_at desc);
create index verification_attempts_review on creator.verification_attempts (created_at desc) where result = 'pending_review';
create trigger verification_attempts_append_only before update or delete on creator.verification_attempts
  for each row execute function creator.reject_change();

-- MUSHIN-XXXXXX codes for DM (3B) and temporary bio (3C) proof: only the SHA-256 is kept, 48 hours, used once.
create table creator.verification_codes (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references creator.claims (id),
  method text not null check (method in ('tier3b_dm', 'tier3c_bio_code')),
  code_hash bytea not null check (octet_length(code_hash) = 32),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  used_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '48 hours')
);
create unique index verification_codes_one_open on creator.verification_codes (claim_id, method) where used_at is null;
create function creator.verification_codes_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if old.used_at is not null or new.code_hash <> old.code_hash or new.claim_id <> old.claim_id or new.method <> old.method
     or new.expires_at > old.expires_at or new.created_at <> old.created_at then
    raise exception 'a verification code is used once and never edited' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger verification_codes_guard before update on creator.verification_codes for each row execute function creator.verification_codes_guard();

-- The security-alert sink: what would be emailed to the original verified address. Logged only; nothing sends it.
create table creator.security_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('claim_email_mismatch', 'claim_conflict', 'impersonator_marked', 'manager_request')),
  profile_id uuid references gcp.creator_profiles (id),
  claim_id uuid references creator.claims (id),
  recipient_hash text check (recipient_hash ~ '^[0-9a-f]{64}$'),
  delivery text not null default 'logged_only' check (delivery = 'logged_only'),
  detail jsonb check (detail is null or octet_length(detail::text) <= 4000),
  created_at timestamptz not null default now()
);
create index security_events_created on creator.security_events (created_at desc);
create trigger security_events_append_only before update or delete on creator.security_events
  for each row execute function creator.reject_change();

-- 5. Creator-published data -----------------------------------------------------------------------------------------
-- What a verified creator says about themselves, shown to brands as creator-provided next to (never instead of)
-- MUSHIN's measured fields. One row per catalogue creator.
create table creator.public_profiles (
  creator_id uuid primary key references gcp.creators (id) on delete cascade,
  account_id uuid not null references creator.accounts (id),
  bio text check (char_length(bio) <= 1000),
  languages text[] not null default '{}' check (cardinality(languages) <= 6),
  city text check (char_length(city) <= 60),
  country text check (country ~ '^[A-Z]{2}$'),
  niches text[] not null default '{}' check (cardinality(niches) <= 3),
  brand_safety text[] not null default '{}' check (cardinality(brand_safety) <= 12),
  updated_at timestamptz not null default now()
);

-- The creator's own rate card. Kept apart from platform.creator_rates, whose creator-origin rows only MUSHIN's CEO
-- enters from conversations (0142 guard); brands see both, labelled by source.
create table creator.rate_cards (
  creator_id uuid primary key references gcp.creators (id) on delete cascade,
  account_id uuid not null references creator.accounts (id),
  tiers jsonb not null check (jsonb_typeof(tiers) = 'array' and jsonb_array_length(tiers) <= 12 and octet_length(tiers::text) <= 20000),
  updated_at timestamptz not null default now()
);

create table creator.demographics (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references gcp.creator_profiles (id) on delete cascade,
  account_id uuid not null references creator.accounts (id),
  status text not null default 'self_reported' check (status in ('self_reported', 'pending_verification', 'verified', 'rejected')),
  breakdown jsonb not null check (octet_length(breakdown::text) <= 8000),
  proof_storage_key text check (proof_storage_key ~ '^[a-z0-9/_.-]{1,200}$'),
  proof_content_type text check (proof_content_type in ('image/png', 'image/jpeg', 'image/webp')),
  reviewed_by_staff_id uuid references staff.staff_users (id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  updated_at timestamptz not null default now(),
  check ((proof_storage_key is null) = (proof_content_type is null)),
  check (status <> 'pending_verification' or proof_storage_key is not null),
  check (status not in ('verified', 'rejected') or (reviewed_by_staff_id is not null and reviewed_at is not null))
);
-- A changed breakdown is the creator's word again: it drops back to self-reported (staff re-verify a new screenshot).
create function creator.demographics_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'UPDATE' and new.breakdown is distinct from old.breakdown and new.status = old.status and old.status <> 'self_reported' then
    new.status := 'self_reported';
    new.reviewed_by_staff_id := null;
    new.reviewed_at := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger demographics_guard before insert or update on creator.demographics for each row execute function creator.demographics_guard();

create table creator.portfolio_items (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references gcp.creators (id) on delete cascade,
  account_id uuid not null references creator.accounts (id),
  -- creator_added now; mushin_order rows are pinned by completed MUSHIN orders (Stage 3).
  kind text not null default 'creator_added' check (kind in ('creator_added', 'mushin_order')),
  order_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  url text check (url ~ '^https://' and char_length(url) <= 500),
  platform text check (platform in ('instagram', 'tiktok', 'youtube', 'facebook', 'website')),
  description text check (char_length(description) <= 1000),
  position smallint not null default 0 check (position between 0 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'mushin_order') = (order_id is not null))
);
create index portfolio_items_creator on creator.portfolio_items (creator_id, position, created_at);

-- 6. Contact leaks and conduct warnings (2026-12-14 terms) ---------------------------------------------------------------
-- A detected leak is a flag for a person to review, never a warning by itself (false positives such as times and prices).
create table platform.leakage_events (
  id uuid primary key default gen_random_uuid(),
  actor text not null check (actor in ('brand', 'creator')),
  user_id uuid not null references wp.users (id),
  workspace_id uuid references wp.workspaces (id) on delete cascade,
  context text not null check (context in ('approach_message', 'creator_reply', 'creator_bio', 'portfolio')),
  context_id uuid,
  kinds text[] not null check (cardinality(kinds) between 1 and 5),
  -- The text with the contact details already replaced: the raw details are never stored here.
  masked_excerpt text not null check (char_length(masked_excerpt) <= 600),
  status text not null default 'pending_review' check (status in ('pending_review', 'warning_issued', 'dismissed')),
  reviewed_by_staff_id uuid references staff.staff_users (id),
  reviewed_at timestamptz,
  review_reason text check (char_length(review_reason) <= 500),
  created_at timestamptz not null default now(),
  check ((status = 'pending_review') = (reviewed_by_staff_id is null)),
  check ((reviewed_by_staff_id is null) = (reviewed_at is null))
);
create index leakage_events_review on platform.leakage_events (created_at desc) where status = 'pending_review';
create index leakage_events_user on platform.leakage_events (user_id, created_at desc);
create function platform.leakage_events_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' then raise exception 'leakage events are kept' using errcode = 'insufficient_privilege'; end if;
  if old.status <> 'pending_review' or new.actor <> old.actor or new.user_id <> old.user_id or new.context <> old.context
     or new.kinds <> old.kinds or new.masked_excerpt <> old.masked_excerpt or new.created_at <> old.created_at then
    raise exception 'a reviewed leakage event is final; only its review can be recorded once' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger leakage_events_guard before update or delete on platform.leakage_events for each row execute function platform.leakage_events_guard();

create table platform.conduct_warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references wp.users (id),
  leakage_event_id uuid not null unique references platform.leakage_events (id),
  warning_number smallint not null check (warning_number between 1 and 50),
  issued_by_staff_id uuid not null references staff.staff_users (id),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(),
  unique (user_id, warning_number)
);
create trigger conduct_warnings_append_only before update or delete on platform.conduct_warnings
  for each row execute function creator.reject_change();

-- 7. Protected minors: verification needs a person ----------------------------------------------------------------------
create function creator.claims_minor_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if new.state in ('verified_anchor', 'auto_verified_via_anchor') and (tg_op = 'INSERT' or old.state is distinct from new.state)
     and exists (
       select 1 from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
       where p.id = new.profile_id and c.is_minor and c.minor_override_by_staff_id is null)
     and not exists (
       select 1 from creator.verification_proofs v where v.claim_id = new.id and v.reviewed_by_staff_id is not null) then
    raise exception 'a protected minor''s claim is verified only by MUSHIN staff' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger claims_minor_guard before insert or update on creator.claims for each row execute function creator.claims_minor_guard();

-- Whether a social account's creator is a protected minor (portal, messages, auto-ingest checks).
create function creator.profile_is_protected_minor(p_profile uuid) returns boolean
  language sql stable set search_path = pg_catalog as $$
  select coalesce((select c.is_minor and c.minor_override_by_staff_id is null
                   from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id where p.id = p_profile), false)
$$;

-- Brand-side "Claimed" badge and filter: which catalogue creators have a verified owner. Ids and a yes/no only; claims
-- themselves stay unreadable to brands.
create function creator.claimed_creator_ids(p_ids uuid[]) returns setof uuid
  language sql stable security definer set search_path = pg_catalog as $$
  select distinct p.creator_id from creator.claims c join gcp.creator_profiles p on p.id = c.profile_id
  where p.creator_id = any(p_ids) and c.relationship = 'owner' and c.state in ('verified_anchor', 'auto_verified_via_anchor')
$$;
create function creator.creator_is_claimed(p_creator uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from creator.claims c join gcp.creator_profiles p on p.id = c.profile_id
    where p.creator_id = p_creator and c.relationship = 'owner' and c.state in ('verified_anchor', 'auto_verified_via_anchor'))
$$;

-- Reads the portal makes across tenants, each scoped by its argument. wp.users and wp.approaches are visible only to
-- their own user / workspace under RLS, so the API's system role reads them here (the 0026 staff-view pattern):
-- the person's own confirmed sign-in email (Tier 1), a claimant's email for staff queues, and the brand
-- conversations about one verified creator (never the reply token in a listing).
create function creator.user_confirmed_email(p_user uuid) returns text
  language sql stable security definer set search_path = pg_catalog as $$
  select u.email from wp.users u
  where u.id = p_user and u.email_confirmed_for is not null and lower(btrim(u.email_confirmed_for)) = lower(btrim(u.email))
$$;
create function creator.user_email(p_user uuid) returns text
  language sql stable security definer set search_path = pg_catalog as $$
  select u.email from wp.users u where u.id = p_user
$$;
create function creator.creator_threads(p_creator uuid)
  returns table (id uuid, brand text, subject text, status text, last_message_at timestamptz, messages jsonb)
  language sql stable security definer set search_path = pg_catalog as $$
  select a.id, w.name, a.subject, a.status, a.last_message_at,
    coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'direction', m.direction, 'body', m.body, 'created_at', m.created_at) order by m.created_at)
      from wp.approach_messages m where m.approach_id = a.id and (m.direction = 'in' or m.status = 'sent')), '[]'::jsonb)
  from wp.approaches a join wp.workspaces w on w.id = a.workspace_id
  where a.creator_id = p_creator order by a.last_message_at desc limit 50
$$;
create function creator.creator_thread_target(p_creator uuid, p_approach uuid) returns table (reply_token text, status text)
  language sql stable security definer set search_path = pg_catalog as $$
  select a.reply_token, a.status from wp.approaches a where a.id = p_approach and a.creator_id = p_creator
$$;
create function creator.creator_unread_count(p_creator uuid) returns integer
  language sql stable security definer set search_path = pg_catalog as $$
  select count(*)::integer from wp.approach_messages m join wp.approaches p on p.id = m.approach_id
  where p.creator_id = p_creator and m.direction = 'out' and m.status = 'sent' and m.created_at > coalesce(
    (select max(r.created_at) from wp.approach_messages r where r.approach_id = p.id and r.direction = 'in'), '-infinity')
$$;

-- 8. Access: forced RLS; the API's system role writes after its own checks; a signed-in person reads only their own.
alter table creator.verification_attempts enable row level security;
alter table creator.verification_attempts force row level security;
alter table creator.verification_codes enable row level security;
alter table creator.verification_codes force row level security;
alter table creator.security_events enable row level security;
alter table creator.security_events force row level security;
alter table creator.public_profiles enable row level security;
alter table creator.public_profiles force row level security;
alter table creator.rate_cards enable row level security;
alter table creator.rate_cards force row level security;
alter table creator.demographics enable row level security;
alter table creator.demographics force row level security;
alter table creator.portfolio_items enable row level security;
alter table creator.portfolio_items force row level security;
alter table platform.leakage_events enable row level security;
alter table platform.leakage_events force row level security;
alter table platform.conduct_warnings enable row level security;
alter table platform.conduct_warnings force row level security;

revoke all on creator.verification_attempts, creator.verification_codes, creator.security_events, creator.public_profiles, creator.rate_cards,
  creator.demographics, creator.portfolio_items, platform.leakage_events, platform.conduct_warnings from public, mushin_app, mushin_worker;
grant select, insert on creator.verification_attempts, creator.security_events, platform.conduct_warnings to mushin_worker;
grant select, insert, update on creator.verification_codes, platform.leakage_events to mushin_worker;
grant select, insert, update, delete on creator.public_profiles, creator.rate_cards, creator.demographics, creator.portfolio_items to mushin_worker;
-- Brands read published creator data through the API (system role); a creator reads their own rows directly.
grant select on creator.public_profiles, creator.rate_cards, creator.demographics, creator.portfolio_items to mushin_app;

create policy attempts_worker on creator.verification_attempts for all to mushin_worker using (true) with check (true);
create policy codes_worker on creator.verification_codes for all to mushin_worker using (true) with check (true);
create policy security_events_worker on creator.security_events for all to mushin_worker using (true) with check (true);
create policy public_profiles_worker on creator.public_profiles for all to mushin_worker using (true) with check (true);
create policy rate_cards_worker on creator.rate_cards for all to mushin_worker using (true) with check (true);
create policy demographics_worker on creator.demographics for all to mushin_worker using (true) with check (true);
create policy portfolio_worker on creator.portfolio_items for all to mushin_worker using (true) with check (true);
create policy leakage_worker on platform.leakage_events for all to mushin_worker using (true) with check (true);
create policy warnings_worker on platform.conduct_warnings for all to mushin_worker using (true) with check (true);
create policy public_profiles_own on creator.public_profiles for select to mushin_app
  using (account_id in (select a.id from creator.accounts a where a.user_id = platform.current_user_id()));
create policy rate_cards_own on creator.rate_cards for select to mushin_app
  using (account_id in (select a.id from creator.accounts a where a.user_id = platform.current_user_id()));
create policy demographics_own on creator.demographics for select to mushin_app
  using (account_id in (select a.id from creator.accounts a where a.user_id = platform.current_user_id()));
create policy portfolio_own on creator.portfolio_items for select to mushin_app
  using (account_id in (select a.id from creator.accounts a where a.user_id = platform.current_user_id()));

revoke all on function creator.claims_minor_guard(), creator.profile_is_protected_minor(uuid), creator.claim_tokens_attempt_guard(),
  creator.verification_codes_guard(), creator.demographics_guard(), platform.leakage_events_guard() from public;
grant execute on function creator.profile_is_protected_minor(uuid) to mushin_worker;
revoke all on function creator.consume_claim_token(bytea, uuid) from public;
grant execute on function creator.consume_claim_token(bytea, uuid) to mushin_worker;
revoke all on function creator.claimed_creator_ids(uuid[]), creator.creator_is_claimed(uuid) from public;
grant execute on function creator.claimed_creator_ids(uuid[]), creator.creator_is_claimed(uuid) to mushin_app, mushin_worker;
revoke all on function creator.user_confirmed_email(uuid), creator.user_email(uuid), creator.creator_threads(uuid),
  creator.creator_thread_target(uuid, uuid), creator.creator_unread_count(uuid) from public;
grant execute on function creator.user_confirmed_email(uuid), creator.user_email(uuid), creator.creator_threads(uuid),
  creator.creator_thread_target(uuid, uuid), creator.creator_unread_count(uuid) to mushin_worker;
