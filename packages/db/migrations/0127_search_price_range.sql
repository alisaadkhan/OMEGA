-- Owner, 7 Dec: a database search costs a random amount between search_min_credits (50) and the search_existing price
-- (200), drawn by the server for each search. The customer agrees to "up to" the listed price; the exact amount is in
-- their credit history. The pricing page and the Terms state the range.
alter table platform.billing_settings add column search_min_credits integer not null default 50 check (search_min_credits >= 1);
update platform.credit_action_costs set credits = 200 where action = 'search_existing';

-- The API role may now reserve any whole amount in that range for a search (still never more than the listed price).
drop policy credit_reservations_app_insert on wp.credit_reservations;
create policy credit_reservations_app_insert on wp.credit_reservations as restrictive for insert to mushin_app
  with check (
    status = 'held'
    and confirmed_cost = amount
    and (
      amount = (select c.credits from platform.credit_action_costs c where c.action = credit_reservations.action)
      or (
        action = 'find_new'
        and amount in (
          select f.credits + n * p.credits
          from platform.credit_action_costs f
          cross join platform.credit_action_costs p
          cross join unnest(array[5, 10, 15]) as n
          where f.action = 'find_new' and p.action = 'live_creator'
        )
      )
      or (
        action = 'search_existing'
        and amount between (select least(s.search_min_credits, c.credits) from platform.billing_settings s cross join platform.credit_action_costs c where c.action = 'search_existing')
                       and (select c.credits from platform.credit_action_costs c where c.action = 'search_existing')
      )
    )
  );
