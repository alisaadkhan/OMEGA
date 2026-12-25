-- Creator portal foundation (Phase 2A, spec Part B / C, overnight CP-4, 25 Dec). Additive only: a new `creator` schema;
-- no existing table, row, function or policy changes. Nothing reads these tables yet; no route or screen uses them.
--
-- Anti-impersonation rules enforced here, so no server bug can skip them:
--   * zero auto-claim: a claim starts `unverified` (or `linked_pending` for an extra account of an already-verified
--     creator); it can never be inserted verified;
--   * a claim becomes verified only with a proof receipt of the same method (`verification_proofs`), which is
--     append-only for every role, the owner included;
--   * one verified owner per social account (partial unique index); a second claimant stays unverified or disputed;
--   * an account verified via its anchor's links needs an anchor that is itself verified and belongs to the same creator
--     account;
--   * state changes follow one transition table (`creator.claim_transition_allowed`), mirrored by
--     apps/api/src/modules/creator-portal/claim-state.ts and checked pair by pair in its integration test;
--   * claim tokens are stored only as SHA-256, expire within 14 days and are used once (`creator.consume_claim_token`);
--   * drafts are private and can never stage a locked field (followers, engagement, badges, minor status, …).

create schema if not exists creator;
revoke all on schema creator from public;
grant usage on schema creator to mushin_app, mushin_worker;

-- A person's creator role, next to (never instead of) any brand workspace membership: one sign-in can hold both.
create table creator.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references wp.users (id),
  status text not null default 'active' check (status in ('active', 'suspended')),
  agreement_version text,
  agreement_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  check ((agreement_version is null) = (agreement_accepted_at is null))
);

create table creator.claims (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references creator.accounts (id),
  -- The social account claimed; its canonical creator is read through gcp.creator_profiles, so a merge moves it along.
  profile_id uuid not null references gcp.creator_profiles (id),
  relationship text not null default 'owner' check (relationship in ('owner', 'authorized_manager')),
  state text not null default 'unverified' check (state in (
    'unverified', 'pending_review', 'verified_anchor', 'linked_pending', 'auto_verified_via_anchor', 'disputed_claim', 'rejected', 'suspended')),
  method text check (method in ('tier1_email', 'tier2_oauth', 'tier3a_anchor_link', 'tier3b_dm', 'tier3c_bio_code', 'tier3d_screenshot')),
  anchor_claim_id uuid references creator.claims (id),
  state_reason text check (char_length(state_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, profile_id),
  check (state not in ('verified_anchor', 'auto_verified_via_anchor') or method is not null),
  check (state <> 'auto_verified_via_anchor' or (method = 'tier3a_anchor_link' and anchor_claim_id is not null)),
  check (anchor_claim_id is distinct from id)
);
create unique index claims_one_verified_owner on creator.claims (profile_id)
  where relationship = 'owner' and state in ('verified_anchor', 'auto_verified_via_anchor');
create index claims_profile on creator.claims (profile_id);

create table creator.verification_proofs (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references creator.claims (id),
  method text not null check (method in ('tier1_email', 'tier2_oauth', 'tier3a_anchor_link', 'tier3b_dm', 'tier3c_bio_code', 'tier3d_screenshot')),
  -- The platform's own account id (never a display name) and a hash of the provider subject; OAuth tokens are not kept.
  platform_account_id text check (char_length(platform_account_id) <= 200),
  provider_subject_hash text check (provider_subject_hash ~ '^[0-9a-f]{64}$'),
  -- Tier 3A: the public URL on the anchor that links to this account (spot-check evidence for staff).
  evidence_url text check (evidence_url ~ '^https://' and char_length(evidence_url) <= 500),
  reviewed_by_staff_id uuid references staff.staff_users (id),
  created_at timestamptz not null default now(),
  check (method <> 'tier3a_anchor_link' or evidence_url is not null),
  -- DM proof and screenshots are confirmed by a person; OAuth needs the platform account id.
  check (method not in ('tier3b_dm', 'tier3d_screenshot') or reviewed_by_staff_id is not null),
  check (method <> 'tier2_oauth' or (platform_account_id is not null and provider_subject_hash is not null))
);
create index verification_proofs_claim on creator.verification_proofs (claim_id);

create table creator.claim_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  profile_id uuid not null references gcp.creator_profiles (id),
  -- SHA-256 of the address the outreach went to: Tier 1 needs the signed-in, provider-verified email to match it.
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_at timestamptz,
  used_by_account_id uuid references creator.accounts (id),
  check (expires_at > created_at and expires_at <= created_at + interval '14 days'),
  check ((used_at is null) = (used_by_account_id is null))
);

-- Private staged edits (sandbox mode): never published to the catalogue from here, and never a locked field.
create table creator.profile_drafts (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references creator.claims (id),
  field text not null check (field in ('bio', 'languages', 'city', 'country', 'niches', 'rates', 'demographics', 'portfolio', 'availability', 'brand_safety')),
  value jsonb not null check (octet_length(value::text) <= 20000),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'published', 'discarded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profile_drafts_one_open on creator.profile_drafts (claim_id, field) where status = 'draft';

-- The transition table (mirrored in claim-state.ts).
create function creator.claim_transition_allowed(p_from text, p_to text) returns boolean
  language sql immutable set search_path = pg_catalog as $$
  select (p_from, p_to) in (
    ('unverified', 'pending_review'), ('unverified', 'verified_anchor'), ('unverified', 'disputed_claim'), ('unverified', 'rejected'),
    ('pending_review', 'unverified'), ('pending_review', 'verified_anchor'), ('pending_review', 'disputed_claim'), ('pending_review', 'rejected'),
    ('linked_pending', 'pending_review'), ('linked_pending', 'verified_anchor'), ('linked_pending', 'auto_verified_via_anchor'),
    ('linked_pending', 'disputed_claim'), ('linked_pending', 'rejected'),
    ('verified_anchor', 'disputed_claim'), ('verified_anchor', 'suspended'),
    ('auto_verified_via_anchor', 'verified_anchor'), ('auto_verified_via_anchor', 'disputed_claim'),
    ('auto_verified_via_anchor', 'rejected'), ('auto_verified_via_anchor', 'suspended'),
    ('disputed_claim', 'verified_anchor'), ('disputed_claim', 'rejected'), ('disputed_claim', 'suspended'),
    ('rejected', 'pending_review'),
    ('suspended', 'verified_anchor'), ('suspended', 'rejected')
  )
$$;

create function creator.claims_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.state not in ('unverified', 'linked_pending') then
      raise exception 'a claim starts unverified' using errcode = 'check_violation';
    end if;
    if new.state = 'linked_pending' and not exists (
      select 1 from creator.claims a where a.account_id = new.account_id and a.state in ('verified_anchor', 'auto_verified_via_anchor')) then
      raise exception 'an extra account needs a verified anchor first' using errcode = 'check_violation';
    end if;
  else
    if new.account_id <> old.account_id or new.profile_id <> old.profile_id or new.relationship <> old.relationship then
      raise exception 'a claim''s account, social account and relationship cannot change' using errcode = 'check_violation';
    end if;
    if new.state <> old.state and not creator.claim_transition_allowed(old.state, new.state) then
      raise exception 'claim state % cannot become %', old.state, new.state using errcode = 'check_violation';
    end if;
  end if;
  -- Checked again when a verified claim's method or anchor changes, so neither can be swapped without its own proof.
  if new.state in ('verified_anchor', 'auto_verified_via_anchor') and (tg_op = 'INSERT' or old.state <> new.state
      or old.method is distinct from new.method or old.anchor_claim_id is distinct from new.anchor_claim_id) then
    if not exists (select 1 from creator.verification_proofs p where p.claim_id = new.id and p.method = new.method) then
      raise exception 'a verified claim needs a proof receipt of the same method' using errcode = 'check_violation';
    end if;
  end if;
  if new.state = 'auto_verified_via_anchor' and (tg_op = 'INSERT' or old.state <> new.state or old.anchor_claim_id is distinct from new.anchor_claim_id) then
    if not exists (
      select 1 from creator.claims a where a.id = new.anchor_claim_id and a.account_id = new.account_id and a.state = 'verified_anchor') then
      raise exception 'the anchor must be a verified claim of the same creator account' using errcode = 'check_violation';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger claims_guard before insert or update on creator.claims for each row execute function creator.claims_guard();

create function creator.reject_change() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;
create trigger verification_proofs_append_only before update or delete on creator.verification_proofs
  for each row execute function creator.reject_change();

create function creator.claim_tokens_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if old.used_at is not null or new.token_hash <> old.token_hash or new.profile_id <> old.profile_id
     or new.email_hash <> old.email_hash or new.expires_at <> old.expires_at or new.created_at <> old.created_at then
    raise exception 'a claim token is used once and never edited' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger claim_tokens_guard before update on creator.claim_tokens for each row execute function creator.claim_tokens_guard();

-- Single use under concurrency: the row lock of the update makes a second, simultaneous use find nothing.
create function creator.consume_claim_token(p_hash bytea, p_account uuid) returns table (profile_id uuid, email_hash text)
  language sql volatile set search_path = pg_catalog as $$
  update creator.claim_tokens t set used_at = now(), used_by_account_id = p_account
  where t.token_hash = p_hash and t.used_at is null and t.expires_at > now()
  returning t.profile_id, t.email_hash
$$;

-- Access: every table under forced RLS. The API's system role (mushin_worker) does all writes after its own checks;
-- a signed-in person (mushin_app with app.user_id) may read only their own account, claims and drafts. Tokens and
-- proofs are never readable by the app role.
alter table creator.accounts enable row level security;
alter table creator.accounts force row level security;
alter table creator.claims enable row level security;
alter table creator.claims force row level security;
alter table creator.verification_proofs enable row level security;
alter table creator.verification_proofs force row level security;
alter table creator.claim_tokens enable row level security;
alter table creator.claim_tokens force row level security;
alter table creator.profile_drafts enable row level security;
alter table creator.profile_drafts force row level security;

revoke all on all tables in schema creator from public, mushin_app, mushin_worker;
grant select on creator.accounts, creator.claims, creator.profile_drafts to mushin_app;
grant select, insert, update on creator.accounts, creator.claims, creator.claim_tokens, creator.profile_drafts to mushin_worker;
grant select, insert on creator.verification_proofs to mushin_worker;

create policy accounts_own on creator.accounts for select to mushin_app using (user_id = platform.current_user_id());
create policy claims_own on creator.claims for select to mushin_app
  using (account_id in (select a.id from creator.accounts a where a.user_id = platform.current_user_id()));
create policy drafts_own on creator.profile_drafts for select to mushin_app
  using (claim_id in (select c.id from creator.claims c join creator.accounts a on a.id = c.account_id where a.user_id = platform.current_user_id()));
create policy accounts_worker on creator.accounts for all to mushin_worker using (true) with check (true);
create policy claims_worker on creator.claims for all to mushin_worker using (true) with check (true);
create policy proofs_worker on creator.verification_proofs for all to mushin_worker using (true) with check (true);
create policy tokens_worker on creator.claim_tokens for all to mushin_worker using (true) with check (true);
create policy drafts_worker on creator.profile_drafts for all to mushin_worker using (true) with check (true);

revoke all on function creator.claim_transition_allowed(text, text), creator.consume_claim_token(bytea, uuid) from public;
grant execute on function creator.claim_transition_allowed(text, text) to mushin_app, mushin_worker;
grant execute on function creator.consume_claim_token(bytea, uuid) to mushin_worker;
