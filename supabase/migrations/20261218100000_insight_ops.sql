-- Insight: maintenance, health, activity, feature use, feedback and pilot tracker.
--
-- Privacy rules built in here:
--   * Nothing stores a name, email or amount. Text that comes from the app is
--     scrubbed (emails, tokens, ids, money amounts, long numbers) before saving.
--   * People are never stored by id in these tables, only as a one-way hash,
--     used to count "how many people" and nothing else.
--   * Only Insight staff who passed the 6-digit code can read any of it.

-- ---------------------------------------------------------------- helpers

create or replace function public.ops_scrub(t text, maxlen int)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(btrim(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(
    regexp_replace(coalesce(t, ''),
      '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g'),
      '(Bearer\s+)?eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)*', '[token]', 'g'),
      '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '[id]', 'g'),
      '(\m(R|ZAR|USD|EUR|CAD|GBP)\s?|[$€£]\s?)-?\d[\d,. ]*', '[amount] ', 'g'),
      '\d{1,3}([ ,]\d{3})+([.,]\d{1,2})?', '[amount]', 'g'),
      '\m\d+[.,]\d{2}\M', '[amount]', 'g'),
      '\+?\d[\d -]{7,}\d', '[number]', 'g')
  ), greatest(maxlen, 1));
$$;

-- One path per screen: no query string, no ids.
create or replace function public.ops_clean_page(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(
    regexp_replace(
      split_part(split_part(coalesce(p, ''), '?', 1), '#', 1),
      '/([0-9a-fA-F-]{8,}|\d+)(?=/|$)', '/:id', 'g'),
  120), '');
$$;

-- One-way tag for a person, so we can count people without keeping who.
create or replace function public.ops_person_tag(p_user uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_user is null then null
              else md5('bw-ops:' || p_user::text) end;
$$;

-- Same people the growth jar counts: no kids, no staff, no Insight accounts.
create or replace function public.ops_is_counted(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_user
       and u.deleted_at is null
       and coalesce(u.email, '') not like 'kid-%@budgetwise.app'
       and coalesce(u.raw_app_meta_data->>'budgetwise_admin', '') <> 'true'
       and coalesce(u.raw_app_meta_data->>'insight_access', '') <> 'true'
       and coalesce(u.raw_app_meta_data->>'insight_created', '') <> 'true');
$$;

-- ---------------------------------------------------------------- tables

create table if not exists public.ops_problems (
  id                bigint generated always as identity primary key,
  fingerprint       text not null unique,
  kind              text not null check (kind in ('error', 'report')),
  source            text not null check (source in ('app', 'server', 'job', 'report')),
  title             text not null,
  detail            text,
  page              text,
  app_version       text,
  device            text,
  count             integer not null default 1,
  users_affected    integer not null default 0,
  first_seen        timestamptz not null default now(),
  last_seen         timestamptz not null default now(),
  status            text not null default 'new' check (status in ('new', 'fixing', 'fixed')),
  status_changed_at timestamptz,
  status_note       text,
  came_back         integer not null default 0
);
create index if not exists ops_problems_status_idx on public.ops_problems (status, last_seen desc);

create table if not exists public.ops_problem_people (
  problem_id bigint not null references public.ops_problems (id) on delete cascade,
  person     text not null,
  primary key (problem_id, person)
);

create table if not exists public.ops_feedback (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('idea', 'praise', 'other')),
  rating      smallint check (rating between 1 and 5),
  message     text,
  page        text,
  app_version text,
  device      text,
  person      text,
  created_at  timestamptz not null default now(),
  status      text not null default 'new' check (status in ('new', 'read', 'done'))
);
create index if not exists ops_feedback_created_idx on public.ops_feedback (created_at desc);

create table if not exists public.ops_usage (
  day    date not null,
  page   text not null,
  person text not null,
  views  integer not null default 1,
  primary key (day, page, person)
);
create index if not exists ops_usage_person_idx on public.ops_usage (person, day);

-- Each background call we make, so we can tell which one failed.
create table if not exists public.ops_http_calls (
  request_id  bigint primary key,
  fn          text not null,
  at          timestamptz not null default now(),
  checked     boolean not null default false,
  ok          boolean,
  status_code integer,
  error       text
);
create index if not exists ops_http_calls_fn_idx on public.ops_http_calls (fn, at desc);

create table if not exists public.ops_monitor_urls (
  name text primary key,
  url  text not null
);
insert into public.ops_monitor_urls (name, url) values
  ('app', 'https://budget-wise-react.vercel.app/'),
  ('website', 'https://budgetwise-website.vercel.app/')
on conflict (name) do nothing;

create table if not exists public.ops_pilot_people (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  added_by uuid
);

create table if not exists public.ops_state (
  id              integer primary key default 1 check (id = 1),
  last_cron_runid bigint not null default 0
);
insert into public.ops_state (id) values (1) on conflict do nothing;

-- Locked: only the functions below touch these tables.
alter table public.ops_problems       enable row level security;
alter table public.ops_problem_people enable row level security;
alter table public.ops_feedback       enable row level security;
alter table public.ops_usage          enable row level security;
alter table public.ops_http_calls     enable row level security;
alter table public.ops_monitor_urls   enable row level security;
alter table public.ops_pilot_people   enable row level security;
alter table public.ops_state          enable row level security;
revoke all on public.ops_problems, public.ops_problem_people, public.ops_feedback,
  public.ops_usage, public.ops_http_calls, public.ops_monitor_urls,
  public.ops_pilot_people, public.ops_state from anon, authenticated;

-- ---------------------------------------------------------------- saving a problem

create or replace function public.ops_save_problem(
  p_kind text, p_source text, p_title text, p_detail text, p_page text,
  p_version text, p_device text, p_person text, p_unique boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := public.ops_scrub(p_title, 300);
  v_page  text := public.ops_clean_page(p_page);
  v_fp    text;
  v_id    bigint;
  v_new   boolean;
begin
  if v_title = '' then return null; end if;

  v_fp := case when p_unique then md5(gen_random_uuid()::text)
               else md5(p_source || '|' || regexp_replace(lower(v_title), '\d+', '#', 'g')
                        || '|' || coalesce(v_page, '')) end;

  -- Stop a flood of brand-new rows (a broken release or someone misusing it).
  if not exists (select 1 from public.ops_problems where fingerprint = v_fp)
     and (select count(*) from public.ops_problems where first_seen > now() - interval '1 hour') >= 200 then
    return null;
  end if;

  insert into public.ops_problems as p (fingerprint, kind, source, title, detail, page, app_version, device)
  values (v_fp, p_kind, p_source, v_title, nullif(public.ops_scrub(p_detail, 2000), ''),
          v_page, left(p_version, 40), left(p_device, 60))
  on conflict (fingerprint) do update set
    count       = p.count + 1,
    last_seen   = now(),
    app_version = coalesce(excluded.app_version, p.app_version),
    detail      = coalesce(p.detail, excluded.detail),
    -- A fixed problem that happens again goes back to New.
    came_back   = p.came_back + case when p.status = 'fixed' then 1 else 0 end,
    status_changed_at = case when p.status = 'fixed' then now() else p.status_changed_at end,
    status      = case when p.status = 'fixed' then 'new' else p.status end
  returning id, (xmax = 0) into v_id, v_new;

  if p_person is not null then
    insert into public.ops_problem_people (problem_id, person) values (v_id, p_person)
    on conflict do nothing;
    if found then
      update public.ops_problems set users_affected = users_affected + 1 where id = v_id;
    end if;
  end if;
  return v_id;
end $$;
revoke all on function public.ops_save_problem(text, text, text, text, text, text, text, text, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- called by the app

-- An error the app ran into. Works before sign-in too.
create or replace function public.ops_log_error(
  p_title text, p_detail text default null, p_page text default null,
  p_version text default null, p_device text default null, p_source text default 'app')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.ops_save_problem(
    'error', case when p_source = 'server' then 'server' else 'app' end,
    p_title, p_detail, p_page, p_version, p_device,
    public.ops_person_tag(auth.uid()));
end $$;
grant execute on function public.ops_log_error(text, text, text, text, text, text) to anon, authenticated;

-- "Report a problem" from a signed-in person. Five a day at most.
create or replace function public.ops_report_problem(
  p_text text, p_page text default null, p_version text default null, p_device text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person text := public.ops_person_tag(auth.uid());
  v_text   text := btrim(coalesce(p_text, ''));
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if length(v_text) < 5 then return jsonb_build_object('ok', false, 'error', 'too_short'); end if;
  if (select count(*) from public.ops_problems p
        join public.ops_problem_people pp on pp.problem_id = p.id
       where p.kind = 'report' and pp.person = v_person
         and p.first_seen > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  perform public.ops_save_problem('report', 'report', left(v_text, 120), v_text,
                                  p_page, p_version, p_device, v_person, true);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ops_report_problem(text, text, text, text) from public, anon;
grant execute on function public.ops_report_problem(text, text, text, text) to authenticated;

-- An idea, a kind word or a star rating. Ten a day at most.
create or replace function public.ops_send_feedback(
  p_kind text, p_rating integer default null, p_text text default null,
  p_page text default null, p_version text default null, p_device text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person text := public.ops_person_tag(auth.uid());
  v_text   text := nullif(public.ops_scrub(p_text, 2000), '');
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if p_kind not in ('idea', 'praise', 'other') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  if p_rating is not null and (p_rating < 1 or p_rating > 5) then return jsonb_build_object('ok', false, 'error', 'bad_rating'); end if;
  if v_text is null and p_rating is null then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if (select count(*) from public.ops_feedback where person = v_person
        and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into public.ops_feedback (kind, rating, message, page, app_version, device, person)
  values (p_kind, p_rating, v_text, public.ops_clean_page(p_page), left(p_version, 40), left(p_device, 60), v_person);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ops_send_feedback(text, integer, text, text, text, text) from public, anon;
grant execute on function public.ops_send_feedback(text, integer, text, text, text, text) to authenticated;

-- One count per screen opened. Only the screen's name and the day, never what is on it.
create or replace function public.ops_track_page(p_page text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_page   text := public.ops_clean_page(p_page);
  v_person text;
begin
  if auth.uid() is null or v_page is null or left(v_page, 1) <> '/' then return; end if;
  if not public.ops_is_counted(auth.uid()) then return; end if;
  v_person := public.ops_person_tag(auth.uid());
  if (select count(*) from public.ops_usage where day = current_date and person = v_person) >= 60
     and not exists (select 1 from public.ops_usage where day = current_date and person = v_person and page = v_page) then
    return;
  end if;
  insert into public.ops_usage as u (day, page, person) values (current_date, v_page, v_person)
  on conflict (day, page, person) do update set views = least(u.views + 1, 500);
end $$;
revoke all on function public.ops_track_page(text) from public, anon;
grant execute on function public.ops_track_page(text) to authenticated;

-- ---------------------------------------------------------------- background checks

-- Every 10 minutes: look at finished background calls and jobs, save failures,
-- and check that the app and website answer.
create or replace function public.ops_collect()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r      record;
  v_last bigint;
  v_max  bigint;
begin
  -- Background calls that have an answer now.
  for r in
    select c.request_id, c.fn, h.status_code, h.timed_out, h.error_msg, h.content
      from public.ops_http_calls c
      join net._http_response h on h.id = c.request_id
     where not c.checked
  loop
    update public.ops_http_calls
       set checked = true,
           ok = coalesce(r.status_code between 200 and 399, false),
           status_code = r.status_code,
           error = case when coalesce(r.status_code between 200 and 399, false) then null
                        else public.ops_scrub(coalesce(r.error_msg, r.content), 300) end
     where request_id = r.request_id;

    if not coalesce(r.status_code between 200 and 399, false) then
      perform public.ops_save_problem(
        'error', 'server',
        case when r.fn in (select name from public.ops_monitor_urls)
             then initcap(r.fn) || ' did not answer properly'
             else 'Background task failed: ' || r.fn end
          || case when r.status_code is null then ' (no answer in time)'
                  else ' (error ' || r.status_code || ')' end,
        coalesce(r.error_msg, r.content), null, null, null, null);
    end if;
  end loop;

  -- Calls whose answer was never recorded (pg_net keeps answers for a few hours).
  update public.ops_http_calls
     set checked = true, ok = false, error = 'No answer recorded'
   where not checked and at < now() - interval '3 hours';

  -- Scheduled jobs that failed.
  select last_cron_runid into v_last from public.ops_state where id = 1;
  select coalesce(max(runid), v_last) into v_max from cron.job_run_details;
  for r in
    select d.runid, j.jobname, d.return_message
      from cron.job_run_details d
      join cron.job j on j.jobid = d.jobid
     where d.runid > v_last and d.status = 'failed'
  loop
    perform public.ops_save_problem('error', 'job', 'Scheduled job failed: ' || r.jobname,
                                    r.return_message, null, null, null, null);
  end loop;
  update public.ops_state set last_cron_runid = v_max where id = 1;

  -- Is the app up? Is the website up?
  for r in select name, url from public.ops_monitor_urls loop
    insert into public.ops_http_calls (request_id, fn)
    values (net.http_get(url := r.url, timeout_milliseconds := 10000), r.name);
  end loop;

  -- Housekeeping.
  delete from public.ops_http_calls where at < now() - interval '30 days';
  delete from public.ops_usage where day < current_date - 120;
  delete from public.ops_problems where status = 'fixed' and last_seen < now() - interval '90 days';
end $$;
revoke all on function public.ops_collect() from public, anon, authenticated;

-- Remember which background call is which. Same work as before otherwise.
create or replace function public.invoke_send_bill_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
  rid    bigint;
begin
  select decrypted_secret into secret
    from vault.decrypted_secrets where name = 'cron_invoke_secret';
  if secret is null then
    raise exception 'cron_invoke_secret missing from vault';
  end if;
  rid := net.http_post(
    url     := 'https://trkdlwukjyupvvcyzebf.supabase.co/functions/v1/send-bill-reminders',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', secret),
    body    := '{}'::jsonb
  );
  begin
    insert into public.ops_http_calls (request_id, fn) values (rid, 'send-bill-reminders');
  exception when others then null;  -- never let tracking stop the reminders
  end;
end $function$;

create or replace function public.invoke_send_junior_push()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret text;
  rid    bigint;
begin
  select decrypted_secret into secret
    from vault.decrypted_secrets where name = 'cron_invoke_secret';
  if secret is null then
    raise exception 'cron_invoke_secret missing from vault';
  end if;
  rid := net.http_post(
    url     := 'https://trkdlwukjyupvvcyzebf.supabase.co/functions/v1/send-junior-push',
    headers := jsonb_build_object(
      'content-type',  'application/json',
      'x-cron-secret', secret
    ),
    body    := '{}'::jsonb
  );
  begin
    insert into public.ops_http_calls (request_id, fn) values (rid, 'send-junior-push');
  exception when others then null;
  end;
end $function$;

-- Calls from before tracking started: the 15-minute ones are the Junior push,
-- except at 07:00, 10:00 and 14:00 UTC when both jobs run.
insert into public.ops_http_calls (request_id, fn, at)
select h.id, 'send-junior-push', h.created
  from net._http_response h
 where extract(minute from h.created) in (0, 15, 30, 45)
   and not (extract(minute from h.created) = 0 and extract(hour from h.created) in (7, 10, 14))
on conflict do nothing;

select cron.schedule('ops-collect', '*/10 * * * *', 'select public.ops_collect();');

-- ---------------------------------------------------------------- read by Insight

create or replace function public.insight_ops_problems()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by
             case x.status when 'new' then 0 when 'fixing' then 1 else 2 end, x.last_seen desc)
      from (select id, kind, source, title, detail, page, app_version, device, count,
                   users_affected, first_seen, last_seen, status, status_changed_at,
                   status_note, came_back
              from public.ops_problems
             order by case status when 'new' then 0 when 'fixing' then 1 else 2 end, last_seen desc
             limit 300) x), '[]'::jsonb);
end $$;

create or replace function public.insight_ops_set_status(p_id bigint, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  if p_status not in ('new', 'fixing', 'fixed') then raise exception 'bad status'; end if;
  update public.ops_problems
     set status = p_status, status_changed_at = now(),
         status_note = coalesce(nullif(left(btrim(p_note), 300), ''), status_note)
   where id = p_id;
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.insight_ops_delete(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  delete from public.ops_problems where id = p_id;
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.insight_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'open_new', (select count(*) from public.ops_problems where status = 'new'),
    'open_fixing', (select count(*) from public.ops_problems where status = 'fixing'),
    'fixed_7d', (select count(*) from public.ops_problems where status = 'fixed'
                   and status_changed_at > now() - interval '7 days'),
    'seen_24h', (select count(*) from public.ops_problems where last_seen > now() - interval '24 hours'),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', fn,
               'kind', case when fn in (select name from public.ops_monitor_urls) then 'site' else 'task' end,
               'last_at', last_at, 'last_ok', last_ok,
               'ok_24h', ok_24h, 'fail_24h', fail_24h) order by fn)
        from (select fn,
                     max(at) filter (where checked) as last_at,
                     (array_agg(ok order by at desc) filter (where checked))[1] as last_ok,
                     count(*) filter (where checked and ok and at > now() - interval '24 hours') as ok_24h,
                     count(*) filter (where checked and not ok and at > now() - interval '24 hours') as fail_24h
                from public.ops_http_calls
               where at > now() - interval '7 days'
               group by fn) c), '[]'::jsonb),
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
               'last_at', d.end_time, 'last_status', d.status,
               'fails_7d', (select count(*) from cron.job_run_details f
                             where f.jobid = j.jobid and f.status = 'failed'
                               and f.start_time > now() - interval '7 days')) order by j.jobname)
        from cron.job j
        left join lateral (select end_time, status from cron.job_run_details x
                            where x.jobid = j.jobid order by runid desc limit 1) d on true), '[]'::jsonb),
    'generated_at', now());
end $$;

create or replace function public.insight_activity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_people text[];
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  select array_agg(public.ops_person_tag(user_id)) into v_people from public.insight_counted_users();
  v_people := coalesce(v_people, '{}');

  return jsonb_build_object(
    'people', cardinality(v_people),
    'tracking_since', (select min(day) from public.ops_usage),
    'active_today', (select count(distinct person) from public.ops_usage
                      where day = current_date and person = any (v_people)),
    'active_7d', (select count(distinct person) from public.ops_usage
                   where day > current_date - 7 and person = any (v_people)),
    'active_30d', (select count(distinct person) from public.ops_usage
                    where day > current_date - 30 and person = any (v_people)),
    -- Used the app before, but not in the last 14 days.
    'stopped', (select count(*) from (
                  select person from public.ops_usage where person = any (v_people)
                   group by person having max(day) <= current_date - 14) s),
    -- Used it last week and again this week.
    'came_back', (select count(*) from (
                    select person from public.ops_usage where person = any (v_people)
                     group by person
                    having bool_or(day > current_date - 7)
                       and bool_or(day <= current_date - 7 and day > current_date - 14)) s),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d::date, 'active', a.n, 'signups', s.n) order by d)
        from generate_series(current_date - 29, current_date, interval '1 day') d
        left join lateral (select count(distinct person) n from public.ops_usage
                            where day = d::date and person = any (v_people)) a on true
        left join lateral (select count(*) n from public.insight_counted_users() c
                            where c.created_at::date = d::date) s on true), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('page', page, 'views', views, 'people', people)
                       order by views desc)
        from (select page, sum(views) views, count(distinct person) people
                from public.ops_usage
               where day > current_date - 30 and person = any (v_people)
               group by page order by sum(views) desc limit 25) p), '[]'::jsonb),
    'generated_at', now());
end $$;

create or replace function public.insight_feedback()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'average', (select round(avg(rating)::numeric, 1) from public.ops_feedback where rating is not null),
    'ratings', (select count(*) from public.ops_feedback where rating is not null),
    'stars', coalesce((select jsonb_object_agg(rating, n) from
                (select rating, count(*) n from public.ops_feedback where rating is not null group by rating) s), '{}'::jsonb),
    'items', coalesce((
      select jsonb_agg(to_jsonb(f) order by f.created_at desc)
        from (select id, kind, rating, message, page, app_version, device, created_at, status
                from public.ops_feedback order by created_at desc limit 200) f), '[]'::jsonb));
end $$;

create or replace function public.insight_feedback_set_status(p_id bigint, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  if p_status not in ('new', 'read', 'done') then raise exception 'bad status'; end if;
  update public.ops_feedback set status = p_status where id = p_id;
  return jsonb_build_object('ok', found);
end $$;

-- Pilot people: the founder adds them by email, so he already knows who they are.
create or replace function public.insight_pilot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', u.id,
      'email', u.email,
      'added_at', p.added_at,
      'joined', u.created_at,
      'last_seen', greatest(u.last_sign_in_at, (select max(day)::timestamptz from public.ops_usage g
                                                where g.person = public.ops_person_tag(u.id))),
      'days_used', (select count(distinct day) from public.ops_usage g where g.person = public.ops_person_tag(u.id)),
      'steps', jsonb_build_object(
        'consent',  exists (select 1 from public.user_settings s where s.user_id = u.id and s.popia_consent_at is not null),
        'setup',    exists (select 1 from public.user_settings s where s.user_id = u.id
                              and (s.setup_done is true or s.onboarding_done_at is not null)),
        'income',   exists (select 1 from public.income_entries i where i.user_id = u.id)
                    or exists (select 1 from public.user_settings s where s.user_id = u.id and coalesce(s.income, 0) > 0),
        'expense',  exists (select 1 from public.expenses e where e.user_id = u.id),
        'bill',     exists (select 1 from public.bills b where b.user_id = u.id),
        'alerts',   exists (select 1 from public.push_subscriptions ps where ps.user_id = u.id),
        'returned', (select count(distinct day) from public.ops_usage g where g.person = public.ops_person_tag(u.id)) >= 3)
    ) order by p.added_at)
      from public.ops_pilot_people p
      join auth.users u on u.id = p.user_id), '[]'::jsonb);
end $$;

create or replace function public.insight_pilot_add(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  select id into v_user from auth.users
   where lower(email) = lower(btrim(p_email)) and deleted_at is null limit 1;
  if v_user is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  insert into public.ops_pilot_people (user_id, added_by) values (v_user, auth.uid())
  on conflict do nothing;
  return jsonb_build_object('ok', true, 'already', not found);
end $$;

create or replace function public.insight_pilot_remove(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.insight_is_verified_staff() then raise exception 'not allowed'; end if;
  delete from public.ops_pilot_people where user_id = p_user;
  return jsonb_build_object('ok', found);
end $$;

-- Only signed-in callers reach the Insight functions; each one checks staff + code itself.
do $$
declare f text;
begin
  foreach f in array array[
    'public.insight_ops_problems()',
    'public.insight_ops_set_status(bigint, text, text)',
    'public.insight_ops_delete(bigint)',
    'public.insight_health()',
    'public.insight_activity()',
    'public.insight_feedback()',
    'public.insight_feedback_set_status(bigint, text)',
    'public.insight_pilot()',
    'public.insight_pilot_add(text)',
    'public.insight_pilot_remove(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.ops_is_counted(uuid) from public, anon, authenticated;
