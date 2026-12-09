-- Approach attachments (owner, 9 Dec: "add an option for user to send files with it, no more than 5 MB"). A customer
-- uploads JPG, PNG, WebP or PDF files to the private bucket approach-attachments; the API checks each file's real
-- signature and contents (as for support attachments, 0076) before it can be sent. One email carries at most 3 files and
-- 5 MB in all. A file can go with several emails (the same brief to several creators), so emails link to files.
-- A file no email uses is removed a day after upload; a sent file is kept while its message exists (erasing a
-- conversation or a workspace removes the messages, then their files), and deleting a file row queues its stored object.
create table wp.approach_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  uploaded_by uuid not null,
  file_name text not null check (char_length(file_name) between 1 and 160),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer check (size_bytes is null or size_bytes between 1 and 5242880),
  storage_key text not null unique,
  status text not null default 'pending' check (status in ('pending', 'clean', 'rejected')),
  scan_detail text check (scan_detail is null or char_length(scan_detail) <= 300),
  created_at timestamptz not null default now(),
  checked_at timestamptz
);
create index approach_files_workspace_idx on wp.approach_files (workspace_id, created_at);

create table wp.approach_message_files (
  message_id uuid not null references wp.approach_messages (id) on delete cascade,
  file_id uuid not null references wp.approach_files (id) on delete cascade,
  workspace_id uuid not null,
  primary key (message_id, file_id)
);
create index approach_message_files_file_idx on wp.approach_message_files (file_id);

alter table wp.approach_files enable row level security;
alter table wp.approach_files force row level security;
create policy approach_files_tenant on wp.approach_files for all using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
alter table wp.approach_message_files enable row level security;
alter table wp.approach_message_files force row level security;
create policy approach_message_files_tenant on wp.approach_message_files for all using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
grant select, insert on wp.approach_files, wp.approach_message_files to mushin_app;
grant select, insert, update, delete on wp.approach_files, wp.approach_message_files to mushin_worker;

-- Deleting a file row queues its stored object for removal (the worker empties platform.storage_deletions, 0076).
create function platform.queue_approach_file_deletion() returns trigger
  language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into platform.storage_deletions (bucket, storage_key) values ('approach-attachments', old.storage_key);
  return old;
end $$;
revoke all on function platform.queue_approach_file_deletion() from public;
create trigger approach_files_queue_file after delete on wp.approach_files for each row execute function platform.queue_approach_file_deletion();

-- Files no email uses, older than p_hours, across workspaces (the daily job deletes them per workspace).
create function platform.approach_files_unused(p_hours integer, p_limit integer) returns table (id uuid, workspace_id uuid)
  language sql stable security definer set search_path = pg_catalog as $$
  select f.id, f.workspace_id from wp.approach_files f
  where f.created_at < now() - make_interval(hours => p_hours)
    and not exists (select 1 from wp.approach_message_files l where l.file_id = f.id)
  order by f.created_at limit p_limit
$$;
revoke all on function platform.approach_files_unused(integer, integer) from public;
grant execute on function platform.approach_files_unused(integer, integer) to mushin_worker;

-- Attachments are workspace data: erased with the workspace, before its messages (erase_workspace regenerated from 0130).
create or replace function platform.erase_workspace(p_workspace uuid) returns jsonb
  language plpgsql security definer set search_path = pg_catalog as $$
declare counts jsonb := '{}'::jsonb; n bigint; t text;
begin
  foreach t in array array['notifications', 'data_export_downloads', 'data_exports', 'outreach_emails', 'outreach_events', 'campaign_creators', 'campaigns', 'list_members', 'lists',
                           'saved_searches', 'support_messages', 'support_attachments', 'support_ticket_reads', 'support_tickets', 'support_access_requests', 'contact_reveals',
                           'support_ticket_events', 'product_reviews', 'creator_profile_reviews', 'creator_profile_views', 'search_events', 'audience_views', 'audience_jobs', 'discovery_candidates', 'discovery_results',
                           'approach_message_files', 'approach_files', 'approach_messages', 'approaches', 'account_opens', 'creator_uploads', 'contact_feedback', 'discovery_jobs',
                           'discovery_estimates', 'catalog_search_charges', 'trial_feedback', 'workspace_contacts', 'creator_import_rows',
                           'creator_imports', 'message_templates', 'payment_proofs', 'workspace_invitations', 'workspace_members'] loop
    execute format('delete from wp.%I where workspace_id = $1', t) using p_workspace;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;
  delete from platform.idempotency_keys where workspace_id = p_workspace;
  delete from platform.outbox where workspace_id = p_workspace and published_at is null;
  update wp.workspaces set status = 'deleted', deleted_at = now(), name = 'Deleted workspace' where id = p_workspace;
  return counts;
end $$;
