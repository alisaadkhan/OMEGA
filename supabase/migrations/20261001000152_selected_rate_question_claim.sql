-- Atomically claim only the staff-selected searchable creators for a rate-question batch.
-- This preserves the existing unique inquiry guard and the search/email suppression checks.
create function platform.rate_inquiry_claim_selected(p_creator_ids uuid[], p_tokens text[])
returns table (creator_id uuid, reply_token text)
language plpgsql security definer set search_path = pg_catalog as $$
declare i integer := 0; selected_id uuid;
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
      and not exists (select 1 from platform.rate_inquiries q where q.creator_id = c.id)
      and not exists (select 1 from platform.creator_rates r where r.creator_id = c.id and r.publication_status = 'published')
      and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
    order by selected.ord
    for update of c skip locked
  loop
    i := i + 1;
    insert into platform.rate_inquiries (creator_id, reply_token) values (selected_id, p_tokens[i]) on conflict do nothing;
    if found then
      creator_id := selected_id;
      reply_token := p_tokens[i];
      return next;
    end if;
  end loop;
end $$;

revoke all on function platform.rate_inquiry_claim_selected(uuid[], text[]) from public;
grant execute on function platform.rate_inquiry_claim_selected(uuid[], text[]) to mushin_app, mushin_worker;
