-- Staff Settings (owner design, 25 Nov; built 30 Nov): alert preferences. Each staff member turns kinds of alerts off
-- (credits and plans, trials, tickets, reports, ...); muted kinds leave their bell and are never emailed to them.
alter table staff.staff_users add column if not exists notify_muted text[] not null default '{}'
  check (notify_muted <@ array['new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review']);

create or replace function platform.staff_notification_emails_claim(p_limit integer)
  returns table (notification_id uuid, staff_id uuid, email text, name text, title text, body text, link text)
  language sql volatile security definer set search_path = pg_catalog as $$
  -- Checked again at send time: a staff member disabled, demoted or who turned email off since is never emailed.
  with dropped as (
    update staff.notification_emails e set status = 'failed'
    from staff.notifications n, staff.staff_users s
    where n.id = e.notification_id and s.id = e.staff_id and e.status in ('pending', 'sending')
      and not (s.status = 'active' and s.notify_email and not (n.kind = any(s.notify_muted)) and (n.audience = 'all' or s.role in ('admin', 'super_admin')))
    returning e.notification_id),
  picked as (
    select e.notification_id, e.staff_id from staff.notification_emails e join staff.notifications n on n.id = e.notification_id
      join staff.staff_users s on s.id = e.staff_id
    where (e.status = 'pending' or (e.status = 'sending' and e.claimed_at < now() - interval '10 minutes')) and e.attempts < 5
      and s.status = 'active' and s.notify_email and not (n.kind = any(s.notify_muted)) and (n.audience = 'all' or s.role in ('admin', 'super_admin'))
      and n.created_at > now() - interval '7 days'
    order by n.created_at limit least(greatest(p_limit, 1), 100) for update of e skip locked),
  claimed as (
    update staff.notification_emails e set status = 'sending', claimed_at = now(), attempts = e.attempts + 1
    from picked p where e.notification_id = p.notification_id and e.staff_id = p.staff_id returning e.notification_id, e.staff_id)
  select c.notification_id, c.staff_id, s.email, s.name, n.title, n.body, n.link
  from claimed c join staff.staff_users s on s.id = c.staff_id join staff.notifications n on n.id = c.notification_id
$$;
grant execute on function platform.staff_notification_emails_claim(integer) to mushin_worker;
