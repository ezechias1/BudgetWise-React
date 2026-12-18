-- Security lockdown (handoff section 3, items 1-5). Idempotent: safe to re-run.
-- Applied live 2026-12-12 as migration version 20261212161337.
-- The app never queries the database while signed out: the only public routes
-- are the login page and the kids' login page, and kids sign in with a password,
-- so they are `authenticated`. Nothing here should change app behaviour.

-- 1. Junior push invoker: cron-only (runs as postgres). Nobody may call it via /rpc.
alter function public.invoke_send_junior_push() set search_path = public, pg_temp;
revoke execute on function public.invoke_send_junior_push() from public, anon, authenticated;

-- 2. anon gets nothing in public: tables, sequences, functions.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
--    Functions are executable by PUBLIC by default, which anon inherits.
--    Revoke from PUBLIC, then grant back to authenticated only where needed.
revoke execute on all functions in schema public from public;
--    Stop new objects from handing anon access again.
alter default privileges for role postgres in schema public revoke all on tables    from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
alter default privileges for role postgres in schema public revoke execute on functions from public;

-- 3 + 4. Pin search_path on the remaining functions the advisor flags.
alter function public.get_admin_users()                set search_path = public, pg_temp;
alter function public.kid_mission_reward_on_complete() set search_path = public, pg_temp;
alter function public.kid_streak_on_activity()         set search_path = public, pg_temp;

-- 5. Trigger / event-trigger functions are never called directly. Triggers keep
--    firing without EXECUTE (it is checked only at CREATE TRIGGER time).
revoke execute on function public.auto_tag_trip()                  from public, anon, authenticated;
revoke execute on function public.handle_new_user_settings()       from public, anon, authenticated;
revoke execute on function public.kid_backfill_mission_reward()    from public, anon, authenticated;
revoke execute on function public.kid_mission_reward_on_complete() from public, anon, authenticated;
revoke execute on function public.kid_streak_on_activity()         from public, anon, authenticated;
revoke execute on function public.rls_auto_enable()                from public, anon, authenticated;
revoke execute on function public.family_chores_guard_update()     from public, anon, authenticated;
revoke execute on function public.family_links_guard_update()      from public, anon, authenticated;

--    RLS policy helpers and app RPCs: signed-in users only.
grant execute on function public.is_family_member(uuid)          to authenticated;
grant execute on function public.is_group_member(uuid)           to authenticated;
grant execute on function public.is_group_owner(uuid)            to authenticated;
grant execute on function public.is_stokvel_member(uuid)         to authenticated;
grant execute on function public.is_stokvel_owner(uuid)          to authenticated;
grant execute on function public.is_approved_family_member(uuid) to authenticated;
grant execute on function public.is_family_group_member(uuid, uuid) to authenticated;
grant execute on function public.can_insert_expense_for(uuid)    to authenticated;
grant execute on function public.can_read_family_expense(uuid, text) to authenticated;
grant execute on function public.find_family_group_by_code(text) to authenticated;
grant execute on function public.find_stokvel_group_by_code(text) to authenticated;
grant execute on function public.get_admin_users()               to authenticated;
grant execute on function public.get_family_income(uuid)         to authenticated;
grant execute on function public.get_family_members(uuid)        to authenticated;
grant execute on function public.get_kid_currency()              to authenticated;
grant execute on function public.get_pending_stokvel_memberships() to authenticated;
grant execute on function public.income_for_months(text, date, date) to authenticated;
grant execute on function public.set_my_jar_split(integer, integer, integer) to authenticated;
