-- Owner, 29 Nov. (1) Customers upload a small file of creator links or usernames from Search: each creator MUSHIN finds
-- costs 200 credits ("upload_creator"), is checked like any new creator, added to the catalogue, and always shown to the
-- account that uploaded it (others see it only if it qualifies). (2) After reaching out, a customer answers "Was this
-- contact right?": yes marks the contact verified, no sends the creator to staff as "Contact reported wrong".

-- (1) The price, editable by the CEO with the other action prices.
alter table platform.credit_action_costs drop constraint credit_action_costs_action_check;
alter table platform.credit_action_costs add constraint credit_action_costs_action_check
  check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator'));
alter table wp.credit_reservations drop constraint credit_reservations_action_check;
alter table wp.credit_reservations add constraint credit_reservations_action_check
  check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator'));
alter table wp.credit_ledger drop constraint credit_ledger_action_check;
alter table wp.credit_ledger add constraint credit_ledger_action_check
  check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator'));
insert into platform.credit_action_costs (action, credits) values ('upload_creator', 200) on conflict (action) do nothing;

-- Each uploaded line: the creator once found (job_id while MUSHIN is fetching a new one).
create table wp.creator_uploads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  created_by uuid not null references wp.users (id),
  input text not null check (char_length(input) between 1 and 300),
  platform text not null check (platform in ('instagram', 'tiktok', 'youtube')),
  canonical_url text not null check (char_length(canonical_url) <= 500),
  creator_id uuid references gcp.creators (id) on delete set null,
  job_id uuid references wp.discovery_jobs (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, canonical_url)
);
create index creator_uploads_creator_idx on wp.creator_uploads (creator_id) where creator_id is not null;
create index creator_uploads_job_idx on wp.creator_uploads (job_id) where job_id is not null;
alter table wp.creator_uploads enable row level security;
alter table wp.creator_uploads force row level security;
create policy creator_uploads_tenant on wp.creator_uploads
  using (workspace_id = platform.current_workspace_id())
  with check (workspace_id = platform.current_workspace_id());
grant select, insert on wp.creator_uploads to mushin_app;
grant update (creator_id, job_id) on wp.creator_uploads to mushin_app;
grant select, update (creator_id, job_id) on wp.creator_uploads to mushin_worker;

-- (2) One answer per account and creator (the latest wins).
create table wp.contact_feedback (
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  creator_id uuid not null references gcp.creators (id) on delete cascade,
  correct boolean not null,
  created_by uuid not null references wp.users (id),
  created_at timestamptz not null default now(),
  -- Staff close a "wrong contact" report by fixing or confirming the contact.
  resolved_at timestamptz,
  primary key (workspace_id, creator_id)
);
create index contact_feedback_wrong_idx on wp.contact_feedback (creator_id) where not correct and resolved_at is null;
alter table wp.contact_feedback enable row level security;
alter table wp.contact_feedback force row level security;
create policy contact_feedback_tenant on wp.contact_feedback
  using (workspace_id = platform.current_workspace_id())
  with check (workspace_id = platform.current_workspace_id() and created_by = platform.current_user_id());
grant select, insert on wp.contact_feedback to mushin_app;
grant update (correct, created_by, created_at, resolved_at) on wp.contact_feedback to mushin_app;

-- "Yes": the contacts this account was shown are confirmed as verified for everyone. Only contacts that existed when the
-- account revealed them count (one found later was never shown to it), and only for a creator customers can see.
create or replace function platform.confirm_revealed_contacts(p_creator uuid) returns integer
  language sql volatile security definer set search_path = pg_catalog as $$
  with seen as (
    select max(r.created_at) at from wp.contact_reveals r
    join gcp.creators k on k.id = r.creator_id and k.status = 'active' and not (k.is_minor and k.minor_override_by_staff_id is null)
    where r.creator_id = p_creator and r.workspace_id = platform.current_workspace_id()),
  done as (
    update gcp.creator_contacts c set status = 'verified', trust = 'verified', last_verified_at = now(), checked_at = now()
    from seen where seen.at is not null and c.creator_id = p_creator and c.status <> 'invalid' and c.first_seen_at <= seen.at returning c.id)
  select count(*)::int from done
$$;
revoke all on function platform.confirm_revealed_contacts(uuid) from public;
grant execute on function platform.confirm_revealed_contacts(uuid) to mushin_app;

-- Staff: creators whose contact a customer said was wrong (Creator Checks, "Contact reported wrong").
create or replace function platform.staff_wrong_contact_ids() returns uuid[]
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(array_agg(distinct f.creator_id), '{}') from wp.contact_feedback f where not f.correct and f.resolved_at is null
$$;
revoke all on function platform.staff_wrong_contact_ids() from public;
grant execute on function platform.staff_wrong_contact_ids() to mushin_worker;

-- Staff close the reports once they fixed or confirmed the contact (Creator Checks contact editor).
create or replace function platform.staff_resolve_contact_reports(p_creator uuid) returns integer
  language sql volatile security definer set search_path = pg_catalog as $$
  with done as (update wp.contact_feedback set resolved_at = now() where creator_id = p_creator and not correct and resolved_at is null returning 1)
  select count(*)::int from done
$$;
revoke all on function platform.staff_resolve_contact_reports(uuid) from public;
grant execute on function platform.staff_resolve_contact_reports(uuid) to mushin_worker;

-- Deleting an account erases its uploads and contact answers too (privacy self-service).
create or replace function platform.erase_workspace(p_workspace uuid) returns jsonb
  language plpgsql security definer set search_path = pg_catalog as $$
declare counts jsonb := '{}'::jsonb; n bigint; t text;
begin
  foreach t in array array['notifications', 'data_export_downloads', 'data_exports', 'outreach_emails', 'outreach_events', 'campaign_creators', 'campaigns', 'list_members', 'lists',
                           'saved_searches', 'support_messages', 'support_attachments', 'support_ticket_reads', 'support_tickets', 'support_access_requests', 'contact_reveals',
                           'support_ticket_events', 'product_reviews', 'creator_profile_reviews', 'creator_profile_views', 'search_events', 'audience_views', 'audience_jobs', 'discovery_candidates', 'discovery_results',
                           'creator_uploads', 'contact_feedback', 'discovery_jobs',
                           'discovery_estimates', 'catalog_search_charges', 'trial_feedback', 'workspace_contacts', 'creator_import_rows',
                           'creator_imports', 'workspace_invitations', 'workspace_members'] loop
    execute format('delete from wp.%I where workspace_id = $1', t) using p_workspace;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;
  delete from platform.idempotency_keys where workspace_id = p_workspace;
  delete from platform.outbox where workspace_id = p_workspace and published_at is null;
  update wp.workspaces set status = 'deleted', deleted_at = now(), name = 'Deleted workspace' where id = p_workspace;
  return counts;
end $$;
