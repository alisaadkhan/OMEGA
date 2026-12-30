-- Two-sided, double-blind deal reviews and the brand's public profile (30 Dec). Extends escrow.order_reviews (0159,
-- 0162); no new review table, no column renamed. Live money stays OFF; Paddle SaaS billing and wp.credit_ledger are
-- untouched; 0157–0164 are not edited.
--
-- 1. Policy: review_window_days (14) and public_brand_profiles_enabled (off). Both are founder database changes: the
--    API role cannot update them (its UPDATE grant on policy_settings stays column-limited, 0159).
-- 2. Double-blind: a review is hidden from the other side until both sides have reviewed or the window has passed
--    (reveal_at = the order's completion + review_window_days). revealed_at is stamped once and never changes.
-- 3. Status gains 'flagged' (a person reported it, or contact details were found in it): still shown until staff decide.
-- 4. Either side may reply once to the other side's review (the 0162 brand-only rule is dropped), only after the reveal.
-- 5. Reports from the people on the order (escrow.review_flags, append-only), with a fixed list of reasons.
-- 6. A review of an order settled by a split dispute decision is refused (partial-split disputes are blocked).
-- 7. In-app notice to the brand's owners and admins when the creator reviews first (never an email).

-- 1. Policy ------------------------------------------------------------------------------------------------------------
alter table escrow.policy_settings
  add column review_window_days integer not null default 14 check (review_window_days between 1 and 60),
  add column public_brand_profiles_enabled boolean not null default false;

-- 2.–4. Reviews --------------------------------------------------------------------------------------------------------
alter table escrow.order_reviews
  add column reveal_at timestamptz,
  add column revealed_at timestamptz,
  drop constraint order_reviews_reply_brand_only,
  drop constraint order_reviews_status_check,
  add constraint order_reviews_status_check check (status in ('visible', 'flagged', 'hidden'));

-- The order's completion time: its 'completed' timeline event (settle.ts), or now for an order completed without one.
create function escrow.review_reveal_at(p_order uuid) returns timestamptz
  language sql stable set search_path = pg_catalog as $$
  select coalesce((select min(e.created_at) from escrow.order_events e where e.order_id = p_order and e.kind = 'completed'), now())
    + make_interval(days => (select review_window_days from escrow.policy_settings where id = 1))
$$;

-- Reviews written before today were already public: they stay revealed.
alter table escrow.order_reviews disable trigger reviews_guard;
update escrow.order_reviews r set reveal_at = least(escrow.review_reveal_at(r.order_id), r.created_at), revealed_at = r.created_at;
alter table escrow.order_reviews enable trigger reviews_guard;
alter table escrow.order_reviews alter column reveal_at set not null;
create index order_reviews_order on escrow.order_reviews (order_id);

create or replace function escrow.reviews_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status not in ('visible', 'flagged') or new.moderated_at is not null then raise exception 'a review starts visible' using errcode = 'check_violation'; end if;
    if new.reply is not null then raise exception 'a reply comes after the review' using errcode = 'check_violation'; end if;
    if new.revealed_at is not null then raise exception 'a review starts unrevealed' using errcode = 'check_violation'; end if;
    if not exists (select 1 from escrow.orders where id = new.order_id and status in ('completed', 'completed_payout_on_hold', 'clearing', 'payout_queued', 'paid')) then
      raise exception 'a review needs a completed order' using errcode = 'check_violation';
    end if;
    if exists (select 1 from escrow.order_disputes where order_id = new.order_id and resolution = 'split') then
      raise exception 'an order settled by a split decision is not reviewed' using errcode = 'check_violation';
    end if;
    -- Both reviews of an order share one window, whatever the caller sent; once it ends no review is added, so a late
    -- reviewer never writes after reading the other side's revealed review (security review, 30 Dec).
    new.reveal_at := coalesce((select r.reveal_at from escrow.order_reviews r where r.order_id = new.order_id limit 1), escrow.review_reveal_at(new.order_id));
    if now() >= new.reveal_at then raise exception 'the review window has closed' using errcode = 'check_violation'; end if;
  else
    if (new.order_id, new.reviewer_role, new.reviewer_user_id, new.rating, new.comment, new.created_at, new.reveal_at)
        is distinct from (old.order_id, old.reviewer_role, old.reviewer_user_id, old.rating, old.comment, old.created_at, old.reveal_at) then
      raise exception 'a review is never edited' using errcode = 'check_violation';
    end if;
    if old.revealed_at is not null and new.revealed_at is distinct from old.revealed_at then
      raise exception 'a reveal is never undone' using errcode = 'check_violation';
    end if;
    if old.revealed_at is null and new.revealed_at is not null and new.revealed_at < old.reveal_at
       and not exists (select 1 from escrow.order_reviews r where r.order_id = old.order_id and r.reviewer_role <> old.reviewer_role) then
      raise exception 'a review is revealed when both sides reviewed or the window passed' using errcode = 'check_violation';
    end if;
    if old.reply is not null and (new.reply, new.replied_at, new.replied_by_user_id) is distinct from (old.reply, old.replied_at, old.replied_by_user_id) then
      raise exception 'a reply is never edited' using errcode = 'check_violation';
    end if;
    if old.reply is null and new.reply is not null and new.revealed_at is null then
      raise exception 'a reply comes after the reveal' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

-- 5. Reports -----------------------------------------------------------------------------------------------------------
create table escrow.review_flags (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references escrow.order_reviews (id),
  flagged_by_user_id uuid not null references wp.users (id),
  reason text not null check (reason in ('contact_details', 'abusive', 'false_or_misleading', 'off_topic', 'other')),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (review_id, flagged_by_user_id)
);
create trigger review_flags_append_only before update or delete on escrow.review_flags for each row execute function escrow.reject_change();
alter table escrow.review_flags enable row level security;
alter table escrow.review_flags force row level security;
revoke all on escrow.review_flags from public, mushin_app, mushin_worker;
grant select, insert on escrow.review_flags to mushin_worker;
create policy review_flags_worker on escrow.review_flags for all to mushin_worker using (true) with check (true);

-- 7. In-app notice (email skipped: no review email exists) -----------------------------------------------------------
create function escrow.notify_review_waiting(p_order uuid) returns void
  language sql volatile security definer set search_path = pg_catalog as $$
  insert into wp.notifications (workspace_id, user_id, kind, title, body, link, source_key, email_status)
  select o.brand_workspace_id, m.user_id, 'review_received', 'New review received',
    'Leave yours to reveal both now, or wait 14 days.', '#/dashboard/orders', 'review_waiting:' || o.id::text, 'skipped'
  from escrow.orders o
  join wp.workspace_members m on m.workspace_id = o.brand_workspace_id and m.role in ('owner', 'admin')
  join wp.users u on u.id = m.user_id and u.status = 'active' and u.deleted_at is null
  where o.id = p_order
  on conflict (user_id, source_key) do nothing
$$;
revoke all on function escrow.notify_review_waiting(uuid) from public;
grant execute on function escrow.notify_review_waiting(uuid) to mushin_worker;

-- The brand's public profile: the workspace's name and first year, nothing else about it (same pattern as brand_names).
create function escrow.brand_profile_identity(p_workspace uuid) returns table (name text, member_since integer)
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(nullif(btrim(w.name), ''), 'A brand'), extract(year from w.created_at)::integer
  from wp.workspaces w where w.id = p_workspace and w.status = 'active'
$$;
revoke all on function escrow.brand_profile_identity(uuid) from public;
grant execute on function escrow.brand_profile_identity(uuid) to mushin_worker;
