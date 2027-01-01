-- Customer search shows Pakistani creators only, with the Pakistani diaspora kept (owner, 1 Jan 2027; diaspora owner
-- directive 2026-11-04). 0150 accepted any known country, so creators based in other countries reached search.
-- Pakistan-linked: the creator's own country is Pakistan with a source, or a profile's country decision is Pakistan, or a
-- profile abroad whose own bio states Pakistani identity (pakistani_diaspora, 0081). Mirrors isPakistanLinked in
-- apps/api/src/modules/creators/visibility.ts. No creator row is changed or deleted: a creator who no longer qualifies
-- is only left out of customer search, and comes back when its country evidence changes.
create or replace function platform.creator_is_search_eligible(p_creator uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from gcp.creators c
    where c.id = p_creator and c.status = 'active'
      and nullif(btrim(c.niche_main), '') is not null and lower(btrim(c.niche_main)) <> 'unknown'
      and (
        (upper(btrim(c.country)) = 'PK' and c.country_source is not null)
        or exists (
          select 1 from gcp.creator_profiles lp
          where lp.creator_id = c.id
            and (lp.country_status = 'pakistan' or (lp.country_status = 'foreign' and lp.pakistani_diaspora))
        )
      )
      and c.account_type = 'INDIVIDUAL_CREATOR' and c.account_type_confidence in ('medium', 'high')
      and (c.organisation_category is null or c.organisation_override_by_staff_id is not null)
      and exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers > 0)
      and coalesce((platform.creator_contact_summary(c.id)->>'hasEmail')::boolean, false)
  )
$$;

revoke all on function platform.creator_is_search_eligible(uuid) from public;
grant execute on function platform.creator_is_search_eligible(uuid) to mushin_app, mushin_worker;

-- Recompute the stored flag; the -1 epoch makes the normal reconciliation refresh Meilisearch (as in 0150).
update gcp.creator_search_documents d
set search_eligible = platform.creator_is_search_eligible(d.creator_id), updated_epoch = -1
where d.search_eligible is distinct from platform.creator_is_search_eligible(d.creator_id);
