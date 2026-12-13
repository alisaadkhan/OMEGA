-- Safe, idempotent production step. Run only after migration 0143 has added the flag.
-- Fails closed if the named account is absent, inactive, or not a super_admin.
begin;
do $$
declare
  target_count integer;
begin
  select count(*) into target_count
  from staff.staff_users
  where lower(email) = lower('alisaad75878@gmail.com')
    and status = 'active'
    and role = 'super_admin';

  if target_count <> 1 then
    raise exception 'Expected exactly one active super_admin account for alisaad75878@gmail.com; found %', target_count;
  end if;

  update staff.staff_users
  set can_read_creator_conversations = true, updated_at = now()
  where lower(email) = lower('alisaad75878@gmail.com')
    and status = 'active'
    and role = 'super_admin';
end $$;
commit;
