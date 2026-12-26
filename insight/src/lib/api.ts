import { supabase } from './supabase';
import { lang, locale, tr, type Key } from './i18n';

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
  name?: string | null;
  /** Set up their account, waiting for the founder's Confirm. */
  pending?: boolean;
};

export type WhoAmI = {
  staff: boolean;
  must_change_password: boolean;
  founder?: boolean;
  pending?: boolean;
  /** Passed a second step: authenticator code or the founder's approval. */
  verified?: boolean;
  /** This account signs in with the founder's approval instead of a code. */
  approvals?: boolean;
  name?: string | null;
};

/** Calls the partner-access server function. Errors come back as a short code. */
async function access<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('insight-partner-access', { body: { action, ...body } });
  if (error) {
    let code = 'server';
    try { code = (await (error as { context?: Response }).context?.json())?.error ?? 'server'; } catch { /* network */ code = 'network'; }
    throw new Error(code);
  }
  return data as T;
}

/** A random id kept on this browser, so the founder approves a device for 7 days. */
export function deviceId(): string {
  const KEY = 'insight-device';
  let id = localStorage.getItem(KEY);
  if (!id || !/^[A-Za-z0-9_-]{43}$/.test(id)) {
    const b = crypto.getRandomValues(new Uint8Array(32));
    id = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem(KEY, id);
  }
  return id;
}

export type InviteCheck = { state: 'ok'; email: string; has_account: boolean } | { state: 'used' | 'expired' | 'invalid' };
export type ApprovalCheck =
  | { state: 'ok'; kind: 'account' | 'signin'; name: string; email: string; device: string; requested_at: string }
  | { state: 'used' | 'expired' | 'invalid'; decision?: string };

/** Turns any server error into a short, plain sentence. Never shows raw details. */
function plain(err: unknown, fallback: Key): Error {
  const msg = (err as { message?: string } | null)?.message ?? '';
  if (/not allowed|permission|42501/i.test(msg)) return new Error(tr('err.notAllowed'));
  if (/yourself/i.test(msg)) return new Error(tr('err.yourself'));
  if (/founder/i.test(msg)) return new Error(tr('err.founder'));
  if (/not found/i.test(msg)) return new Error(tr('err.notFound'));
  if (/fetch|network/i.test(msg)) return new Error(tr('err.network'));
  return new Error(tr(fallback));
}

async function rpc<T>(fn: string, args: Record<string, unknown> | undefined, fallback: Key = 'err.load'): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw plain(error, fallback);
  return data as T;
}

export type ProblemStatus = 'new' | 'fixing' | 'fixed';
export type Problem = {
  id: number; kind: 'error' | 'report'; source: 'app' | 'server' | 'job' | 'report';
  title: string; detail: string | null; page: string | null; app_version: string | null; device: string | null;
  count: number; users_affected: number; first_seen: string; last_seen: string;
  status: ProblemStatus; status_changed_at: string | null; status_note: string | null; came_back: number;
};
export type Health = {
  db_bytes: number; open_new: number; open_fixing: number; fixed_7d: number; seen_24h: number;
  checks: { name: string; kind: 'site' | 'task'; last_at: string | null; last_ok: boolean | null; ok_24h: number; fail_24h: number }[];
  jobs: { name: string; schedule: string; active: boolean; last_at: string | null; last_status: string | null; fails_7d: number }[];
  generated_at: string;
};
export type Activity = {
  people: number; tracking_since: string | null; active_today: number; active_7d: number; active_30d: number;
  stopped: number; came_back: number;
  by_day: { day: string; active: number; signups: number }[];
  pages: { page: string; views: number; people: number }[];
  generated_at: string;
};
export type FeedbackItem = {
  id: number; kind: 'idea' | 'praise' | 'other'; rating: number | null; message: string | null;
  page: string | null; app_version: string | null; device: string | null; created_at: string; status: 'new' | 'read' | 'done';
};
export type FeedbackData = { average: number | null; ratings: number; stars: Record<string, number>; items: FeedbackItem[] };
export type PilotStep = 'consent' | 'setup' | 'income' | 'expense' | 'bill' | 'alerts' | 'returned';
export type PilotPerson = {
  user_id: string; email: string; added_at: string; joined: string; last_seen: string | null; days_used: number;
  steps: Record<PilotStep, boolean>;
};

export const api = {
  whoami: () => rpc<WhoAmI>('insight_whoami', undefined, 'err.load'),
  invite: (email: string) => access<{ ok: boolean; has_account: boolean }>('invite', { email }),
  inviteCheck: (token: string) => access<InviteCheck>('invite_check', { token }),
  inviteAccept: (token: string, name: string, password: string) =>
    access<{ ok: boolean; email: string }>('invite_accept', { token, name, password }),
  begin: (again = false) => access<{ state: 'in' | 'waiting' }>('begin', { device: deviceId(), again }),
  approvalStatus: () => access<{ state: 'none' | 'waiting' | 'approved' | 'declined' | 'expired' }>('status'),
  approvalCheck: (token: string) => access<ApprovalCheck>('approval_check', { token }),
  decide: (token: string, decision: 'approved' | 'declined') =>
    access<{ state: 'approved' | 'declined' | 'used' | 'expired' | 'invalid' }>('decide', { token, decision }),
  passwordChanged: () => rpc<{ ok: boolean }>('insight_password_changed', undefined, 'err.save'),
  stats: () => rpc<Stats>('insight_stats', undefined, 'err.load'),
  findUser: (email: string) => rpc<FoundUser | null>('insight_find_user', { p_email: email }, 'err.load'),
  setPro: (id: string, pro: boolean) => rpc<{ ok: boolean; result: string }>('insight_set_pro', { p_user: id, p_pro: pro }, 'err.save'),
  deleteUser: (id: string) => rpc<{ ok: boolean; result: string }>('insight_delete_user', { p_user: id }, 'err.save'),
  people: async () => (await rpc<Person[] | null>('insight_people', undefined, 'err.load')) ?? [],
  removePerson: (id: string) => rpc<{ ok: boolean; result: string }>('insight_remove_person', { p_user: id }, 'err.save'),
  addPerson: async (email: string) => {
    const { data, error } = await supabase.functions.invoke('insight-add-person', { body: { email } });
    if (error) {
      let detail = '';
      try { detail = (await (error as { context?: Response }).context?.json())?.error ?? ''; } catch { /* ignore */ }
      throw new Error(detail || tr('err.addPerson'));
    }
    return data as { ok: boolean; existing?: boolean; already?: boolean; temp_password?: string };
  },
  problems: async () => (await rpc<Problem[] | null>('insight_ops_problems', undefined)) ?? [],
  setProblemStatus: (id: number, status: ProblemStatus, note?: string) =>
    rpc<{ ok: boolean }>('insight_ops_set_status', { p_id: id, p_status: status, p_note: note ?? null }, 'err.save'),
  deleteProblem: (id: number) => rpc<{ ok: boolean }>('insight_ops_delete', { p_id: id }, 'err.save'),
  health: () => rpc<Health>('insight_health', undefined),
  activity: () => rpc<Activity>('insight_activity', undefined),
  feedback: () => rpc<FeedbackData>('insight_feedback', undefined),
  setFeedbackStatus: (id: number, status: FeedbackItem['status']) =>
    rpc<{ ok: boolean }>('insight_feedback_set_status', { p_id: id, p_status: status }, 'err.save'),
  pilot: async () => (await rpc<PilotPerson[] | null>('insight_pilot', undefined)) ?? [],
  pilotAdd: (email: string) => rpc<{ ok: boolean; error?: string; already?: boolean }>('insight_pilot_add', { p_email: email }, 'err.save'),
  pilotRemove: (id: string) => rpc<{ ok: boolean }>('insight_pilot_remove', { p_user: id }, 'err.save'),
};

export function modeLabel(mode: string): string {
  return mode === 'personal' || mode === 'family' || mode === 'business' ? tr(`mode.${mode}` as Key) : mode;
}

export function countryName(code: string): string {
  if (!code || code === 'Unknown') return tr('country.unknown');
  try { return new Intl.DisplayNames([locale()], { type: 'region' }).of(code) ?? code; } catch { return code; }
}

export function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export function niceDate(iso: string | null): string {
  if (!iso) return tr('common.never');
  return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A friendly name for a screen address from the app, in English, French and German. */
const SCREENS: Record<string, [string, string, string]> = {
  '/': ['Sign in', 'Connexion', 'Anmelden'],
  '/dashboard': ['Home', 'Accueil', 'Start'],
  '/dashboard/home': ['Home', 'Accueil', 'Start'],
  '/dashboard/expenses': ['Expenses', 'Dépenses', 'Ausgaben'],
  '/dashboard/bills': ['Bills', 'Factures', 'Rechnungen'],
  '/dashboard/goals': ['Goals', 'Objectifs', 'Ziele'],
  '/dashboard/savings': ['Savings', 'Épargne', 'Ersparnisse'],
  '/dashboard/advice': ['Advice', 'Conseils', 'Tipps'],
  '/dashboard/account': ['Account', 'Compte', 'Konto'],
  '/dashboard/help': ['Help', 'Aide', 'Hilfe'],
  '/dashboard/bank': ['Bank', 'Banque', 'Bank'],
  '/dashboard/currency': ['Currency', 'Devise', 'Währung'],
  '/dashboard/stokvel': ['Stokvel', 'Stokvel', 'Stokvel'],
  '/dashboard/loadshedding': ['Load-shedding', 'Délestage', 'Lastabwurf'],
  '/dashboard/members': ['Members', 'Membres', 'Mitglieder'],
  '/dashboard/spending-tracker': ['Family & invites', 'Famille et invitations', 'Familie und Einladungen'],
  '/dashboard/family-goals': ['Family goals', 'Objectifs famille', 'Familienziele'],
  '/dashboard/tax': ['Tax', 'Impôts', 'Steuern'],
  '/dashboard/invoices': ['Invoices', 'Factures clients', 'Kundenrechnungen'],
  '/dashboard/clients': ['Clients', 'Clients', 'Kunden'],
  '/dashboard/pnl': ['Profit and loss', 'Résultat', 'Gewinn und Verlust'],
  '/dashboard/partners': ['Partners', 'Partenaires', 'Partner'],
  '/junior': ['Junior', 'Junior', 'Junior'],
  '/junior/login': ['Junior sign-in', 'Connexion Junior', 'Junior-Anmeldung'],
};
export function screenName(path: string | null): string {
  if (!path) return '–';
  const names = SCREENS[path];
  if (!names) return path;
  const l = lang();
  return names[l === 'fr' ? 1 : l === 'de' ? 2 : 0];
}
