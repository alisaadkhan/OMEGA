-- Rate inquiry message text is conversation content and is returned only through a CEO-checked function.
create function platform.staff_rate_inquiry_metadata(p_staff uuid)
  returns table (inquiry_id uuid, creator_id uuid, name text, handle text, primary_platform text, status text,
    sent_at timestamptz, replied_at timestamptz, has_reply boolean, rate integer)
  language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  return query select q.id, q.creator_id, coalesce(c.display_name, 'Creator'), c.primary_handle, c.primary_platform,
    q.status, q.sent_at, q.replied_at, q.reply_body is not null, c.rate_per_video_pkr
  from platform.rate_inquiries q join gcp.creators c on c.id = q.creator_id
  order by q.replied_at desc nulls last, q.sent_at desc limit 2000;
end $$;

create function platform.staff_rate_inquiry_replies(p_staff uuid)
  returns table (inquiry_id uuid, reply_body text)
  language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if not platform.staff_can_read_creator_conversations(p_staff) then
    raise exception 'conversation content access denied' using errcode = '42501';
  end if;
  return query select q.id, q.reply_body from platform.rate_inquiries q where q.reply_body is not null order by q.replied_at desc;
end $$;
revoke all on function platform.staff_rate_inquiry_metadata(uuid) from public;
revoke all on function platform.staff_rate_inquiry_replies(uuid) from public;
grant execute on function platform.staff_rate_inquiry_metadata(uuid) to mushin_app;
grant execute on function platform.staff_rate_inquiry_replies(uuid) to mushin_app;
