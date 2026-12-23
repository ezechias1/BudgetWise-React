-- Insight: partners join by invite, and the founder approves them.
--
-- How it works (his design, 23 Dec 2026):
--   1. The founder types a partner's email on the People page. They get an
--      invite email (from hello@, founder in CC). The link works once, 3 days.
--   2. The partner sets their name and password. Their account waits
--      (app_metadata.insight_pending) until the founder taps Confirm in an
--      email sent to him.
--   3. Every sign-in on a device the founder hasn't approved in the last
--      7 days sends him a Confirm email (link works once, 15 minutes). The
--      partner's screen waits and opens when he taps it. He is the second step.
--   4. For 7 days on an approved device, email + password is enough.
-- The founder keeps his authenticator code (aal2), unchanged.
--
-- SWITCHED OFF when this runs: only accounts marked
-- app_metadata.insight_approval_test = true use the new way.
-- Go live:  update public.insight_settings set approvals_on = true where id = 1;
-- Off:      update public.insight_settings set approvals_on = false where id = 1;
-- Full undo: supabase/rollback/20261223_insight_partner_approval.sql

begin;

create table if not exists public.insight_settings (
  id int primary key default 1 check (id = 1),
  approvals_on boolean not null default false
);
insert into public.insight_settings (id) values (1) on conflict do nothing;

-- Invites the founder sent.
create table if not exists public.insight_invites (
  id bigint generated always as identity primary key,
  email text not null,
  token_hash text not null unique,
  invited_by uuid references auth.users (id) on delete set null,
  -- Sent while the new way was still switched off (a test): the account it
  -- makes is marked insight_approval_test so it can be tried before go-live.
  test boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 days',
  used_at timestamptz,
  user_id uuid references auth.users (id) on delete cascade
);
create index if not exists insight_invites_email on public.insight_invites (lower(email));

-- Confirm emails to the founder: a new account, or a sign-in.
create table if not exists public.insight_approvals (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('account', 'signin')),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  device_hash text not null,
  device text,
  token_hash text not null unique,
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decision text check (decision in ('approved', 'declined'))
);
create index if not exists insight_approvals_user_time on public.insight_approvals (user_id, requested_at);
create index if not exists insight_approvals_session on public.insight_approvals (session_id);

-- Devices the founder approved, with when. Good for 7 days.
create table if not exists public.insight_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_hash text not null,
  device text,
  approved_at timestamptz not null default now(),
  primary key (user_id, device_hash)
);

-- Logins (sessions) that passed the founder's approval.
create table if not exists public.insight_verified_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  verified_at timestamptz not null default now()
);

-- Only the server (service role) reads or writes these.
alter table public.insight_settings enable row level security;
alter table public.insight_invites enable row level security;
alter table public.insight_approvals enable row level security;
alter table public.insight_devices enable row level security;
alter table public.insight_verified_sessions enable row level security;
revoke all on public.insight_settings, public.insight_invites, public.insight_approvals,
  public.insight_devices, public.insight_verified_sessions from anon, authenticated;

-- Does the new way apply to this account?
create or replace function public.insight_approvals_apply(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select approvals_on from public.insight_settings where id = 1), false)
      or exists (select 1 from auth.users u where u.id = p_user
                 and coalesce(u.raw_app_meta_data->>'insight_approval_test', '') = 'true');
$$;

-- Did the founder approve this login? Counts for 7 days and only while the
-- login still exists (signing out or removing someone ends it at once).
create or replace function public.insight_session_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.insight_approvals_apply(auth.uid()) and exists (
    select 1
    from public.insight_verified_sessions v
    join auth.sessions s on s.id = v.session_id and s.user_id = v.user_id
    where v.user_id = auth.uid()
      and v.session_id = nullif(auth.jwt()->>'session_id', '')::uuid
      and v.verified_at > now() - interval '7 days'
  );
$$;

-- Staff who passed a second step: authenticator code OR founder's approval.
create or replace function public.insight_is_verified_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.insight_is_staff()
     and (coalesce(auth.jwt()->>'aal', '') = 'aal2' or public.insight_session_approved());
$$;

-- The sign-in screen's view of this account.
create or replace function public.insight_whoami()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'staff', public.insight_is_staff(),
    'founder', coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true',
    'pending', coalesce(u.raw_app_meta_data->>'insight_pending', '') = 'true',
    'must_change_password', coalesce(u.raw_app_meta_data->>'insight_must_reset', '') = 'true',
    'verified', public.insight_is_verified_staff(),
    'approvals', public.insight_approvals_apply(u.id),
    'name', u.raw_user_meta_data->>'insight_name')
  from auth.users u where u.id = auth.uid();
$$;

-- People page: staff plus people waiting for the founder's Confirm.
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
      'name', u.raw_user_meta_data->>'insight_name',
      'founder', coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true',
      'you', u.id = auth.uid(),
      'added_at', u.created_at,
      'last_sign_in_at', u.last_sign_in_at,
      'code_set_up', exists (select 1 from auth.mfa_factors f
                             where f.user_id = u.id and f.status = 'verified'),
      'pending', coalesce(u.raw_app_meta_data->>'insight_pending', '') = 'true',
      'must_change_password', coalesce(u.raw_app_meta_data->>'insight_must_reset', '') = 'true')
      order by (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true') desc, u.created_at)
    from auth.users u
    where u.deleted_at is null
      and (coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true'
        or coalesce(u.raw_app_meta_data->>'insight_access', '') = 'true'
        or coalesce(u.raw_app_meta_data->>'insight_pending', '') = 'true')
  ), '[]'::jsonb);
end;
$$;

-- Take someone's Insight access away (also a waiting one). The founder can't
-- be removed. Their approved devices are forgotten and their logins end.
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
                             - 'insight_access' - 'insight_must_reset' - 'insight_pending'
   where id = p_user;

  delete from public.insight_devices where user_id = p_user;
  delete from public.insight_verified_sessions where user_id = p_user;
  update public.insight_approvals set decided_at = now(), decision = 'declined'
   where user_id = p_user and decided_at is null;
  delete from auth.sessions where user_id = p_user;

  return jsonb_build_object('ok', true, 'result', 'Access removed');
end;
$$;

-- For the server only: the founder (Confirm emails go to him), and ending
-- one login when he taps Decline.
create or replace function public.insight_founder()
returns table (id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text from auth.users u
  where coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') = 'true' and u.deleted_at is null
  order by u.created_at limit 1;
$$;

create or replace function public.insight_end_session(p_session uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.insight_verified_sessions where session_id = p_session;
  delete from auth.sessions where id = p_session;
$$;

-- Weekly tidy-up: old invites, confirm emails and logins.
create or replace function public.insight_approvals_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.insight_invites where created_at < now() - interval '30 days';
  delete from public.insight_approvals where requested_at < now() - interval '30 days';
  delete from public.insight_verified_sessions where verified_at < now() - interval '8 days';
  delete from public.insight_devices where approved_at < now() - interval '8 days';
$$;

revoke all on function public.insight_approvals_apply(uuid) from public, anon, authenticated;
revoke all on function public.insight_session_approved() from public, anon;
-- Weekly, Sunday 03:15 UTC.
select cron.schedule('insight-approvals-cleanup', '15 3 * * 0', 'select public.insight_approvals_cleanup()');

revoke all on function public.insight_approvals_cleanup() from public, anon, authenticated;
revoke all on function public.insight_founder() from public, anon, authenticated;
revoke all on function public.insight_end_session(uuid) from public, anon, authenticated;
grant execute on function public.insight_founder() to service_role;
grant execute on function public.insight_end_session(uuid) to service_role;
grant execute on function public.insight_approvals_cleanup() to service_role;
grant execute on function public.insight_session_approved() to authenticated;

commit;
