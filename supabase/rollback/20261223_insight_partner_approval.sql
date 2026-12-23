-- Insight partner approval (migration 20261223090000).
-- GO LIVE:  update public.insight_settings set approvals_on = true where id = 1;
-- OFF:      update public.insight_settings set approvals_on = false where id = 1;
-- FULL UNDO: back to exactly how it was on 23 Dec 2026 (copied from 20261218090000).
begin;
create or replace function public.insight_is_verified_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2' and public.insight_is_staff();
$$;
create or replace function public.insight_whoami()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'staff', public.insight_is_staff(),
    'must_change_password', coalesce((
      select u.raw_app_meta_data->>'insight_must_reset' = 'true'
      from auth.users u where u.id = auth.uid()), false));
$$;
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
select cron.unschedule('insight-approvals-cleanup');
drop function if exists public.insight_session_approved();
drop function if exists public.insight_approvals_apply(uuid);
drop function if exists public.insight_approvals_cleanup();
drop function if exists public.insight_founder();
drop function if exists public.insight_end_session(uuid);
drop table if exists public.insight_verified_sessions;
drop table if exists public.insight_devices;
drop table if exists public.insight_approvals;
drop table if exists public.insight_invites;
drop table if exists public.insight_settings;
-- People who were still waiting lose the marker (they never had access).
update auth.users set raw_app_meta_data = raw_app_meta_data - 'insight_pending' - 'insight_approval_test'
 where raw_app_meta_data ? 'insight_pending' or raw_app_meta_data ? 'insight_approval_test';
commit;
