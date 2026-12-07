-- Outreach templates (owner, 7 Dec: "outreach complete like sending emails and templates"). A workspace keeps reusable
-- messages for Approach; {creator_name}, {brand} and {campaign} are filled in for each creator when it is sent.
create table wp.message_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  body text not null check (length(body) between 20 and 5000),
  created_by uuid not null references wp.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index message_templates_name on wp.message_templates (workspace_id, lower(btrim(name)));
alter table wp.message_templates enable row level security;
alter table wp.message_templates force row level security;
create policy message_templates_tenant on wp.message_templates
  using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
grant select, insert, delete on wp.message_templates to mushin_app;
grant update (name, body, updated_at) on wp.message_templates to mushin_app;
