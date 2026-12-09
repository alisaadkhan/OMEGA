-- Owner, 9 Dec: deleted accounts are not shown to staff. A deleted account's workspace stays in the database (its credit
-- history is kept, audit BIL-05) but no longer appears in the Users list or in the overview's workspace count.

create or replace function platform.staff_overview() returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'workspaces', (select count(*) from wp.workspaces where status = 'active'),
    'users', (select count(*) from wp.users where status = 'active'),
    'openTickets', (select count(*) from wp.support_tickets where status in ('open', 'waiting_on_customer')),
    'pendingRemovals', (select count(*) from gcp.removal_requests where status = 'received'),
    'openJobs', (select count(*) from wp.discovery_jobs where status in ('queued', 'running')),
    'stuckJobs', (select count(*) from wp.discovery_jobs where status in ('queued', 'running') and created_at < now() - interval '30 minutes'),
    'jobs24h', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
      select coalesce(outcome, status) k, count(*) n from wp.discovery_jobs where created_at > now() - interval '24 hours' group by 1) t)
  )
$$;

create or replace function platform.staff_workspaces(p_query text) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
    select w.id, w.name, w.created_at "createdAt",
      left(split_part(o.email, '@', 1), 1) || '***@' || split_part(o.email, '@', 2) "ownerEmail",
      (select count(*) from wp.workspace_members m where m.workspace_id = w.id) members,
      (select s.status from wp.subscriptions s where s.workspace_id = w.id order by s.created_at desc limit 1) "subscriptionStatus",
      (select count(*) from wp.discovery_jobs j where j.workspace_id = w.id and j.created_at > now() - interval '30 days') "jobs30d",
      (select count(*) from wp.support_tickets k where k.workspace_id = w.id and k.status in ('open', 'waiting_on_customer')) "openTickets"
    from wp.workspaces w join wp.users o on o.id = w.owner_user_id
    -- An exact email still finds the workspace; partial matches use the name or id only, so the lookup cannot be used
    -- to enumerate addresses letter by letter.
    where w.status = 'active'
      and (p_query = '' or w.name ilike '%' || p_query || '%' or lower(o.email) = lower(p_query) or w.id::text = p_query)
    order by w.created_at desc limit 50) t
$$;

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
    where w.status = 'active'
      and (p_query = '' or w.name ilike '%' || p_query || '%' or w.id::text = p_query
      or o.email ilike '%' || p_query || '%'
      or exists (select 1 from wp.workspace_members m join wp.users u on u.id = m.user_id where m.workspace_id = w.id and (u.email ilike '%' || p_query || '%' or u.id::text = p_query)))
    order by w.created_at desc limit 100) t
$$;
