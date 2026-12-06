-- Designed notification emails (owner, 6 Dec): the mailer picks the button and badge from the notification's kind,
-- so the claim also returns it. Same rows, same locking as 0100; only the extra column.
drop function if exists platform.notification_emails_claim(integer);
create function platform.notification_emails_claim(p_limit integer)
  returns table (id uuid, email text, name text, title text, body text, link text, kind text)
  language sql volatile security definer set search_path = pg_catalog as $$
  with picked as (
    select n.id from wp.notifications n
    where (n.email_status = 'pending' or (n.email_status = 'sending' and n.emailed_at < now() - interval '15 minutes'))
      and n.created_at > now() - interval '7 days'
    order by n.created_at limit greatest(1, least(p_limit, 100)) for update skip locked),
  claimed as (
    update wp.notifications n set email_status = 'sending', email_attempts = n.email_attempts + 1, emailed_at = now()
    from picked where n.id = picked.id returning n.*)
  select c.id, u.email, u.display_name, c.title, c.body, c.link, c.kind from claimed c join wp.users u on u.id = c.user_id
$$;
revoke all on function platform.notification_emails_claim(integer) from public;
grant execute on function platform.notification_emails_claim(integer) to mushin_worker;
