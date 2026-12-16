-- Security hardening from the December 2026 review and hacker research.
--
-- NOT applied to the live database yet. Apply with the Supabase CLI
-- (supabase db push) or the SQL editor once the owner says yes.
--
-- What it does:
--   1. Users can no longer give themselves Pro. The billing columns on
--      user_settings (is_pro, has_paid, subscription_end, subscription_plan,
--      paypal_subscription_id) can only be changed by the service role,
--      i.e. edge functions like admin-actions. A normal user's insert or
--      update keeps the old values (or the defaults on insert) and the rest
--      of the row saves as usual, so nothing in the app breaks.
--   2. Admin check moves from an email list to a server-only flag:
--      auth.users.raw_app_meta_data.budgetwise_admin = true. Users can't
--      edit app_metadata. get_admin_users() checks that flag and gets a
--      fixed search_path.
--   3. is_family_group_member(gid, uid) only answers for groups the caller
--      is an approved member of, so nobody can probe other families.
--   4. invoke_send_junior_push() (which sends kids' push notifications with a
--      secret from the vault) can no longer be called by anyone through the
--      API. Only the cron job (runs as postgres) calls it.
--   5. Trigger functions and stokvel helpers lose anon / public EXECUTE and
--      the last functions without a fixed search_path get one.

begin;

-- ---------------------------------------------------------------------------
-- 1. Protect billing columns on user_settings
-- ---------------------------------------------------------------------------
create or replace function public.user_settings_protect_billing()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Edge functions use the service role. Database owners (migrations, the
  -- signup trigger, the SQL editor) run as postgres / supabase_admin.
  if coalesce(auth.role(), '') = 'service_role'
     or current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.is_pro                 := false;
    new.has_paid               := false;
    new.subscription_end       := null;
    new.subscription_plan      := null;
    new.paypal_subscription_id := null;
  else
    new.is_pro                 := old.is_pro;
    new.has_paid               := old.has_paid;
    new.subscription_end       := old.subscription_end;
    new.subscription_plan      := old.subscription_plan;
    new.paypal_subscription_id := old.paypal_subscription_id;
  end if;
  return new;
end;
$$;

revoke all on function public.user_settings_protect_billing() from public, anon, authenticated;

drop trigger if exists user_settings_protect_billing on public.user_settings;
create trigger user_settings_protect_billing
  before insert or update on public.user_settings
  for each row execute function public.user_settings_protect_billing();

-- ---------------------------------------------------------------------------
-- 2. Server-only admin flag + get_admin_users()
-- ---------------------------------------------------------------------------
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || '{"budgetwise_admin": true}'::jsonb
 where lower(email) = 'ezechiasmulamba@gmail.com';

create or replace function public.get_admin_users()
returns table(
  id uuid,
  email text,
  full_name text,
  account_type text,
  company_name text,
  family_name text,
  provider text,
  created_at timestamptz,
  last_sign_in timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    u.email::text,
    (u.raw_user_meta_data->>'full_name')::text,
    (u.raw_user_meta_data->>'primary_account')::text,
    (u.raw_user_meta_data->>'company_name')::text,
    (u.raw_user_meta_data->>'family_name')::text,
    (u.raw_app_meta_data->>'provider')::text,
    u.created_at,
    u.last_sign_in_at
  from auth.users u
  where exists (
    select 1 from auth.users me
    where me.id = auth.uid()
      and coalesce((me.raw_app_meta_data->>'budgetwise_admin')::boolean, false)
  )
  order by u.created_at desc;
$$;

revoke all on function public.get_admin_users() from public, anon;
grant execute on function public.get_admin_users() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. is_family_group_member: caller must be in the group too
-- ---------------------------------------------------------------------------
create or replace function public.is_family_group_member(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select gid is not null and uid is not null
    and exists (
      select 1 from family_links
      where group_id = gid and user_id = auth.uid() and approved is true
    )
    and exists (
      select 1 from family_links
      where group_id = gid and user_id = uid and approved is true
    )
$$;

revoke all on function public.is_family_group_member(uuid, uuid) from public, anon;
grant execute on function public.is_family_group_member(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. invoke_send_junior_push: cron only
-- ---------------------------------------------------------------------------
alter function public.invoke_send_junior_push() set search_path = '';
revoke all on function public.invoke_send_junior_push() from public, anon, authenticated;
grant execute on function public.invoke_send_junior_push() to service_role;

-- ---------------------------------------------------------------------------
-- 5. Trigger functions: fixed search_path, nobody calls them through the API
--    (triggers still fire; EXECUTE is only checked when a trigger is created)
-- ---------------------------------------------------------------------------
alter function public.kid_mission_reward_on_complete() set search_path = public;
alter function public.kid_streak_on_activity() set search_path = public;

revoke all on function public.kid_mission_reward_on_complete() from public, anon, authenticated;
revoke all on function public.kid_streak_on_activity()         from public, anon, authenticated;
revoke all on function public.kid_backfill_mission_reward()    from public, anon, authenticated;
revoke all on function public.handle_new_user_settings()       from public, anon, authenticated;
revoke all on function public.family_chores_guard_update()     from public, anon, authenticated;
revoke all on function public.family_links_guard_update()      from public, anon, authenticated;
revoke all on function public.rls_auto_enable()                from public, anon, authenticated;

-- Stokvel helpers are only used in policies for signed-in users.
-- (is_group_member / is_group_owner stay callable by anon because the
-- family_groups / family_links policies apply to every role; for anon they
-- just return false.)
revoke all on function public.is_stokvel_member(uuid) from public, anon;
revoke all on function public.is_stokvel_owner(uuid)  from public, anon;
grant execute on function public.is_stokvel_member(uuid) to authenticated, service_role;
grant execute on function public.is_stokvel_owner(uuid)  to authenticated, service_role;

commit;
