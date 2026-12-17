import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';

const TABLE = 'bill_suggestion_dismissals';
const norm = (name: string) => name.trim().toLowerCase().slice(0, 120);

function readLocal(key: string | null): string[] {
  if (!key) return [];
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeLocal(key: string | null, list: string[]) {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage full or blocked */
  }
}

/**
 * Bill suggestions the person tapped X on ("don't suggest this again").
 *
 * Saved on their account (bill_suggestion_dismissals, one row per name, per
 * person and account type), so a new phone or a cleared browser keeps them
 * hidden. A copy is kept on the device too: it shows straight away while the
 * account loads, and it still works if the account can't be reached.
 */
export function useHiddenSuggestions() {
  const { user } = useAuth();
  const { mode } = useMode();
  const userId = user?.id ?? null;
  const key = userId ? `bw:bills-suggest-hidden:${userId}:${mode}` : null;
  const [hidden, setHidden] = useState<string[]>(() => readLocal(key));
  // Saves run one after another, so a quick X then Undo can't land in the
  // wrong order and leave the account saying "hidden".
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = (job: () => PromiseLike<unknown>) => {
    queue.current = queue.current.then(job, job);
  };

  useEffect(() => {
    const local = readLocal(key);
    setHidden(local);
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from(TABLE)
        .select('name_key')
        .eq('user_id', userId)
        .eq('account_mode', mode);
      if (cancelled || error) return; // keep the device copy
      const remote = (data ?? []).map((r: { name_key: string }) => r.name_key);
      // Names hidden on this device before they were saved to the account.
      const missing = local.filter((n) => !remote.includes(n));
      if (missing.length) {
        await supabase
          .from(TABLE)
          .upsert(
            missing.map((name_key) => ({ user_id: userId, account_mode: mode, name_key })),
            { onConflict: 'user_id,account_mode,name_key', ignoreDuplicates: true },
          );
      }
      if (cancelled) return;
      const merged = [...new Set([...remote, ...local])];
      setHidden(merged);
      writeLocal(key, merged);
    })();
    return () => {
      cancelled = true;
    };
  }, [key, userId, mode]);

  const hide = useCallback(
    (name: string) => {
      const n = norm(name);
      if (!n) return;
      setHidden((cur) => {
        if (cur.includes(n)) return cur;
        const next = [...cur, n];
        writeLocal(key, next);
        return next;
      });
      if (userId) {
        enqueue(() =>
          supabase
            .from(TABLE)
            .upsert(
              { user_id: userId, account_mode: mode, name_key: n },
              { onConflict: 'user_id,account_mode,name_key', ignoreDuplicates: true },
            ),
        );
      }
    },
    [key, userId, mode],
  );

  const unhide = useCallback(
    (name: string) => {
      const n = norm(name);
      setHidden((cur) => {
        const next = cur.filter((x) => x !== n);
        writeLocal(key, next);
        return next;
      });
      if (userId) {
        enqueue(() =>
          supabase.from(TABLE).delete().eq('user_id', userId).eq('account_mode', mode).eq('name_key', n),
        );
      }
    },
    [key, userId, mode],
  );

  return { hidden, hide, unhide };
}
