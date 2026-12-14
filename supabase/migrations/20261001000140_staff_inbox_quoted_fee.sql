-- Owner, 10 Dec: (1) a staff inbox of the mail creators send back to MUSHIN's mailbox (rate-question replies and any
-- other mail), with staff replies; replies to a brand's Approach conversation stay private to that brand and are never
-- stored here. (2) The creator's own price fills in as the "Quoted" fee when they join a campaign (PKR campaigns only).

create table platform.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  message_id text not null unique check (length(message_id) between 1 and 300),
  direction text not null check (direction in ('in', 'out')),
  kind text not null check (kind in ('rate_reply', 'other', 'staff_reply')),
  -- The other party's address, sealed like every contact (decrypted by the API for staff), and its lowercase hash.
  address_encrypted text not null,
  address_hash text not null check (address_hash ~ '^[0-9a-f]{64}$'),
  from_name text check (from_name is null or length(from_name) <= 200),
  subject text not null default '' check (length(subject) <= 500),
  body text not null default '' check (length(body) <= 40000),
  creator_id uuid references gcp.creators(id) on delete set null,
  in_reply_to uuid references platform.inbox_messages(id) on delete set null,
  staff_id uuid,
  received_at timestamptz not null default now(),
  read_at timestamptz
);
create index inbox_messages_received_idx on platform.inbox_messages (received_at desc);
create index inbox_messages_address_idx on platform.inbox_messages (address_hash, received_at desc);
alter table platform.inbox_messages enable row level security;
alter table platform.inbox_messages force row level security;
create policy inbox_messages_read on platform.inbox_messages for select to mushin_app, mushin_worker using (true);
grant select on platform.inbox_messages to mushin_app, mushin_worker;

-- Mail from the reader. A conversation token (a brand's Approach) is not stored; a rate-question token links the creator.
create function platform.inbox_receive(p_token text, p_message_id text, p_address_encrypted text, p_address_hash text, p_from_name text, p_subject text, p_body text)
  returns void language plpgsql security definer set search_path = pg_catalog as $$
declare c uuid;
begin
  if p_token is not null and exists (select 1 from wp.approaches a where a.reply_token = p_token) then return; end if;
  if p_token is not null then select q.creator_id into c from platform.rate_inquiries q where q.reply_token = p_token; end if;
  insert into platform.inbox_messages (message_id, direction, kind, address_encrypted, address_hash, from_name, subject, body, creator_id)
  values (left(p_message_id, 300), 'in', case when c is null then 'other' else 'rate_reply' end, p_address_encrypted, p_address_hash,
          left(nullif(btrim(p_from_name), ''), 200), left(coalesce(p_subject, ''), 500), left(coalesce(p_body, ''), 40000), c)
  on conflict (message_id) do nothing;
end $$;

create function platform.inbox_mark_read(p_id uuid) returns void
  language sql security definer set search_path = pg_catalog as $$
  update platform.inbox_messages set read_at = coalesce(read_at, now()) where id = p_id
$$;

create function platform.inbox_record_reply(p_reply_to uuid, p_message_id text, p_subject text, p_body text, p_staff uuid) returns uuid
  language plpgsql security definer set search_path = pg_catalog as $$
declare m platform.inbox_messages; n uuid;
begin
  select * into m from platform.inbox_messages where id = p_reply_to;
  if not found then raise exception 'message not found' using errcode = 'P0002'; end if;
  insert into platform.inbox_messages (message_id, direction, kind, address_encrypted, address_hash, from_name, subject, body, creator_id, in_reply_to, staff_id, read_at)
  values (p_message_id, 'out', 'staff_reply', m.address_encrypted, m.address_hash, null, left(p_subject, 500), left(p_body, 40000), m.creator_id, p_reply_to, p_staff, now())
  returning id into n;
  update platform.inbox_messages set read_at = coalesce(read_at, now()) where id = p_reply_to;
  return n;
end $$;

revoke all on function platform.inbox_receive(text, text, text, text, text, text, text) from public;
revoke all on function platform.inbox_mark_read(uuid) from public;
revoke all on function platform.inbox_record_reply(uuid, text, text, text, uuid) from public;
grant execute on function platform.inbox_receive(text, text, text, text, text, text, text) to mushin_app, mushin_worker;
grant execute on function platform.inbox_mark_read(uuid) to mushin_app, mushin_worker;
grant execute on function platform.inbox_record_reply(uuid, text, text, text, uuid) to mushin_app, mushin_worker;

-- Replies already filed against rate questions, one message each, at the address MUSHIN emailed.
insert into platform.inbox_messages (message_id, direction, kind, address_encrypted, address_hash, from_name, subject, body, creator_id, received_at)
select 'rate-reply:' || q.creator_id, 'in', 'rate_reply', r.value_encrypted, r.value_hash, c.display_name,
       'Re: Quick question: your rate for one video', q.reply_body, q.creator_id, coalesce(q.replied_at, now())
from platform.rate_inquiries q
join gcp.creators c on c.id = q.creator_id
cross join lateral gcp.approach_recipient(q.creator_id) r
where q.reply_body is not null and r.value_encrypted is not null
on conflict (message_id) do nothing;

-- The creator's own price as the campaign fee, marked Quoted, when the row is added without a fee.
create function platform.campaign_creator_quoted_fee() returns trigger
  language plpgsql security definer set search_path = pg_catalog as $$
declare pkr integer;
begin
  if new.fee_minor is null then
    select c.rate_per_video_pkr into pkr from gcp.creators c where c.id = new.creator_id;
    if pkr is not null and exists (select 1 from wp.campaigns k where k.id = new.campaign_id and k.currency = 'PKR') then
      new.fee_minor := pkr::bigint * 100;
      new.fee_kind := 'quoted';
    end if;
  end if;
  return new;
end $$;
create trigger campaign_creators_quoted_fee before insert on wp.campaign_creators
  for each row execute function platform.campaign_creator_quoted_fee();
