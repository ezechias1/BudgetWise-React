import { t } from '@/i18n/app';
import { appLocale } from '@/lib/market';
import { plainError } from '@/lib/db';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBills } from '@/hooks/useBills';
import { useExpenses } from '@/hooks/useExpenses';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { useUserSettings } from '@/hooks/useUserSettings';
import { BillForm } from '@/components/BillForm';
import { UndoToast } from '@/components/UndoToast';
import { useHiddenSuggestions } from '@/hooks/useHiddenSuggestions';
import { PaydayPicker } from '@/components/PaydayPicker';
import { FamilyMoveBills } from '@/components/family/FamilyMoveBills';
import { formatCurrency, todayIso } from '@/lib/format';
import { billState, monthOf, payCycle, type BillState } from '@/lib/safe-to-spend';
import type { Bill } from '@/types';

const DATE_FMT: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };

/**
 * Pilot: the list of fixed monthly bills (rent, car, phone…) that the
 * safe-to-spend number holds back until they're paid.
 */
export default function BillsPage() {
  const { bills, loading, available, addBill, updateBill, claimPaid, deleteBill } = useBills();
  const { expenses, addExpense } = useExpenses();
  const { currency } = useUserSettings();
  const pilot = usePilotSettings();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // State updates land after the tap; a ref blocks a second tap that comes
  // in before then, so a fast double-tap can't log the payment twice.
  const busyRef = useRef(false);
  const [message, setMessage] = useState('');
  const [paydaySaved, setPaydaySaved] = useState('');
  const { hidden, hide, unhide } = useHiddenSuggestions();
  const [justHidden, setJustHidden] = useState<string | null>(null);
  const [addingName, setAddingName] = useState<string | null>(null);
  const addingRef = useRef(false);

  // "Change payday" on the home card links here with #bills-payday.
  useEffect(() => {
    if (window.location.hash !== '#bills-payday') return;
    const el = document.getElementById('bills-payday');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  }, []);

  const today = new Date();
  const cycle = payCycle(today, pilot.settings.paydayDay);

  // Each bill's place in this pay cycle, so this page says the same thing
  // as the home card: paid, overdue, or the day it goes off before payday.
  const rows = useMemo(
    () =>
      bills
        .map((b) => ({ bill: b, state: billState(b, cycle, today, expenses) }))
        .sort((a, b) => rank(a.state) - rank(b.state) || a.state.date.getTime() - b.state.date.getTime()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bills, expenses, pilot.settings.paydayDay],
  );

  const total = bills.reduce((sum, b) => sum + Number(b.amount), 0);

  // Monthly repeats already logged as expenses that aren't bills yet.
  const suggestions = useMemo(() => {
    const names = new Set([...bills.map((b) => b.name.trim().toLowerCase()), ...hidden]);
    const seen = new Map<string, { name: string; amount: number; category: string; day: number }>();
    for (const e of expenses) {
      if (e.recurring !== 'monthly') continue;
      const name = (e.description || e.category || '').trim();
      if (!name || names.has(name.toLowerCase()) || seen.has(name.toLowerCase())) continue;
      seen.set(name.toLowerCase(), {
        name,
        amount: Number(e.amount),
        category: e.category,
        day: Math.min(31, Math.max(1, Number(String(e.date).slice(8, 10)) || 1)),
      });
    }
    return [...seen.values()].slice(0, 5);
  }, [bills, expenses, hidden]);

  const closeToast = useCallback(() => setJustHidden(null), []);
  const undoHide = useCallback(() => {
    setJustHidden((name) => {
      if (name) unhide(name);
      return null;
    });
  }, [unhide]);

  const addSuggestion = async (s: { name: string; amount: number; category: string; day: number }) => {
    if (addingRef.current) return;
    addingRef.current = true;
    setAddingName(s.name);
    setMessage('');
    const { error } = await addBill({ name: s.name, amount: s.amount, due_day: s.day, category: s.category });
    addingRef.current = false;
    setAddingName(null);
    if (error) setMessage(t("Couldn't add {name}: {error}", { name: s.name, error }));
  };

  const markPaid = async (bill: Bill, state: BillState, alsoLogExpense: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await doMarkPaid(bill, state, alsoLogExpense);
    } finally {
      busyRef.current = false;
    }
  };

  const doMarkPaid = async (bill: Bill, state: BillState, alsoLogExpense: boolean) => {
    setBusyId(bill.id);
    setMessage('');
    // Mark the month of the payment this cycle is waiting for, not today's
    // month: a bill due on the 28th, paid on the 2nd, belongs to the 28th.
    // Claim it first: if a partner marked it paid a moment ago, log nothing,
    // so a shared bill is never counted twice.
    const claim = await claimPaid(bill.id, monthOf(state.date));
    if (claim.error) {
      setBusyId(null);
      setMessage(t("Couldn't mark it paid: {v1}", { v1: plainError(claim.error) }));
      return;
    }
    if (!claim.claimed) {
      setBusyId(null);
      setMessage(t("{name} was already marked paid.", { name: bill.name }));
      return;
    }
    if (alsoLogExpense) {
      const { error } = await addExpense({
        amount: Number(bill.amount),
        category: bill.category,
        description: bill.name,
        date: todayIso(),
        recurring: 'no',
      });
      if (error) {
        await updateBill(bill.id, { last_paid_month: claim.previous });
        setBusyId(null);
        setMessage(t("Couldn't log the payment: {v1}", { v1: plainError(error) }));
        return;
      }
    }
    setBusyId(null);
  };

  const undoPaid = async (bill: Bill) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(bill.id);
    const { error } = await updateBill(bill.id, { last_paid_month: null });
    busyRef.current = false;
    setBusyId(null);
    if (error) setMessage(t("Couldn't undo: {error}", { error }));
  };

  const remove = async (bill: Bill) => {
    if (!window.confirm(t("Remove {name} from your bills? Past expenses stay as they are.", { name: bill.name }))) return;
    const { error } = await deleteBill(bill.id);
    if (error) setMessage(t("Couldn't remove it: {error}", { error }));
  };

  return (
    <section className="page active" id="page-bills">
      <div className="page-header">
        <div>
          <h1>{t("Bills")}</h1>
          <p className="page-subtitle">
            {t("Your fixed monthly payments. Safe to spend keeps this money aside until you mark each one paid.")}
          </p>
        </div>
        {available && !adding && (
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
            {t("+ Add bill")}
          </button>
        )}
      </div>

      {!available && (
        <div className="chart-card pilot-note" role="status">
          {t("Bills will start working once the database update for the pilot is applied. Nothing you have now is affected.")}
        </div>
      )}

      <div className="chart-card bills-payday">
        <label htmlFor="bills-payday">{t("When do you get paid?")}</label>
        <PaydayPicker
          id="bills-payday"
          value={pilot.settings.paydayDay}
          onChange={async (day) => {
            setPaydaySaved('');
            const { error } = await pilot.update({ paydayDay: day });
            setPaydaySaved(error ? t("Saved on this device only: {error}", { error }) : t("Payday saved."));
          }}
        />
        <p className="bills-hint">{t("Safe to spend counts down to this day each month. You can change it any time.")}</p>
        {paydaySaved && <p className="bills-saved" role="status">{paydaySaved}</p>}
      </div>

      {message && <p className="auth-error" role="alert">{message}</p>}

      {available && <FamilyMoveBills variant="page" />}

      {adding && (
        <div className="chart-card">
          <h2 className="bills-subhead">{t("New bill")}</h2>
          <BillForm
            submitLabel="Save bill"
            takenNames={bills.map((x) => x.name)}
            onSubmit={async (b) => {
              const res = await addBill(b);
              if (!res.error) setAdding(false);
              return res;
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}

      {available && suggestions.length > 0 && (
        <div className="chart-card bills-suggest">
          <h2 className="bills-subhead">{t("From your repeating expenses")}</h2>
          <p className="bills-hint">{t("These repeat every month. Add them so Safe to spend keeps the money aside.")}</p>
          <ul className="suggest-list">
            {suggestions.map((s) => (
              <li key={s.name} className="suggest-row">
                <div className="suggest-text">
                  <span className="suggest-name">{s.name}</span>
                  <span className="suggest-meta">
                    {formatCurrency(s.amount, currency)}{' '}{t("· around the")}{' '}{ordinal(s.day)}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-primary btn-small"
                  disabled={addingName !== null}
                  onClick={() => void addSuggestion(s)}
                >
                  {addingName === s.name ? t("Adding…") : t("Add")}
                </button>
                <button
                  type="button"
                  className="icon-btn suggest-hide"
                  aria-label={t("Don't suggest {name} again", { name: s.name })}
                  title={t("Don't suggest this again")}
                  onClick={() => {
                    hide(s.name);
                    setJustHidden(s.name);
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="chart-card">
        <div className="bills-total">
          <span>{bills.length} {bills.length === 1 ? t("bill") : t("bills")}{' '}{t("a month")}</span>
          <strong>{formatCurrency(total, currency)}</strong>
        </div>

        {loading ? (
          <p className="bills-hint">{t("Loading…")}</p>
        ) : bills.length === 0 ? (
          <div className="empty-state">
            <p>{t("No bills yet. Add rent, your car, phone or anything that goes off every month.")}</p>
          </div>
        ) : (
          <ul className="bills-list">
            {rows.map(({ bill, state }) => {
              const paid = state.kind === 'paid';
              if (editing === bill.id) {
                return (
                  <li key={bill.id} className="bills-row bills-row-edit">
                    <BillForm
                      initial={bill}
                      submitLabel="Save changes"
                      takenNames={bills.filter((x) => x.id !== bill.id).map((x) => x.name)}
                      onSubmit={async (b) => {
                        const res = await updateBill(bill.id, b);
                        if (!res.error) setEditing(null);
                        return res;
                      }}
                      onCancel={() => setEditing(null)}
                    />
                  </li>
                );
              }
              return (
                <li
                  key={bill.id}
                  className={`bills-row${paid ? ' is-paid' : ''}${state.kind === 'due' && state.inDays < 0 ? ' is-late' : ''}`}
                >
                  <div className="bills-main">
                    <span className="bills-name">{bill.name}</span>
                    <span className="bills-meta">
                      {describe(state)} · {t(bill.category)}
                    </span>
                  </div>
                  <span className="bills-amount">{formatCurrency(Number(bill.amount), currency)}</span>
                  <div className="bills-actions">
                    {paid && state.logged ? null : paid ? (
                      <button
                        type="button"
                        className="btn-link"
                        disabled={busyId === bill.id}
                        onClick={() => void undoPaid(bill)}
                      >
                        {t("Undo paid")}
                      </button>
                    ) : state.kind === 'none' ? null : (
                      <>
                        <button
                          type="button"
                          className="btn-primary btn-small"
                          disabled={busyId === bill.id}
                          onClick={() => void markPaid(bill, state, true)}
                          title={t("Marks it paid and adds it to your expenses")}
                        >
                          {t("Mark paid")}
                        </button>
                        <button
                          type="button"
                          className="btn-link"
                          disabled={busyId === bill.id}
                          onClick={() => void markPaid(bill, state, false)}
                          title={t("Marks it paid without adding a new expense")}
                        >
                          {t("Already logged")}
                        </button>
                      </>
                    )}
                    <button type="button" className="btn-link" onClick={() => setEditing(bill.id)}>
                      {t("Edit")}
                    </button>
                    <button type="button" className="btn-link bills-remove" onClick={() => void remove(bill)}>
                      {t("Remove")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {justHidden && (
        <UndoToast
          key={justHidden}
          message={t("{justHidden} won't be suggested again.", { justHidden })}
          onUndo={undoHide}
          onDismiss={closeToast}
        />
      )}
    </section>
  );
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

function rank(s: BillState): number {
  return s.kind === 'due' ? 0 : s.kind === 'none' ? 1 : 2;
}

function describe(s: BillState): string {
  const when = s.date.toLocaleDateString(appLocale(), DATE_FMT);
  if (s.kind === 'paid') return s.logged ? t("Logged as an expense this cycle") : t("Paid for {when}", { when });
  if (s.kind === 'none') return t("Not due before payday · next {when}", { when });
  if (s.inDays < 0) return t("Overdue: was due {when}", { when });
  if (s.inDays === 0) return t("Due today");
  if (s.inDays === 1) return t("Due tomorrow");
  return `Due ${when}`;
}
