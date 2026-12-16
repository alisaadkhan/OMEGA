-- Keep human-entered rate ranges alongside their numeric sort/index value.
alter table platform.creator_rates add column amount_label text check (amount_label is null or length(amount_label) <= 200);

-- Keep one inquiry and reply token per creator. Follow-up sends use that token so replies
-- from any attempt continue to resolve to the same thread.
alter table platform.rate_inquiries add column follow_up_count integer not null default 0 check (follow_up_count >= 0);
alter table platform.rate_inquiries add column last_sent_at timestamptz;
update platform.rate_inquiries set last_sent_at = sent_at where last_sent_at is null;

create table platform.rate_inquiry_followups (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references platform.rate_inquiries(id) on delete cascade,
  attempt integer not null check (attempt > 0),
  sent_at timestamptz not null default now(),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  unique (inquiry_id, attempt)
);
create index rate_inquiry_followups_latest on platform.rate_inquiry_followups (inquiry_id, attempt desc);
alter table platform.rate_inquiry_followups enable row level security;
alter table platform.rate_inquiry_followups force row level security;
revoke all on platform.rate_inquiry_followups from public, mushin_app;
grant select, insert, update on platform.rate_inquiry_followups to mushin_worker;

create function platform.staff_creator_rate_label(p_rate uuid, p_label text, p_staff uuid) returns void
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from staff.staff_users s where s.id = p_staff and s.status = 'active' and s.role in ('admin', 'super_admin')) then
    raise exception 'staff rate access denied' using errcode = '42501';
  end if;
  if p_label is not null and length(p_label) > 200 then raise exception 'invalid rate label' using errcode = '22023'; end if;
  update platform.creator_rates set amount_label = nullif(btrim(p_label), '') where id = p_rate;
  if not found then raise exception 'rate not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function platform.staff_creator_rate_label(uuid, text, uuid) from public;
grant execute on function platform.staff_creator_rate_label(uuid, text, uuid) to mushin_app, mushin_worker;

-- Extend the staff-selected atomic claim to optionally include already-asked creators.
-- Published-rate exclusions and eligibility/suppression checks apply equally to retries.
create function platform.rate_inquiry_claim_selected(p_creator_ids uuid[], p_tokens text[], p_include_already_asked boolean)
returns table (creator_id uuid, reply_token text, attempt integer)
language plpgsql security definer set search_path = pg_catalog as $$
declare i integer := 0; selected_id uuid; inquiry platform.rate_inquiries%rowtype; next_attempt integer;
begin
  if coalesce(array_length(p_creator_ids, 1), 0) < 1
    or array_length(p_creator_ids, 1) > 20
    or array_length(p_tokens, 1) <> array_length(p_creator_ids, 1) then
    raise exception 'invalid selected rate inquiry batch' using errcode = '22023';
  end if;
  for selected_id in
    select c.id
    from unnest(p_creator_ids) with ordinality selected(id, ord)
    join gcp.creators c on c.id = selected.id
    join gcp.creator_search_documents d on d.creator_id = c.id and d.search_eligible
    cross join lateral gcp.approach_recipient(c.id) recipient
    where c.status = 'active'
      and platform.creator_is_search_eligible(c.id)
      and not (c.is_minor and c.minor_override_by_staff_id is null)
      and not exists (select 1 from platform.creator_rates r where r.creator_id = c.id and r.publication_status = 'published')
      and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
    order by selected.ord
    for update of c skip locked
  loop
    i := i + 1;
    select q.* into inquiry from platform.rate_inquiries q where q.creator_id = selected_id for update;
    if not found then
      insert into platform.rate_inquiries (creator_id, reply_token) values (selected_id, p_tokens[i])
        on conflict (creator_id) do nothing returning * into inquiry;
      if found then
        creator_id := selected_id; reply_token := inquiry.reply_token; attempt := 0; return next;
      end if;
    elsif p_include_already_asked and inquiry.status in ('sent', 'replied', 'failed') then
      next_attempt := inquiry.follow_up_count + 1;
      update platform.rate_inquiries set status = 'sending', follow_up_count = next_attempt, last_sent_at = now()
        where id = inquiry.id returning * into inquiry;
      insert into platform.rate_inquiry_followups (inquiry_id, attempt, status) values (inquiry.id, next_attempt, 'sending');
      creator_id := selected_id; reply_token := inquiry.reply_token; attempt := next_attempt; return next;
    end if;
  end loop;
end $$;
revoke all on function platform.rate_inquiry_claim_selected(uuid[], text[], boolean) from public;
grant execute on function platform.rate_inquiry_claim_selected(uuid[], text[], boolean) to mushin_app, mushin_worker;

create function platform.rate_inquiry_sent(p_creator uuid, p_ok boolean, p_attempt integer) returns void
  language plpgsql security definer set search_path = pg_catalog as $$
declare inquiry_id_value uuid;
begin
  if p_attempt = 0 then
    update platform.rate_inquiries set status = case when p_ok then 'sent' else 'failed' end,
      sent_at = case when p_ok then now() else sent_at end,
      last_sent_at = case when p_ok then now() else last_sent_at end
      where creator_id = p_creator and status = 'sending';
  else
    select id into inquiry_id_value from platform.rate_inquiries where creator_id = p_creator;
    update platform.rate_inquiry_followups set status = case when p_ok then 'sent' else 'failed' end,
      sent_at = case when p_ok then now() else sent_at end
      where inquiry_id = inquiry_id_value and attempt = p_attempt and status = 'sending';
    update platform.rate_inquiries set status = case when replied_at is not null then 'replied' else 'sent' end,
      last_sent_at = case when p_ok then now() else last_sent_at end
      where id = inquiry_id_value and status = 'sending';
  end if;
end $$;
revoke all on function platform.rate_inquiry_sent(uuid, boolean, integer) from public;
grant execute on function platform.rate_inquiry_sent(uuid, boolean, integer) to mushin_app, mushin_worker;
