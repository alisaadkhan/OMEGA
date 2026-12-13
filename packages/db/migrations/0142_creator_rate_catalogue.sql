-- MUSHIN rate catalogue v2: distinct admin and creator submissions, immutable history, and send snapshots.
-- Existing one-price values are retained as legacy rows with unknown authorship; no origin is inferred.

create table platform.creator_rates (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references gcp.creators(id) on delete cascade,
  origin text not null check (origin in ('admin', 'creator', 'legacy')),
  service text not null check (length(btrim(service)) between 1 and 100),
  amount numeric(12,2) not null check (amount >= 0 and amount <= 100000000),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  deliverables text not null default '' check (length(deliverables) <= 4000),
  terms text not null default '' check (length(terms) <= 4000),
  internal_notes text check (internal_notes is null or length(internal_notes) <= 4000),
  publication_status text not null default 'draft' check (publication_status in ('draft', 'published', 'archived')),
  inquiry_id uuid references platform.rate_inquiries(id) on delete set null,
  creator_submitted_at timestamptz,
  created_by uuid references staff.staff_users(id) on delete set null,
  updated_by uuid references staff.staff_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (origin <> 'creator' or (internal_notes is null and creator_submitted_at is not null))
);
create index creator_rates_creator_status_idx on platform.creator_rates (creator_id, publication_status, updated_at desc);
create index creator_rates_published_service_idx on platform.creator_rates (service, currency, amount) where publication_status = 'published';
create unique index creator_rates_creator_inquiry_service_unique on platform.creator_rates (creator_id, service, currency, inquiry_id)
  where origin = 'creator';
alter table platform.creator_rates enable row level security;
alter table platform.creator_rates force row level security;
create policy creator_rates_public on platform.creator_rates for select to mushin_app using (publication_status = 'published');
create policy creator_rates_worker on platform.creator_rates for all to mushin_worker using (true) with check (true);
grant select on platform.creator_rates to mushin_app, mushin_worker;

create table platform.creator_rate_history (
  id bigint generated always as identity primary key,
  rate_id uuid not null,
  creator_id uuid not null references gcp.creators(id) on delete cascade,
  action text not null check (action in ('insert', 'update', 'delete')),
  snapshot jsonb not null,
  actor_staff_id uuid references staff.staff_users(id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index creator_rate_history_creator_idx on platform.creator_rate_history (creator_id, recorded_at desc);
alter table platform.creator_rate_history enable row level security;
revoke all on platform.creator_rate_history from public, mushin_app, mushin_worker;

create function platform.capture_creator_rate_history() returns trigger
  language plpgsql security definer set search_path = pg_catalog as $$
declare r platform.creator_rates;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  insert into platform.creator_rate_history (rate_id, creator_id, action, snapshot, actor_staff_id)
  values (r.id, r.creator_id, lower(tg_op), to_jsonb(r), coalesce(r.updated_by, r.created_by));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger creator_rates_history after insert or update or delete on platform.creator_rates
  for each row execute function platform.capture_creator_rate_history();

-- Preserve the currently shown one-video price. Legacy values keep their visibility but carry unknown authorship.
insert into platform.creator_rates (creator_id, origin, service, amount, currency, deliverables, publication_status, created_by, updated_by, created_at, updated_at)
select id, 'legacy', 'Video', rate_per_video_pkr, 'PKR', 'Legacy one-video rate', 'published', null, null,
       coalesce(rate_updated_at, now()), coalesce(rate_updated_at, now())
from gcp.creators where rate_per_video_pkr is not null;

-- Idempotent, consistent and concurrent-safe claims: the exact selected contact, suppression, active/minor, and current
-- searchable eligibility checks match the API's remaining count. A row lock prevents parallel batches claiming the same creator.
create or replace function platform.rate_inquiry_claim(p_limit integer, p_tokens text[]) returns table (creator_id uuid, reply_token text)
  language plpgsql security definer set search_path = pg_catalog as $$
declare i integer := 0; c uuid;
begin
  if p_limit < 1 or p_limit > 20 then raise exception 'invalid batch size' using errcode = '22023'; end if;
  for c in
    select cr.id
    from gcp.creators cr
    join gcp.creator_search_documents d on d.creator_id = cr.id and d.eligible and d.eligible_until_epoch > extract(epoch from now())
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

create function platform.rate_inquiry_remaining() returns integer
  language sql security definer set search_path = pg_catalog as $$
  select count(*)::integer
  from gcp.creators cr
  join gcp.creator_search_documents d on d.creator_id = cr.id and d.eligible and d.eligible_until_epoch > extract(epoch from now())
  cross join lateral gcp.approach_recipient(cr.id) recipient
  where cr.status = 'active' and not (cr.is_minor and cr.minor_override_by_staff_id is null)
    and not exists (select 1 from platform.rate_inquiries q where q.creator_id = cr.id)
    and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
$$;
revoke all on function platform.rate_inquiry_claim(integer, text[]) from public;
revoke all on function platform.rate_inquiry_remaining() from public;
grant execute on function platform.rate_inquiry_claim(integer, text[]) to mushin_app, mushin_worker;
grant execute on function platform.rate_inquiry_remaining() to mushin_app, mushin_worker;

create table platform.rate_catalogue_sends (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references gcp.creators(id) on delete cascade,
  recipient_hash text not null check (recipient_hash ~ '^[0-9a-f]{64}$'),
  subject text not null check (length(subject) <= 500),
  body text not null check (length(body) <= 40000),
  rates_snapshot jsonb not null,
  reply_token text not null unique check (reply_token ~ '^[a-z0-9]{20,40}$'),
  status text not null check (status in ('sending', 'sent', 'failed', 'unknown')),
  provider_message_id text,
  error_code text,
  staff_id uuid not null references staff.staff_users(id),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index rate_catalogue_sends_creator_idx on platform.rate_catalogue_sends (creator_id, created_at desc);
alter table platform.rate_catalogue_sends enable row level security;
alter table platform.rate_catalogue_sends force row level security;
revoke all on platform.rate_catalogue_sends from public, mushin_app, mushin_worker;
alter table platform.inbox_messages add column rate_send_id uuid references platform.rate_catalogue_sends(id) on delete set null;
alter table platform.inbox_messages drop constraint inbox_messages_creator_id_fkey;
alter table platform.inbox_messages add constraint inbox_messages_creator_id_fkey foreign key (creator_id) references gcp.creators(id) on delete cascade;
alter table platform.inbox_messages drop constraint inbox_messages_kind_check;
alter table platform.inbox_messages add constraint inbox_messages_kind_check check (kind in ('rate_reply', 'catalogue_reply', 'other', 'staff_reply'));

create function platform.staff_creator_rates(p_creator uuid, p_staff uuid)
  returns setof platform.creator_rates language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  return query select * from platform.creator_rates r where r.creator_id = p_creator order by r.created_at desc;
end $$;

create function platform.staff_creator_rate_save(
  p_id uuid, p_creator uuid, p_origin text, p_service text, p_amount numeric, p_currency text,
  p_deliverables text, p_terms text, p_internal_notes text, p_status text, p_inquiry uuid, p_staff uuid
) returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare result_id uuid; target_id uuid := p_id;
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  if p_service is null or length(btrim(p_service)) not between 1 and 100 or p_amount < 0 or p_amount > 100000000
     or p_currency !~ '^[A-Z]{3}$' or p_status not in ('draft', 'published', 'archived')
     or p_origin not in ('admin', 'creator') or length(coalesce(p_deliverables, '')) > 4000
     or length(coalesce(p_terms, '')) > 4000 or length(coalesce(p_internal_notes, '')) > 4000 then
    raise exception 'invalid rate catalogue entry' using errcode = '22023';
  end if;
  if p_origin = 'creator' and (p_inquiry is null or p_internal_notes is not null or not exists (
    select 1 from platform.rate_inquiries q where q.id = p_inquiry and q.creator_id = p_creator and q.status in ('replied', 'priced')
  )) then
    raise exception 'creator-submitted rates require a linked inquiry and no internal notes' using errcode = '22023';
  end if;
  if not exists (select 1 from gcp.creators c where c.id = p_creator and c.status not in ('erased', 'removal_requested')) then
    raise exception 'creator not found' using errcode = 'P0002';
  end if;
  if target_id is null and p_origin = 'creator' then
    select r.id into target_id from platform.creator_rates r where r.creator_id = p_creator and r.origin = 'creator'
      and r.service = btrim(p_service) and r.currency = p_currency and r.inquiry_id = p_inquiry for update;
  end if;
  if target_id is null then
    insert into platform.creator_rates (creator_id, origin, service, amount, currency, deliverables, terms, internal_notes,
      publication_status, inquiry_id, creator_submitted_at, created_by, updated_by)
    values (p_creator, p_origin, btrim(p_service), p_amount, p_currency, coalesce(p_deliverables, ''), coalesce(p_terms, ''),
      p_internal_notes, p_status, p_inquiry, case when p_origin = 'creator' then now() else null end, p_staff, p_staff)
    returning id into result_id;
  else
    if exists (select 1 from platform.creator_rates r where r.id = target_id and r.creator_id = p_creator
      and r.origin in ('admin', 'creator') and r.origin <> p_origin) then
      raise exception 'rate ownership cannot be changed; add a separate rate record' using errcode = '22023';
    end if;
    update platform.creator_rates set origin = p_origin, service = btrim(p_service), amount = p_amount, currency = p_currency,
      deliverables = coalesce(p_deliverables, ''), terms = coalesce(p_terms, ''), internal_notes = p_internal_notes,
      publication_status = p_status, inquiry_id = p_inquiry,
      creator_submitted_at = case when p_origin = 'creator' then coalesce(creator_submitted_at, now()) else null end,
      updated_by = p_staff, updated_at = now()
    where id = target_id and creator_id = p_creator returning id into result_id;
    if result_id is null then raise exception 'rate not found' using errcode = 'P0002'; end if;
  end if;
  if p_origin = 'creator' then
    update platform.rate_inquiries set status = 'priced', priced_at = coalesce(priced_at, now()), priced_by = p_staff
      where id = p_inquiry and creator_id = p_creator;
  end if;
  if p_service = 'Video' and p_currency = 'PKR' then
    update gcp.creators c set rate_per_video_pkr = (
        select r.amount::integer from platform.creator_rates r where r.creator_id = p_creator and r.service = 'Video' and r.currency = 'PKR'
          and r.publication_status = 'published' and r.amount = trunc(r.amount) order by r.updated_at desc limit 1),
      rate_updated_at = case when exists (select 1 from platform.creator_rates r where r.creator_id = p_creator and r.service = 'Video'
        and r.currency = 'PKR' and r.publication_status = 'published' and r.amount = trunc(r.amount)) then now() else c.rate_updated_at end
    where c.id = p_creator;
  end if;
  return result_id;
end $$;

create function platform.staff_creator_rate_history(p_creator uuid, p_staff uuid)
  returns table (rate_id uuid, action text, snapshot jsonb, actor_staff_id uuid, recorded_at timestamptz)
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  return query select h.rate_id, h.action, h.snapshot, h.actor_staff_id, h.recorded_at
    from platform.creator_rate_history h where h.creator_id = p_creator order by h.recorded_at desc;
end $$;

create function platform.staff_rate_targets(p_staff uuid)
  returns table (creator_id uuid, name text, handle text, primary_platform text, rate_inquiry_status text,
    published_rate_count integer, draft_rate_count integer, last_catalogue_change timestamptz, last_rate_email_sent timestamptz)
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  return query
  select c.id, coalesce(c.display_name, 'Creator'), c.primary_handle, c.primary_platform, q.status,
    count(r.id) filter (where r.publication_status = 'published')::integer,
    count(r.id) filter (where r.publication_status = 'draft')::integer,
    max(r.updated_at),
    (select max(s.sent_at) from platform.rate_catalogue_sends s where s.creator_id = c.id)
  from gcp.creators c
  join gcp.creator_search_documents d on d.creator_id = c.id and d.eligible and d.eligible_until_epoch > extract(epoch from now())
  cross join lateral gcp.approach_recipient(c.id) recipient
  left join platform.rate_inquiries q on q.creator_id = c.id
  left join platform.creator_rates r on r.creator_id = c.id
  where c.status = 'active' and not (c.is_minor and c.minor_override_by_staff_id is null)
    and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
  group by c.id, c.display_name, c.primary_handle, c.primary_platform, q.status;
end $$;

create function platform.staff_rate_sends(p_creator uuid, p_staff uuid)
  returns table (id uuid, subject text, body text, rates_snapshot jsonb, status text, provider_message_id text, error_code text, created_at timestamptz, sent_at timestamptz)
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  return query select x.id, x.subject, x.body, x.rates_snapshot, x.status, x.provider_message_id, x.error_code, x.created_at, x.sent_at
    from platform.rate_catalogue_sends x where x.creator_id = p_creator order by x.created_at desc;
end $$;

create function platform.staff_rate_send_record(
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
  insert into platform.rate_catalogue_sends (creator_id, recipient_hash, subject, body, rates_snapshot, reply_token, status, provider_message_id, error_code, staff_id, sent_at)
  values (p_creator, p_recipient_hash, p_subject, p_body, p_snapshot, p_reply_token, p_status, p_provider_message_id, p_error_code, p_staff,
    case when p_status = 'sent' then now() else null end)
  returning id into n;
  return n;
end $$;

-- Replies to catalogue updates stay attached to the exact creator and send that generated the unique reply token.
create or replace function platform.inbox_receive(p_token text, p_message_id text, p_address_encrypted text, p_address_hash text, p_from_name text, p_subject text, p_body text)
  returns void language plpgsql security definer set search_path = pg_catalog as $$
declare c uuid; send_id uuid; message_kind text := 'other';
begin
  if p_token is not null and exists (select 1 from wp.approaches a where a.reply_token = p_token) then return; end if;
  if p_token is not null then
    select q.creator_id into c from platform.rate_inquiries q where q.reply_token = p_token;
    if c is not null then message_kind := 'rate_reply';
    else
      select s.creator_id, s.id into c, send_id from platform.rate_catalogue_sends s where s.reply_token = p_token order by s.created_at desc limit 1;
      if c is not null then message_kind := 'catalogue_reply'; end if;
    end if;
  end if;
  insert into platform.inbox_messages (message_id, direction, kind, address_encrypted, address_hash, from_name, subject, body, creator_id, rate_send_id)
  values (left(p_message_id, 300), 'in', message_kind, p_address_encrypted, p_address_hash,
          left(nullif(btrim(p_from_name), ''), 200), left(coalesce(p_subject, ''), 500), left(coalesce(p_body, ''), 40000), c, send_id)
  on conflict (message_id) do nothing;
end $$;

create function platform.staff_rate_send_finish(p_id uuid, p_status text, p_provider_message_id text, p_error_code text, p_staff uuid)
  returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'failed', 'unknown') then raise exception 'invalid delivery status' using errcode = '22023'; end if;
  update platform.rate_catalogue_sends set status = p_status, provider_message_id = p_provider_message_id,
    error_code = left(p_error_code, 80), sent_at = case when p_status = 'sent' then now() else null end
  where id = p_id and status = 'sending';
  if not found then raise exception 'rate send not found or already finished' using errcode = 'P0002'; end if;
end $$;

revoke all on function platform.staff_creator_rates(uuid, uuid) from public;
revoke all on function platform.staff_creator_rate_save(uuid, uuid, text, text, numeric, text, text, text, text, text, uuid, uuid) from public;
revoke all on function platform.staff_creator_rate_history(uuid, uuid) from public;
revoke all on function platform.staff_rate_targets(uuid) from public;
revoke all on function platform.staff_rate_sends(uuid, uuid) from public;
revoke all on function platform.staff_rate_send_record(uuid, text, text, text, jsonb, text, text, text, text, uuid) from public;
revoke all on function platform.staff_rate_send_finish(uuid, text, text, text, uuid) from public;
grant execute on function platform.staff_creator_rates(uuid, uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_creator_rate_save(uuid, uuid, text, text, numeric, text, text, text, text, text, uuid, uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_creator_rate_history(uuid, uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_rate_targets(uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_rate_sends(uuid, uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_rate_send_record(uuid, text, text, text, jsonb, text, text, text, text, uuid) to mushin_app, mushin_worker;
grant execute on function platform.staff_rate_send_finish(uuid, text, text, text, uuid) to mushin_app, mushin_worker;
