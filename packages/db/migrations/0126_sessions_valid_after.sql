-- Audit 7 Dec: a staff password reset left the person's existing sessions signed in. Sessions that signed in before
-- this time are refused by the API (the token's sign-in time, which a refresh keeps), so the person signs in again.
alter table wp.users add column sessions_valid_after timestamptz;
