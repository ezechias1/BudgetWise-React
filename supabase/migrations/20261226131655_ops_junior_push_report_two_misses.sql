-- The Junior reminder job: one missed start is no longer reported, two in a row still are.
create or replace function public.ops_collect()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

    -- One missed Junior run is harmless: the reminder stays queued and goes out
    -- 15 minutes later. Report it only when the run before it failed too.
    continue when r.fn = 'send-junior-push' and coalesce((
      select p.ok from public.ops_http_calls p
       where p.fn = r.fn
         and p.at < (select c.at from public.ops_http_calls c where c.request_id = r.request_id)
       order by p.at desc limit 1), false);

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
end $function$;
