import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

/**
 * Counts which screens are used. It sends only the screen's address (ids
 * removed) once per visit, never what is on the screen. The database skips
 * staff, kids and signed-out visitors, and keeps the person only as a
 * one-way code.
 */
export function PageTracker() {
  const { pathname } = useLocation();
  useEffect(() => {
    const t = window.setTimeout(() => {
      void supabase.auth.getSession().then(({ data }) => {
        if (!data.session) return;
        void supabase.rpc('ops_track_page', { p_page: pathname }).then(() => undefined, () => undefined);
      });
    }, 800);
    return () => window.clearTimeout(t);
  }, [pathname]);
  return null;
}
