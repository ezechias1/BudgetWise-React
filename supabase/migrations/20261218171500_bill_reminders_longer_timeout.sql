-- Bill reminder job: wait up to 30 s for the edge function (it takes 7-10 s; default was 5 s).
CREATE OR REPLACE FUNCTION public.invoke_send_bill_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  begin
    insert into public.ops_http_calls (request_id, fn) values (rid, 'send-bill-reminders');
  exception when others then null;  -- never let tracking stop the reminders
  end;
end $function$;
