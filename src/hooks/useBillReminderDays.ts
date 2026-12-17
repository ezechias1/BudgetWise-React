import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

/**
 * How many days before a bill the phone reminder comes: 1, 2 or 3 (2 by
 * default). Read with its own query, so a database without the column yet
 * only loses this one setting, never payday or consent. Kept on this
 * device too, so the choice sticks until the account copy is there.
 */
export type ReminderDays = 1 | 2 | 3;
export const DEFAULT_REMINDER_DAYS: ReminderDays = 2;

const localKey = (userId: string) => `bw_bill_reminder_days_${userId}`;

function clamp(n: unknown): ReminderDays | null {
  const v = Number(n);
  return v === 1 || v === 2 || v === 3 ? v : null;
}

function readLocal(userId: string): ReminderDays | null {
  try {
    return clamp(localStorage.getItem(localKey(userId)));
  } catch {
    return null;
  }
}

export function useBillReminderDays() {
  const { user } = useAuth();
  const [days, setDays] = useState<ReminderDays>(DEFAULT_REMINDER_DAYS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const local = readLocal(user.id);
    if (local) setDays(local);
    void (async () => {
      const { data, error: err } = await supabase
        .from('user_settings')
        .select('bill_reminder_days')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!alive || err) return; // no column yet: keep the device copy
      const fromDb = clamp((data as { bill_reminder_days?: number } | null)?.bill_reminder_days);
      if (fromDb) setDays(fromDb);
    })();
    return () => {
      alive = false;
    };
  }, [user]);

  const update = useCallback(
    async (next: ReminderDays) => {
      if (!user) return;
      setDays(next);
      setError('');
      try {
        localStorage.setItem(localKey(user.id), String(next));
      } catch {
        /* the account copy is the real one */
      }
      setSaving(true);
      const { error: err } = await supabase
        .from('user_settings')
        .update({ bill_reminder_days: next })
        .eq('user_id', user.id);
      setSaving(false);
      if (err) {
        console.warn('[bill reminders] save failed, kept on this device:', err.message);
        // Before the account has this setting at all there is nothing to
        // warn about: the reminders that use it don't run yet either.
        const missingColumn = err.code === '42703' || err.code === 'PGRST204';
        if (!missingColumn) setError("Couldn't save to your account. It's kept on this device for now.");
      }
    },
    [user],
  );

  return { days, update, saving, error };
}
