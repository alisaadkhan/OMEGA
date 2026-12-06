-- Uploads (owner, 6 Dec): a creator a customer's upload brings into MUSHIN is theirs alone for 90 days; nobody else sees it
-- in search, lists or profiles until then. The uploader always sees every creator they paid for (wp.creator_uploads).
alter table gcp.creators add column exclusive_workspace_id uuid, add column exclusive_until timestamptz;
create index creators_exclusive_idx on gcp.creators (exclusive_until) where exclusive_until is not null;

-- Called when an upload job saves a creator that was new to MUSHIN; the first upload keeps it.
create function platform.claim_upload_exclusive(p_creator uuid, p_workspace uuid) returns void
  language sql security definer set search_path = pg_catalog as $$
  update gcp.creators set exclusive_workspace_id = p_workspace, exclusive_until = now() + interval '90 days'
  where id = p_creator and exclusive_workspace_id is null
$$;
revoke all on function platform.claim_upload_exclusive(uuid, uuid) from public;
grant execute on function platform.claim_upload_exclusive(uuid, uuid) to mushin_app, mushin_worker;
