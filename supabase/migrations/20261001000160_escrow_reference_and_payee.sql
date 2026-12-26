-- Escrow hardening after the security review of the Stage 3 commit (9449390, 26 Dec). Additive, with one stated
-- exception below. Live money stays OFF; Paddle SaaS billing and wp.credit_ledger are untouched.
--
--  1. A transfer reference is one transfer however it is typed: "IBFT-778899", "ibft 778899" and "IBFT778899" are the
--     same. escrow.normalized_reference is the API's normalizeReference (postings.ts): upper case, letters and digits.
--     A unique index allows each reference once among deposit receipts that were not rejected, so two brands sending
--     the same reference at the same moment cannot both get past the API's check.
--  2. Exception (non-destructive, no data touched): escrow.payouts_guard (0159) is replaced with the same checks plus
--     one. Each profile has at most one verified owner (creator.claims_one_verified_owner), but a creator can have
--     several profiles, so two different accounts can each own one. Then nobody is paid: a payout needs its method's
--     account to be the creator's only verified owner account, and staff settle the claim first.

-- 1. One form for a reference, and each one once -----------------------------------------------------------------
create function escrow.normalized_reference(r text) returns text
  language sql immutable strict parallel safe set search_path = pg_catalog as $$
    select upper(regexp_replace(r, '[^A-Za-z0-9]', '', 'g'))
$$;
revoke all on function escrow.normalized_reference(text) from public;
grant execute on function escrow.normalized_reference(text) to mushin_worker;

create unique index deposits_reference_once on escrow.deposit_submissions (escrow.normalized_reference(transfer_reference))
  where status <> 'rejected';

-- 2. A payout goes only to the creator's one verified owner account ----------------------------------------------
create or replace function escrow.payouts_guard() returns trigger
  language plpgsql set search_path = pg_catalog as $$
declare m escrow.payout_methods; o escrow.orders; owners int;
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
    -- 0160: and that owner is the only one (two verified owner accounts wait for staff).
    select count(distinct c.account_id) into owners
    from creator.claims c join gcp.creator_profiles p on p.id = c.profile_id join creator.accounts a on a.id = c.account_id
    where p.creator_id = o.creator_id and a.status = 'active' and c.relationship = 'owner'
      and c.state in ('verified_anchor', 'auto_verified_via_anchor');
    if owners <> 1 then
      raise exception 'only the verified owner of this creator can be paid: this creator has % verified owner accounts', owners
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
