-- Conversation contents are a separate, CEO-designated capability. Existing super_admin and support accounts receive none.
alter table staff.staff_users add column can_read_creator_conversations boolean not null default false;

-- The application sets app.staff_id only for a verified staff session (packages/db withStaff).
create function platform.staff_can_read_creator_conversations(p_staff uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(p_staff is not null
    and p_staff = nullif(current_setting('app.staff_id', true), '')::uuid
    and exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active'
      and s.role = 'super_admin' and s.can_read_creator_conversations), false)
$$;

-- Metadata contains no sender address, subject, or body, and is available for inbox triage.
create function platform.staff_inbox_metadata(p_limit integer default 200)
  returns table (id uuid, direction text, kind text, creator_id uuid, creator_name text, received_at timestamptz, read_at timestamptz)
  language sql stable security definer set search_path = pg_catalog as $$
  select m.id, m.direction, m.kind, m.creator_id, c.display_name, m.received_at, m.read_at
  from platform.inbox_messages m left join gcp.creators c on c.id = m.creator_id
  order by m.received_at desc limit least(greatest(p_limit, 1), 500)
$$;

create function platform.staff_inbox_message(p_id uuid, p_staff uuid)
  returns table (id uuid, direction text, kind text, address_encrypted text, address_hash text, from_name text,
    subject text, body text, creator_id uuid, rate_send_id uuid, reply_token text, creator_name text,
    rate_per_video_pkr integer, received_at timestamptz, read_at timestamptz)
  language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if not platform.staff_can_read_creator_conversations(p_staff) then raise exception 'conversation content access denied' using errcode = '42501'; end if;
  return query
    select m.id, m.direction, m.kind, m.address_encrypted, m.address_hash, m.from_name, m.subject, m.body,
      m.creator_id, m.rate_send_id, coalesce(s.reply_token, q.reply_token), c.display_name, c.rate_per_video_pkr, m.received_at, m.read_at
    from platform.inbox_messages m left join gcp.creators c on c.id = m.creator_id
      left join platform.rate_catalogue_sends s on s.id = m.rate_send_id
      left join platform.rate_inquiries q on q.creator_id = m.creator_id where m.id = p_id;
end $$;

-- No API/worker role can scan message contents directly. Inbox reads go through the functions above.
drop policy inbox_messages_read on platform.inbox_messages;
revoke select on platform.inbox_messages from public, mushin_app, mushin_worker;
revoke all on function platform.staff_can_read_creator_conversations(uuid) from public;
revoke all on function platform.staff_inbox_metadata(integer) from public;
revoke all on function platform.staff_inbox_message(uuid, uuid) from public;
grant execute on function platform.staff_can_read_creator_conversations(uuid) to mushin_app;
grant execute on function platform.staff_inbox_metadata(integer) to mushin_app;
grant execute on function platform.staff_inbox_message(uuid, uuid) to mushin_app;

-- Creator-provided prices are commercial conversation data and can be entered only by the designated CEO session.
create function platform.guard_creator_rate_source() returns trigger
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  if new.origin = 'creator' and not platform.staff_can_read_creator_conversations(new.updated_by) then
    raise exception 'creator-submitted rates require CEO conversation access' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger creator_rates_ceo_source_guard before insert or update on platform.creator_rates
  for each row execute function platform.guard_creator_rate_source();

-- A caller cannot reply by supplying a CEO's id: the DB session identity and explicit CEO flag are both checked.
create or replace function platform.inbox_record_reply(p_reply_to uuid, p_message_id text, p_subject text, p_body text, p_staff uuid) returns uuid
  language plpgsql security definer set search_path = pg_catalog as $$
declare m platform.inbox_messages; n uuid;
begin
  if not platform.staff_can_read_creator_conversations(p_staff) then raise exception 'conversation content access denied' using errcode = '42501'; end if;
  select * into m from platform.inbox_messages where id = p_reply_to;
  if not found or m.direction <> 'in' then raise exception 'message not found' using errcode = 'P0002'; end if;
  insert into platform.inbox_messages (message_id, direction, kind, address_encrypted, address_hash, subject, body, creator_id, rate_send_id, in_reply_to, staff_id, read_at)
  values (p_message_id, 'out', 'staff_reply', m.address_encrypted, m.address_hash, left(p_subject, 500), left(p_body, 40000), m.creator_id, m.rate_send_id, p_reply_to, p_staff, now())
  returning id into n;
  update platform.inbox_messages set read_at = coalesce(read_at, now()) where id = p_reply_to;
  return n;
end $$;
revoke all on function platform.inbox_record_reply(uuid, text, text, text, uuid) from public, mushin_worker;
grant execute on function platform.inbox_record_reply(uuid, text, text, text, uuid) to mushin_app;
