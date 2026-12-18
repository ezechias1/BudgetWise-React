-- Used only by the insight-add-person edge function (service role) to see
-- whether an email already has an account. Nobody else can call it.
create or replace function public.insight_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from auth.users
  where lower(email) = lower(trim(p_email)) and deleted_at is null
  limit 1;
$$;

revoke all on function public.insight_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.insight_user_id_by_email(text) to service_role;
