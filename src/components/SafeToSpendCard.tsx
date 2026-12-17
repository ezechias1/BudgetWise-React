import { appLocale } from '@/lib/market';
import { plainError } from '@/lib/db';
import { ordinal } from './BillForm';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomSheet } from './BottomSheet';
import { useAuth } from '@/contexts/AuthContext';
import { useBills } from '@/hooks/useBills';
import { usePilotSettings } from '@/hooks/usePilotSettings';
import { useBillReminderDays } from '@/hooks/useBillReminderDays';
import { computeSafeToSpend, monthOf, upcomingBills } from '@/lib/safe-to-spend';
import { buildMoneyAlerts, notifyOncePerDay } from '@/lib/money-alerts';
import { formatCurrency, todayIso } from '@/lib/format';
import type { Bill, Expense, NewExpense } from '@/types';

interface Props {
  expenses: Expense[];
  income: number;
  savingsGoal: number;
  currency: string;
  onAddCash: () => void;
  /** Logs an expense through the page's own list, so "spent" updates at once. */
  onLogExpense?: (e: NewExpense) => Promise<{ error: string | null }>;
  /** When linked bank data last came in, if there is any. */
  lastBankSync?: string | null;
}

const DATE_FMT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/**
 * The pilot's home number: how much is safe to spend until payday after
 * bills still to come and this cycle's savings target.
 *
 * The home screen shows only the number in one calm block. Tapping it slides
 * up the details: how the number is worked out, bills that need attention
 * (with Mark paid), cash spending and the payday setting.
 */
export function SafeToSpendCard({ expenses, income, savingsGoal, currency, onAddCash, onLogExpense, lastBankSync }: Props) {
  const { user } = useAuth();
  const { settings } = usePilotSettings();
  const { bills, updateBill, claimPaid } = useBills();
  const { days: reminderDays } = useBillReminderDays();
  const [payingId, setPayingId] = useState<string | null>(null);
  const payingRef = useRef(false); // blocks a second fast tap before state updates
  const [payError, setPayError] = useState('');
  const [open, setOpen] = useState(false);

  // One tap from the heads-up: log the payment as an expense and mark the
  // bill paid for the date it was due, like "Mark paid" on the Bills page.
  const markPaid = async (bill: Bill, due: Date) => {
    if (payingRef.current || !onLogExpense) return;
    payingRef.current = true;
    setPayingId(bill.id);
    setPayError('');
    // Claim it first: if someone else in the family marked it paid a moment
    // ago, nothing more is logged, so the payment isn't counted twice.
    const claim = await claimPaid(bill.id, monthOf(due));
    let err = claim.error;
    if (!err && !claim.claimed) {
      setPayError(`${bill.name} was already marked paid.`);
    } else if (!err) {
      const logged = await onLogExpense({
        amount: Number(bill.amount),
        category: bill.category,
        description: bill.name,
        date: todayIso(),
        recurring: 'no',
      });
      if (logged.error) {
        err = logged.error;
        await updateBill(bill.id, { last_paid_month: claim.previous });
      }
    }
    payingRef.current = false;
    setPayingId(null);
    if (err) setPayError(`Couldn't mark ${bill.name} paid: ${plainError(err)}`);
  };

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
  const alerts = useMemo(() => buildMoneyAlerts(s, currency, reminderDays), [s, currency, reminderDays]);
  const nextBills = useMemo(
    () => upcomingBills(bills, s.cycle, new Date(), expenses, 3),
    [bills, s.cycle, expenses],
  );

  useEffect(() => {
    if (!user || alerts.length === 0) return;
    void notifyOncePerDay(user.id, alerts);
  }, [user, alerts]);

  const payday = s.cycle.nextPayday.toLocaleDateString(appLocale(), DATE_FMT);
  const noIncome = income <= 0;
  const lateCount = s.billsDue.filter((d) => d.inDays < 0).length;
  const heading = `Safe to spend until ${settings.paydayDay ? `payday, ${payday}` : payday}`;
  const amount = `${s.safe < 0 ? '−' : ''}${formatCurrency(Math.abs(s.safe), currency)}`;
  const subline =
    s.status === 'short'
      ? `You're ${formatCurrency(Math.abs(s.safe), currency)} short before payday.`
      : `About ${formatCurrency(s.perDay, currency)} a day · ${s.cycle.daysLeft} ${s.cycle.daysLeft === 1 ? 'day' : 'days'} left`;

  if (noIncome) {
    return (
      <section className="sts-card sts-compact sts-empty" aria-labelledby="sts-title">
        <h2 id="sts-title" className="sts-label">
          Safe to spend
        </h2>
        <p className="sts-empty-text">
          Add your monthly income to see what's safe to spend.{' '}
          <Link to="/dashboard/account">Add income</Link>
        </p>
      </section>
    );
  }

  return (
    <>
      <section className={`sts-card sts-compact sts-${s.status}`}>
        <button
          type="button"
          className="sts-open"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <span className="sts-label" id="sts-title">
            {heading}
          </span>
          <span className="sts-amount">{amount}</span>
          <span className="sts-sub">{subline}</span>
          {nextBills.length > 0 && (
            <span className="sts-next">
              <span className="sts-next-title">Next bills</span>
              {nextBills.map((b) => (
                <span key={b.bill.id} className="sts-next-row">
                  <span className="sts-next-name">{b.bill.name}</span>
                  <span className="sts-next-meta">
                    {formatCurrency(Number(b.bill.amount), currency)} · {whenText(b.inDays, b.dueDate)}
                  </span>
                </span>
              ))}
            </span>
          )}
          {lateCount > 0 && (
            <span className="sts-flag">
              <span className="sts-flag-dot" aria-hidden="true" />
              {lateCount} {lateCount === 1 ? 'bill' : 'bills'} late
            </span>
          )}
          <span className="sts-more" aria-hidden="true">
            Details
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </span>
        </button>
      </section>

      <BottomSheet open={open} onClose={() => setOpen(false)} title={heading} className={`sts-sheet sts-${s.status}`}>
        <p className="sts-sheet-amount">{amount}</p>
        <p className="sts-sheet-sub">{subline}</p>

        <dl className="sts-sum">
          <div>
            <dt>Income</dt>
            <dd>{formatCurrency(s.income, currency)}</dd>
          </div>
          <div>
            <dt>Spent so far</dt>
            <dd>{minus(s.spent)}{formatCurrency(s.spent, currency)}</dd>
          </div>
          <div>
            <dt>
              {s.billsDue.length} {s.billsDue.length === 1 ? 'bill' : 'bills'} still to pay
            </dt>
            <dd>{minus(s.billsDueTotal)}{formatCurrency(s.billsDueTotal, currency)}</dd>
          </div>
          {s.savingsReserved > 0 && (
            <div>
              <dt>Savings still to put away</dt>
              <dd>{minus(s.savingsReserved)}{formatCurrency(s.savingsReserved, currency)}</dd>
            </div>
          )}
          <div className="sts-sum-total">
            <dt>Safe to spend</dt>
            <dd>{amount}</dd>
          </div>
        </dl>

        {alerts.length > 0 && (
          <section className="sts-attn" aria-labelledby="sts-attn-title">
            <h3 id="sts-attn-title" className="sts-attn-title">
              Needs your attention
            </h3>
            <ul className="sts-attn-list">
              {alerts.map((a) => (
                <li key={a.key} className={`sts-attn-item is-${a.tone}`}>
                  <div className="sts-attn-text">
                    <strong>{a.title}</strong>
                    <span>{a.body}</span>
                  </div>
                  {a.bill && a.dueDate && onLogExpense && (
                    <button
                      type="button"
                      className="sts-alert-btn"
                      disabled={payingId !== null}
                      onClick={() => void markPaid(a.bill!, a.dueDate!)}
                    >
                      {payingId === a.bill.id ? 'Saving…' : 'Mark paid'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {payError && (
          <p className="auth-error" role="alert">
            {payError}
          </p>
        )}

        <div className="sts-sheet-actions">
          <button
            type="button"
            className="sts-cash"
            onClick={() => {
              setOpen(false);
              onAddCash();
            }}
          >
            + Add cash spend
          </button>
          <Link to="/dashboard/bills" className="btn-link">
            See all bills
          </Link>
        </div>

        <div className="sts-fine">
          <div className="sts-payday-row">
            <p>
              {settings.paydayDay
                ? `Payday is the ${ordinal(settings.paydayDay)} of each month.`
                : 'This counts to the end of the month.'}
            </p>
            <Link to="/dashboard/bills#bills-payday" className="btn-link">
              {settings.paydayDay ? 'Change payday' : 'Set payday'}
            </Link>
          </div>
          <p>
            {lastBankSync
              ? `Uses what you've logged and bank data from ${new Date(lastBankSync).toLocaleDateString(appLocale(), DATE_FMT)}.`
              : "Uses only what you've logged."}{' '}
            Spending you haven't added isn't counted yet. Information only, not financial advice.
          </p>
        </div>
      </BottomSheet>
    </>
  );
}

/** "today", "tomorrow", "in 3 days", or a date once it's more than a week off. */
function whenText(inDays: number, date: Date): string {
  if (inDays <= 0) return 'today';
  if (inDays === 1) return 'tomorrow';
  if (inDays <= 7) return `in ${inDays} days`;
  return date.toLocaleDateString(appLocale(), DATE_FMT);
}

/** A minus sign before an amount taken off, but not before zero. */
function minus(n: number): string {
  return n > 0 ? '−' : '';
}
