-- Owner's plan table (7 Dec): Free Trial (7 days, approval), Starter $49, Growth $99, Agency $249 (annual: $39 / $79 /
-- $199 a month, billed yearly). Prices are shown in US dollars, the currency Paddle charges. Each plan's limits live in
-- its entitlements; the trial has its own (billing_settings.trial_entitlements), counted over the whole trial.
-- Null = unlimited. Seats and CSV export rows are recorded for when those features exist. Audience details are not in
-- the table and keep their earlier setting (Starter none, Growth and Agency unlimited).

-- The plan limits gain the table's new rows (lists, creators per list, live runs, uploads, seats, export rows).
alter table platform.plans drop constraint plans_entitlements_shape;

update platform.plans set name = 'Starter', monthly_credits = 5000,
  display_currency = 'USD', display_monthly_minor = 4900, display_yearly_monthly_minor = 3900,
  charge_currency = 'USD', charge_monthly_minor = 4900, charge_yearly_minor = 46800,
  entitlements = '{"campaignLimit": 3, "listLimit": 5, "listMemberLimit": 50, "outreachEmailsPerMonth": 40, "liveRunLimit": null, "uploadLimit": null, "seatLimit": 1, "exportRowsPerMonth": 0, "audienceViewsPerMonth": 0, "export": false}',
  updated_at = now()
where id = 'explorer';

update platform.plans set name = 'Growth', monthly_credits = 15000,
  display_currency = 'USD', display_monthly_minor = 9900, display_yearly_monthly_minor = 7900,
  charge_currency = 'USD', charge_monthly_minor = 9900, charge_yearly_minor = 94800,
  entitlements = '{"campaignLimit": 15, "listLimit": 25, "listMemberLimit": 150, "outreachEmailsPerMonth": 150, "liveRunLimit": null, "uploadLimit": null, "seatLimit": 3, "exportRowsPerMonth": 500, "audienceViewsPerMonth": null, "export": true}',
  updated_at = now()
where id = 'growth';

update platform.plans set name = 'Agency', monthly_credits = 45000,
  display_currency = 'USD', display_monthly_minor = 24900, display_yearly_monthly_minor = 19900,
  charge_currency = 'USD', charge_monthly_minor = 24900, charge_yearly_minor = 238800,
  entitlements = '{"campaignLimit": null, "listLimit": null, "listMemberLimit": 500, "outreachEmailsPerMonth": 500, "liveRunLimit": null, "uploadLimit": null, "seatLimit": 10, "exportRowsPerMonth": null, "audienceViewsPerMonth": null, "export": true}',
  updated_at = now()
where id = 'scale';

alter table platform.plans add constraint plans_entitlements_shape check (
  entitlements ?& array['audienceViewsPerMonth', 'outreachEmailsPerMonth', 'campaignLimit', 'listLimit', 'listMemberLimit', 'liveRunLimit', 'uploadLimit', 'seatLimit', 'exportRowsPerMonth', 'export']
  and entitlements - array['audienceViewsPerMonth', 'outreachEmailsPerMonth', 'campaignLimit', 'listLimit', 'listMemberLimit', 'liveRunLimit', 'uploadLimit', 'seatLimit', 'exportRowsPerMonth', 'export'] = '{}'::jsonb
  and jsonb_typeof(entitlements -> 'export') = 'boolean'
  and jsonb_typeof(entitlements -> 'audienceViewsPerMonth') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'outreachEmailsPerMonth') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'campaignLimit') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'listLimit') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'listMemberLimit') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'liveRunLimit') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'uploadLimit') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'seatLimit') in ('number', 'null')
  and jsonb_typeof(entitlements -> 'exportRowsPerMonth') in ('number', 'null'));

-- Top-up packs for paying customers: Boost, Campaign and Agency. The old packs stay for past purchases, no longer sold.
update platform.topup_packs set active = false, updated_at = now() where id in ('credits_1000', 'credits_5000', 'credits_15000');
insert into platform.topup_packs (id, credits, display_currency, display_price_minor, charge_currency, charge_price_minor, validity_months, paddle_price_id) values
  ('boost', 2500, 'USD', 1900, 'USD', 1900, 12, 'pri_mock_topup_boost'),
  ('campaign', 8000, 'USD', 4900, 'USD', 4900, 12, 'pri_mock_topup_campaign'),
  ('agency', 20000, 'USD', 9900, 'USD', 9900, 12, 'pri_mock_topup_agency')
on conflict (id) do nothing;

-- Live search ("Find new"): 500 a run plus 10 for each new creator; nothing when it finds no one.
update platform.credit_action_costs set credits = 500, updated_at = now() where action = 'find_new';
update platform.credit_action_costs set credits = 10, updated_at = now() where action = 'live_creator';

alter table platform.billing_settings add column trial_entitlements jsonb;
update platform.billing_settings set trial_days = 7, trial_credits = 1000, annual_billing_enabled = true,
  trial_entitlements = '{"campaignLimit": 1, "listLimit": 2, "listMemberLimit": 15, "outreachEmailsPerMonth": 0, "liveRunLimit": 1, "uploadLimit": 2, "seatLimit": 1, "exportRowsPerMonth": 0, "audienceViewsPerMonth": 0, "export": false}',
  updated_at = now();

alter table platform.billing_settings add constraint billing_settings_trial_entitlements_shape check (trial_entitlements is null or (
  trial_entitlements ?& array['audienceViewsPerMonth', 'outreachEmailsPerMonth', 'campaignLimit', 'listLimit', 'listMemberLimit', 'liveRunLimit', 'uploadLimit', 'seatLimit', 'exportRowsPerMonth', 'export']
  and trial_entitlements - array['audienceViewsPerMonth', 'outreachEmailsPerMonth', 'campaignLimit', 'listLimit', 'listMemberLimit', 'liveRunLimit', 'uploadLimit', 'seatLimit', 'exportRowsPerMonth', 'export'] = '{}'::jsonb
  and jsonb_typeof(trial_entitlements -> 'export') = 'boolean'
  and jsonb_typeof(trial_entitlements -> 'audienceViewsPerMonth') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'outreachEmailsPerMonth') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'campaignLimit') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'listLimit') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'listMemberLimit') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'liveRunLimit') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'uploadLimit') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'seatLimit') in ('number', 'null')
  and jsonb_typeof(trial_entitlements -> 'exportRowsPerMonth') in ('number', 'null')));

-- Counted limits: live search runs and private uploads (the trial's "1 run" and "2 creators").
alter table wp.entitlement_usage drop constraint if exists entitlement_usage_key_check;
alter table wp.entitlement_usage add constraint entitlement_usage_key_check check (key in ('audience_views', 'outreach_emails', 'live_runs', 'uploads'));
