-- Owner, 6 Dec: staff reset the password of a person on a customer account, so the account panel's people list carries
-- each person's id (the reset is addressed to that person, and checked against this account's members).
create or replace function platform.staff_workspace_members(p_workspace uuid) returns jsonb
  language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t."joinedAt"), '[]'::jsonb) from (
    select u.id "userId", u.display_name "name", u.email, m.role, m.created_at "joinedAt",
      case when u.avatar_url like 'data:image/%' and length(u.avatar_url) <= 210000 then u.avatar_url end "avatarUrl"
    from wp.workspace_members m join wp.users u on u.id = m.user_id
    where m.workspace_id = p_workspace and u.status <> 'deleted') t
$$;
