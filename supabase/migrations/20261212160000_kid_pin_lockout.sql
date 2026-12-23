-- Kid PIN lockout. NOT APPLIED: review, then apply before deploying the
-- kid-pin-login edge function.
--
-- Problem: a kid's Supabase password was derived from the 4-digit PIN and the
-- member id (kid_<pin>_<8 hex>). The member id is in the kid's login link, so
-- anyone holding the link could try all 10,000 PINs straight against Supabase
-- auth, limited only by its per-IP rate limit.
--
-- Fix: PIN checks move server-side (edge function kid-pin-login). The PIN is
-- stored only as an HMAC keyed by a secret (KID_PIN_PEPPER) that lives in the
-- edge function environment, never in the database. The kid's auth password
-- becomes a second HMAC of the PIN, so it can no longer be worked out from the
-- PIN. Wrong PINs are counted here; after 5 wrong PINs the kid is locked out,
-- and each further round of 5 doubles the wait (15 min, 30 min, 1 h ... max 24 h).
--
-- RLS on with zero policies => only the service role (edge functions) can read
-- or write this table. Kids and parents never see it.

create table if not exists public.kid_pin_secrets (
  member_id       uuid primary key references public.family_members(id) on delete cascade,
  -- HMAC-SHA256(KID_PIN_PEPPER, 'pin:' || member_id || ':' || pin), base64url.
  -- NULL for kids created before this change: their first good sign-in fills it.
  pin_hmac        text,
  -- Wrong PINs since the last good sign-in or PIN reset.
  failed_count    integer not null default 0 check (failed_count >= 0),
  locked_until    timestamptz,
  updated_at      timestamptz not null default now()
);

alter table public.kid_pin_secrets enable row level security;
revoke all on public.kid_pin_secrets from public, anon, authenticated;

-- Record a wrong PIN atomically, so parallel guesses can't slip past the count.
-- Returns the new count and the lock time (NULL when not locked).
create or replace function public.kid_pin_record_failure(p_member uuid)
returns table (failed_count integer, locked_until timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_count integer;
  v_until timestamptz;
begin
  insert into public.kid_pin_secrets as s (member_id, failed_count, updated_at)
  values (p_member, 1, now())
  on conflict (member_id) do update
    set failed_count = s.failed_count + 1,
        updated_at = now()
  returning s.failed_count into v_count;

  if v_count % 5 = 0 then
    -- 5 -> 15 min, 10 -> 30 min, 15 -> 60 min ... capped at 24 hours.
    v_until := now() + least(
      interval '24 hours',
      interval '15 minutes' * power(2, least(v_count / 5 - 1, 10))
    );
    update public.kid_pin_secrets s
      set locked_until = v_until
      where s.member_id = p_member;
  else
    select s.locked_until into v_until
      from public.kid_pin_secrets s where s.member_id = p_member;
  end if;

  return query select v_count, v_until;
end;
$$;

revoke all on function public.kid_pin_record_failure(uuid) from public, anon, authenticated;
grant execute on function public.kid_pin_record_failure(uuid) to service_role;
