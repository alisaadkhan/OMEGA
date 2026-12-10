-- Owner, 10 Dec: rate questions go only to creators customers can find in search (eligible now, visible), not every
-- creator with an email. And demo customers are flagged, so staff can remove them all with one button.

create or replace function platform.rate_inquiry_claim(p_limit integer, p_tokens text[]) returns table (creator_id uuid, reply_token text)
  language plpgsql security definer set search_path = pg_catalog as $$
declare i integer := 0; c uuid;
begin
  for c in
    select r.creator_id from (
      select distinct k.creator_id from gcp.creator_contacts k
      join gcp.creators cr on cr.id = k.creator_id and cr.status = 'active' and not (cr.is_minor and cr.minor_override_by_staff_id is null)
      join gcp.creator_search_documents d on d.creator_id = k.creator_id and d.eligible and d.eligible_until_epoch > extract(epoch from now())
      where k.kind = 'email' and k.status <> 'invalid'
        and not exists (select 1 from platform.rate_inquiries q where q.creator_id = k.creator_id)
        and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = k.value_hash)
    ) r order by r.creator_id limit least(p_limit, coalesce(array_length(p_tokens, 1), 0))
  loop
    i := i + 1;
    insert into platform.rate_inquiries (creator_id, reply_token) values (c, p_tokens[i]) on conflict do nothing;
    if found then creator_id := c; reply_token := p_tokens[i]; return next; end if;
  end loop;
end $$;

alter table wp.users add column is_demo boolean not null default false;

-- Removes every demo customer as a real account deletion does (platform.delete_account); their bank plan ends first,
-- since a running paid plan blocks deletion. Returns how many were removed. Real accounts are never flagged.
create function platform.remove_demo_accounts() returns integer
  language plpgsql security definer set search_path = pg_catalog as $$
declare u uuid; n integer := 0; r jsonb;
begin
  for u in select id from wp.users where is_demo loop
    update wp.subscriptions s set status = 'canceled', current_period_end = now(), next_credit_grant_at = null, cancel_at_period_end = false
      from wp.workspaces w where w.id = s.workspace_id and w.owner_user_id = u and s.paddle_subscription_id like 'bank:%';
    r := platform.delete_account(u);
    if not coalesce((r->>'deleted')::boolean, false) then raise exception 'could not remove demo account %: %', u, r->>'reason'; end if;
    update wp.users set is_demo = false where id = u;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function platform.remove_demo_accounts() from public;
grant execute on function platform.remove_demo_accounts() to mushin_worker;
