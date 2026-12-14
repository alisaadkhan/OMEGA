-- YouTube channel descriptions are YouTube API data. Keep their social links explicitly sourced so retention can remove
-- only those links after 30 days, including when the creator's primary profile is Instagram or TikTok.
alter table gcp.creator_links drop constraint if exists creator_links_source_check;
alter table gcp.creator_links add constraint creator_links_source_check
  check (source in ('bio', 'profile_link', 'video_description', 'post_caption', 'youtube_channel_description'));

create or replace function platform.expire_youtube_social_links(p_days integer default 30) returns uuid[]
  language plpgsql security definer set search_path = pg_catalog as $$
declare
  cutoff timestamptz := now() - make_interval(days => greatest(p_days, 1));
  expired uuid[];
begin
  with deleted as (
    delete from gcp.creator_links l
    using gcp.creator_profiles p
    where p.creator_id = l.creator_id and p.platform = 'youtube'
      and coalesce(p.last_scraped_at, p.created_at) < cutoff
      and l.source = 'youtube_channel_description'
    returning l.creator_id
  )
  select coalesce(array_agg(distinct creator_id), '{}') into expired from deleted;
  return expired;
end
$$;

revoke all on function platform.expire_youtube_social_links(integer) from public;
grant execute on function platform.expire_youtube_social_links(integer) to mushin_worker;
