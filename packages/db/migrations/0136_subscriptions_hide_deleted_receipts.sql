-- Owner, 9 Dec: the Subscriptions page shows no deleted accounts, and a payment made by bank transfer links to the
-- receipt the customer sent (the picture opens in the payment's drawer).

create or replace function platform.staff_subscription_totals() returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'accounts', (select count(*) from wp.workspaces w where w.status = 'active'),
    'withoutPlan', (select count(*) from wp.workspaces w where w.status = 'active'
                      and not exists (select 1 from wp.subscriptions s where s.workspace_id = w.id and s.plan_id is not null and s.status in ('trialing', 'active', 'past_due'))),
    'plans', (select coalesce(jsonb_agg(row_to_json(p) order by p."sortOrder"), '[]'::jsonb) from (
      select pl.id, pl.name, pl.monthly_credits "monthlyCredits", pl.display_currency "displayCurrency",
        pl.display_monthly_minor "displayMonthlyMinor", pl.sort_order "sortOrder",
        count(s.workspace_id) filter (where s.status in ('trialing', 'active', 'past_due')) accounts,
        count(s.workspace_id) filter (where s.status in ('active', 'past_due') and coalesce(s.paddle_subscription_id, '') not like 'comp:%' and s.paddle_subscription_id is not null) paying,
        count(s.workspace_id) filter (where s.status in ('active', 'past_due') and s.paddle_subscription_id like 'comp:%') complimentary,
        count(s.workspace_id) filter (where s.status = 'trialing') trialing
      from platform.plans pl
      left join wp.subscriptions s on s.plan_id = pl.id and exists (select 1 from wp.workspaces w where w.id = s.workspace_id and w.status = 'active')
      where pl.active group by pl.id) p),
    'payments', (select coalesce(jsonb_agg(row_to_json(t) order by t."createdAt" desc), '[]'::jsonb) from (
      select pm.id, pm.workspace_id "workspaceId", w.name "workspaceName", pm.kind, pm.amount_minor "amountMinor", pm.currency,
        pm.status, pm.refunded_minor "refundedMinor", pm.created_at "createdAt",
        (select pp.id from wp.payment_proofs pp where pp.payment_id = pm.id order by pp.created_at desc limit 1) "receiptId"
      from wp.payments pm join wp.workspaces w on w.id = pm.workspace_id
      where w.status = 'active'
      order by pm.created_at desc limit 100) t),
    'at', now())
$$;
