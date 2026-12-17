import { supabase } from '@/lib/supabase';

/** Roles that make Family someone's main account once they're approved. */
export const MAIN_FAMILY_ROLES = ['owner', 'partner', 'parent'] as const;

/** Labels the owner picks from when approving someone. Junior comes later. */
export const ROLE_CHOICES: { id: string; label: string }[] = [
  { id: 'partner', label: 'Partner (husband or wife)' },
  { id: 'parent', label: 'Parent' },
  { id: 'member', label: 'Other family member' },
];

export function roleLabel(role: string | null | undefined): string {
  if (role === 'owner') return 'Started this family';
  const hit = ROLE_CHOICES.find((r) => r.id === role);
  return hit ? hit.label : 'Family member';
}

/**
 * True when this person is approved into a family as its owner, a partner or
 * a parent. For them Family is the main account, so the app opens there.
 * A failed read answers false: Personal is the safe place to land.
 */
export async function familyIsMain(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('family_links')
    .select('role')
    .eq('user_id', userId)
    .eq('approved', true)
    .limit(5);
  if (error || !data) return false;
  return data.some((r) => (MAIN_FAMILY_ROLES as readonly string[]).includes(String(r.role)));
}

/** Tell every bills list on the page to re-read. */
export const BILLS_CHANGED_EVENT = 'bw-bills-changed';
export function announceBillsChanged() {
  window.dispatchEvent(new Event(BILLS_CHANGED_EVENT));
}
