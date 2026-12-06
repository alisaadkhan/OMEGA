-- Linked accounts (owner, 6 Dec): a creator's other platform accounts open side by side in their own card, priced by the
-- creator's size (100 / 200 / 300 credits). One row per account and other account opened: never charged twice. An
-- account MUSHIN had not read yet is read like an upload (job_id), and shown to the payer once it is saved.
create table wp.account_opens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  creator_id uuid not null,
  platform text not null check (platform in ('instagram', 'tiktok', 'youtube')),
  target_creator_id uuid,
  job_id uuid,
  credits integer not null check (credits >= 0),
  created_by uuid not null references wp.users (id),
  created_at timestamptz not null default now(),
  unique (workspace_id, creator_id, platform)
);
alter table wp.account_opens enable row level security;
alter table wp.account_opens force row level security;
create policy account_opens_tenant on wp.account_opens
  using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
grant select, insert on wp.account_opens to mushin_app;
grant update (target_creator_id) on wp.account_opens to mushin_app;
grant select, update on wp.account_opens to mushin_worker;
