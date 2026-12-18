-- Junior alerts: wait up to 30 s for the edge function instead of pg_net's default 5 s.
-- (Applied live 18 Dec 2026 as "junior_push_longer_timeout".)
CREATE OR REPLACE FUNCTION public.invoke_send_junior_push()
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
    url     := 'https://trkdlwukjyupvvcyzebf.supabase.co/functions/v1/send-junior-push',
    headers := jsonb_build_object(
      'content-type',  'application/json',
      'x-cron-secret', secret
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  begin
    insert into public.ops_http_calls (request_id, fn) values (rid, 'send-junior-push');
  exception when others then null;
  end;
end $function$;
