import { supabase } from '@/lib/supabase';
import { t } from '@/i18n/app';

// South African bank linking through Banklink (test copy only for now).
// All bank work happens in the bank-banklink server function.

export type SaBankId = 'fnb' | 'standard_bank' | 'nedbank' | 'capitec';

export const SA_LINK_BANKS: { id: SaBankId; name: string; color: string; initial: string; note?: string }[] = [
  { id: 'fnb', name: 'FNB', color: '#009639', initial: 'F' },
  { id: 'standard_bank', name: 'Standard Bank', color: '#0038a8', initial: 'S' },
  { id: 'nedbank', name: 'Nedbank', color: '#006341', initial: 'N' },
  { id: 'capitec', name: 'Capitec', color: '#c8102e', initial: 'C', note: 'Use a computer: you scan a code on its screen with your Capitec app' },
];

export interface SaBankLink {
  id: string;
  bank: SaBankId;
  status: 'pending' | 'linked' | 'needs_login';
  last_day: string | null;
  last_error: string | null;
  waiting: boolean;
}

/** The Banklink link an account belongs to, or null for any other account. */
export function banklinkIdOf(token: string | null | undefined): string | null {
  return token?.startsWith('banklink:') ? token.slice('banklink:'.length) : null;
}

export async function callBanklink(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke('bank-banklink', { body });
  if (error || data?.error) throw new Error(data?.error || t('Something went wrong with the bank link. Please try again.'));
  return data;
}

/** What went wrong, and what to do about it, in plain words. */
export function banklinkError(code: string | null | undefined): string {
  switch (code) {
    case 'bank_login_failed':
      return t('Your bank did not accept the saved login. Sign in to your bank again to carry on.');
    case 'choice_required':
      return t('The accounts you picked can’t be read any more. Sign in again to pick your accounts.');
    case 'profile_not_found':
    case 'kid_mismatch':
      return t('This bank link has ended. Sign in to your bank again to carry on.');
    case 'approval_not_given':
      return t('The bank was waiting for you to approve in your banking app, and time ran out. Press Sync when you have your phone with you.');
    case 'online_banking_disabled':
      return t('Online banking is switched off for this account. Switch it on in your bank’s app, then try again.');
    case 'busy':
      return t('This bank is already being updated. Wait a minute, then try again.');
    case 'rate_limited':
      return t('That is too many updates in a short time. Please wait 10 minutes.');
    default:
      return t('The bank could not be reached. Nothing was changed. Please try again later.');
  }
}

export type SyncEvent = { stage?: string; image?: string; state?: 'done' | 'error'; code?: string; [k: string]: unknown };

/** Fetch new payments. `onEvent` hears each step, so the page can show it. */
export async function syncBanklink(linkId: string, onEvent: (e: SyncEvent) => void): Promise<SyncEvent> {
  const { data, error } = await supabase.functions.invoke('bank-banklink', { body: { action: 'sync', link_id: linkId } });
  if (error || !(data instanceof Response) || !data.body) return { state: 'error', code: 'error' };
  const reader = data.body.getReader();
  const text = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += text.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const p of parts) {
        const e = JSON.parse(p.replace(/^data: /, '')) as SyncEvent;
        if (e.state) return e;
        onEvent(e);
      }
    }
  } catch {
    // Connection dropped: the server keeps the answer for the next Sync.
  }
  return { state: 'error', code: 'error' };
}
