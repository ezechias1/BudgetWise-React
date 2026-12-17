import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import { useFamilyGroupId } from '@/hooks/useFamilyMembers';
import { BILLS_CHANGED_EVENT } from '@/lib/family-home';
import type { Bill, NewBill } from '@/types';

/**
 * The current user's bills for the current mode.
 *
 * Family mode is the household's list: every bill tagged with the family
 * group (whoever added it), plus any of this person's own Family bills that
 * aren't tagged yet. Once the group is known those get tagged, so a bill
 * added while a join was still waiting for approval isn't left out. Bills a
 * person added and then left behind when they left the family stay with the
 * family and drop out of their own list. Who may see or change each row is
 * still decided by the database rules.
 *
 * `available` is false when the bills table isn't in the database yet (the
 * pilot migration hasn't been applied); callers show a short note instead
 * of an error, and the safe-to-spend sum simply runs without bills.
 */
export function useBills() {
  const { user } = useAuth();
  const { mode } = useMode();
  const groupId = useFamilyGroupId();
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);

  const fetchBills = useCallback(async (): Promise<Bill[] | null> => {
    if (!user) return [];
    if (mode === 'family' && groupId) {
      // Tag this person's untagged Family bills with the household. Best
      // effort: if it fails they still show below as their own.
      await supabase
        .from('bills')
        .update({ group_id: groupId })
        .eq('user_id', user.id)
        .eq('account_mode', 'family')
        .is('group_id', null);
    }
    let query = supabase.from('bills').select('*').eq('account_mode', mode);
    if (mode === 'family' && groupId) {
      query = query.or(`group_id.eq.${groupId},and(user_id.eq.${user.id},group_id.is.null)`);
    } else {
      query = query.eq('user_id', user.id);
      if (mode === 'family') query = query.is('group_id', null);
    }
    const { data, error } = await query.order('due_day', { ascending: true });
    if (error) {
      console.warn('[bills] read failed:', error.message);
      return null;
    }
    return (data ?? []) as Bill[];
  }, [user, mode, groupId]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoading(true);
    void fetchBills().then((rows) => {
      if (cancelled) return;
      setAvailable(rows !== null);
      setBills(rows ?? []);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [user, fetchBills]);

  const refresh = useCallback(async () => {
    const rows = await fetchBills();
    setAvailable(rows !== null);
    setBills(rows ?? []);
  }, [fetchBills]);

  // Another part of the page moved bills (the Family move card): re-read.
  useEffect(() => {
    const onChange = () => void refresh();
    window.addEventListener(BILLS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(BILLS_CHANGED_EVENT, onChange);
  }, [refresh]);

  const addBill = useCallback(
    async (input: NewBill): Promise<{ error: string | null }> => {
      if (!user) return { error: 'Not signed in' };
      const { error } = await supabase
        .from('bills')
        .insert({
          ...input,
          name: input.name.trim(),
          user_id: user.id,
          account_mode: mode,
          ...(mode === 'family' && groupId ? { group_id: groupId } : {}),
        });
      if (error) return { error: error.message };
      await refresh();
      return { error: null };
    },
    [user, mode, groupId, refresh],
  );

  const updateBill = useCallback(
    async (id: string, patch: Partial<NewBill> & { last_paid_month?: string | null }) => {
      if (!user) return { error: 'Not signed in' };
      const { error } = await supabase
        .from('bills')
        .update(patch)
        .eq('id', id);
      if (error) return { error: error.message };
      await refresh();
      return { error: null };
    },
    [user, refresh],
  );

  /**
   * Mark a bill paid for a month, but only if nobody has already done it.
   * Two partners can tap Mark paid on the same shared bill within seconds;
   * the database lets exactly one of them change it, so only that person
   * logs the payment and the household isn't charged twice.
   */
  const claimPaid = useCallback(
    async (id: string, month: string): Promise<{ claimed: boolean; previous: string | null; error: string | null }> => {
      if (!user) return { claimed: false, previous: null, error: 'Not signed in' };
      const before = bills.find((b) => b.id === id)?.last_paid_month ?? null;
      const { data, error } = await supabase
        .from('bills')
        .update({ last_paid_month: month })
        .eq('id', id)
        .or(`last_paid_month.is.null,last_paid_month.neq.${month}`)
        .select('id');
      if (error) return { claimed: false, previous: before, error: error.message };
      await refresh();
      return { claimed: (data?.length ?? 0) > 0, previous: before, error: null };
    },
    [user, bills, refresh],
  );

  const deleteBill = useCallback(
    async (id: string) => {
      if (!user) return { error: 'Not signed in' };
      const { error } = await supabase.from('bills').delete().eq('id', id);
      if (error) return { error: error.message };
      await refresh();
      return { error: null };
    },
    [user, refresh],
  );

  return { bills, loading, available, addBill, updateBill, claimPaid, deleteBill, refresh };
}
