-- Owner, 8 Dec: pay by bank transfer. The payment page shows MUSHIN's bank QR and account details; the customer pays,
-- attaches a photo of the transfer receipt, and staff review it on the Subscriptions page. Approving gives the plan (or
-- the top-up credits) and records the payment; rejecting tells the customer why. Nothing reaches the payment provider.
create table wp.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  submitted_by uuid not null references wp.users (id),
  kind text not null check (kind in ('subscription', 'topup')),
  plan_id text references platform.plans (id),
  billing_interval text check (billing_interval in ('month', 'year')),
  topup_pack_id text references platform.topup_packs (id),
  -- What the customer was asked to pay, from the server's prices at submission (never from the browser).
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  payer_reference text check (payer_reference is null or char_length(payer_reference) between 1 and 100),
  note text check (note is null or char_length(note) between 1 and 500),
  image bytea not null check (octet_length(image) between 1 and 2621440),
  image_type text not null check (image_type in ('image/jpeg', 'image/png', 'image/webp')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by_staff_id uuid,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  payment_id uuid references wp.payments (id),
  created_at timestamptz not null default now(),
  check ((kind = 'subscription' and plan_id is not null and billing_interval is not null and topup_pack_id is null)
      or (kind = 'topup' and topup_pack_id is not null and plan_id is null and billing_interval is null)),
  check ((status = 'pending') = (decided_at is null))
);
-- One receipt waits for review per account at a time.
create unique index payment_proofs_one_pending on wp.payment_proofs (workspace_id) where status = 'pending';
create index payment_proofs_workspace_idx on wp.payment_proofs (workspace_id, created_at desc);
create index payment_proofs_status_idx on wp.payment_proofs (status, created_at desc);
alter table wp.payment_proofs enable row level security;
alter table wp.payment_proofs force row level security;
create policy payment_proofs_tenant on wp.payment_proofs
  using (workspace_id = platform.current_workspace_id()) with check (workspace_id = platform.current_workspace_id());
grant select, insert on wp.payment_proofs to mushin_app;
grant select, update on wp.payment_proofs to mushin_worker;
-- Approving records the payment as the worker role (staff path).
grant insert on wp.payments to mushin_worker;

-- Receipts across accounts for the Subscriptions page (newest first; no image bytes).
create function platform.staff_payment_proofs(p_status text, p_limit integer) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t."createdAt" desc), '[]'::jsonb) from (
    select p.id, p.workspace_id "workspaceId", w.name "workspaceName", u.display_name "submittedByName", u.email "submittedByEmail",
      p.kind, p.plan_id "planId", pl.name "planName", p.billing_interval "interval", p.topup_pack_id "packId", tp.credits "packCredits",
      p.amount_minor "amountMinor", p.currency, p.payer_reference "payerReference", p.note, p.image_type "imageType",
      octet_length(p.image) "imageBytes", p.status, p.decided_at "decidedAt", s.name "decidedByName", p.decision_note "decisionNote",
      p.created_at "createdAt"
    from wp.payment_proofs p
    join wp.workspaces w on w.id = p.workspace_id
    left join wp.users u on u.id = p.submitted_by
    left join platform.plans pl on pl.id = p.plan_id
    left join platform.topup_packs tp on tp.id = p.topup_pack_id
    left join staff.staff_users s on s.id = p.decided_by_staff_id
    where p_status is null or p.status = p_status
    order by p.created_at desc limit greatest(1, least(p_limit, 500))) t
$$;

-- One receipt's image and its account (the API decides with the account's own row-level scope).
create function platform.staff_payment_proof_image(p_id uuid) returns table (workspace_id uuid, image bytea, image_type text)
  language sql stable security definer set search_path = pg_catalog as $$
  select p.workspace_id, p.image, p.image_type from wp.payment_proofs p where p.id = p_id
$$;
revoke all on function platform.staff_payment_proofs(text, integer) from public;
revoke all on function platform.staff_payment_proof_image(uuid) from public;
grant execute on function platform.staff_payment_proofs(text, integer) to mushin_worker;
grant execute on function platform.staff_payment_proof_image(uuid) to mushin_worker;

-- A new receipt alerts Admins and the CEO.
alter table staff.notifications drop constraint notifications_kind_check;
alter table staff.notifications add constraint notifications_kind_check
  check (kind in ('new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review', 'payment_failed', 'youtube_clearing', 'payment_proof'));
alter table staff.staff_users drop constraint staff_users_notify_muted_check;
alter table staff.staff_users add constraint staff_users_notify_muted_check
  check (notify_muted <@ array['new_user', 'subscription', 'trial_request', 'ticket', 'profile_report', 'creator_review', 'payment_failed', 'youtube_clearing', 'payment_proof']);

create function platform.staff_notify_payment_proof() returns trigger
  language plpgsql security definer set search_path = pg_catalog as $$
declare who text; sender text; what text;
begin
  -- Who sent it (account, person and their email) and what for, so the alert alone says whose receipt it is.
  select w.name into who from wp.workspaces w where w.id = new.workspace_id;
  select coalesce(nullif(u.display_name, ''), u.email) || ' (' || u.email || ')' into sender from wp.users u where u.id = new.submitted_by;
  select case when new.kind = 'topup' then (select tp.credits::text || ' credits' from platform.topup_packs tp where tp.id = new.topup_pack_id)
    else (select p.name || ' plan, ' || case when new.billing_interval = 'year' then '1 year' else '1 month' end from platform.plans p where p.id = new.plan_id) end into what;
  perform platform.staff_notify('payment_proof', 'admin', 'Bank transfer receipt to review',
    coalesce(who, 'An account') || ': ' || coalesce(sender, 'a team member') || ' sent ' || platform.money_text(new.amount_minor, new.currency)
      || coalesce(' for ' || what, '') || '.', '#subscriptions',
    'payproof:' || new.id);
  return new;
end $$;
revoke all on function platform.staff_notify_payment_proof() from public;
create trigger payment_proofs_staff_notify after insert on wp.payment_proofs for each row execute function platform.staff_notify_payment_proof();

-- Outreach log (owner, 8 Dec): every conversation a customer started with a creator, and every email staff sent to a
-- creator from Creator Checks, for Admins and the CEO. Newest activity first. The creator's address is never returned.
create function platform.staff_outreach(p_limit integer) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t."lastAt" desc), '[]'::jsonb) from (
    select * from (
      select a.id::text id, 'customer' source, w.id "workspaceId", w.name "workspaceName", u.display_name "senderName", u.email "senderEmail",
        cr.id "creatorId", cr.display_name "creatorName", cr.primary_handle "creatorHandle", cr.primary_platform "creatorPlatform",
        k.name "campaignName", a.subject, a.status, a.created_at "createdAt", a.last_message_at "lastAt",
        (select count(*) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'out' and m.status = 'sent')::int sent,
        (select count(*) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'out' and m.status = 'failed')::int failed,
        (select count(*) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'in')::int replies,
        (select left(m.body, 400) from wp.approach_messages m where m.approach_id = a.id and m.direction = 'out' order by m.created_at limit 1) "firstMessage"
      from wp.approaches a
      join wp.workspaces w on w.id = a.workspace_id
      left join wp.users u on u.id = a.requested_by
      left join wp.campaigns k on k.id = a.campaign_id
      left join gcp.creators cr on cr.id = a.creator_id
      union all
      select 'staff:' || l.id::text, 'staff', null, null, s.name, s.email,
        cr.id, cr.display_name, cr.primary_handle, cr.primary_platform,
        null, l.metadata ->> 'subject', 'sent', l.created_at, l.created_at, 1, 0, 0, left(l.metadata ->> 'message', 4000)
      from staff.audit_log l
      left join staff.staff_users s on s.id = l.staff_id
      left join gcp.creators cr on cr.id::text = l.target_id
      where l.action = 'catalogue.creator.emailed'
    ) x order by "lastAt" desc limit greatest(1, least(p_limit, 1000))) t
$$;

-- One conversation in full: every message sent and received, with who sent it and any send failure.
create function platform.staff_outreach_thread(p_id uuid) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t."createdAt"), '[]'::jsonb) from (
    select m.id, m.direction, m.status, m.body, m.failure_reason "failureReason", m.created_at "createdAt", u.display_name "senderName"
    from wp.approach_messages m left join wp.users u on u.id = m.sent_by
    where m.approach_id = p_id) t
$$;
revoke all on function platform.staff_outreach(integer) from public;
revoke all on function platform.staff_outreach_thread(uuid) from public;
grant execute on function platform.staff_outreach(integer) to mushin_worker;
grant execute on function platform.staff_outreach_thread(uuid) to mushin_worker;

-- Deleting an account also erases its bank transfer receipts (they show the payer's bank details).
create or replace function platform.erase_workspace(p_workspace uuid) returns jsonb
  language plpgsql security definer set search_path = pg_catalog as $$
declare counts jsonb := '{}'::jsonb; n bigint; t text;
begin
  foreach t in array array['notifications', 'data_export_downloads', 'data_exports', 'outreach_emails', 'outreach_events', 'campaign_creators', 'campaigns', 'list_members', 'lists',
                           'saved_searches', 'support_messages', 'support_attachments', 'support_ticket_reads', 'support_tickets', 'support_access_requests', 'contact_reveals',
                           'support_ticket_events', 'product_reviews', 'creator_profile_reviews', 'creator_profile_views', 'search_events', 'audience_views', 'audience_jobs', 'discovery_candidates', 'discovery_results',
                           'approach_messages', 'approaches', 'account_opens', 'creator_uploads', 'contact_feedback', 'discovery_jobs',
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
