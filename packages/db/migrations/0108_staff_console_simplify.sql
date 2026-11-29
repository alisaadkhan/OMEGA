-- Staff console (owner, 29 Nov). (1) Users page ("add pfp"): the customer's own profile photo next to the account and its people.
-- Photos are the small square JPEGs customers upload in Settings (data URLs, at most 150 KB); anything else is left out.
create or replace function platform.staff_workspaces_full(p_query text) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
    select w.id, w.name, w.created_at "createdAt", o.email "ownerEmail",
      case when o.avatar_url like 'data:image/%' and length(o.avatar_url) <= 210000 then o.avatar_url end "ownerAvatarUrl",
      (select count(*) from wp.workspace_members m where m.workspace_id = w.id) members,
      (select s.status from wp.subscriptions s where s.workspace_id = w.id order by s.created_at desc limit 1) "subscriptionStatus",
      (select count(*) from wp.discovery_jobs j where j.workspace_id = w.id and j.created_at > now() - interval '30 days') "jobs30d",
      (select count(*) from wp.support_tickets k where k.workspace_id = w.id and k.status in ('open', 'waiting_on_customer')) "openTickets"
    from wp.workspaces w join wp.users o on o.id = w.owner_user_id
    where p_query = '' or w.name ilike '%' || p_query || '%' or w.id::text = p_query
      or o.email ilike '%' || p_query || '%'
      or exists (select 1 from wp.workspace_members m join wp.users u on u.id = m.user_id where m.workspace_id = w.id and (u.email ilike '%' || p_query || '%' or u.id::text = p_query))
    order by w.created_at desc limit 100) t
$$;

create or replace function platform.staff_workspace_members(p_workspace uuid) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t."joinedAt"), '[]'::jsonb) from (
    select u.display_name "name", u.email, m.role, m.created_at "joinedAt",
      case when u.avatar_url like 'data:image/%' and length(u.avatar_url) <= 210000 then u.avatar_url end "avatarUrl"
    from wp.workspace_members m join wp.users u on u.id = m.user_id
    where m.workspace_id = p_workspace and u.status <> 'deleted') t
$$;

-- No Approvals page (owner, 29 Nov: "remove approvals"): the CEO (Super Admin) changes a staff member's role or suspends
-- them in one step, like a credit grant. Still flagged as self-approved, audited, never on their own account, and the
-- trigger still checks the decider is an active Super Admin. Everyone else keeps the two-person rule.
alter table staff.approvals drop constraint approvals_decider_check;
alter table staff.approvals add constraint approvals_decider_check check (
  decided_by is null
  or (decided_by <> requested_by and not self_approved)
  or (decided_by = requested_by and self_approved and action_type in ('credits.grant', 'staff.role.change', 'staff.suspend'))
);

-- Stats & Usage (owner design, 29 Nov): the searchable catalogue per platform with its most common niche, the creators
-- customers opened and saved most (with their followers and engagement), and the niches searched on each platform.
-- Counts only; no search text is stored.
create or replace function platform.staff_catalogue_stats(p_days integer) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  with since as (select now() - make_interval(days => greatest(least(p_days, 365), 1)) t),
  live as (
    select c.id, c.display_name, c.primary_handle, c.primary_platform, c.niche_main, c.city, c.created_at
    from gcp.creators c join gcp.creator_search_documents d on d.creator_id = c.id
    where c.status = 'active' and d.eligible),
  acts as (
    select v.creator_id, 1 views, 0 saves from wp.creator_profile_views v, since where v.viewed_at >= since.t
    union all select m.creator_id, 0, 1 from wp.list_members m, since where m.added_at >= since.t
    union all select k.creator_id, 0, 1 from wp.campaign_creators k, since where k.added_at >= since.t),
  scored as (select a.creator_id, sum(a.views)::int views, sum(a.saves)::int saves from acts a group by 1),
  top as (
    select c.id, c.display_name, c.primary_handle, c.primary_platform, c.niche_main, c.city, s.views, s.saves,
      (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) followers,
      (select p.engagement_rate from gcp.creator_profiles p where p.creator_id = c.id order by p.followers desc nulls last limit 1) er,
      (select array_agg(distinct p.platform) from gcp.creator_profiles p where p.creator_id = c.id) platforms,
      row_number() over (partition by c.primary_platform order by s.views desc, s.saves desc, c.id) pr,
      row_number() over (order by s.views + s.saves desc, s.views desc, c.id) r
    from scored s join gcp.creators c on c.id = s.creator_id where c.status in ('active', 'hidden')),
  searches as (select s.* from wp.search_events s, since where s.created_at >= since.t)
  select jsonb_build_object(
    'days', greatest(least(p_days, 365), 1),
    'catalogue', jsonb_build_object(
      'total', (select count(*) from live),
      'added', (select count(*) from live, since where live.created_at >= since.t),
      'platforms', coalesce((select jsonb_agg(jsonb_build_object('platform', x.p, 'creators', x.n, 'topNiche', x.niche) order by x.n desc) from (
        select l.primary_platform p, count(*)::int n,
          (select l2.niche_main from live l2 where l2.primary_platform = l.primary_platform and l2.niche_main is not null group by 1 order by count(*) desc, 1 limit 1) niche
        from live l group by 1) x), '[]'::jsonb)),
    'topCreators', coalesce((select jsonb_agg(jsonb_build_object('creatorId', t.id, 'name', t.display_name, 'handle', t.primary_handle, 'platform', t.primary_platform,
        'niche', t.niche_main, 'city', t.city, 'followers', t.followers, 'engagementRate', t.er, 'platforms', coalesce(t.platforms, '{}'), 'views', t.views, 'saves', t.saves) order by t.r)
      from top t where t.r <= 20), '[]'::jsonb),
    'topByPlatform', coalesce((select jsonb_agg(jsonb_build_object('creatorId', t.id, 'name', t.display_name, 'handle', t.primary_handle, 'platform', t.primary_platform,
        'niche', t.niche_main, 'followers', t.followers, 'views', t.views) order by t.primary_platform, t.pr)
      from top t where t.pr <= 5), '[]'::jsonb),
    'nichesByPlatform', coalesce((select jsonb_agg(jsonb_build_object('platform', x.p, 'niche', x.niche, 'count', x.n) order by x.p, x.n desc) from (
      select coalesce(s.platform, 'any') p, u.niche, count(*)::int n from searches s cross join lateral unnest(s.niches) u(niche) group by 1, 2) x), '[]'::jsonb)
  )
$$;
revoke all on function platform.staff_catalogue_stats(integer) from public;
grant execute on function platform.staff_catalogue_stats(integer) to mushin_worker;
