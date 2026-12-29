-- Roles (29 Dec): one email is one sign-in identity. Supabase Auth already allows one account per address; this keeps the
-- same rule in MUSHIN's own table, so a second wp.users row for an address in use is refused (case-insensitive).
-- Deleted accounts are renamed to deleted+<id>@invalid (0035) and stay out of the rule; live had no duplicate (29 Dec).
create unique index users_email_key on wp.users (lower(email)) where status <> 'deleted';
