-- Owner, 8 Dec: every email MUSHIN sends is recorded, so staff can see on the Emails page what went to whom, from which
-- sender, and whether the provider took it (with its message id) or refused it (with the reason). Written by the API and
-- the worker after each send attempt; read by staff only. Kept 90 days (older rows are removed by the writer).
create table staff.email_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  template text not null check (char_length(template) between 1 and 80),
  send_id text not null check (char_length(send_id) between 1 and 300),
  recipient text not null check (char_length(recipient) between 1 and 320),
  sender text not null check (char_length(sender) between 1 and 200),
  subject text not null check (char_length(subject) <= 300),
  status text not null check (status in ('sent', 'failed')),
  provider text not null check (provider in ('resend', 'smtp', 'test')),
  provider_message_id text check (provider_message_id is null or char_length(provider_message_id) <= 300),
  error text check (error is null or char_length(error) <= 500),
  check ((status = 'sent') = (provider_message_id is not null))
);
create index email_log_created_idx on staff.email_log (created_at desc);
create index email_log_recipient_idx on staff.email_log (lower(recipient), created_at desc);
grant select, insert, delete on staff.email_log to mushin_worker;
