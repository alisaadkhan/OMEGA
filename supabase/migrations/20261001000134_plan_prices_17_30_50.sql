-- Owner, 9 Dec: plans start at $17, $30 and $50 a month (Starter, Growth, Agency). Credits and limits are unchanged.
-- Annual keeps the 20% saving: $13.60, $24 and $40 a month, billed yearly ($163.20, $288, $480). Bank transfers use the
-- same shown price. Paddle price ids are not touched (card payments are off until the Paddle account is verified).
update platform.plans set display_monthly_minor = 1700, display_yearly_monthly_minor = 1360, charge_monthly_minor = 1700, charge_yearly_minor = 16320, updated_at = now() where id = 'explorer';
update platform.plans set display_monthly_minor = 3000, display_yearly_monthly_minor = 2400, charge_monthly_minor = 3000, charge_yearly_minor = 28800, updated_at = now() where id = 'growth';
update platform.plans set display_monthly_minor = 5000, display_yearly_monthly_minor = 4000, charge_monthly_minor = 5000, charge_yearly_minor = 48000, updated_at = now() where id = 'scale';
