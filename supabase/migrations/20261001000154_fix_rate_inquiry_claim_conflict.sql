-- 0153's table return column named creator_id shadowed the target column in ON CONFLICT.
-- Name the existing unique constraint directly so both initial and follow-up claims work.
create or replace function platform.rate_inquiry_claim_selected(p_creator_ids uuid[], p_tokens text[], p_include_already_asked boolean)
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
      insert into platform.rate_inquiries as existing (creator_id, reply_token) values (selected_id, p_tokens[i])
        on conflict on constraint rate_inquiries_creator_id_key do nothing returning existing.* into inquiry;
      if found then
        creator_id := selected_id; reply_token := inquiry.reply_token; attempt := 0; return next;
      end if;
    elsif p_include_already_asked and inquiry.status in ('sent', 'replied', 'failed') then
      next_attempt := inquiry.follow_up_count + 1;
      update platform.rate_inquiries as q set status = 'sending', follow_up_count = next_attempt, last_sent_at = now()
        where q.id = inquiry.id returning q.* into inquiry;
      insert into platform.rate_inquiry_followups (inquiry_id, attempt, status) values (inquiry.id, next_attempt, 'sending');
      creator_id := selected_id; reply_token := inquiry.reply_token; attempt := next_attempt; return next;
    end if;
  end loop;
end $$;
revoke all on function platform.rate_inquiry_claim_selected(uuid[], text[], boolean) from public;
grant execute on function platform.rate_inquiry_claim_selected(uuid[], text[], boolean) to mushin_app, mushin_worker;
