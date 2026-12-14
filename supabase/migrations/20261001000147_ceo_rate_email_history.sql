-- Sent creator-facing rate emails are conversation content and follow the same designated CEO boundary.
create or replace function platform.staff_rate_sends(p_creator uuid, p_staff uuid)
  returns table (id uuid, subject text, body text, rates_snapshot jsonb, status text, provider_message_id text, error_code text, created_at timestamptz, sent_at timestamptz)
  language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  if not platform.staff_can_read_creator_conversations(p_staff) then
    raise exception 'conversation content access denied' using errcode = '42501';
  end if;
  return query select x.id, x.subject, x.body, x.rates_snapshot, x.status, x.provider_message_id, x.error_code, x.created_at, x.sent_at
    from platform.rate_catalogue_sends x where x.creator_id = p_creator order by x.created_at desc;
end $$;
revoke all on function platform.staff_rate_sends(uuid, uuid) from public, mushin_worker;
grant execute on function platform.staff_rate_sends(uuid, uuid) to mushin_app;
