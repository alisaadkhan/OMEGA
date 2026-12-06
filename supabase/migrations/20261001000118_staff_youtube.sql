-- YouTube Creators (owner, 6 Dec): the console reads who refreshed each YouTube channel and why it failed. Customer job rows
-- are not open to the API's role, so these read-only functions return just what the page shows.
create function platform.staff_youtube_last_refresh() returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_object_agg(t.creator_id, t.v), '{}'::jsonb) from (
    select distinct on (j.creator_id) j.creator_id,
      jsonb_build_object('at', j.created_at, 'status', j.status, 'error_message', j.error_message, 'account', w.name, 'email', u.email) v
    from wp.discovery_jobs j
    join gcp.creator_profiles p on p.creator_id = j.creator_id and p.platform = 'youtube'
    left join wp.workspaces w on w.id = j.workspace_id left join wp.users u on u.id = j.requested_by
    where j.kind = 'refresh' and j.creator_id is not null
    order by j.creator_id, j.created_at desc) t
$$;
create function platform.staff_youtube_refreshes(p_creator uuid) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', j.created_at, 'status', j.status, 'error_message', j.error_message, 'account', w.name, 'email', u.email, 'credits', j.credits_charged) order by j.created_at desc), '[]'::jsonb)
  from (select * from wp.discovery_jobs where creator_id = p_creator and kind = 'refresh' order by created_at desc limit 50) j
  left join wp.workspaces w on w.id = j.workspace_id left join wp.users u on u.id = j.requested_by
$$;
revoke all on function platform.staff_youtube_last_refresh() from public;
revoke all on function platform.staff_youtube_refreshes(uuid) from public;
grant execute on function platform.staff_youtube_last_refresh() to mushin_worker;
grant execute on function platform.staff_youtube_refreshes(uuid) to mushin_worker;
