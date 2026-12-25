-- Marketplace escrow foundation (Phase 2B, spec D.1–D.3, overnight CP-5, 25 Dec). Additive only: a new `escrow`
-- schema. Paddle SaaS billing (explorer / growth / scale), wp.credit_ledger and every existing table are untouched.
-- Nothing calls this yet: no route, job, screen or payment rail; the pilot rail is manual (staff-confirmed transfers).
--
-- Money rules enforced here, so no server bug can break them:
--   * integer minor units (paisa) only; gross = commission + tax + net, fixed once the order exists;
--   * the ledger is append-only double-entry: every posting sums to zero, so every order sums to zero; repeated
--     requests with the same idempotency key return the first posting; a bank/provider reference is used once;
--   * holding buckets (escrow hold, awaiting-claim hold, creator payable, payable awaiting claim) never go negative,
--     so nothing is released, paid or refunded twice;
--   * an order follows one lifecycle table (mirrored by apps/api/src/modules/escrow/order-state.ts); "funded" needs the
--     deposit in escrow and "paid" needs the payout posted;
--   * a payout needs a verified creator claim on that creator, a verified payout method of the same creator account and
--     its change cooldown (72 h by policy) to have passed. Plain bank details sent by email can never be paid.

create schema if not exists escrow;
revoke all on schema escrow from public;
grant usage on schema escrow to mushin_app, mushin_worker;

-- One row of policy, set by the owner. Commission has no default: it is a business decision (NEEDS OWNER DECISION),
-- and an order cannot be created until it is set (orders.commission_bps is required and copied from here by the API).
create table escrow.policy_settings (
  id smallint primary key default 1 check (id = 1),
  creator_commission_bps integer check (creator_commission_bps between 0 and 5000),
  tax_withholding_bps integer not null default 0 check (tax_withholding_bps between 0 and 5000),
  auto_release_hours integer not null default 72 check (auto_release_hours between 48 and 168),
  clearance_window_hours integer not null default 72 check (clearance_window_hours between 0 and 720),
  unclaimed_expiry_days integer not null default 14 check (unclaimed_expiry_days between 1 and 60),
  payout_method_cooldown_hours integer not null default 72 check (payout_method_cooldown_hours between 24 and 336),
  pilot_payment_mode text not null default 'manual_verified' check (pilot_payment_mode = 'manual_verified'),
  updated_by_staff_id uuid references staff.staff_users (id),
  updated_at timestamptz not null default now()
);
insert into escrow.policy_settings (id) values (1) on conflict do nothing;

create table escrow.orders (
  id uuid primary key default gen_random_uuid(),
  brand_workspace_id uuid not null references wp.workspaces (id),
  creator_id uuid not null references gcp.creators (id),
  currency text not null default 'PKR' check (currency = 'PKR'),
  gross_minor bigint not null check (gross_minor > 0 and gross_minor <= 100000000000),
  commission_bps integer not null check (commission_bps between 0 and 5000),
  tax_bps integer not null check (tax_bps between 0 and 5000),
  commission_minor bigint not null check (commission_minor >= 0),
  tax_minor bigint not null check (tax_minor >= 0),
  net_minor bigint not null check (net_minor >= 0),
  -- The offer as both sides saw it (deliverables, dates, policy values at the time); never edited.
  contract_snapshot jsonb not null check (jsonb_typeof(contract_snapshot) = 'object' and octet_length(contract_snapshot::text) <= 100000),
  status text not null default 'draft' check (status in (
    'draft', 'offer_sent', 'awaiting_deposit', 'funded', 'funded_awaiting_claim', 'expired_unclaimed', 'in_progress', 'delivered',
    'revision_requested', 'completed', 'completed_payout_on_hold', 'clearing', 'payout_queued', 'paid', 'disputed', 'refunded', 'cancelled')),
  revisions_allowed integer not null default 1 check (revisions_allowed between 0 and 10),
  revisions_used integer not null default 0 check (revisions_used >= 0),
  delivered_at timestamptz,
  auto_complete_at timestamptz,
  clearance_at timestamptz,
  claim_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (gross_minor = commission_minor + tax_minor + net_minor),
  check (revisions_used <= revisions_allowed)
);
create index orders_workspace on escrow.orders (brand_workspace_id, created_at desc);
create index orders_creator on escrow.orders (creator_id, created_at desc);

create function escrow.order_transition_allowed(p_from text, p_to text) returns boolean
  language sql immutable set search_path = pg_catalog as $$
  select (p_from, p_to) in (
    ('draft', 'offer_sent'), ('draft', 'cancelled'),
    ('offer_sent', 'awaiting_deposit'), ('offer_sent', 'cancelled'),
    ('awaiting_deposit', 'funded'), ('awaiting_deposit', 'funded_awaiting_claim'), ('awaiting_deposit', 'cancelled'),
    ('funded_awaiting_claim', 'funded'), ('funded_awaiting_claim', 'expired_unclaimed'),
    ('expired_unclaimed', 'refunded'),
    ('funded', 'in_progress'), ('funded', 'disputed'), ('funded', 'refunded'),
    ('in_progress', 'delivered'), ('in_progress', 'disputed'),
    ('delivered', 'revision_requested'), ('delivered', 'completed'), ('delivered', 'disputed'),
    ('revision_requested', 'delivered'), ('revision_requested', 'disputed'),
    ('completed', 'clearing'), ('completed', 'completed_payout_on_hold'),
    ('completed_payout_on_hold', 'clearing'),
    ('clearing', 'payout_queued'),
    ('payout_queued', 'paid'),
    ('disputed', 'in_progress'), ('disputed', 'completed'), ('disputed', 'refunded')
  )
$$;

create table escrow.ledger_postings (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  kind text not null check (kind in ('deposit', 'hold_for_claim', 'claim_resolved', 'release', 'hold_payable', 'payable_resolved', 'payout', 'refund')),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 200),
  -- The bank or provider reference of money that really moved (deposits, payouts, refunds); each used once.
  external_ref text check (char_length(external_ref) between 3 and 200),
  created_by_staff_id uuid references staff.staff_users (id),
  created_at timestamptz not null default now(),
  check (kind not in ('deposit', 'payout', 'refund') or external_ref is not null)
);
create unique index ledger_postings_external_ref on escrow.ledger_postings (kind, external_ref) where external_ref is not null;
create index ledger_postings_order on escrow.ledger_postings (order_id);

create table escrow.ledger_entries (
  id bigint generated always as identity primary key,
  posting_id uuid not null references escrow.ledger_postings (id),
  order_id uuid not null references escrow.orders (id),
  account text not null check (account in (
    'brand_deposit', 'escrow_hold', 'escrow_awaiting_claim', 'platform_commission', 'tax_withheld', 'creator_payable',
    'payable_awaiting_claim', 'payout_disbursed', 'brand_refund')),
  delta_minor bigint not null check (delta_minor <> 0),
  created_at timestamptz not null default now()
);
create index ledger_entries_order_account on escrow.ledger_entries (order_id, account);

create function escrow.reject_change() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;
create trigger ledger_postings_append_only before update or delete on escrow.ledger_postings for each row execute function escrow.reject_change();
create trigger ledger_entries_append_only before update or delete on escrow.ledger_entries for each row execute function escrow.reject_change();

create function escrow.balance(p_order uuid, p_account text) returns bigint
  language sql stable set search_path = pg_catalog as $$
  select coalesce(sum(delta_minor), 0)::bigint from escrow.ledger_entries where order_id = p_order and account = p_account
$$;

-- The only way to write the ledger: one balanced posting, atomically, serialised per order by the order's row lock.
-- p_entries: [{"account": "...", "delta": <integer minor units>}, …]. The same idempotency key with the same order and
-- kind returns the first posting (a retried request); with anything else it is refused.
create function escrow.post(p_order uuid, p_kind text, p_key text, p_external_ref text, p_entries jsonb, p_staff uuid default null)
  returns uuid language plpgsql set search_path = pg_catalog as $$
declare
  v_posting uuid;
  v_existing escrow.ledger_postings;
  v_sum numeric;
  e jsonb;
begin
  perform 1 from escrow.orders where id = p_order for update;
  if not found then raise exception 'order % not found', p_order using errcode = 'foreign_key_violation'; end if;
  select * into v_existing from escrow.ledger_postings where idempotency_key = p_key;
  if found then
    if v_existing.order_id = p_order and v_existing.kind = p_kind and v_existing.external_ref is not distinct from p_external_ref then
      return v_existing.id;
    end if;
    raise exception 'idempotency key reused for a different posting' using errcode = 'unique_violation';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) < 2 then
    raise exception 'a posting needs at least two entries' using errcode = 'check_violation';
  end if;
  for e in select * from jsonb_array_elements(p_entries) loop
    if jsonb_typeof(e->'delta') <> 'number' or (e->>'delta')::numeric <> trunc((e->>'delta')::numeric) then
      raise exception 'amounts are whole minor units' using errcode = 'check_violation';
    end if;
  end loop;
  select sum((x->>'delta')::numeric) into v_sum from jsonb_array_elements(p_entries) x;
  if v_sum <> 0 then raise exception 'a posting must balance to zero (off by %)', v_sum using errcode = 'check_violation'; end if;

  insert into escrow.ledger_postings (order_id, kind, idempotency_key, external_ref, created_by_staff_id)
  values (p_order, p_kind, p_key, p_external_ref, p_staff) returning id into v_posting;
  insert into escrow.ledger_entries (posting_id, order_id, account, delta_minor)
  select v_posting, p_order, x->>'account', (x->>'delta')::bigint from jsonb_array_elements(p_entries) x;

  if exists (
    select 1 from escrow.ledger_entries where order_id = p_order
      and account in ('escrow_hold', 'escrow_awaiting_claim', 'creator_payable', 'payable_awaiting_claim')
    group by account having sum(delta_minor) < 0) then
    raise exception 'a holding balance would go below zero' using errcode = 'check_violation';
  end if;
  return v_posting;
end $$;

create function escrow.orders_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'an order starts as a draft' using errcode = 'check_violation'; end if;
  else
    if (new.brand_workspace_id, new.creator_id, new.currency, new.gross_minor, new.commission_bps, new.tax_bps,
        new.commission_minor, new.tax_minor, new.net_minor, new.contract_snapshot, new.revisions_allowed, new.created_at)
       is distinct from
       (old.brand_workspace_id, old.creator_id, old.currency, old.gross_minor, old.commission_bps, old.tax_bps,
        old.commission_minor, old.tax_minor, old.net_minor, old.contract_snapshot, old.revisions_allowed, old.created_at) then
      raise exception 'an order''s parties, amounts and contract never change (use a change request)' using errcode = 'check_violation';
    end if;
    if new.revisions_used < old.revisions_used then raise exception 'used revisions never go down' using errcode = 'check_violation'; end if;
    if new.status <> old.status then
      if not escrow.order_transition_allowed(old.status, new.status) then
        raise exception 'order status % cannot become %', old.status, new.status using errcode = 'check_violation';
      end if;
      if new.status = 'revision_requested' and new.revisions_used <> old.revisions_used + 1 then
        raise exception 'each revision request uses one revision' using errcode = 'check_violation';
      end if;
      if new.status = 'funded' and old.status = 'awaiting_deposit' and escrow.balance(new.id, 'escrow_hold') < new.gross_minor then
        raise exception 'funded needs the full deposit in escrow' using errcode = 'check_violation';
      end if;
      if new.status = 'funded_awaiting_claim' and escrow.balance(new.id, 'escrow_awaiting_claim') < new.gross_minor then
        raise exception 'funded (awaiting claim) needs the full deposit held for the claim' using errcode = 'check_violation';
      end if;
      if new.status = 'paid' and escrow.balance(new.id, 'payout_disbursed') <> new.net_minor then
        raise exception 'paid needs the payout posted' using errcode = 'check_violation';
      end if;
      if new.status = 'refunded' and escrow.balance(new.id, 'brand_refund') <= 0 then
        raise exception 'refunded needs the refund posted' using errcode = 'check_violation';
      end if;
    elsif new.revisions_used <> old.revisions_used then
      raise exception 'revisions are used only by a revision request' using errcode = 'check_violation';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger orders_guard before insert or update on escrow.orders for each row execute function escrow.orders_guard();
create trigger orders_no_delete before delete on escrow.orders for each row execute function escrow.reject_change();

-- Where a creator is paid. The account number is encrypted by the API (DATA_ENCRYPTION_KEY); only the last 4 digits
-- are kept readable. A new or changed destination waits the policy cooldown before any payout (spec D.1 / §8.12).
create table escrow.payout_methods (
  id uuid primary key default gen_random_uuid(),
  creator_account_id uuid not null references creator.accounts (id),
  rail text not null check (rail in ('raast', 'ibft', 'jazzcash', 'easypaisa', 'nayapay')),
  account_identifier_enc bytea not null check (octet_length(account_identifier_enc) between 16 and 512),
  identifier_last4 text not null check (identifier_last4 ~ '^[0-9A-Za-z]{2,4}$'),
  account_title text not null check (char_length(account_title) between 2 and 120),
  verified_at timestamptz,
  verified_by_staff_id uuid references staff.staff_users (id),
  cooldown_until timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((verified_at is null) = (verified_by_staff_id is null))
);
create unique index payout_methods_one_active on escrow.payout_methods (creator_account_id) where revoked_at is null;

create function escrow.payout_methods_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
declare v_hours integer;
begin
  select payout_method_cooldown_hours into v_hours from escrow.policy_settings where id = 1;
  if tg_op = 'INSERT' then
    -- Never shorter than the policy, whatever the caller sent.
    new.cooldown_until := greatest(coalesce(new.cooldown_until, now()), now() + make_interval(hours => coalesce(v_hours, 72)));
    if new.verified_at is not null then raise exception 'a payout method is verified after it is added' using errcode = 'check_violation'; end if;
  else
    if (new.creator_account_id, new.rail, new.account_identifier_enc, new.identifier_last4, new.account_title, new.created_at)
       is distinct from (old.creator_account_id, old.rail, old.account_identifier_enc, old.identifier_last4, old.account_title, old.created_at) then
      raise exception 'a payout destination never changes: add a new method (a new cooldown starts)' using errcode = 'check_violation';
    end if;
    if new.cooldown_until < old.cooldown_until then raise exception 'a cooldown cannot be shortened' using errcode = 'check_violation'; end if;
    if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
      raise exception 'a revoked payout method stays revoked' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger payout_methods_guard before insert or update on escrow.payout_methods for each row execute function escrow.payout_methods_guard();

create table escrow.payouts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references escrow.orders (id),
  payout_method_id uuid not null references escrow.payout_methods (id),
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  transfer_reference text check (char_length(transfer_reference) between 3 and 200),
  confirmed_by_staff_id uuid references staff.staff_users (id),
  created_at timestamptz not null default now(),
  check (status <> 'sent' or (transfer_reference is not null and confirmed_by_staff_id is not null))
);

create function escrow.payouts_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
declare m escrow.payout_methods; o escrow.orders;
begin
  select * into m from escrow.payout_methods where id = new.payout_method_id;
  select * into o from escrow.orders where id = new.order_id;
  if tg_op = 'UPDATE' and (new.order_id, new.payout_method_id, new.amount_minor) is distinct from (old.order_id, old.payout_method_id, old.amount_minor) then
    raise exception 'a payout''s order, destination and amount never change' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.amount_minor <> o.net_minor then raise exception 'a payout is the order''s net amount' using errcode = 'check_violation'; end if;
    if m.verified_at is null or m.revoked_at is not null or m.cooldown_until > now() then
      raise exception 'the payout method is not verified, is revoked, or is still in its change cooldown' using errcode = 'check_violation';
    end if;
    if not exists (
      select 1 from creator.claims c join gcp.creator_profiles p on p.id = c.profile_id
      where c.account_id = m.creator_account_id and p.creator_id = o.creator_id and c.relationship = 'owner'
        and c.state in ('verified_anchor', 'auto_verified_via_anchor')) then
      raise exception 'only the verified owner of this creator can be paid' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger payouts_guard before insert or update on escrow.payouts for each row execute function escrow.payouts_guard();
create trigger payouts_no_delete before delete on escrow.payouts for each row execute function escrow.reject_change();

-- Access: forced RLS everywhere; only the API's system role (mushin_worker) reads or writes, after its own checks. The
-- signed-in app role gets nothing yet: brand and creator views are added with their routes.
alter table escrow.policy_settings enable row level security;
alter table escrow.policy_settings force row level security;
alter table escrow.orders enable row level security;
alter table escrow.orders force row level security;
alter table escrow.ledger_postings enable row level security;
alter table escrow.ledger_postings force row level security;
alter table escrow.ledger_entries enable row level security;
alter table escrow.ledger_entries force row level security;
alter table escrow.payout_methods enable row level security;
alter table escrow.payout_methods force row level security;
alter table escrow.payouts enable row level security;
alter table escrow.payouts force row level security;

revoke all on all tables in schema escrow from public, mushin_app, mushin_worker;
grant select, update on escrow.policy_settings to mushin_worker;
grant select, insert, update on escrow.orders, escrow.payout_methods, escrow.payouts to mushin_worker;
grant select on escrow.ledger_postings, escrow.ledger_entries to mushin_worker;
create policy policy_worker on escrow.policy_settings for all to mushin_worker using (true) with check (true);
create policy orders_worker on escrow.orders for all to mushin_worker using (true) with check (true);
create policy postings_worker on escrow.ledger_postings for all to mushin_worker using (true) with check (true);
create policy entries_worker on escrow.ledger_entries for all to mushin_worker using (true) with check (true);
create policy payout_methods_worker on escrow.payout_methods for all to mushin_worker using (true) with check (true);
create policy payouts_worker on escrow.payouts for all to mushin_worker using (true) with check (true);

-- The ledger is written only through escrow.post, which runs with its owner's rights so the worker cannot insert
-- unbalanced rows directly.
alter function escrow.post(uuid, text, text, text, jsonb, uuid) security definer;
-- Forced RLS applies to the owner too: the role running this migration (which owns escrow.post) gets its own policies,
-- so the function works the same whether or not that role bypasses RLS on a given host.
do $$
begin
  execute format('create policy orders_owner on escrow.orders for all to %I using (true) with check (true)', current_user);
  execute format('create policy postings_owner on escrow.ledger_postings for all to %I using (true) with check (true)', current_user);
  execute format('create policy entries_owner on escrow.ledger_entries for all to %I using (true) with check (true)', current_user);
end $$;
revoke all on function escrow.post(uuid, text, text, text, jsonb, uuid), escrow.balance(uuid, text), escrow.order_transition_allowed(text, text) from public;
grant execute on function escrow.post(uuid, text, text, text, jsonb, uuid), escrow.balance(uuid, text), escrow.order_transition_allowed(text, text) to mushin_worker;
