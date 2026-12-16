import { useEffect, useMemo, useState } from 'react';
import { useBills } from '@/hooks/useBills';
import { useExpenses } from '@/hooks/useExpenses';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { useUserSettings } from '@/hooks/useUserSettings';
import { BillForm } from '@/components/BillForm';
import { PaydayPicker } from '@/components/PaydayPicker';
import { formatCurrency, todayIso } from '@/lib/format';
import { monthOf, nextDueDate } from '@/lib/safe-to-spend';
import type { Bill } from '@/types';

const DATE_FMT: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };

/**
 * Pilot: the list of fixed monthly bills (rent, car, phone…) that the
 * safe-to-spend number holds back until they're paid.
 */
export default function BillsPage() {
  const { bills, loading, available, addBill, updateBill, deleteBill } = useBills();
  const { expenses, addExpense } = useExpenses();
  const { currency } = useUserSettings();
  const pilot = usePilotSettings();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [paydaySaved, setPaydaySaved] = useState('');

  // "Change payday" on the home card links here with #bills-payday.
  useEffect(() => {
    if (window.location.hash !== '#bills-payday') return;
    const el = document.getElementById('bills-payday');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  }, []);

  const today = new Date();
  const thisMonth = monthOf(today);

  const rows = useMemo(
    () =>
      bills
        .map((b) => ({ bill: b, next: nextDueDate(b, today) }))
        .sort((a, b) => a.next.getTime() - b.next.getTime()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bills],
  );

  const total = bills.reduce((sum, b) => sum + Number(b.amount), 0);

  // Monthly repeats already logged as expenses that aren't bills yet.
  const suggestions = useMemo(() => {
    const names = new Set(bills.map((b) => b.name.trim().toLowerCase()));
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
  }, [bills, expenses]);

  const markPaid = async (bill: Bill, alsoLogExpense: boolean) => {
    setBusyId(bill.id);
    setMessage('');
    if (alsoLogExpense) {
      const { error } = await addExpense({
        amount: Number(bill.amount),
        category: bill.category,
        description: bill.name,
        date: todayIso(),
        recurring: 'no',
      });
      if (error) {
        setBusyId(null);
        setMessage(`Couldn't log the payment: ${error}`);
        return;
      }
    }
    const { error } = await updateBill(bill.id, { last_paid_month: thisMonth });
    setBusyId(null);
    if (error) setMessage(`Couldn't mark it paid: ${error}`);
  };

  const undoPaid = async (bill: Bill) => {
    setBusyId(bill.id);
    const { error } = await updateBill(bill.id, { last_paid_month: null });
    setBusyId(null);
    if (error) setMessage(`Couldn't undo: ${error}`);
  };

  const remove = async (bill: Bill) => {
    if (!window.confirm(`Remove ${bill.name} from your bills? Past expenses stay as they are.`)) return;
    const { error } = await deleteBill(bill.id);
    if (error) setMessage(`Couldn't remove it: ${error}`);
  };

  return (
    <section className="page active" id="page-bills">
      <div className="page-header">
        <div>
          <h1>Bills</h1>
          <p className="page-subtitle">
            Your fixed monthly payments. Safe to spend keeps this money aside until you mark each one paid.
          </p>
        </div>
        {available && !adding && (
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
            + Add bill
          </button>
        )}
      </div>

      {!available && (
        <div className="chart-card pilot-note" role="status">
          Bills will start working once the database update for the pilot is applied. Nothing you have now is
          affected.
        </div>
      )}

      <div className="chart-card bills-payday">
        <label htmlFor="bills-payday">When do you get paid?</label>
        <PaydayPicker
          id="bills-payday"
          value={pilot.settings.paydayDay}
          onChange={async (day) => {
            setPaydaySaved('');
            const { error } = await pilot.update({ paydayDay: day });
            setPaydaySaved(error ? `Saved on this device only: ${error}` : 'Payday saved.');
          }}
        />
        <p className="bills-hint">Safe to spend counts down to this day each month. You can change it any time.</p>
        {paydaySaved && <p className="bills-saved" role="status">{paydaySaved}</p>}
      </div>

      {message && <p className="auth-error" role="alert">{message}</p>}

      {adding && (
        <div className="chart-card">
          <h2 className="bills-subhead">New bill</h2>
          <BillForm
            submitLabel="Save bill"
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
          <h2 className="bills-subhead">From your repeating expenses</h2>
          <ul>
            {suggestions.map((s) => (
              <li key={s.name}>
                <span>
                  {s.name} · {formatCurrency(s.amount, currency)} around the {s.day}
                </span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() =>
                    void addBill({ name: s.name, amount: s.amount, due_day: s.day, category: s.category })
                  }
                >
                  Add as bill
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="chart-card">
        <div className="bills-total">
          <span>{bills.length} {bills.length === 1 ? 'bill' : 'bills'} a month</span>
          <strong>{formatCurrency(total, currency)}</strong>
        </div>

        {loading ? (
          <p className="bills-hint">Loading…</p>
        ) : bills.length === 0 ? (
          <div className="empty-state">
            <p>No bills yet. Add rent, your car, phone or anything that goes off every month.</p>
          </div>
        ) : (
          <ul className="bills-list">
            {rows.map(({ bill, next }) => {
              const paid = bill.last_paid_month === thisMonth;
              if (editing === bill.id) {
                return (
                  <li key={bill.id} className="bills-row bills-row-edit">
                    <BillForm
                      initial={bill}
                      submitLabel="Save changes"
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
                <li key={bill.id} className={`bills-row${paid ? ' is-paid' : ''}`}>
                  <div className="bills-main">
                    <span className="bills-name">{bill.name}</span>
                    <span className="bills-meta">
                      {paid ? 'Paid this month' : `Next: ${next.toLocaleDateString(undefined, DATE_FMT)}`} ·{' '}
                      {bill.category}
                    </span>
                  </div>
                  <span className="bills-amount">{formatCurrency(Number(bill.amount), currency)}</span>
                  <div className="bills-actions">
                    {paid ? (
                      <button
                        type="button"
                        className="btn-link"
                        disabled={busyId === bill.id}
                        onClick={() => void undoPaid(bill)}
                      >
                        Undo paid
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn-primary btn-small"
                          disabled={busyId === bill.id}
                          onClick={() => void markPaid(bill, true)}
                          title="Marks it paid and adds it to your expenses"
                        >
                          Mark paid
                        </button>
                        <button
                          type="button"
                          className="btn-link"
                          disabled={busyId === bill.id}
                          onClick={() => void markPaid(bill, false)}
                          title="Marks it paid without adding a new expense"
                        >
                          Already logged
                        </button>
                      </>
                    )}
                    <button type="button" className="btn-link" onClick={() => setEditing(bill.id)}>
                      Edit
                    </button>
                    <button type="button" className="btn-link bills-remove" onClick={() => void remove(bill)}>
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
