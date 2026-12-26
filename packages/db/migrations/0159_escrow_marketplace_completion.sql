-- Marketplace escrow completion (Stage 3, CP-5, 26 Dec): offers with milestones, change requests, deliverables, disputes
-- (full release, full refund or a partial split), deal-gated reviews, an append-only order timeline (which also holds the
-- workroom chat), invoices, staff-verified deposit receipts and payout-destination alerts (logged only). Additive, with
-- two exceptions stated below. Paddle SaaS billing (explorer / growth / scale) and wp.credit_ledger are untouched.
--
-- Live money is OFF: escrow.policy_settings.live_money_enabled defaults to false and cannot be turned on until the
-- founder has confirmed the policy numbers (REQUIRES_FOUNDER_CONFIRMATION) and a commission rate is set. The API refuses
-- every money step (deposit, release, payout, refund) while it is off.
--
-- Exceptions to "additive" (non-destructive, no data touched):
--  * escrow.orders_guard and escrow.payouts_guard (0157) are replaced with the same checks except one each, so a dispute
--    split can be paid: a payout must equal what the order owes the creator (the creator_payable balance) instead of
--    always the full net, and "paid" needs everything owed paid (nothing left payable) instead of exactly the full net.
--    Overpaying stays impossible: holding balances never go below zero (escrow.post) and an order has one payout.
--  * platform.leakage_events (0158) accepts two more contexts (workroom messages and reviews); the check only widens.
--  * The API role's UPDATE on escrow.policy_settings (0157) narrows to the policy columns: it can never set
--    live_money_enabled. Turning live money on is a founder-approved database change, not a route or a staff role.
--  * escrow.brand_names(ids) gives the worker only the names of brands that have an escrow order (staff queues and
--    the creator's workroom), because row security keeps wp.workspaces to its own workspace.

-- 1. Policy (spec D.1, marketplace_policy_settings) ------------------------------------------------------------------
alter table escrow.policy_settings
  add column refund_policy text not null default 'full_refund_before_start' check (refund_policy in ('full_refund_before_start')),
  add column live_money_enabled boolean not null default false,
  add column founder_confirmed_at timestamptz,
  add column founder_confirmed_by_staff_id uuid references staff.staff_users (id),
  add constraint policy_confirmed_by check ((founder_confirmed_at is null) = (founder_confirmed_by_staff_id is null)),
  add constraint policy_live_needs_founder check (not live_money_enabled or (founder_confirmed_at is not null and creator_commission_bps is not null));

-- A changed number needs the founder's confirmation again; so no number can change while live money is on.
create function escrow.policy_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if (new.creator_commission_bps, new.tax_withholding_bps, new.auto_release_hours, new.clearance_window_hours, new.unclaimed_expiry_days,
      new.payout_method_cooldown_hours, new.refund_policy)
     is distinct from
     (old.creator_commission_bps, old.tax_withholding_bps, old.auto_release_hours, old.clearance_window_hours, old.unclaimed_expiry_days,
      old.payout_method_cooldown_hours, old.refund_policy)
     and new.founder_confirmed_at is not distinct from old.founder_confirmed_at then
    new.founder_confirmed_at := null;
    new.founder_confirmed_by_staff_id := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger policy_guard before update on escrow.policy_settings for each row execute function escrow.policy_guard();

-- 2. Orders: the creator's acceptance, a change order's parent, a refund request before work starts --------------------
alter table escrow.orders
  add column creator_accepted_at timestamptz,
  add column parent_order_id uuid references escrow.orders (id),
  add column refund_requested_at timestamptz,
  add constraint orders_not_own_parent check (parent_order_id is distinct from id);
create index orders_parent on escrow.orders (parent_order_id) where parent_order_id is not null;

-- 3. Milestones (one for a single-deposit order, up to 20) -------------------------------------------------------------
create table escrow.order_milestones (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  position smallint not null check (position between 0 and 19),
  title text not null check (char_length(title) between 2 and 160),
  amount_minor bigint not null check (amount_minor > 0),
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'delivered', 'approved')),
  created_at timestamptz not null default now(),
  unique (order_id, position)
);

create function escrow.milestones_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
declare o escrow.orders; v_sum bigint;
begin
  select * into o from escrow.orders where id = new.order_id;
  if tg_op = 'INSERT' then
    if o.status <> 'draft' then raise exception 'milestones are set while the order is a draft' using errcode = 'check_violation'; end if;
    if new.status <> 'open' then raise exception 'a milestone starts open' using errcode = 'check_violation'; end if;
    select coalesce(sum(amount_minor), 0) + new.amount_minor into v_sum from escrow.order_milestones where order_id = new.order_id;
    if v_sum > o.gross_minor then raise exception 'milestones add up to more than the order' using errcode = 'check_violation'; end if;
  else
    if (new.order_id, new.position, new.title, new.amount_minor, new.due_at, new.created_at)
       is distinct from (old.order_id, old.position, old.title, old.amount_minor, old.due_at, old.created_at) then
      raise exception 'a milestone''s terms never change (use a change request)' using errcode = 'check_violation';
    end if;
    if new.status <> old.status and (old.status, new.status) not in (('open', 'delivered'), ('delivered', 'open'), ('delivered', 'approved')) then
      raise exception 'milestone % cannot become %', old.status, new.status using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger milestones_guard before insert or update on escrow.order_milestones for each row execute function escrow.milestones_guard();
create trigger milestones_no_delete before delete on escrow.order_milestones for each row execute function escrow.reject_change();

-- An offer is sent only with milestones that add up to its amount; a refund request is made once.
create function escrow.orders_terms_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if old.status = 'draft' and new.status = 'offer_sent'
     and (select coalesce(sum(amount_minor), 0) from escrow.order_milestones where order_id = new.id) <> new.gross_minor then
    raise exception 'an offer''s milestones add up to its amount' using errcode = 'check_violation';
  end if;
  if (old.refund_requested_at is not null and new.refund_requested_at is distinct from old.refund_requested_at)
     or (old.creator_accepted_at is not null and new.creator_accepted_at is distinct from old.creator_accepted_at) then
    raise exception 'an acceptance or refund request stays recorded' using errcode = 'check_violation';
  end if;
  if new.parent_order_id is distinct from old.parent_order_id then
    raise exception 'a change order stays linked to its order' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger orders_terms_guard before update on escrow.orders for each row execute function escrow.orders_terms_guard();

-- 4. Change requests (mutual consent; extra money is a new linked order, funded before the extra work) ---------------
create table escrow.order_change_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  requested_by_role text not null check (requested_by_role in ('brand', 'creator')),
  requested_by_user_id uuid not null references wp.users (id),
  kind text not null check (kind in ('scope', 'deadline', 'price')),
  description text not null check (char_length(description) between 3 and 2000),
  new_due_at timestamptz,
  extra_amount_minor bigint not null default 0 check (extra_amount_minor between 0 and 100000000000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  responded_by_user_id uuid references wp.users (id),
  responded_at timestamptz,
  funding_order_id uuid references escrow.orders (id),
  created_at timestamptz not null default now(),
  check (kind <> 'price' or extra_amount_minor > 0),
  check (kind <> 'deadline' or new_due_at is not null),
  check ((status = 'pending') = (responded_at is null)),
  check (funding_order_id is null or status = 'accepted')
);
create unique index change_requests_one_pending on escrow.order_change_requests (order_id) where status = 'pending';

create function escrow.change_requests_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then raise exception 'a change request starts pending' using errcode = 'check_violation'; end if;
  else
    if (new.order_id, new.requested_by_role, new.requested_by_user_id, new.kind, new.description, new.new_due_at, new.extra_amount_minor, new.created_at)
       is distinct from (old.order_id, old.requested_by_role, old.requested_by_user_id, old.kind, old.description, old.new_due_at, old.extra_amount_minor, old.created_at) then
      raise exception 'a change request''s terms never change' using errcode = 'check_violation';
    end if;
    if old.status <> 'pending' and (new.status, new.responded_at, new.responded_by_user_id) is distinct from (old.status, old.responded_at, old.responded_by_user_id) then
      raise exception 'an answered change request is final' using errcode = 'check_violation';
    end if;
    if old.funding_order_id is not null and new.funding_order_id is distinct from old.funding_order_id then
      raise exception 'a change order stays linked' using errcode = 'check_violation';
    end if;
    if new.status in ('accepted', 'declined') and new.responded_by_user_id = new.requested_by_user_id then
      raise exception 'the other side answers a change request' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger change_requests_guard before insert or update on escrow.order_change_requests for each row execute function escrow.change_requests_guard();
create trigger change_requests_no_delete before delete on escrow.order_change_requests for each row execute function escrow.reject_change();

-- 5. Deliverables (append-only; a revision is a new delivery) ---------------------------------------------------------
create table escrow.order_deliverables (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  milestone_id uuid references escrow.order_milestones (id),
  submitted_by_user_id uuid not null references wp.users (id),
  note text not null check (char_length(note) between 1 and 4000),
  links text[] not null default '{}' check (cardinality(links) <= 10),
  revision_round integer not null default 0 check (revision_round between 0 and 10),
  created_at timestamptz not null default now()
);
create index deliverables_order on escrow.order_deliverables (order_id, created_at);
create trigger deliverables_append_only before update or delete on escrow.order_deliverables for each row execute function escrow.reject_change();

-- 6. Disputes (either side freezes the timers; staff resolve with balanced postings) ---------------------------------
create table escrow.order_disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  opened_by_role text not null check (opened_by_role in ('brand', 'creator')),
  opened_by_user_id uuid not null references wp.users (id),
  reason text not null check (reason in ('not_delivered', 'not_as_agreed', 'late', 'payment', 'other')),
  details text not null check (char_length(details) between 10 and 4000),
  order_status_before text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text check (resolution in ('full_release', 'full_refund', 'split')),
  creator_share_minor bigint check (creator_share_minor >= 0),
  refund_reference text check (char_length(refund_reference) between 3 and 200),
  resolution_note text check (char_length(resolution_note) between 3 and 2000),
  resolved_by_staff_id uuid references staff.staff_users (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'resolved') = (resolution is not null and resolved_by_staff_id is not null and resolved_at is not null and resolution_note is not null)),
  check (resolution is distinct from 'split' or creator_share_minor > 0),
  check (resolution is null or resolution = 'full_release' or refund_reference is not null)
);
create unique index disputes_one_open on escrow.order_disputes (order_id) where status = 'open';

create function escrow.disputes_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' then raise exception 'a dispute starts open' using errcode = 'check_violation'; end if;
  else
    if (new.order_id, new.opened_by_role, new.opened_by_user_id, new.reason, new.details, new.order_status_before, new.created_at)
       is distinct from (old.order_id, old.opened_by_role, old.opened_by_user_id, old.reason, old.details, old.order_status_before, old.created_at) then
      raise exception 'a dispute''s claim never changes' using errcode = 'check_violation';
    end if;
    if old.status = 'resolved' then raise exception 'a resolved dispute is final' using errcode = 'check_violation'; end if;
  end if;
  return new;
end $$;
create trigger disputes_guard before insert or update on escrow.order_disputes for each row execute function escrow.disputes_guard();
create trigger disputes_no_delete before delete on escrow.order_disputes for each row execute function escrow.reject_change();

-- 7. Reviews (one per side, only once the work is complete; staff may hide one, never edit it) ------------------------
create table escrow.order_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  reviewer_role text not null check (reviewer_role in ('brand', 'creator')),
  reviewer_user_id uuid not null references wp.users (id),
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 2000),
  status text not null default 'visible' check (status in ('visible', 'hidden')),
  moderated_by_staff_id uuid references staff.staff_users (id),
  moderated_at timestamptz,
  moderation_reason text check (char_length(moderation_reason) between 3 and 500),
  created_at timestamptz not null default now(),
  unique (order_id, reviewer_role),
  check ((moderated_at is null) = (moderated_by_staff_id is null))
);

create function escrow.reviews_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'visible' or new.moderated_at is not null then raise exception 'a review starts visible' using errcode = 'check_violation'; end if;
    if not exists (select 1 from escrow.orders where id = new.order_id and status in ('completed', 'completed_payout_on_hold', 'clearing', 'payout_queued', 'paid')) then
      raise exception 'a review needs a completed order' using errcode = 'check_violation';
    end if;
  elsif (new.order_id, new.reviewer_role, new.reviewer_user_id, new.rating, new.comment, new.created_at)
        is distinct from (old.order_id, old.reviewer_role, old.reviewer_user_id, old.rating, old.comment, old.created_at) then
    raise exception 'a review is never edited' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger reviews_guard before insert or update on escrow.order_reviews for each row execute function escrow.reviews_guard();
create trigger reviews_no_delete before delete on escrow.order_reviews for each row execute function escrow.reject_change();

-- 8. Timeline (append-only): every step, staff decision and chat message (contact details masked by the API) ---------
create table escrow.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references escrow.orders (id),
  actor text not null check (actor in ('brand', 'creator', 'staff', 'system')),
  actor_id uuid,
  kind text not null check (kind ~ '^[a-z_]{2,60}$'),
  body text check (char_length(body) <= 4000),
  detail jsonb check (detail is null or (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 8000)),
  created_at timestamptz not null default now(),
  check (actor = 'system' or actor_id is not null)
);
create index order_events_order on escrow.order_events (order_id, id);
create trigger order_events_append_only before update or delete on escrow.order_events for each row execute function escrow.reject_change();

-- 9. Invoices and receipts: what passed through to the creator kept apart from MUSHIN's commission revenue -----------
create sequence escrow.invoice_seq;
create table escrow.order_invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  number text not null unique default ('MUSHIN-ESC-' || lpad(nextval('escrow.invoice_seq')::text, 6, '0')),
  kind text not null check (kind in ('deposit_receipt', 'commission_invoice', 'creator_statement')),
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and octet_length(lines::text) <= 8000),
  total_minor bigint not null check (total_minor >= 0),
  currency text not null default 'PKR' check (currency = 'PKR'),
  issued_at timestamptz not null default now(),
  unique (order_id, kind)
);
create trigger order_invoices_append_only before update or delete on escrow.order_invoices for each row execute function escrow.reject_change();

-- 10. Deposits (manual verified rail, spec D.4): the brand sends a transfer reference and a receipt photo; staff match
-- it against the bank statement. The reference is used once (escrow.post refuses a reused one).
create table escrow.deposit_submissions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references escrow.orders (id),
  submitted_by_user_id uuid not null references wp.users (id),
  transfer_reference text not null check (char_length(transfer_reference) between 3 and 200),
  amount_minor bigint not null check (amount_minor > 0),
  receipt bytea not null check (octet_length(receipt) between 1 and 2621440),
  receipt_type text not null check (receipt_type in ('image/jpeg', 'image/png', 'image/webp')),
  status text not null default 'submitted' check (status in ('submitted', 'verified', 'rejected')),
  reviewed_by_staff_id uuid references staff.staff_users (id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) between 3 and 1000),
  posting_id uuid references escrow.ledger_postings (id),
  created_at timestamptz not null default now(),
  check ((status = 'submitted') = (reviewed_at is null)),
  check ((reviewed_at is null) = (reviewed_by_staff_id is null)),
  check (status <> 'verified' or posting_id is not null)
);
create unique index deposits_one_waiting on escrow.deposit_submissions (order_id) where status = 'submitted';

create function escrow.deposits_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'submitted' then raise exception 'a deposit receipt starts waiting for review' using errcode = 'check_violation'; end if;
  else
    if (new.order_id, new.submitted_by_user_id, new.transfer_reference, new.amount_minor, new.receipt, new.receipt_type, new.created_at)
       is distinct from (old.order_id, old.submitted_by_user_id, old.transfer_reference, old.amount_minor, old.receipt, old.receipt_type, old.created_at) then
      raise exception 'a deposit receipt never changes' using errcode = 'check_violation';
    end if;
    if old.status <> 'submitted' then raise exception 'a reviewed deposit receipt is final' using errcode = 'check_violation'; end if;
  end if;
  return new;
end $$;
create trigger deposits_guard before insert or update on escrow.deposit_submissions for each row execute function escrow.deposits_guard();
create trigger deposits_no_delete before delete on escrow.deposit_submissions for each row execute function escrow.reject_change();

-- 11. Payout-destination alerts (spec §8.12): logged only, addressed to the account's sign-in email hash. No email is sent.
create table escrow.payout_method_events (
  id uuid primary key default gen_random_uuid(),
  creator_account_id uuid not null references creator.accounts (id),
  payout_method_id uuid not null references escrow.payout_methods (id),
  kind text not null check (kind in ('added', 'verified', 'revoked')),
  recipient_hash text check (recipient_hash ~ '^[0-9a-f]{64}$'),
  delivery text not null default 'logged_only' check (delivery = 'logged_only'),
  staff_id uuid references staff.staff_users (id),
  created_at timestamptz not null default now()
);
create index payout_method_events_account on escrow.payout_method_events (creator_account_id, created_at desc);
create trigger payout_method_events_append_only before update or delete on escrow.payout_method_events for each row execute function escrow.reject_change();

-- 11b. A payout's transfer receipt (staff attach the bank / wallet confirmation; optional, never shown to brands).
alter table escrow.payouts
  add column receipt bytea check (receipt is null or octet_length(receipt) between 1 and 2621440),
  add column receipt_type text check (receipt_type in ('image/jpeg', 'image/png', 'image/webp')),
  add constraint payouts_receipt_typed check ((receipt is null) = (receipt_type is null));

-- 11c. Contact details in workroom messages and reviews go to the same staff review (and 2-warning rule) as Stage 2's.
alter table platform.leakage_events drop constraint leakage_events_context_check;
alter table platform.leakage_events add constraint leakage_events_context_check
  check (context in ('approach_message', 'creator_reply', 'creator_bio', 'portfolio', 'order_message', 'order_review'));

-- 12. The two replaced 0157 guards (see the header): identical except the payout amount and the "paid" check. --------
create or replace function escrow.orders_guard() returns trigger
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
      -- 0159: everything released to the creator is paid (a split pays less than the full net).
      if new.status = 'paid' and (escrow.balance(new.id, 'payout_disbursed') <= 0 or escrow.balance(new.id, 'creator_payable') <> 0
                                  or escrow.balance(new.id, 'payable_awaiting_claim') <> 0) then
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

create or replace function escrow.payouts_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
declare m escrow.payout_methods; o escrow.orders;
begin
  select * into m from escrow.payout_methods where id = new.payout_method_id;
  select * into o from escrow.orders where id = new.order_id;
  if tg_op = 'UPDATE' and (new.order_id, new.payout_method_id, new.amount_minor) is distinct from (old.order_id, old.payout_method_id, old.amount_minor) then
    raise exception 'a payout''s order, destination and amount never change' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    -- 0159: what the order owes the creator (the full net, or a dispute split's share).
    if new.amount_minor <> escrow.balance(new.order_id, 'creator_payable') then
      raise exception 'a payout is what the order owes the creator' using errcode = 'check_violation';
    end if;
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

-- 13. Access: forced RLS; only the API's system role, after its own checks (signed-in users get nothing directly). ----
alter table escrow.order_milestones enable row level security;
alter table escrow.order_milestones force row level security;
alter table escrow.order_change_requests enable row level security;
alter table escrow.order_change_requests force row level security;
alter table escrow.order_deliverables enable row level security;
alter table escrow.order_deliverables force row level security;
alter table escrow.order_disputes enable row level security;
alter table escrow.order_disputes force row level security;
alter table escrow.order_reviews enable row level security;
alter table escrow.order_reviews force row level security;
alter table escrow.order_events enable row level security;
alter table escrow.order_events force row level security;
alter table escrow.order_invoices enable row level security;
alter table escrow.order_invoices force row level security;
alter table escrow.deposit_submissions enable row level security;
alter table escrow.deposit_submissions force row level security;
alter table escrow.payout_method_events enable row level security;
alter table escrow.payout_method_events force row level security;

revoke all on escrow.order_milestones, escrow.order_change_requests, escrow.order_deliverables, escrow.order_disputes, escrow.order_reviews,
  escrow.order_events, escrow.order_invoices, escrow.deposit_submissions, escrow.payout_method_events from public, mushin_app, mushin_worker;
grant select, insert, update on escrow.order_milestones, escrow.order_change_requests, escrow.order_disputes, escrow.order_reviews,
  escrow.deposit_submissions to mushin_worker;
grant select, insert on escrow.order_deliverables, escrow.order_events, escrow.order_invoices, escrow.payout_method_events to mushin_worker;
grant usage on sequence escrow.invoice_seq to mushin_worker;
create policy milestones_worker on escrow.order_milestones for all to mushin_worker using (true) with check (true);
create policy change_requests_worker on escrow.order_change_requests for all to mushin_worker using (true) with check (true);
create policy deliverables_worker on escrow.order_deliverables for all to mushin_worker using (true) with check (true);
create policy disputes_worker on escrow.order_disputes for all to mushin_worker using (true) with check (true);
create policy reviews_worker on escrow.order_reviews for all to mushin_worker using (true) with check (true);
create policy order_events_worker on escrow.order_events for all to mushin_worker using (true) with check (true);
create policy invoices_worker on escrow.order_invoices for all to mushin_worker using (true) with check (true);
create policy deposits_worker on escrow.deposit_submissions for all to mushin_worker using (true) with check (true);
create policy payout_method_events_worker on escrow.payout_method_events for all to mushin_worker using (true) with check (true);

revoke update on escrow.policy_settings from mushin_worker;
grant update (creator_commission_bps, tax_withholding_bps, auto_release_hours, clearance_window_hours, unclaimed_expiry_days,
  payout_method_cooldown_hours, refund_policy, founder_confirmed_at, founder_confirmed_by_staff_id, updated_by_staff_id, updated_at)
  on escrow.policy_settings to mushin_worker;

-- §15 Brand names. wp.workspaces is readable only inside its own workspace (row security), so staff queues and the
-- creator's side of a workroom read the name of a brand that has an escrow order through this function, and nothing
-- else about the workspace (same pattern as platform.staff_workspaces, 0106).
create function escrow.brand_names(ids uuid[]) returns table (id uuid, name text)
  language sql stable security definer set search_path = pg_catalog as $$
    select w.id, coalesce(nullif(btrim(w.name), ''), 'A brand') from wp.workspaces w
    where w.id = any(ids) and exists (select 1 from escrow.orders o where o.brand_workspace_id = w.id)
$$;
revoke all on function escrow.brand_names(uuid[]) from public;
grant execute on function escrow.brand_names(uuid[]) to mushin_worker;
