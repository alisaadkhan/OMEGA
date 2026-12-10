-- Creator rates (owner, 10 Dec): MUSHIN emails each creator once to ask their price for one video. Replies come back to
-- the reply mailbox under a per-creator token (like Approach), are filed here, and staff type the price onto the creator.
-- The price shows on the creator's profile in the app.

alter table gcp.creators
  add column rate_per_video_pkr integer check (rate_per_video_pkr between 0 and 100000000),
  add column rate_updated_at timestamptz;

create table platform.rate_inquiries (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null unique references gcp.creators(id) on delete cascade,
  reply_token text not null unique check (reply_token ~ '^[a-z0-9]{20,40}$'),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'replied', 'priced')),
  sent_at timestamptz not null default now(),
  replied_at timestamptz,
  reply_body text check (length(reply_body) <= 40000),
  -- Each reply email once (a reply delivered twice, or read twice, is filed once).
  message_ids text[] not null default '{}',
  priced_at timestamptz,
  priced_by uuid
);
create index rate_inquiries_status on platform.rate_inquiries (status, replied_at desc);
alter table platform.rate_inquiries enable row level security;
alter table platform.rate_inquiries force row level security;
-- Staff-only data, read by the API without a workspace (the worker role); every change goes through the functions below.
create policy rate_inquiries_read on platform.rate_inquiries for select to mushin_app, mushin_worker using (true);
grant select on platform.rate_inquiries to mushin_app, mushin_worker;

-- The next creators to ask: a usable email, not unsubscribed, not asked before, not erased. Claims them (status
-- 'sending') with a fresh token; the unique creator_id means two senders never email the same creator.
create function platform.rate_inquiry_claim(p_limit integer, p_tokens text[]) returns table (creator_id uuid, reply_token text)
  language plpgsql security definer set search_path = pg_catalog as $$
declare i integer := 0; c uuid;
begin
  for c in
    select r.creator_id from (
      select distinct k.creator_id from gcp.creator_contacts k
      join gcp.creators cr on cr.id = k.creator_id and cr.status not in ('erased', 'removal_requested')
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

create function platform.rate_inquiry_sent(p_creator uuid, p_ok boolean) returns void
  language sql security definer set search_path = pg_catalog as $$
  update platform.rate_inquiries set status = case when p_ok then 'sent' else 'failed' end where creator_id = p_creator and status = 'sending'
$$;

-- A failed send can be retried later: the row is removed so the creator is claimed again.
create function platform.rate_inquiry_forget_failed() returns integer
  language sql security definer set search_path = pg_catalog as $$
  with d as (delete from platform.rate_inquiries where status = 'failed' returning 1) select count(*)::integer from d
$$;

-- A creator's reply (from the mailbox reader). Unknown tokens are ignored; each email message is filed once.
create function platform.rate_inquiry_receive(p_token text, p_message_id text, p_body text) returns void
  language sql security definer set search_path = pg_catalog as $$
  update platform.rate_inquiries
     set reply_body = left(coalesce(reply_body || E'\n\n---\n\n', '') || p_body, 40000),
         message_ids = message_ids || p_message_id,
         replied_at = now(),
         status = case when status = 'priced' then 'priced' else 'replied' end
   where reply_token = p_token and not (p_message_id = any (message_ids))
$$;

-- Staff set (or clear, with null) a creator's price for one video, in PKR.
create function platform.set_creator_rate(p_creator uuid, p_pkr integer, p_staff uuid) returns void
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  if p_pkr is not null and (p_pkr < 0 or p_pkr > 100000000) then raise exception 'rate out of range' using errcode = '22023'; end if;
  update gcp.creators set rate_per_video_pkr = p_pkr, rate_updated_at = now() where id = p_creator;
  if not found then raise exception 'creator not found' using errcode = 'P0002'; end if;
  update platform.rate_inquiries set status = case when p_pkr is null then (case when replied_at is null then status else 'replied' end) else 'priced' end,
         priced_at = case when p_pkr is null then null else now() end, priced_by = p_staff
   where creator_id = p_creator;
end $$;

revoke all on function platform.rate_inquiry_claim(integer, text[]) from public;
revoke all on function platform.rate_inquiry_sent(uuid, boolean) from public;
revoke all on function platform.rate_inquiry_forget_failed() from public;
revoke all on function platform.rate_inquiry_receive(text, text, text) from public;
revoke all on function platform.set_creator_rate(uuid, integer, uuid) from public;
grant execute on function platform.rate_inquiry_claim(integer, text[]) to mushin_app, mushin_worker;
grant execute on function platform.rate_inquiry_sent(uuid, boolean) to mushin_app, mushin_worker;
grant execute on function platform.rate_inquiry_forget_failed() to mushin_app, mushin_worker;
grant execute on function platform.rate_inquiry_receive(text, text, text) to mushin_app, mushin_worker;
grant execute on function platform.set_creator_rate(uuid, integer, uuid) to mushin_app, mushin_worker;
