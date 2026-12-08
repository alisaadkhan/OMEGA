-- Approach by creator size (owner, 9 Dec: "cost 100 to 750 depending on creator size"). Four prices in the price list,
-- editable by the CEO like the others, so the database's own check (a hold equals a listed price) still applies:
-- under 100K followers 100, 100K to 500K 250, 500K to 1M 500, 1M and over 750. The first email of a conversation is
-- charged; replies stay free. Old conversations keep their reveal_contact charges.
alter table platform.credit_action_costs drop constraint credit_action_costs_action_check;
alter table platform.credit_action_costs add constraint credit_action_costs_action_check check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator', 'open_account_small', 'open_account_medium', 'open_account_large', 'approach_small', 'approach_medium', 'approach_large', 'approach_xlarge'));
alter table wp.credit_reservations drop constraint credit_reservations_action_check;
alter table wp.credit_reservations add constraint credit_reservations_action_check check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator', 'open_account_small', 'open_account_medium', 'open_account_large', 'approach_small', 'approach_medium', 'approach_large', 'approach_xlarge'));
alter table wp.credit_ledger drop constraint credit_ledger_action_check;
alter table wp.credit_ledger add constraint credit_ledger_action_check check (action in ('search_existing', 'find_new', 'live_creator', 'reveal_contact', 'refresh_data', 'refresh_tiktok', 'audience_estimate', 'upload_creator', 'open_account_small', 'open_account_medium', 'open_account_large', 'approach_small', 'approach_medium', 'approach_large', 'approach_xlarge'));
insert into platform.credit_action_costs (action, credits) values ('approach_small', 100), ('approach_medium', 250), ('approach_large', 500), ('approach_xlarge', 750)
  on conflict (action) do nothing;
