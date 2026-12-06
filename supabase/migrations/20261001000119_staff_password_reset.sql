-- Staff "Forgot password" by email (owner, 6 Dec): a single-use link, valid 30 minutes, stored only as a hash.
create table staff.staff_password_resets (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff.staff_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  ip text,
  created_at timestamptz not null default now()
);
create index staff_password_resets_staff_idx on staff.staff_password_resets (staff_id, created_at desc);
alter table staff.staff_password_resets enable row level security;
create policy staff_password_resets_worker on staff.staff_password_resets for all to mushin_worker using (true) with check (true);
grant select, insert, update on staff.staff_password_resets to mushin_worker;
