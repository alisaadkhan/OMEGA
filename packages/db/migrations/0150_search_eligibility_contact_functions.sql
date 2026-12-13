-- The API can decide reachability without selecting contact rows or hashed addresses directly.
create or replace function platform.creator_contact_summary(p_creator uuid) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'states', coalesce((
      select jsonb_agg(jsonb_build_object('kind', k.kind, 'status', k.status) order by k.kind, k.status)
      from gcp.creator_contacts k
      where k.creator_id = p_creator
        and (k.kind <> 'email' or not exists (
          select 1 from platform.email_suppressions s where s.recipient_hash = k.value_hash
        ))
    ), '[]'::jsonb),
    'hasContact', exists (
      select 1 from gcp.creator_contacts k where k.creator_id = p_creator and k.status <> 'invalid'
    ),
    'hasEmail', exists (
      select 1 from gcp.creator_contacts k
      where k.creator_id = p_creator and k.kind = 'email' and k.status <> 'invalid' and k.value_hash is not null
        and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = k.value_hash)
    ),
    'hasPhone', exists (
      select 1 from gcp.creator_contacts k where k.creator_id = p_creator and k.kind = 'phone' and k.status <> 'invalid'
    )
  )
$$;

create or replace function platform.creator_is_search_eligible(p_creator uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from gcp.creators c
    where c.id = p_creator and c.status = 'active'
      and nullif(btrim(c.niche_main), '') is not null and lower(btrim(c.niche_main)) <> 'unknown'
      and (
        (nullif(btrim(c.country), '') is not null and lower(btrim(c.country)) <> 'unknown' and c.country_source is not null)
        or exists (
          select 1 from gcp.creator_profiles lp
          where lp.creator_id = c.id and nullif(btrim(lp.country), '') is not null
            and lower(btrim(lp.country)) <> 'unknown' and lp.country_status in ('pakistan', 'foreign')
        )
      )
      and c.account_type = 'INDIVIDUAL_CREATOR' and c.account_type_confidence in ('medium', 'high')
      and (c.organisation_category is null or c.organisation_override_by_staff_id is not null)
      and exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers > 0)
      and coalesce((platform.creator_contact_summary(c.id)->>'hasEmail')::boolean, false)
  )
$$;

revoke all on function platform.creator_contact_summary(uuid) from public;
revoke all on function platform.creator_is_search_eligible(uuid) from public;
grant execute on function platform.creator_contact_summary(uuid) to mushin_app, mushin_worker;
grant execute on function platform.creator_is_search_eligible(uuid) to mushin_app, mushin_worker;

-- Recompute stored fields after installing the protected database predicate. The -1 epoch makes the normal
-- reconciliation path refresh Meilisearch; it will restore the source epoch after each successful upsert.
update gcp.creator_search_documents d
set search_eligible = platform.creator_is_search_eligible(d.creator_id), updated_epoch = -1;
