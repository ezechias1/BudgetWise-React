import { currentLang, t } from '@/i18n/app';
import { useState, type FormEvent } from 'react';
import { useCategories } from '@/hooks/useCategories';
import type { NewBill } from '@/types';
import { amountProblem, parseAmount } from '@/lib/money-input';
import { useSingleFlight } from '@/hooks/useSingleFlight';

interface Props {
  initial?: Partial<NewBill>;
  submitLabel: string;
  onSubmit: (bill: NewBill) => Promise<{ error: string | null }>;
  onCancel?: () => void;
  /** Names of the other bills, so two bills can't share a name. */
  takenNames?: string[];
}

/** Name, amount, day it goes off, category. Used by the Bills page and setup. */
export function BillForm({ initial, submitLabel, onSubmit, onCancel, takenNames = [] }: Props) {
  const { categories } = useCategories();
  const [name, setName] = useState(initial?.name ?? '');
  const [amount, setAmount] = useState(initial?.amount ? String(initial.amount) : '');
  const [dueDay, setDueDay] = useState(initial?.due_day ? String(initial.due_day) : '1');
  const [category, setCategory] = useState(initial?.category ?? 'Housing');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const once = useSingleFlight();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void once(save);
  };

  const save = async () => {
    if (!name.trim()) return setError(t("Give the bill a name."));
    // Paying a bill is matched by its name, so two bills with one name
    // would both look paid after paying one of them.
    const wanted = name.trim().toLowerCase();
    if (takenNames.some((n) => n.trim().toLowerCase() === wanted)) {
      return setError(t("You already have a bill called {v1}. Give this one its own name, like {v2} (car).", { v1: name.trim(), v2: name.trim() }));
    }
    const problem = amountProblem(amount);
    if (problem) return setError(problem);
    const value = parseAmount(amount) as number;
    setBusy(true);
    setError('');
    const { error: err } = await onSubmit({
      name: name.trim(),
      amount: Math.round(value * 100) / 100,
      due_day: Number(dueDay),
      category,
    });
    setBusy(false);
    if (err) {
      setError(t("Couldn't save: {err}", { err }));
      return;
    }
    if (!initial) {
      setName('');
      setAmount('');
    }
  };

  return (
    <form className="bill-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="bill-name">{t("Bill")}</label>
        <input
          id="bill-name"
          value={name}
          maxLength={80}
          placeholder={t("Rent, car payment, phone…")}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="bill-amount">{t("Amount")}</label>
        <input
          id="bill-amount"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          maxLength={16}
          placeholder="e.g. 1500"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="bill-day">{t("Goes off on")}</label>
        <select id="bill-day" className="pilot-select" value={dueDay} onChange={(e) => setDueDay(e.target.value)}>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {d === 31 ? t("Last day of the month") : t('The {day}', { day: ordinal(d) })}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="bill-category">{t("Category")}</label>
        <select id="bill-category" className="pilot-select" value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="auth-error">{error}</p>}
      <div className="bill-form-actions">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? t("Saving…") : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn-link" onClick={onCancel}>
            {t("Cancel")}
          </button>
        )}
      </div>
    </form>
  );
}

export function ordinal(n: number): string {
  // Country test copy: German writes "5.", French "1er" / "5".
  const lang = currentLang();
  if (lang === 'de') return `${n}.`;
  if (lang === 'fr') return n === 1 ? '1er' : String(n);
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
