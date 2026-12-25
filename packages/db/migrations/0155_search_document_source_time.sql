-- The exact time (microseconds since the epoch) of the last source change a PostgreSQL search document was built from.
-- updated_epoch keeps whole seconds and stays the ranking tie-breaker; reconciliation compares this column too, so a
-- change made in the same second as the last indexing, without a change event, is repaired (IDX-07b, 25 Dec).
-- Additive and nullable: existing documents read as outdated once and are rebuilt by the next reconciliation.
alter table gcp.creator_search_documents add column if not exists source_changed_us bigint;
