-- Two more staff alerts from the owner's staff email designs (6 Dec): a customer's payment failed, and YouTube channels
-- that will be cleared within 3 days (day 27 of the 30-day YouTube API limit). Both go to Admins and the CEO.
do $$
declare c record;
begin
  for c in select conname, conrelid::regclass::text t from pg_constraint
           where contype = 'c' and ((conrelid = 'staff.notifications'::regclass and pg_get_constraintdef(oid) like '%kind%')
                                 or (conrelid = 'staff.staff_users'::regclass and pg_get_constraintdef(oid) like '%notify_muted%'))
  loop
    execute format('alter table %s drop constraint %I', c.t, c.conname);
  end loop;
end $$;
alter table staff.notifications add constraint notifications_kind_check
  check (kind in ('new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review', 'payment_failed', 'youtube_clearing'));
alter table staff.staff_users add constraint staff_users_notify_muted_check
  check (notify_muted <@ array['new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review', 'payment_failed', 'youtube_clearing']);

-- A customer's payment failed: one alert per account per hour (the customer notice goes to every member).
create or replace function platform.staff_notify_payment_failed() returns trigger
  language plpgsql security definer set search_path = pg_catalog as $$
declare who text;
begin
  if new.kind = 'payment_failed' then
    select w.name into who from wp.workspaces w where w.id = new.workspace_id;
    perform platform.staff_notify('payment_failed', 'admin', 'Payment failed for a customer', coalesce(who, 'An account'), '#subscriptions',
      'payfail:' || new.workspace_id || ':' || to_char(new.created_at at time zone 'UTC', 'YYYY-MM-DD-HH24'));
  end if;
  return new;
end $$;
revoke all on function platform.staff_notify_payment_failed() from public;
drop trigger if exists staff_notify_payment_failed on wp.notifications;
create trigger staff_notify_payment_failed after insert on wp.notifications for each row execute function platform.staff_notify_payment_failed();

-- YouTube channels within 3 days of being cleared (read 27+ days ago, data still held). Called by the daily job; at most
-- one alert a day. Returns how many channels it named (0 sends nothing).
create or replace function platform.staff_notify_youtube_clearing() returns integer
  language plpgsql security definer set search_path = pg_catalog as $$
declare n integer;
begin
  select count(*)::int into n from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
  where p.platform = 'youtube' and c.status = 'active' and p.followers is not null
    and coalesce(p.last_scraped_at, p.created_at) <= now() - interval '27 days'
    and coalesce(p.last_scraped_at, p.created_at) > now() - interval '30 days';
  if n > 0 then
    perform platform.staff_notify('youtube_clearing', 'admin',
      n || case when n = 1 then ' YouTube channel clears' else ' YouTube channels clear' end || ' within 3 days',
      'They reached day 27 of the 30-day YouTube data limit. Their YouTube data is cleared automatically on day 30 unless it is read again.',
      '#scans', 'ytclear:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'));
  end if;
  return n;
end $$;
revoke all on function platform.staff_notify_youtube_clearing() from public;
grant execute on function platform.staff_notify_youtube_clearing() to mushin_worker;
