-- Owner, 7 Dec: conversations with creators live in campaigns (no separate Messages page). Every new Approach names
-- the campaign it is for; older conversations keep a null campaign and are shown on the Campaigns page.
alter table wp.approaches add column campaign_id uuid references wp.campaigns (id) on delete set null;
create index approaches_campaign_idx on wp.approaches (campaign_id, last_message_at desc) where campaign_id is not null;
