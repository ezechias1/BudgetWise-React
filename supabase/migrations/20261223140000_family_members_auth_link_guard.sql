-- Only the server (service role) may set or change family_members.auth_user_id.
-- Before this, any signed-in user could point one of their own member rows at
-- another person's account, and the kid PIN reset / kid delete functions would
-- then act on that account.
create or replace function public.family_members_auth_link_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' and new.auth_user_id is not null then
    raise exception 'auth_user_id can only be set by the server' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'auth_user_id can only be set by the server' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function public.family_members_auth_link_guard() from public, anon, authenticated;

drop trigger if exists family_members_auth_link_guard on public.family_members;
create trigger family_members_auth_link_guard
  before insert or update on public.family_members
  for each row execute function public.family_members_auth_link_guard();
