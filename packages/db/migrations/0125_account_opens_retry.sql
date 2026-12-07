-- Audit 7 Dec: an account MUSHIN could not read stayed "Reading..." for ever. The attempt (never charged: its hold was
-- returned) is now forgotten so the customer can try again; the row policy keeps this to the account's own rows.
grant delete on wp.account_opens to mushin_app;
