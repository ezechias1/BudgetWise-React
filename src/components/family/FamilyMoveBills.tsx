import { t } from '@/i18n/app';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import { useFamilyGroupId } from '@/hooks/useFamilyMembers';
import { useUserSettings } from '@/hooks/useUserSettings';
import { formatCurrency } from '@/lib/format';
import { announceBillsChanged } from '@/lib/family-home';
import type { Bill } from '@/types';

const dismissKey = (userId: string, groupId: string) => `bw-family-bills-offer-${userId}-${groupId}`;

/**
 * Lets someone who has just joined (or started) a family bring some of their
 * Personal bills across, like the rent they now share. Nothing is ticked to
 * start with and nothing moves unless they tick it.
 *
 * `variant="prompt"` is the one-time card on the home page; it goes away once
 * they move bills or tap Not now. `variant="page"` sits on the Bills page:
 * the full card until they've answered, then a small button to open it again.
 */
export function FamilyMoveBills({ variant }: { variant: 'prompt' | 'page' }) {
  const { user } = useAuth();
  const { mode } = useMode();
  const groupId = useFamilyGroupId();
  const { currency } = useUserSettings();
  const [personal, setPersonal] = useState<Bill[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [answered, setAnswered] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!user || mode !== 'family' || !groupId) return;
    setAnswered(Boolean(localStorage.getItem(dismissKey(user.id, groupId))));
    let cancelled = false;
    void supabase
      .from('bills')
      .select('*')
      .eq('user_id', user.id)
      .eq('account_mode', 'personal')
      .order('due_day', { ascending: true })
      .then(({ data }) => {
        if (!cancelled) setPersonal((data ?? []) as Bill[]);
      });
    return () => {
      cancelled = true;
    };
  }, [user, mode, groupId]);

  if (!user || mode !== 'family' || !groupId || personal.length === 0) return null;

  const remember = () => {
    localStorage.setItem(dismissKey(user.id, groupId), new Date().toISOString());
    setAnswered(true);
    setOpen(false);
  };

  const showCard = variant === 'prompt' ? !answered : !answered || open;
  if (!showCard) {
    if (variant === 'prompt') return null;
    return (
      <button type="button" className="btn-link" onClick={() => setOpen(true)} style={{ marginBottom: 12 }}>
        {t("Move a Personal bill into Family")}
      </button>
    );
  }

  const toggle = (id: string) =>
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const move = async () => {
    if (picked.length === 0 || busy) return;
    setBusy(true);
    setNote('');
    const { error } = await supabase
      .from('bills')
      .update({ account_mode: 'family', group_id: groupId })
      .in('id', picked)
      .eq('user_id', user.id)
      .eq('account_mode', 'personal');
    setBusy(false);
    if (error) {
      setNote(t("Couldn't move them: {message}", { message: error.message }));
      return;
    }
    setPersonal((prev) => prev.filter((b) => !picked.includes(b.id)));
    setNote(t("{v1} into Family.", { v1: picked.length === 1 ? 'Moved 1 bill' : `Moved ${picked.length} bills` }));
    setPicked([]);
    announceBillsChanged();
    remember();
  };

  return (
    <div className="chart-card family-move-bills" style={{ marginBottom: 16 }}>
      <h2 className="bills-subhead" style={{ marginBottom: 4 }}>{t("Bring shared bills into Family?")}</h2>
      <p className="bills-hint" style={{ marginBottom: 12 }}>
        {t("Tick the bills you now share, like rent. They'll be paid from the Family account and everyone in the family gets the reminders. Anything you don't tick stays in your Personal account.")}
      </p>
      <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
        {personal.map((b) => (
          <label
            key={b.id}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, background: 'rgba(128,128,128,0.06)', cursor: 'pointer' }}
          >
            <input type="checkbox" checked={picked.includes(b.id)} onChange={() => toggle(b.id)} />
            <span style={{ flex: 1, fontWeight: 600 }}>{b.name}</span>
            <span style={{ opacity: 0.7 }}>
              {formatCurrency(Number(b.amount), currency)}{' '}{t("· day")}{' '}{b.due_day}
            </span>
          </label>
        ))}
      </div>
      {note && (
        <p className="bills-saved" role="status" style={{ marginBottom: 8 }}>
          {note}
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn-primary" disabled={picked.length === 0 || busy} onClick={move}>
          {busy ? t("Moving…") : picked.length === 0 ? t("Tick a bill to move") : t("Move {length} to Family", { length: picked.length })}
        </button>
        <button type="button" className="btn-secondary" onClick={remember}>
          {variant === 'prompt' ? t("Not now") : t("Done")}
        </button>
      </div>
    </div>
  );
}
