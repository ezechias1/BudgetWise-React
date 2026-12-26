import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';

/**
 * Money that came in through a linked bank (refunds, transfers from other
 * people, side income) between `from` (inclusive) and `to` (exclusive).
 * Salary is never in here: the bank import skips it because the app already
 * counts salary from Settings.
 */
export function useBankIncome(from: string, to: string): number {
  const { user } = useAuth();
  const { mode } = useMode();
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      let q = supabase
        .from('income_entries')
        .select('amount')
        .in('source', ['plaid', 'saltedge', 'banklink'])
        .gte('date', from)
        .lt('date', to);
      if (mode !== 'family') q = q.eq('user_id', user.id);
      q = q.eq('account_mode', mode);
      const { data, error } = await q;
      if (cancelled || error) return;
      setTotal(Math.round((data ?? []).reduce((s, r) => s + Number(r.amount), 0) * 100) / 100);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, mode, from, to]);

  return total;
}
