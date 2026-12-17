import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';

/**
 * Bill suggestions the person tapped X on. Kept on this device, one list
 * per person and account type, so it needs no database change. Clearing
 * the browser's site data brings them back, which is harmless.
 */
export function useHiddenSuggestions() {
  const { user } = useAuth();
  const { mode } = useMode();
  const key = user ? `bw:bills-suggest-hidden:${user.id}:${mode}` : null;
  const [hidden, setHidden] = useState<string[]>([]);

  useEffect(() => {
    if (!key) return setHidden([]);
    try {
      const raw = localStorage.getItem(key);
      const list = raw ? JSON.parse(raw) : [];
      setHidden(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
    } catch {
      setHidden([]);
    }
  }, [key]);

  const hide = useCallback(
    (name: string) => {
      const n = name.trim().toLowerCase();
      setHidden((cur) => {
        if (cur.includes(n)) return cur;
        const next = [...cur, n].slice(-200);
        if (key) try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    },
    [key],
  );

  const unhide = useCallback(
    (name: string) => {
      const n = name.trim().toLowerCase();
      setHidden((cur) => {
        const next = cur.filter((x) => x !== n);
        if (key) try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    },
    [key],
  );

  return { hidden, hide, unhide };
}
