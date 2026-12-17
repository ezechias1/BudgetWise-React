-- Bill reminders schedule. NOT APPLIED until the owner says yes, and only
-- after the send-bill-reminders function is deployed.
--
-- Same pattern as invoke_send_junior_push: the cron secret comes from the
-- vault, nothing secret is written here.
create or replace function public.invoke_send_bill_reminders()
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  secret text;
begin
  select decrypted_secret into secret
    from vault.decrypted_secrets where name = 'cron_invoke_secret';
  if secret is null then
    raise exception 'cron_invoke_secret missing from vault';
  end if;
  perform net.http_post(
    url     := 'https://trkdlwukjyupvvcyzebf.supabase.co/functions/v1/send-bill-reminders',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', secret),
    body    := '{}'::jsonb
  );
end $$;
revoke all on function public.invoke_send_bill_reminders() from public, anon, authenticated;

-- 07:00, 10:00 and 14:00 UTC = 09:00, 12:00 and 16:00 in South Africa.
-- The first run sends; the later two only retry what failed (the log
-- stops repeats).
select cron.schedule('send-bill-reminders', '0 7,10,14 * * *', $$ select public.invoke_send_bill_reminders(); $$);

-- Undo: select cron.unschedule('send-bill-reminders');
--       drop function public.invoke_send_bill_reminders();
