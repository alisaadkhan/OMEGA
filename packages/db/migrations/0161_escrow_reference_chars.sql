-- Transfer references in one alphabet (security review of 0160's commit, 26 Dec). Additive: four CHECK constraints.
-- Live money stays OFF; Paddle SaaS billing and wp.credit_ledger are untouched.
--
-- 0160 compares references in a normal form: letters and digits, upper case. Upper-casing letters outside ASCII is
-- not the same in the API and in the database ("ı" becomes "I" in JavaScript and is stripped here), so one transfer
-- could pass the duplicate check twice under two spellings. A reference is now written with ASCII letters, digits,
-- spaces and . _ / # : - only (the API's TRANSFER_REFERENCE), and the ledger keeps only the normal form.
--
-- NOT VALID: existing rows are not re-read (local test databases hold ledger references written before 0160 with
-- dashes); every new or changed row is checked.

alter table escrow.deposit_submissions add constraint deposit_submissions_reference_chars
  check (transfer_reference ~ '^[A-Za-z0-9 ._/#:-]+$') not valid;
alter table escrow.payouts add constraint payouts_reference_chars
  check (transfer_reference ~ '^[A-Za-z0-9 ._/#:-]+$') not valid;
alter table escrow.order_disputes add constraint order_disputes_refund_reference_chars
  check (refund_reference ~ '^[A-Za-z0-9 ._/#:-]+$') not valid;
-- What escrow.post stores for a deposit, payout or refund: the normal form only, so its unique index compares like
-- with like.
alter table escrow.ledger_postings add constraint ledger_postings_external_ref_normal
  check (external_ref ~ '^[A-Z0-9]{3,200}$') not valid;
