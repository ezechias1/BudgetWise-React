import { supabase } from '@/lib/supabase';

export function kidEmailForMember(memberId: string): string {
  return `kid-${memberId}@budgetwise.app`;
}

export type KidSignInStatus = 'ok' | 'wrong_pin' | 'locked' | 'rate_limited' | 'error';

export interface KidSignInResult {
  status: KidSignInStatus;
  error: string | null;
  /** When status is 'locked': when the kid can try again (ISO time). */
  lockedUntil?: string;
  /** When status is 'wrong_pin': tries left before the lockout. */
  attemptsLeft?: number;
}

/**
 * The PIN is checked server-side by the kid-pin-login edge function, which
 * counts wrong PINs and locks the kid out after 5 in a row. Only a correct PIN
 * gets back the kid's real password; the sign-in itself still runs from this
 * device so Supabase's per-IP limit stays per device.
 */
export async function signInAsKid(memberId: string, pin: string): Promise<KidSignInResult> {
  let resp: Response;
  try {
    resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/kid-pin-login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ member_id: memberId, pin }),
    });
  } catch (e) {
    return { status: 'error', error: e instanceof Error ? e.message : 'Network error' };
  }

  let body: {
    status?: KidSignInStatus;
    email?: string;
    password?: string;
    locked_until?: string;
    attempts_left?: number;
  } = {};
  try {
    body = await resp.json();
  } catch {
    // fall through with an empty body
  }

  if (body.status === 'locked') {
    return { status: 'locked', error: 'locked', lockedUntil: body.locked_until };
  }
  if (resp.status === 429 || body.status === 'rate_limited') {
    return { status: 'rate_limited', error: 'rate_limited' };
  }
  if (body.status === 'wrong_pin') {
    return { status: 'wrong_pin', error: 'wrong_pin', attemptsLeft: body.attempts_left };
  }
  if (!resp.ok || body.status !== 'ok' || !body.password) {
    return { status: 'error', error: `kid-pin-login ${resp.status}` };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: body.email ?? kidEmailForMember(memberId),
    password: body.password,
  });
  if (!error) return { status: 'ok', error: null };
  if (error.status === 429) return { status: 'rate_limited', error: error.message };
  return { status: 'error', error: error.message };
}

/** "3:45 PM"-style local time for a lockout message. */
export function formatUnlockTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
