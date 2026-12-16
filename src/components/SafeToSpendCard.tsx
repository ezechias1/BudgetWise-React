import { ordinal } from './BillForm';
import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useBills } from '@/hooks/useBills';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { computeSafeToSpend } from '@/lib/safe-to-spend';
import { buildMoneyAlerts, notifyOncePerDay } from '@/lib/money-alerts';
import { formatCurrency } from '@/lib/format';
import type { Expense } from '@/types';

interface Props {
  expenses: Expense[];
  income: number;
  savingsGoal: number;
  currency: string;
  onAddCash: () => void;
}

const DATE_FMT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/**
 * The pilot's home number: how much is safe to spend until payday after
 * bills still to come and this cycle's savings target.
 */
export function SafeToSpendCard({ expenses, income, savingsGoal, currency, onAddCash }: Props) {
  const { user } = useAuth();
  const { settings } = usePilotSettings();
  const { bills } = useBills();

  const s = useMemo(
    () =>
      computeSafeToSpend({
        today: new Date(),
        paydayDay: settings.paydayDay,
        income,
        savingsGoal,
        expenses,
        bills,
      }),
    [settings.paydayDay, income, savingsGoal, expenses, bills],
  );
  const alerts = useMemo(() => buildMoneyAlerts(s, currency), [s, currency]);

  useEffect(() => {
    if (!user || alerts.length === 0) return;
    void notifyOncePerDay(user.id, alerts);
  }, [user, alerts]);

  const payday = s.cycle.nextPayday.toLocaleDateString(undefined, DATE_FMT);
  const noIncome = income <= 0;

  return (
    <section className={`sts-card sts-${noIncome ? 'empty' : s.status}`} aria-labelledby="sts-title">
      <div className="sts-top">
        <h2 id="sts-title" className="sts-label">
          Safe to spend until {settings.paydayDay ? `payday, ${payday}` : payday}
        </h2>
        <button type="button" className="sts-cash" onClick={onAddCash}>
          + Add cash spend
        </button>
      </div>

      {noIncome ? (
        <p className="sts-empty">
          Add your monthly income to see what's safe to spend.{' '}
          <Link to="/dashboard/account">Add income</Link>
        </p>
      ) : (
        <>
          <p className="sts-amount">
            {s.safe < 0 ? '−' : ''}
            {formatCurrency(Math.abs(s.safe), currency)}
          </p>
          <p className="sts-sub">
            {s.status === 'short'
              ? `You're ${formatCurrency(Math.abs(s.safe), currency)} short before payday.`
              : `About ${formatCurrency(s.perDay, currency)} a day for ${s.cycle.daysLeft} ${s.cycle.daysLeft === 1 ? 'day' : 'days'}.`}
          </p>

          <dl className="sts-breakdown">
            <div>
              <dt>Income</dt>
              <dd>{formatCurrency(s.income, currency)}</dd>
            </div>
            <div>
              <dt>Spent so far</dt>
              <dd>−{formatCurrency(s.spent, currency)}</dd>
            </div>
            <div>
              <dt>
                <Link to="/dashboard/bills">
                  {s.billsDue.length} {s.billsDue.length === 1 ? 'bill' : 'bills'} still to come
                </Link>
              </dt>
              <dd>−{formatCurrency(s.billsDueTotal, currency)}</dd>
            </div>
            {s.savingsReserved > 0 && (
              <div>
                <dt>Savings still to put away</dt>
                <dd>−{formatCurrency(s.savingsReserved, currency)}</dd>
              </div>
            )}
          </dl>
        </>
      )}

      {alerts.length > 0 && !noIncome && (
        <ul className="sts-alerts">
          {alerts.map((a) => (
            <li key={a.key} className={`sts-alert sts-alert-${a.tone}`}>
              <strong>{a.title}.</strong> {a.body}
            </li>
          ))}
        </ul>
      )}

      {settings.paydayDay ? (
        <p className="sts-hint">
          Payday is the {ordinal(settings.paydayDay)} of each month.{' '}
          <Link to="/dashboard/bills#bills-payday">Change payday</Link>
        </p>
      ) : (
        <p className="sts-hint">
          This uses the calendar month. <Link to="/dashboard/bills#bills-payday">Set your payday</Link> to
          count to your real pay date.
        </p>
      )}
      <p className="sts-disclaimer">Information only, not financial advice.</p>
    </section>
  );
}
