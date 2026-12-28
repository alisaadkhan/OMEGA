-- Creator custom offers and creator replies to reviews (scope C.4.6 / C.4.7, 28 Dec). Additive only: three new columns
-- and a trigger change on escrow.order_reviews, one new table. Live money stays OFF; Paddle SaaS billing and
-- wp.credit_ledger are untouched; 0154–0161 are not edited.
--
-- 1. A creator may answer a brand's review once, in public, and never edit it (the review itself is never edited
--    either). Staff moderation hides the review and its reply together (status).
-- 2. A verified creator may propose an offer to a brand from an open Approach conversation. It moves no money and is
--    not an order: when the brand accepts it, the API creates an ordinary order through the existing offer path (same
--    commission, tax, masking and protected-minor checks), and the creator still accepts that order as usual.

-- 1. Review replies ----------------------------------------------------------------------------------------------------
alter table escrow.order_reviews
  add column reply text check (char_length(reply) between 1 and 1000),
  add column replied_at timestamptz,
  add column replied_by_user_id uuid references wp.users (id),
  add constraint order_reviews_reply_complete check ((reply is null) = (replied_at is null) and (reply is null) = (replied_by_user_id is null)),
  add constraint order_reviews_reply_brand_only check (reply is null or reviewer_role = 'brand');

create or replace function escrow.reviews_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'visible' or new.moderated_at is not null then raise exception 'a review starts visible' using errcode = 'check_violation'; end if;
    if new.reply is not null then raise exception 'a reply comes after the review' using errcode = 'check_violation'; end if;
    if not exists (select 1 from escrow.orders where id = new.order_id and status in ('completed', 'completed_payout_on_hold', 'clearing', 'payout_queued', 'paid')) then
      raise exception 'a review needs a completed order' using errcode = 'check_violation';
    end if;
  else
    if (new.order_id, new.reviewer_role, new.reviewer_user_id, new.rating, new.comment, new.created_at)
        is distinct from (old.order_id, old.reviewer_role, old.reviewer_user_id, old.rating, old.comment, old.created_at) then
      raise exception 'a review is never edited' using errcode = 'check_violation';
    end if;
    if old.reply is not null and (new.reply, new.replied_at, new.replied_by_user_id) is distinct from (old.reply, old.replied_at, old.replied_by_user_id) then
      raise exception 'a reply is never edited' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

-- 2. Creator custom offers -------------------------------------------------------------------------------------------
create table escrow.custom_offers (
  id uuid primary key default gen_random_uuid(),
  approach_id uuid not null references wp.approaches (id) on delete cascade,
  brand_workspace_id uuid not null references wp.workspaces (id) on delete cascade,
  creator_id uuid not null references gcp.creators (id),
  created_by_user_id uuid not null references wp.users (id),
  title text not null check (char_length(title) between 3 and 200),
  brief text not null default '' check (char_length(brief) <= 4000),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 1000000000000),
  currency text not null default 'PKR' check (currency = 'PKR'),
  due_days integer not null check (due_days between 1 and 365),
  revisions_allowed integer not null default 1 check (revisions_allowed between 0 and 10),
  status text not null default 'sent' check (status in ('sent', 'withdrawn', 'declined', 'accepted')),
  order_id uuid unique references escrow.orders (id),
  decided_by_user_id uuid references wp.users (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'accepted') = (order_id is not null)),
  check ((status = 'sent') = (decided_at is null))
);
-- One open offer per conversation: a creator withdraws one before sending another.
create unique index custom_offers_one_open on escrow.custom_offers (approach_id) where status = 'sent';
create index custom_offers_workspace on escrow.custom_offers (brand_workspace_id, created_at desc);
create index custom_offers_creator on escrow.custom_offers (creator_id, created_at desc);

create function escrow.custom_offers_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'sent' or new.order_id is not null then raise exception 'a custom offer starts sent' using errcode = 'check_violation'; end if;
    return new;
  end if;
  if (new.approach_id, new.brand_workspace_id, new.creator_id, new.created_by_user_id, new.title, new.brief, new.amount_minor, new.currency,
      new.due_days, new.revisions_allowed, new.created_at)
      is distinct from (old.approach_id, old.brand_workspace_id, old.creator_id, old.created_by_user_id, old.title, old.brief, old.amount_minor,
      old.currency, old.due_days, old.revisions_allowed, old.created_at) then
    raise exception 'a custom offer is never edited' using errcode = 'check_violation';
  end if;
  if old.status <> 'sent' then raise exception 'this custom offer was already %', old.status using errcode = 'check_violation'; end if;
  return new;
end $$;
create trigger custom_offers_guard before insert or update on escrow.custom_offers for each row execute function escrow.custom_offers_guard();

-- The conversation behind an offer: its brand team, creator and whether it is open. wp.approaches is readable only in the
-- brand's own tenant, so the API (no workspace context) reads these three fields through this definer function.
create function escrow.approach_for_offer(p_approach uuid) returns table (workspace_id uuid, creator_id uuid, status text)
  language sql stable security definer set search_path = pg_catalog as $$
  select a.workspace_id, a.creator_id, a.status from wp.approaches a where a.id = p_approach
$$;
revoke all on function escrow.approach_for_offer(uuid) from public;
grant execute on function escrow.approach_for_offer(uuid) to mushin_worker;

alter table escrow.custom_offers enable row level security;
alter table escrow.custom_offers force row level security;
revoke all on escrow.custom_offers from public, mushin_app, mushin_worker;
grant select, insert, update on escrow.custom_offers to mushin_worker;
create policy custom_offers_worker on escrow.custom_offers for all to mushin_worker using (true) with check (true);
