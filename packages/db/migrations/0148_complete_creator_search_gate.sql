-- Customer search visibility: complete, reachable, individually classified creators with a usable profile count.
-- This does not change the separate campaign/outreach eligibility policy or delete incomplete catalogue records.
alter table gcp.creator_search_documents
  add column if not exists search_eligible boolean not null default false,
  add column if not exists search_qualifying_platforms text[] not null default '{}';

update gcp.creator_search_documents d
set search_eligible = (
      c.status = 'active'
      and nullif(btrim(c.niche_main), '') is not null
      and lower(btrim(c.niche_main)) <> 'unknown'
      and nullif(btrim(c.country), '') is not null
      and lower(btrim(c.country)) <> 'unknown'
      and c.country_source is not null
      and c.account_type = 'INDIVIDUAL_CREATOR'
      and c.account_type_confidence in ('medium', 'high')
      and (c.organisation_category is null or c.organisation_override_by_staff_id is not null)
      and exists (
        select 1 from gcp.creator_contacts k
        where k.creator_id = c.id and k.kind = 'email' and k.status <> 'invalid' and k.value_hash is not null
          and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = k.value_hash)
      )
      and exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers > 0)
    ),
    search_qualifying_platforms = coalesce((
      select array_agg(distinct p.platform order by p.platform)
      from gcp.creator_profiles p where p.creator_id = c.id and p.followers > 0
    ), '{}'),
    -- Force Meilisearch reconciliation to refresh the new filter fields on the next index pass.
    updated_epoch = -1
from gcp.creators c
where c.id = d.creator_id;

create index if not exists creator_search_documents_customer_gate_idx
  on gcp.creator_search_documents (country, followers desc, creator_id)
  where search_eligible;
create index if not exists creator_search_documents_customer_niches_idx
  on gcp.creator_search_documents using gin (niches)
  where search_eligible;
create index if not exists creator_search_documents_customer_platforms_idx
  on gcp.creator_search_documents using gin (search_qualifying_platforms)
  where search_eligible;
