import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import type { Bill, NewBill } from '@/types';

/**
 * The current user's bills for the current mode.
 *
 * `available` is false when the bills table isn't in the database yet (the
 * pilot migration hasn't been applied); callers show a short note instead
 * of an error, and the safe-to-spend sum simply runs without bills.
 */
export function useBills() {
  const { user } = useAuth();
  const { mode } = useMode();
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);

  const fetchBills = useCallback(async (): Promise<Bill[] | null> => {
    if (!user) return [];
    const { data, error } = await supabase
      .from('bills')
      .select('*')
      .eq('user_id', user.id)
      .eq('account_mode', mode)
      .order('due_day', { ascending: true });
    if (error) {
      console.warn('[bills] read failed:', error.message);
      return null;
    }
    return (data ?? []) as Bill[];
  }, [user, mode]);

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

  const addBill = useCallback(
    async (input: NewBill): Promise<{ error: string | null }> => {
      if (!user) return { error: 'Not signed in' };
      const { error } = await supabase
        .from('bills')
        .insert({ ...input, name: input.name.trim(), user_id: user.id, account_mode: mode });
      if (error) return { error: error.message };
      await refresh();
      return { error: null };
    },
    [user, mode, refresh],
  );

  const updateBill = useCallback(
    async (id: string, patch: Partial<NewBill> & { last_paid_month?: string | null }) => {
      if (!user) return { error: 'Not signed in' };
      const { error } = await supabase
        .from('bills')
        .update(patch)
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) return { error: error.message };
      await refresh();
      return { error: null };
    },
    [user, refresh],
  );

  const deleteBill = useCallback(
    async (id: string) => {
      if (!user) return { error: 'Not signed in' };
      const { error } = await supabase.from('bills').delete().eq('id', id).eq('user_id', user.id);
      if (error) return { error: error.message };
      await refresh();
      return { error: null };
    },
    [user, refresh],
  );

  return { bills, loading, available, addBill, updateBill, deleteBill, refresh };
}
