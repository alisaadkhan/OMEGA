-- Provenance for social profiles staff reviewed and submitted from Creator Checks.
alter table gcp.creator_links drop constraint if exists creator_links_source_check;
alter table gcp.creator_links add constraint creator_links_source_check
  check (source in ('bio', 'profile_link', 'video_description', 'post_caption', 'youtube_channel_description', 'manual', 'manual_staff_link'));
