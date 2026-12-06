-- Linked accounts (owner, 6 Dec): opening a creator's other account costs 100 / 200 / 300 credits by the creator's size
-- (under 100K, 100K to 1M, over 1M followers). Three prices in the price list, editable by the CEO like the others, so the
-- database's own check (a hold equals a listed price) still applies.
alter table platform.credit_action_costs drop constraint credit_action_costs_action_check;
alter table platform.credit_action_costs add constraint credit_action_costs_action_check check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator', 'open_account_small', 'open_account_medium', 'open_account_large'));
alter table wp.credit_reservations drop constraint credit_reservations_action_check;
alter table wp.credit_reservations add constraint credit_reservations_action_check check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator', 'open_account_small', 'open_account_medium', 'open_account_large'));
alter table wp.credit_ledger drop constraint credit_ledger_action_check;
alter table wp.credit_ledger add constraint credit_ledger_action_check check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator', 'open_account_small', 'open_account_medium', 'open_account_large'));
insert into platform.credit_action_costs (action, credits) values ('open_account_small', 100), ('open_account_medium', 200), ('open_account_large', 300)
  on conflict (action) do nothing;
