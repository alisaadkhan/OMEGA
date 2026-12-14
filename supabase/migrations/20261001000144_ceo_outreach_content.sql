-- Staff outreach lists are metadata. Customer message bodies and legacy staff email contents require the designated CEO.
revoke all on function platform.staff_outreach(integer) from public, mushin_app, mushin_worker;
revoke all on function platform.staff_outreach_thread(uuid) from public, mushin_app, mushin_worker;
drop function platform.staff_outreach(integer);
drop function platform.staff_outreach_thread(uuid);

create function platform.staff_outreach(p_limit integer, p_staff uuid) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog as $$
declare can_read boolean := platform.staff_can_read_creator_conversations(p_staff);
begin
  return (
    select coalesce(jsonb_agg(row_to_json(t) order by t."lastAt" desc), '[]'::jsonb) from (
      select * from (
        select a.id::text id, 'customer' source, w.id "workspaceId", w.name "workspaceName",
          case when can_read then u.display_name else null end "senderName",
          case when can_read then u.email else null end "senderEmail",
          cr.id "creatorId", cr.display_name "creatorName", cr.primary_handle "creatorHandle", cr.primary_platform "creatorPlatform",
          k.name "campaignName", case when can_read then a.subject else null end subject, a.status,
          a.created_at "createdAt", a.last_message_at "lastAt",
          (select count(*) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'out' and m.status = 'sent')::int sent,
          (select count(*) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'out' and m.status = 'failed')::int failed,
          (select count(*) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'in')::int replies,
          case when can_read then (select left(m.body, 400) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'out' order by m.created_at limit 1) else null end "firstMessage"
        from wp.approaches a
        join wp.workspaces w on w.id = a.workspace_id
        left join wp.users u on u.id = a.requested_by
        left join wp.campaigns k on k.id = a.campaign_id
        left join gcp.creators cr on cr.id = a.creator_id
        union all
        select 'staff:' || l.id::text, 'staff', null, null,
          case when can_read then s.name else null end,
          case when can_read then s.email else null end,
          cr.id, cr.display_name, cr.primary_handle, cr.primary_platform, null,
          case when can_read then l.metadata ->> 'subject' else null end, 'sent', l.created_at, l.created_at, 1, 0, 0,
          case when can_read then left(l.metadata ->> 'message', 4000) else null end
        from staff.audit_log l
        left join staff.staff_users s on s.id = l.staff_id
        left join gcp.creators cr on cr.id::text = l.target_id
        where l.action = 'catalogue.creator.emailed'
      ) x order by "lastAt" desc limit greatest(1, least(p_limit, 1000))
    ) t
  );
end $$;

create function platform.staff_outreach_thread_for_staff(p_id uuid, p_staff uuid) returns jsonb
  language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if not platform.staff_can_read_creator_conversations(p_staff) then
    raise exception 'conversation content access denied' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(row_to_json(t) order by t."createdAt"), '[]'::jsonb) from (
      select m.id, m.direction, m.status, m.body, m.failure_reason "failureReason", m.created_at "createdAt", u.display_name "senderName"
      from wp.approach_messages m left join wp.users u on u.id = m.sent_by
      where m.approach_id = p_id
    ) t
  );
end $$;
revoke all on function platform.staff_outreach(integer, uuid) from public;
revoke all on function platform.staff_outreach_thread_for_staff(uuid, uuid) from public;
grant execute on function platform.staff_outreach(integer, uuid) to mushin_app;
grant execute on function platform.staff_outreach_thread_for_staff(uuid, uuid) to mushin_app;

-- Old audit rows retain their original hashes and timestamps; search results omit historical email text for everyone.
create or replace function platform.staff_audit_search(p_action text, p_staff_id uuid, p_workspace_id uuid, p_since timestamptz, p_until timestamptz,
                                            p_before timestamptz, p_limit integer) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t."createdAt" desc), '[]'::jsonb) from (
    select a.id, a.action, a.target_type "targetType", a.target_id "targetId", a.workspace_id "workspaceId",
      case when a.action = 'catalogue.creator.emailed' then a.metadata - 'message' - 'subject' else a.metadata end metadata,
      a.ip, a.request_id "requestId", a.created_at "createdAt", s.name "staffName", s.role "staffRole"
    from staff.audit_log a left join staff.staff_users s on s.id = a.staff_id
    where (p_action is null or a.action like p_action || '%')
      and (p_staff_id is null or a.staff_id = p_staff_id)
      and (p_workspace_id is null or a.workspace_id = p_workspace_id)
      and (p_since is null or a.created_at >= p_since)
      and (p_until is null or a.created_at < p_until)
      and (p_before is null or a.created_at < p_before)
    order by a.created_at desc limit least(greatest(p_limit, 1), 500)
  ) t
$$;
