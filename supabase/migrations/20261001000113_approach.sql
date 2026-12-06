-- Approach (owner, 6 Dec): customers never see a creator's email, phone or profile links. They write to a creator through
-- MUSHIN: MUSHIN sends the email from its own address with a per-conversation reply address, and the creator's replies
-- come back into the conversation for the customer to read and answer. Neither side sees the other's address.

create table wp.approaches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  creator_id uuid not null,
  requested_by uuid not null references wp.users (id),
  -- The "+r_<token>" part of the reply address: random, unguessable, one per conversation.
  reply_token text not null unique check (reply_token ~ '^[a-z0-9]{20,40}$'),
  subject text not null check (length(subject) between 1 and 200),
  status text not null default 'open' check (status in ('open', 'closed')),
  last_message_at timestamptz not null default now(),
  unread_replies integer not null default 0 check (unread_replies >= 0),
  created_at timestamptz not null default now()
);
create index approaches_workspace_idx on wp.approaches (workspace_id, last_message_at desc);
create unique index approaches_one_per_creator on wp.approaches (workspace_id, creator_id) where status = 'open';
alter table wp.approaches enable row level security;
alter table wp.approaches force row level security;
create policy approaches_tenant on wp.approaches
  using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
grant select, insert on wp.approaches to mushin_app;
grant update (status, last_message_at, unread_replies) on wp.approaches to mushin_app;
grant select, update on wp.approaches to mushin_worker;

create table wp.approach_messages (
  id uuid primary key default gen_random_uuid(),
  approach_id uuid not null references wp.approaches (id) on delete cascade,
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  direction text not null check (direction in ('out', 'in')),
  sent_by uuid references wp.users (id),
  body text not null check (length(body) between 1 and 20000),
  status text not null check (status in ('requested', 'sent', 'failed', 'received')),
  failure_reason text,
  provider_message_id text unique,
  created_at timestamptz not null default now()
);
create index approach_messages_thread_idx on wp.approach_messages (approach_id, created_at);
create index approach_messages_rate_idx on wp.approach_messages (sent_by, created_at desc) where direction = 'out';
alter table wp.approach_messages enable row level security;
alter table wp.approach_messages force row level security;
create policy approach_messages_tenant on wp.approach_messages
  using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
grant select, insert on wp.approach_messages to mushin_app;
grant update (status, failure_reason, provider_message_id) on wp.approach_messages to mushin_app;
grant select, update on wp.approach_messages to mushin_worker;

-- The address MUSHIN sends to: the creator's best usable email (verified first, then unverified), of an active,
-- unprotected creator. Returned encrypted with its hash; the API decrypts it only to send. Never shown to customers.
create function gcp.approach_recipient(p_creator_id uuid)
  returns table (value_encrypted text, value_hash text)
  language sql stable security definer set search_path = pg_catalog as $$
  select c.value_encrypted, c.value_hash
  from gcp.creator_contacts c
  join gcp.creators cr on cr.id = c.creator_id
  where c.creator_id = p_creator_id and c.kind = 'email' and c.status <> 'invalid'
    and cr.status = 'active'
    and not (cr.is_minor and cr.minor_override_by_staff_id is null)
  order by (c.status = 'verified') desc, c.first_seen_at
  limit 1
$$;
revoke all on function gcp.approach_recipient(uuid) from public;
grant execute on function gcp.approach_recipient(uuid) to mushin_app;

-- A creator's reply read from the inbox: stored once (by the mail's own message id) in the conversation its reply token
-- names, and the person who started it is notified. Unknown tokens and repeats are ignored. Returns the conversation id.
create function platform.approach_receive(p_token text, p_message_id text, p_body text)
  returns uuid
  language plpgsql security definer set search_path = pg_catalog as $$
declare
  a wp.approaches%rowtype;
begin
  select * into a from wp.approaches where reply_token = p_token;
  if not found then return null; end if;
  if exists (select 1 from wp.approach_messages where provider_message_id = p_message_id) then return a.id; end if;
  insert into wp.approach_messages (approach_id, workspace_id, direction, body, status, provider_message_id)
  values (a.id, a.workspace_id, 'in', left(coalesce(nullif(btrim(p_body), ''), '(empty reply)'), 20000), 'received', p_message_id);
  update wp.approaches set last_message_at = now(), unread_replies = unread_replies + 1 where id = a.id;
  perform platform.notify_user(a.requested_by, a.workspace_id, 'approach_reply', 'A creator replied to you', left(a.subject, 160),
    '#/dashboard/messages', 'approach:' || p_message_id);
  return a.id;
end;
$$;
revoke all on function platform.approach_receive(text, text, text) from public;
grant execute on function platform.approach_receive(text, text, text) to mushin_app, mushin_worker;
