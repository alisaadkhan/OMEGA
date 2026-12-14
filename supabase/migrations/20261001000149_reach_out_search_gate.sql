-- Keep Reach Out and catalogue-update eligibility aligned with the shared customer search gate.
-- Incomplete creators remain in the catalogue and enrichment queues; only outward-facing rate outreach is gated.

create or replace function platform.rate_inquiry_claim(p_limit integer, p_tokens text[])
returns table (creator_id uuid, reply_token text)
language plpgsql security definer set search_path = pg_catalog as $$
declare i integer := 0; c uuid;
begin
  if p_limit < 1 or p_limit > 20 then raise exception 'invalid batch size' using errcode = '22023'; end if;
  for c in
    select cr.id
    from gcp.creators cr
    join gcp.creator_search_documents d on d.creator_id = cr.id and d.search_eligible
    cross join lateral gcp.approach_recipient(cr.id) recipient
    where cr.status = 'active' and not (cr.is_minor and cr.minor_override_by_staff_id is null)
      and not exists (select 1 from platform.rate_inquiries q where q.creator_id = cr.id)
      and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
    order by cr.id
    limit least(p_limit, coalesce(array_length(p_tokens, 1), 0))
    for update of cr skip locked
  loop
    i := i + 1;
    insert into platform.rate_inquiries (creator_id, reply_token) values (c, p_tokens[i]) on conflict do nothing;
    if found then creator_id := c; reply_token := p_tokens[i]; return next; end if;
  end loop;
end $$;

create or replace function platform.rate_inquiry_remaining() returns integer
language sql security definer set search_path = pg_catalog as $$
  select count(*)::integer
  from gcp.creators cr
  join gcp.creator_search_documents d on d.creator_id = cr.id and d.search_eligible
  cross join lateral gcp.approach_recipient(cr.id) recipient
  where cr.status = 'active' and not (cr.is_minor and cr.minor_override_by_staff_id is null)
    and not exists (select 1 from platform.rate_inquiries q where q.creator_id = cr.id)
    and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
$$;

drop function if exists platform.staff_rate_targets(uuid);
create function platform.staff_rate_targets(p_staff uuid)
returns table (creator_id uuid, name text, handle text, primary_platform text, rate_inquiry_status text,
  published_rate_count integer, draft_rate_count integer, last_catalogue_change timestamptz, last_rate_email_sent timestamptz, last_catalogue_email_status text)
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  return query
  select c.id, coalesce(c.display_name, 'Creator'), c.primary_handle, c.primary_platform, q.status,
    count(r.id) filter (where r.publication_status = 'published')::integer,
    count(r.id) filter (where r.publication_status = 'draft')::integer,
    max(r.updated_at) filter (where r.publication_status = 'published'),
    (select max(s.sent_at) from platform.rate_catalogue_sends s where s.creator_id = c.id),
    (select s.status from platform.rate_catalogue_sends s where s.creator_id = c.id order by s.created_at desc limit 1)
  from gcp.creators c
  join gcp.creator_search_documents d on d.creator_id = c.id and d.search_eligible
  cross join lateral gcp.approach_recipient(c.id) recipient
  left join platform.rate_inquiries q on q.creator_id = c.id
  left join platform.creator_rates r on r.creator_id = c.id
  where c.status = 'active' and not (c.is_minor and c.minor_override_by_staff_id is null)
    and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
  group by c.id, c.display_name, c.primary_handle, c.primary_platform, q.status;
end $$;

create or replace function platform.staff_rate_send_record(
  p_creator uuid, p_recipient_hash text, p_subject text, p_body text, p_snapshot jsonb, p_reply_token text, p_status text,
  p_provider_message_id text, p_error_code text, p_staff uuid
) returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare n uuid;
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  if p_status not in ('sending', 'sent', 'failed') or length(p_subject) > 500 or length(p_body) > 40000 then
    raise exception 'invalid rate email snapshot' using errcode = '22023';
  end if;
  if not exists (
    select 1 from gcp.creators c
    join gcp.creator_search_documents d on d.creator_id = c.id and d.search_eligible
    cross join lateral gcp.approach_recipient(c.id) recipient
    where c.id = p_creator and c.status = 'active' and not (c.is_minor and c.minor_override_by_staff_id is null)
      and recipient.value_hash = p_recipient_hash
      and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
      and exists (select 1 from platform.creator_rates r where r.creator_id = c.id and r.publication_status = 'published')
  ) then raise exception 'creator is no longer eligible for a catalogue email' using errcode = '42501'; end if;
  insert into platform.rate_catalogue_sends (creator_id, recipient_hash, subject, body, rates_snapshot, reply_token, status, provider_message_id, error_code, staff_id, sent_at)
  values (p_creator, p_recipient_hash, p_subject, p_body, p_snapshot, p_reply_token, p_status, p_provider_message_id, p_error_code, p_staff,
    case when p_status = 'sent' then now() else null end)
  returning id into n;
  return n;
end $$;

revoke all on function platform.rate_inquiry_claim(integer, text[]) from public;
revoke all on function platform.rate_inquiry_remaining() from public;
revoke all on function platform.staff_rate_targets(uuid) from public;
revoke all on function platform.staff_rate_send_record(uuid, text, text, text, jsonb, text, text, text, text, uuid) from public;
grant execute on function platform.rate_inquiry_claim(integer, text[]) to mushin_app, mushin_worker;
grant execute on function platform.rate_inquiry_remaining() to mushin_app, mushin_worker;
grant execute on function platform.staff_rate_targets(uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_rate_send_record(uuid, text, text, text, jsonb, text, text, text, text, uuid) to mushin_app, mushin_worker;

-- A creator reply generates one internal alert. Only a CEO-designated account receives its email; the stored notification
-- contains no reply body or sender address. Repeated mailbox deliveries are deduplicated by the message id source key.
alter table staff.notifications drop constraint notifications_kind_check;
alter table staff.notifications add constraint notifications_kind_check
  check (kind in ('new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review', 'payment_failed', 'youtube_clearing', 'payment_proof', 'creator_reply'));
alter table staff.staff_users drop constraint staff_users_notify_muted_check;
alter table staff.staff_users add constraint staff_users_notify_muted_check
  check (notify_muted <@ array['new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review', 'payment_failed', 'youtube_clearing', 'payment_proof', 'creator_reply']);

create or replace function platform.staff_notify_creator_reply(p_message_id text) returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare m record; n uuid; cname text;
begin
  select id, creator_id, kind into m from platform.inbox_messages
  where message_id = left(p_message_id, 300) and direction = 'in' and kind in ('rate_reply', 'catalogue_reply') limit 1;
  if not found or m.creator_id is null then return; end if;
  select coalesce(display_name, 'A creator') into cname from gcp.creators where id = m.creator_id;
  insert into staff.notifications (kind, audience, title, body, link, source_key)
  values ('creator_reply', 'admin', 'Creator replied', coalesce(cname, 'A creator') || ' replied to a rate or catalogue email.', '#inbox', 'creator-reply:' || left(p_message_id, 300))
  on conflict (source_key) do nothing returning id into n;
  if n is null then return; end if;
  insert into staff.notification_emails (notification_id, staff_id)
    select n, s.id from staff.staff_users s
    where s.status = 'active' and s.can_read_creator_conversations and s.notify_email
      and not ('creator_reply' = any(s.notify_muted));
end $$;
revoke all on function platform.staff_notify_creator_reply(text) from public;
grant execute on function platform.staff_notify_creator_reply(text) to mushin_app, mushin_worker;
