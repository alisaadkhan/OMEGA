-- Facebook username key and the creator portal's do-not-re-add rules (owner decisions, 28 Dec). Additive (new
-- functions, one unique index, one table, one widened check), with one stated exception in step 4. No row is changed
-- or removed; step 2 only adds do-not-re-add entries.
--
--  1. SEC-011. Facebook ignores dots and capitals in a username: facebook.com/john.smith55, /johnsmith55 and
--     /John.Smith.55 are one page. Stored links (shown to people) stay as they are; gcp.profile_match_key gives the
--     comparison key (the API's profileMatchKey, creators/rules.ts): for a Facebook username link the lower-case link
--     without dots, for profile.php?id=<digits> the link, for every other platform the link unchanged.
--     gcp.suppression_hash is the do-not-re-add hash of that key (the API's urlHash); for Instagram, TikTok and
--     YouTube it is the same hash as before. A unique index allows each Facebook key once.
--     Limit: a numeric id (profile.php?id=…) and a username of the same page cannot be matched without asking
--     Facebook, which MUSHIN never does; they stay two keys.
--  2. Do-not-re-add entries written before this migration for a Facebook link with dots were keyed on the dotted
--     form. For each Facebook profile that still exists (a banned creator in Trash), the entry is added again under
--     its key, same origin. An erased profile's link is gone (only its hash was kept), so its entry cannot be re-keyed.
--  3. A creator who asked MUSHIN to remove an account can list it again: only its verified owner, only with consent
--     recorded here (creator.relist_consents), and only creator.relist_lift removes the removal entry. A ban, or an
--     entry of unknown origin, is never lifted from the portal; the CEO lifts a ban in the staff console.
--  4. A ban is always recorded. The list holds one entry per link, so a ban on a link that already had a removal
--     entry used to leave it a removal entry, which its owner could now lift. gcp.ban_creator_links records the ban on
--     that entry too. Exception (non-destructive, no data touched): platform.staff_lift_ban (0096) is replaced with the
--     same deletes plus one update: lifting a ban on such an entry clears only the ban; the person's removal stays.

-- 1. Comparison key and do-not-re-add hash -------------------------------------------------------------------------
create function gcp.profile_match_key(u text) returns text
  language sql immutable strict parallel safe set search_path = pg_catalog as $$
    select case
      when lower(btrim(u)) like 'https://facebook.com/profile.php?id=%' then lower(btrim(u))
      when lower(btrim(u)) like 'https://facebook.com/%' then 'https://facebook.com/' || replace(substr(lower(btrim(u)), 22), '.', '')
      else u
    end
$$;
create function gcp.suppression_hash(u text) returns text
  language sql stable strict parallel safe set search_path = pg_catalog as $$
    select encode(sha256(convert_to(lower(btrim(gcp.profile_match_key(u))), 'UTF8')), 'hex')
$$;
revoke all on function gcp.profile_match_key(text), gcp.suppression_hash(text) from public;
grant execute on function gcp.profile_match_key(text), gcp.suppression_hash(text) to mushin_worker, mushin_app;

do $$
begin
  if exists (select 1 from gcp.creator_profiles where platform = 'facebook'
             group by gcp.profile_match_key(canonical_url) having count(*) > 1) then
    raise exception '0163: two Facebook profiles are one username (dots or capitals differ); merge them, then migrate'
      using errcode = 'unique_violation';
  end if;
end $$;
create unique index creator_profiles_facebook_key on gcp.creator_profiles (gcp.profile_match_key(canonical_url))
  where platform = 'facebook';

-- 2. Re-key Facebook entries of profiles that still exist ------------------------------------------------------------
insert into gcp.creator_suppressions (url_hash, platform, removal_request_id, banned_creator_id)
select gcp.suppression_hash(p.canonical_url), 'facebook', s.removal_request_id, s.banned_creator_id
from gcp.creator_profiles p
join gcp.creator_suppressions s on s.url_hash = encode(sha256(convert_to(lower(btrim(p.canonical_url)), 'UTF8')), 'hex')
where p.platform = 'facebook'
on conflict (url_hash) do nothing;

-- 3. Listing a removed account again --------------------------------------------------------------------------------
create table creator.relist_consents (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references creator.accounts (id),
  profile_id uuid references gcp.creator_profiles (id) on delete set null,
  url_hash text not null check (url_hash ~ '^[0-9a-f]{64}$'),
  consent_version text not null check (length(consent_version) between 1 and 40),
  consented_at timestamptz not null default now(),
  unique (account_id, profile_id)
);
alter table creator.relist_consents enable row level security;
alter table creator.relist_consents force row level security;
revoke all on creator.relist_consents from public, mushin_app, mushin_worker;
-- Select and insert only: a consent is never edited or withdrawn by the API (the profile link is cleared if erased).
grant select, insert on creator.relist_consents to mushin_worker;
create policy relist_consents_worker on creator.relist_consents for all to mushin_worker using (true) with check (true);

alter table creator.security_events drop constraint security_events_kind_check,
  add constraint security_events_kind_check check (kind in ('claim_email_mismatch', 'claim_conflict', 'impersonator_marked',
    'manager_request', 'suppressed_link_refused', 'relist_consented', 'relist_completed'));

-- Lifts the removal entry of a profile its verified owner asked to list again, after checking everything again: the
-- profile waits for verification, the account holds its verified owner claim and consented for this very link, and
-- no ban or unknown-origin entry exists for it. Returns the number of entries removed (0: nothing was lifted).
create function creator.relist_lift(p_profile_id uuid, p_account_id uuid) returns integer
  language plpgsql volatile security definer set search_path = pg_catalog as $$
declare
  h text;
  n integer;
begin
  select gcp.suppression_hash(p.canonical_url) into h
    from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
    where p.id = p_profile_id and p.pending_creator_verification and c.status = 'hidden' and not c.trash_banned;
  if h is null then return 0; end if;
  if not exists (select 1 from creator.claims k join creator.accounts a on a.id = k.account_id
                 where k.profile_id = p_profile_id and k.account_id = p_account_id and a.status = 'active'
                   and k.relationship = 'owner' and k.state in ('verified_anchor', 'auto_verified_via_anchor')) then
    return 0;
  end if;
  if not exists (select 1 from creator.relist_consents c
                 where c.profile_id = p_profile_id and c.account_id = p_account_id and c.url_hash = h) then
    return 0;
  end if;
  if exists (select 1 from gcp.creator_suppressions s
             where s.url_hash = h and not (s.removal_request_id is not null and s.banned_creator_id is null)) then
    return 0;
  end if;
  delete from gcp.creator_suppressions s
    where s.url_hash = h and s.removal_request_id is not null and s.banned_creator_id is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function creator.relist_lift(uuid, uuid) from public;
grant execute on function creator.relist_lift(uuid, uuid) to mushin_worker;

-- 4. A ban is always recorded, and lifting it leaves a removal the person asked for --------------------------------
create function gcp.ban_creator_links(p_creator_id uuid) returns integer
  language sql volatile security definer set search_path = pg_catalog as $$
  with banned as (
    insert into gcp.creator_suppressions as s (url_hash, platform, banned_creator_id)
    select gcp.suppression_hash(p.canonical_url), p.platform, p_creator_id from gcp.creator_profiles p where p.creator_id = p_creator_id
    on conflict (url_hash) do update set banned_creator_id = excluded.banned_creator_id where s.banned_creator_id is null
    returning 1)
  select count(*)::integer from banned
$$;
revoke all on function gcp.ban_creator_links(uuid) from public;
grant execute on function gcp.ban_creator_links(uuid) to mushin_worker;

create or replace function platform.staff_lift_ban(p_creator_id uuid) returns integer
  language sql volatile security definer set search_path = pg_catalog as $$
  with gone as (
    delete from gcp.creator_suppressions s where s.banned_creator_id = p_creator_id and s.removal_request_id is null returning 1),
  kept as (
    update gcp.creator_suppressions s set banned_creator_id = null
    where s.banned_creator_id = p_creator_id and s.removal_request_id is not null returning 1)
  select ((select count(*) from gone) + (select count(*) from kept))::integer
$$;
revoke all on function platform.staff_lift_ban(uuid) from public;
grant execute on function platform.staff_lift_ban(uuid) to mushin_worker;
