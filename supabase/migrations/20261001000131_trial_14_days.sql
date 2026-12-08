-- Owner, 8 Dec: the free trial is 14 days with 1,000 credits (was 7 days in 0123). New trials only; a trial already
-- running keeps its end date.
update platform.billing_settings set trial_days = 14, trial_credits = 1000, updated_at = now();
