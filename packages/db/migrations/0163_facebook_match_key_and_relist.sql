-- Facebook username key and the creator portal's do-not-re-add rules (owner decisions, 28 Dec). Additive (new
-- functions, one unique index, two tables, one widened check), with one stated exception in step 4. No row is removed;
-- steps 2 and 4 only add do-not-re-add entries or make an existing one stricter (never weaker).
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
--     its key, same origin; where the key already has an entry, that entry takes the stricter origin (a ban, or an
--     unknown origin, outranks a removal). An erased profile's link is gone (only its hash was kept), so its entry
--     cannot be re-keyed.
--  3. A creator who asked MUSHIN to remove an account can list it again: only its verified owner, only with consent
--     recorded here (creator.relist_consents), and only creator.relist_lift removes the removal entry, keeping a record
--     (creator.relist_lifts). A lift stands only while creator.relist_stands holds (the owner who consented keeps a
--     verified owner claim from an active, undeleted account; no newer removal request) and the page stays settled: creator.relist_restore puts back every other lift (staff
--     froze, rejected or marked a claim; whoever else vouches for the page), merging the removal into an entry that was
--     banned meanwhile, and returns those pages so the API hides any still visible. A ban, or an entry of unknown origin, is never lifted from the
--     portal; the CEO lifts a ban in the staff console.
--  4. A ban is always recorded. The list holds one entry per link, so a ban on a link that already had a removal
--     entry used to leave it a removal entry, which its owner could now lift. gcp.ban_creator_links records the ban on
--     that entry too, and every creator already banned is recorded again (a ban skipped that way before 0163 is
--     restored). Exception (non-destructive, no data touched): platform.staff_lift_ban (0096) is replaced with the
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
insert into gcp.creator_suppressions as s (url_hash, platform, removal_request_id, banned_creator_id)
select gcp.suppression_hash(p.canonical_url), 'facebook', old.removal_request_id, old.banned_creator_id
from gcp.creator_profiles p
join gcp.creator_suppressions old on old.url_hash = encode(sha256(convert_to(lower(btrim(p.canonical_url)), 'UTF8')), 'hex')
where p.platform = 'facebook'
on conflict (url_hash) do update set
  banned_creator_id = coalesce(s.banned_creator_id, excluded.banned_creator_id),
  removal_request_id = case when excluded.removal_request_id is null and excluded.banned_creator_id is null then null
                            else s.removal_request_id end
where (s.banned_creator_id is null and excluded.banned_creator_id is not null)
   or (s.removal_request_id is not null and excluded.removal_request_id is null and excluded.banned_creator_id is null);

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

-- Each removal entry a re-listing lifted, so it can be put back (written only by the two functions below).
create table creator.relist_lifts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references creator.accounts (id),
  profile_id uuid references gcp.creator_profiles (id) on delete set null,
  url_hash text not null check (url_hash ~ '^[0-9a-f]{64}$'),
  platform text not null check (platform in ('instagram', 'tiktok', 'youtube', 'facebook')),
  removal_request_id uuid not null references gcp.removal_requests (id),
  lifted_at timestamptz not null default now(),
  restored_at timestamptz
);
create index relist_lifts_account on creator.relist_lifts (account_id) where restored_at is null;
alter table creator.relist_lifts enable row level security;
alter table creator.relist_lifts force row level security;
revoke all on creator.relist_lifts from public, mushin_app, mushin_worker;
grant select on creator.relist_lifts to mushin_worker;
create policy relist_lifts_worker on creator.relist_lifts for select to mushin_worker using (true);

alter table creator.security_events drop constraint security_events_kind_check,
  add constraint security_events_kind_check check (kind in ('claim_email_mismatch', 'claim_conflict', 'impersonator_marked',
    'manager_request', 'suppressed_link_refused', 'relist_consented', 'relist_completed', 'relist_restored'));

-- Lifts the removal entry of a profile its verified owner asked to list again, after checking everything again: the
-- profile waits for verification, the account holds its verified owner claim and consented for this very link, and
-- no ban or unknown-origin entry exists for it. Returns the number of entries removed (0: nothing was lifted).
-- Whether a re-listing still stands on its owner's consent: that owner holds a verified owner claim on the page, from
-- an active creator account with no deletion request, whose MUSHIN user is not deleted; the consent names this link;
-- and no reviewed (processed) removal request naming the link arrived after the consent. A request still under review
-- does not end the consent (anyone can send one; it already hides the page, and a rejection must bring it back), but it
-- stops a new lift (creator.relist_lift). The single rule both functions
-- below use: the lift, and putting it back.
create function creator.relist_stands(p_profile_id uuid, p_account_id uuid, p_url_hash text) returns boolean
  language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from creator.claims k
                 join creator.accounts a on a.id = k.account_id
                 join wp.users u on u.id = a.user_id
                 where k.profile_id = p_profile_id and k.account_id = p_account_id and k.relationship = 'owner'
                   and k.state in ('verified_anchor', 'auto_verified_via_anchor')
                   and a.status = 'active' and a.deletion_requested_at is null and u.status <> 'deleted')
     and exists (select 1 from creator.relist_consents c
                 where c.profile_id = p_profile_id and c.account_id = p_account_id and c.url_hash = p_url_hash
                   and not exists (select 1 from gcp.removal_requests r cross join lateral unnest(r.urls) as x(url)
                                   where r.created_at > c.consented_at and r.status = 'processed'
                                     and gcp.suppression_hash(x.url) = p_url_hash))
$$;
revoke all on function creator.relist_stands(uuid, uuid, text) from public;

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
  if not creator.relist_stands(p_profile_id, p_account_id, h) then return 0; end if;
  if exists (select 1 from creator.relist_consents c
             join gcp.removal_requests r on r.created_at > c.consented_at and r.status = 'received'
             cross join lateral unnest(r.urls) as x(url)
             where c.profile_id = p_profile_id and c.account_id = p_account_id and gcp.suppression_hash(x.url) = h) then
    return 0;
  end if;
  if exists (select 1 from gcp.creator_suppressions s
             where s.url_hash = h and not (s.removal_request_id is not null and s.banned_creator_id is null)) then
    return 0;
  end if;
  with gone as (
    delete from gcp.creator_suppressions s
    where s.url_hash = h and s.removal_request_id is not null and s.banned_creator_id is null
    returning s.url_hash, s.platform, s.removal_request_id)
  insert into creator.relist_lifts (account_id, profile_id, url_hash, platform, removal_request_id)
  select p_account_id, p_profile_id, g.url_hash, g.platform, g.removal_request_id from gone g;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function creator.relist_lift(uuid, uuid) from public;
grant execute on function creator.relist_lift(uuid, uuid) to mushin_worker;

-- Puts back every lifted removal that no longer stands: its page is gone or waits for verification again, or
-- creator.relist_stands is false (that owner's claim frozen, rejected or suspended; their account deleted or its
-- deletion asked for; a newer removal request). Who else vouches for the page does not count: only that owner
-- consented. On an entry banned meanwhile, the removal is merged
-- in, so lifting the ban later leaves it. Returns the page of each lift put back (null once the page is gone).
create function creator.relist_restore() returns setof uuid
  language sql volatile security definer set search_path = pg_catalog as $$
  with back as (
    update creator.relist_lifts l set restored_at = now()
    where l.restored_at is null
      and (not exists (select 1 from gcp.creator_profiles p where p.id = l.profile_id and not p.pending_creator_verification)
        or not creator.relist_stands(l.profile_id, l.account_id, l.url_hash))
    returning l.profile_id, l.url_hash, l.platform, l.removal_request_id),
  put as (
    insert into gcp.creator_suppressions as s (url_hash, platform, removal_request_id)
    select b.url_hash, b.platform, b.removal_request_id from back b
    on conflict (url_hash) do update set removal_request_id = excluded.removal_request_id
      where s.removal_request_id is null and s.banned_creator_id is not null
    returning 1)
  select b.profile_id from back b
$$;
revoke all on function creator.relist_restore() from public;
grant execute on function creator.relist_restore() to mushin_worker;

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
-- Every creator already banned, again: a ban that met a removal entry before 0163 was skipped, and is recorded now.
do $$
begin
  perform gcp.ban_creator_links(c.id) from gcp.creators c where c.trash_banned;
end $$;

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
