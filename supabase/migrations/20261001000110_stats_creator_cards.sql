-- Stats & Usage (owner, 30 Nov): creators show as full cards (photo, city, engagement), and the top lists are filled from
-- the searchable catalogue by followers when nobody has opened a creator yet in the window.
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
  -- Owner, 30 Nov: Stats shows creators as full cards even before anyone opens one. Creators customers opened or saved
  -- rank first; the rest of the searchable catalogue follows by followers, so the lists are never empty.
  pool as (
    select s.creator_id, s.views, s.saves from scored s
    union all select l.id, 0, 0 from live l where not exists (select 1 from scored s where s.creator_id = l.id)),
  top as (
    select c.id, c.display_name, c.primary_handle, c.primary_platform, c.niche_main, c.city, c.avatar_url, s.views, s.saves,
      (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) followers,
      (select p.engagement_rate from gcp.creator_profiles p where p.creator_id = c.id order by p.followers desc nulls last limit 1) er,
      (select array_agg(distinct p.platform) from gcp.creator_profiles p where p.creator_id = c.id) platforms,
      row_number() over (partition by c.primary_platform order by s.views desc, s.saves desc, (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) desc nulls last, c.id) pr,
      row_number() over (order by s.views + s.saves desc, s.views desc, (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) desc nulls last, c.id) r
    from pool s join gcp.creators c on c.id = s.creator_id where c.status in ('active', 'hidden')),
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
        'niche', t.niche_main, 'city', t.city, 'avatarUrl', t.avatar_url, 'followers', t.followers, 'engagementRate', t.er, 'platforms', coalesce(t.platforms, '{}'), 'views', t.views, 'saves', t.saves) order by t.r)
      from top t where t.r <= 20), '[]'::jsonb),
    'topByPlatform', coalesce((select jsonb_agg(jsonb_build_object('creatorId', t.id, 'name', t.display_name, 'handle', t.primary_handle, 'platform', t.primary_platform,
        'niche', t.niche_main, 'city', t.city, 'avatarUrl', t.avatar_url, 'followers', t.followers, 'engagementRate', t.er, 'views', t.views) order by t.primary_platform, t.pr)
      from top t where t.pr <= 5), '[]'::jsonb),
    'nichesByPlatform', coalesce((select jsonb_agg(jsonb_build_object('platform', x.p, 'niche', x.niche, 'count', x.n) order by x.p, x.n desc) from (
      select coalesce(s.platform, 'any') p, u.niche, count(*)::int n from searches s cross join lateral unnest(s.niches) u(niche) group by 1, 2) x), '[]'::jsonb)
  )
$$;
grant execute on function platform.staff_catalogue_stats(integer) to mushin_worker;
