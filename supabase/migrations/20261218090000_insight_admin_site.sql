-- Insight: the separate admin website (insight.budgetwiseglobal.com).
--
-- Everything Insight reads or changes goes through the functions below. Each
-- one checks, on every call, two things:
--   1. The caller is Insight staff, read live from auth.users (not from the
--      login token, so taking someone's access away works at once):
--      app_metadata.budgetwise_admin = true (the founder) or
--      app_metadata.insight_access = true (people the founder added).
--   2. The caller finished the 6-digit code step, so their login token says
--      aal = 'aal2'. A stolen password alone gets nothing.
--
-- Users can't edit app_metadata, so nobody can give themselves access.
-- The growth numbers are totals only: no names, emails or money.
-- Kid logins (kid-<uuid>@budgetwise.app) and staff accounts are never counted.

begin;

-- ---------------------------------------------------------------------------
-- Who is staff
-- ---------------------------------------------------------------------------
create or replace function public.insight_is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and u.deleted_at is null
      and (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true'
        or coalesce(u.raw_app_meta_data->>'insight_access', '') = 'true')
  );
$$;

-- Staff who also passed the 6-digit code step.
create or replace function public.insight_is_verified_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2' and public.insight_is_staff();
$$;

-- Accounts that count as real BudgetWise users: grown-ups with a settings
-- row, not kids, not staff, not accounts Insight made for staff.
create or replace function public.insight_counted_users()
returns table (
  user_id uuid,
  created_at timestamptz,
  mode text,
  country text,
  is_pro boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    u.created_at,
    case when s.account_mode in ('personal', 'family', 'business')
         then s.account_mode else 'personal' end,
    coalesce(
      case when upper(s.country) ~ '^[A-Z]{2}$' then upper(s.country) end,
      case when upper(u.raw_user_meta_data->>'country') ~ '^[A-Z]{2}$'
           then upper(u.raw_user_meta_data->>'country') end,
      'Unknown'),
    coalesce(s.is_pro, false)
      and (s.subscription_end is null or s.subscription_end > now())
  from auth.users u
  join public.user_settings s on s.user_id = u.id
  where u.deleted_at is null
    and coalesce(u.email, '') not like 'kid-%@budgetwise.app'
    and coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') <> 'true'
    and coalesce(u.raw_app_meta_data->>'insight_access', '') <> 'true'
    and coalesce(u.raw_app_meta_data->>'insight_created', '') <> 'true';
$$;

-- ---------------------------------------------------------------------------
-- The growth jar: totals only
-- ---------------------------------------------------------------------------
create or replace function public.insight_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  with c as (select * from public.insight_counted_users())
  select jsonb_build_object(
    'total',          (select count(*) from c),
    'new_today',      (select count(*) from c where created_at >= date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg'),
    'new_this_week',  (select count(*) from c where created_at >= now() - interval '7 days'),
    'pro',            (select count(*) from c where is_pro),
    'free',           (select count(*) from c where not is_pro),
    'by_mode', jsonb_build_object(
      'personal', (select count(*) from c where mode = 'personal'),
      'family',   (select count(*) from c where mode = 'family'),
      'business', (select count(*) from c where mode = 'business')),
    'by_country', coalesce((
      select jsonb_agg(jsonb_build_object('code', country, 'count', n) order by n desc, country)
      from (select country, count(*) n from c group by country) x), '[]'::jsonb),
    'last_30_days', coalesce((
      select jsonb_agg(jsonb_build_object('day', d::date, 'count',
               (select count(*) from c where (created_at at time zone 'Africa/Johannesburg')::date = d::date))
             order by d)
      from generate_series((now() at time zone 'Africa/Johannesburg')::date - 29,
                           (now() at time zone 'Africa/Johannesburg')::date,
                           interval '1 day') d), '[]'::jsonb),
    'generated_at', now()
  ) into result;

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin tools: find one account by its exact email, give or take Pro, delete
-- ---------------------------------------------------------------------------
create or replace function public.insight_find_user(p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select u.id, u.email, u.created_at, u.last_sign_in_at,
         s.account_mode, s.is_pro, s.subscription_end,
         (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true'
           or coalesce(u.raw_app_meta_data->>'insight_access', '') = 'true') as staff
    into r
    from auth.users u
    left join public.user_settings s on s.user_id = u.id
   where lower(u.email) = lower(trim(p_email))
     and u.deleted_at is null
     and u.email not like 'kid-%@budgetwise.app'
   limit 1;

  if r.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', r.id,
    'email', r.email,
    'created_at', r.created_at,
    'last_sign_in_at', r.last_sign_in_at,
    'mode', coalesce(r.account_mode, 'personal'),
    'is_pro', coalesce(r.is_pro, false),
    'subscription_end', r.subscription_end,
    'staff', r.staff);
end;
$$;

create or replace function public.insight_set_pro(p_user uuid, p_pro boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n int;
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_pro then
    update public.user_settings
       set is_pro = true, has_paid = true,
           subscription_end = now() + interval '30 days'
     where user_id = p_user;
  else
    update public.user_settings
       set is_pro = false, has_paid = false, subscription_end = null
     where user_id = p_user;
  end if;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'account not found';
  end if;

  return jsonb_build_object('ok', true,
    'result', case when p_pro then 'Pro given for 30 days' else 'Pro taken away' end);
end;
$$;

create or replace function public.insight_delete_user(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  target record;
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'You can''t delete your own account here';
  end if;

  select id, raw_app_meta_data into target from auth.users where id = p_user;
  if target.id is null then
    raise exception 'account not found';
  end if;
  if coalesce(target.raw_app_meta_data->>'budgetwise_admin', '') = 'true' then
    raise exception 'The founder account can''t be deleted here';
  end if;

  -- Most user tables cascade from auth.users; these did not always.
  delete from public.expenses      where user_id = p_user;
  delete from public.savings_goals where user_id = p_user;
  delete from public.user_settings where user_id = p_user;
  delete from public.login_events  where user_id = p_user;
  delete from auth.users where id = p_user;

  return jsonb_build_object('ok', true, 'result', 'Account deleted');
end;
$$;

-- ---------------------------------------------------------------------------
-- People who can open Insight
-- ---------------------------------------------------------------------------
create or replace function public.insight_people()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'founder', coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true',
      'you', u.id = auth.uid(),
      'added_at', u.created_at,
      'last_sign_in_at', u.last_sign_in_at,
      'code_set_up', exists (select 1 from auth.mfa_factors f
                             where f.user_id = u.id and f.status = 'verified'),
      'must_change_password', coalesce(u.raw_app_meta_data->>'insight_must_reset', '') = 'true')
      order by (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true') desc, u.created_at)
    from auth.users u
    where u.deleted_at is null
      and (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true'
        or coalesce(u.raw_app_meta_data->>'insight_access', '') = 'true')
  ), '[]'::jsonb);
end;
$$;

-- Take someone's Insight access away. The founder can't be removed.
create or replace function public.insight_remove_person(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  target record;
begin
  if not public.insight_is_verified_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'You can''t remove yourself';
  end if;

  select id, raw_app_meta_data into target from auth.users where id = p_user;
  if target.id is null then
    raise exception 'person not found';
  end if;
  if coalesce(target.raw_app_meta_data->>'budgetwise_admin', '') = 'true' then
    raise exception 'The founder can''t be removed';
  end if;

  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                             - 'insight_access' - 'insight_must_reset'
   where id = p_user;

  -- End their open logins too.
  delete from auth.sessions where user_id = p_user;

  return jsonb_build_object('ok', true, 'result', 'Access removed');
end;
$$;

-- First login with a temporary password: once the person has set their own
-- password in Insight, this clears the "change your password" reminder.
-- Works before the 6-digit code is set up, but only for staff.
create or replace function public.insight_password_changed()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'insight_must_reset'
   where id = auth.uid();

  return jsonb_build_object('ok', true);
end;
$$;

-- Lets the login screen tell a non-staff account to go away, and tells a new
-- person they still need to change their temporary password.
create or replace function public.insight_whoami()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'staff', public.insight_is_staff(),
    'must_change_password', coalesce((
      select u.raw_app_meta_data->>'insight_must_reset' = 'true'
      from auth.users u where u.id = auth.uid()), false));
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke all on function public.insight_is_staff()            from public, anon;
revoke all on function public.insight_is_verified_staff()   from public, anon;
revoke all on function public.insight_counted_users()       from public, anon, authenticated;
revoke all on function public.insight_stats()               from public, anon;
revoke all on function public.insight_find_user(text)       from public, anon;
revoke all on function public.insight_set_pro(uuid, boolean) from public, anon;
revoke all on function public.insight_delete_user(uuid)     from public, anon;
revoke all on function public.insight_people()              from public, anon;
revoke all on function public.insight_remove_person(uuid)   from public, anon;
revoke all on function public.insight_password_changed()    from public, anon;
revoke all on function public.insight_whoami()              from public, anon;

grant execute on function public.insight_is_staff()             to authenticated;
grant execute on function public.insight_is_verified_staff()    to authenticated;
grant execute on function public.insight_stats()                to authenticated;
grant execute on function public.insight_find_user(text)        to authenticated;
grant execute on function public.insight_set_pro(uuid, boolean) to authenticated;
grant execute on function public.insight_delete_user(uuid)      to authenticated;
grant execute on function public.insight_people()               to authenticated;
grant execute on function public.insight_remove_person(uuid)    to authenticated;
grant execute on function public.insight_password_changed()     to authenticated;
grant execute on function public.insight_whoami()               to authenticated;

commit;
