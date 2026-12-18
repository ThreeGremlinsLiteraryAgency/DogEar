-- Require an active administrator registration, not merely a profile role.
create or replace function public.is_site_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users a
    join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and a.active is true
      and p.account_status = 'active'
  );
$$;

-- Keep self-profile access unchanged. Only active administrators may list other profiles.
create policy "Active administrators can view member profiles"
on public.profiles for select to authenticated
using ((select public.is_site_admin()));

-- TRUNCATE bypasses RLS; clients do not need it.
revoke truncate on public.profiles from anon, authenticated;

-- A narrower write API: clients never receive general profile-update privileges.
create or replace function public.admin_set_member_account_status(
  target_user_id uuid, expected_status text, new_status text
)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  member public.profiles;
begin
  if not public.is_site_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if new_status is null or new_status not in ('pending','active','suspended') then
    raise exception 'Invalid account status.' using errcode = '22023';
  end if;
  select * into member from public.profiles where id = target_user_id for update;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  if member.account_status is distinct from expected_status then
    raise exception 'Account status has changed. Refresh and try again.' using errcode = '40001';
  end if;
  if member.account_status = new_status then
    return member;
  end if;
  if target_user_id = auth.uid() or exists (
    select 1 from public.admin_users a where a.user_id = target_user_id and a.active is true
  ) then
    raise exception 'Manage administrators through Admin Management.' using errcode = '42501';
  end if;
  update public.profiles set account_status = new_status
    where id = target_user_id returning * into member;
  perform public.log_admin_event(
    'Member status changed',
    'An administrator changed a Paper Gremlin member account status.',
    case when new_status = 'suspended' then 'warning' else 'info' end,
    'Member: ' || target_user_id::text,
    'Account status changed from ' || expected_status || ' to ' || new_status || '.',
    jsonb_build_object('member_id',target_user_id,'previous_status',expected_status,'new_status',new_status)
  );
  return member;
end;
$$;

revoke all on function public.admin_set_member_account_status(uuid,text,text) from public, anon, authenticated;
grant execute on function public.admin_set_member_account_status(uuid,text,text) to authenticated;
