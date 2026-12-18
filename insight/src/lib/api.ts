import { supabase } from './supabase';

export type Stats = {
  total: number;
  new_today: number;
  new_this_week: number;
  pro: number;
  free: number;
  by_mode: { personal: number; family: number; business: number };
  by_country: { code: string; count: number }[];
  last_30_days: { day: string; count: number }[];
  generated_at: string;
};

export type FoundUser = {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  mode: string;
  is_pro: boolean;
  subscription_end: string | null;
  staff: boolean;
};

export type Person = {
  id: string;
  email: string;
  founder: boolean;
  you: boolean;
  added_at: string;
  last_sign_in_at: string | null;
  code_set_up: boolean;
  must_change_password: boolean;
};

/** Turns any server error into a short, plain sentence. Never shows raw details. */
function plain(err: unknown, fallback: string): Error {
  const msg = (err as { message?: string } | null)?.message ?? '';
  if (/not allowed|permission|42501/i.test(msg)) return new Error('This account is not allowed to do that.');
  if (/yourself/i.test(msg)) return new Error('You cannot do that to your own account.');
  if (/founder/i.test(msg)) return new Error('The founder account cannot be changed here.');
  if (/not found/i.test(msg)) return new Error('No account found.');
  if (/fetch|network/i.test(msg)) return new Error('Could not reach the server. Check your connection and try again.');
  return new Error(fallback);
}

async function rpc<T>(fn: string, args: Record<string, unknown> | undefined, fallback: string): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw plain(error, fallback);
  return data as T;
}

export const api = {
  whoami: () => rpc<{ staff: boolean; must_change_password: boolean }>('insight_whoami', undefined, 'Could not check your account.'),
  passwordChanged: () => rpc<{ ok: boolean }>('insight_password_changed', undefined, 'Could not save the new password.'),
  stats: () => rpc<Stats>('insight_stats', undefined, 'Could not load the numbers.'),
  findUser: (email: string) => rpc<FoundUser | null>('insight_find_user', { p_email: email }, 'Could not search.'),
  setPro: (id: string, pro: boolean) => rpc<{ ok: boolean; result: string }>('insight_set_pro', { p_user: id, p_pro: pro }, 'Could not change Pro.'),
  deleteUser: (id: string) => rpc<{ ok: boolean; result: string }>('insight_delete_user', { p_user: id }, 'Could not delete the account.'),
  people: async () => (await rpc<Person[] | null>('insight_people', undefined, 'Could not load people.')) ?? [],
  removePerson: (id: string) => rpc<{ ok: boolean; result: string }>('insight_remove_person', { p_user: id }, 'Could not remove access.'),
  addPerson: async (email: string) => {
    const { data, error } = await supabase.functions.invoke('insight-add-person', { body: { email } });
    if (error) {
      let detail = '';
      try { detail = (await (error as { context?: Response }).context?.json())?.error ?? ''; } catch { /* ignore */ }
      throw new Error(detail || 'Could not add this person.');
    }
    return data as { ok: boolean; existing?: boolean; already?: boolean; temp_password?: string };
  },
};

export const MODE_LABEL: Record<string, string> = { personal: 'Personal', family: 'Family', business: 'Business' };

const regionNames = typeof Intl !== 'undefined' && 'DisplayNames' in Intl
  ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

export function countryName(code: string): string {
  if (!code || code === 'Unknown') return 'Unknown';
  try { return regionNames?.of(code) ?? code; } catch { return code; }
}

export function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export function niceDate(iso: string | null): string {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
}
