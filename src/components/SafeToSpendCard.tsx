import { t } from '@/i18n/app';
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
import { computeSafeToSpend, isoDate, monthOf, payCycle, upcomingBills } from '@/lib/safe-to-spend';
import { useBankIncome } from '@/hooks/useBankIncome';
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
      setPayError(t("{name} was already marked paid.", { name: bill.name }));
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
    if (err) setPayError(t("Couldn't mark {name} paid: {v2}", { name: bill.name, v2: plainError(err) }));
  };

  // Extra money in from a linked bank this cycle (never salary) raises it.
  const cycleNow = payCycle(new Date(), settings.paydayDay);
  const bankIncome = useBankIncome(isoDate(cycleNow.start), isoDate(cycleNow.nextPayday));
  const s = useMemo(
    () =>
      computeSafeToSpend({
        today: new Date(),
        paydayDay: settings.paydayDay,
        income: income + bankIncome,
        savingsGoal,
        expenses,
        bills,
      }),
    [settings.paydayDay, income, bankIncome, savingsGoal, expenses, bills],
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
  const heading = t("Safe to spend until {v1}", { v1: settings.paydayDay ? t('payday, {date}', { date: payday }) : payday });
  const amount = `${s.safe < 0 ? '−' : ''}${formatCurrency(Math.abs(s.safe), currency)}`;
  const subline =
    s.status === 'short'
      ? t("You're {v1} short before payday.", { v1: formatCurrency(Math.abs(s.safe), currency) })
      : t("About {v1} a day · {daysLeft} {v3} left", { v1: formatCurrency(s.perDay, currency), daysLeft: s.cycle.daysLeft, v3: s.cycle.daysLeft === 1 ? t('day') : t('days') });

  if (noIncome) {
    return (
      <section className="sts-card sts-compact sts-empty" aria-labelledby="sts-title">
        <h2 id="sts-title" className="sts-label">
          {t("Safe to spend")}
        </h2>
        <p className="sts-empty-text">
          {t("Add your monthly income to see what's safe to spend.")}{' '}
          <Link to="/dashboard/account">{t("Add income")}</Link>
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
              <span className="sts-next-title">{t("Next bills")}</span>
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
              {lateCount} {lateCount === 1 ? t("bill") : t("bills")}{' '}{t("late")}
            </span>
          )}
          <span className="sts-more" aria-hidden="true">
            {t("Details")}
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
            <dt>{t("Income")}</dt>
            <dd>{formatCurrency(s.income - bankIncome, currency)}</dd>
          </div>
          {bankIncome > 0 && (
            <div>
              <dt>{t("Extra money in from your bank")}</dt>
              <dd>+{formatCurrency(bankIncome, currency)}</dd>
            </div>
          )}
          <div>
            <dt>{t("Spent so far")}</dt>
            <dd>{minus(s.spent)}{formatCurrency(s.spent, currency)}</dd>
          </div>
          <div>
            <dt>
              {s.billsDue.length} {s.billsDue.length === 1 ? t("bill") : t("bills")}{' '}{t("still to pay")}
            </dt>
            <dd>{minus(s.billsDueTotal)}{formatCurrency(s.billsDueTotal, currency)}</dd>
          </div>
          {s.savingsReserved > 0 && (
            <div>
              <dt>{t("Savings still to put away")}</dt>
              <dd>{minus(s.savingsReserved)}{formatCurrency(s.savingsReserved, currency)}</dd>
            </div>
          )}
          <div className="sts-sum-total">
            <dt>{t("Safe to spend")}</dt>
            <dd>{amount}</dd>
          </div>
        </dl>

        {alerts.length > 0 && (
          <section className="sts-attn" aria-labelledby="sts-attn-title">
            <h3 id="sts-attn-title" className="sts-attn-title">
              {t("Needs your attention")}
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
                      {payingId === a.bill.id ? t("Saving…") : t("Mark paid")}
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
            {t("+ Add cash spend")}
          </button>
          <Link to="/dashboard/bills" className="btn-link">
            {t("See all bills")}
          </Link>
        </div>

        <div className="sts-fine">
          <div className="sts-payday-row">
            <p>
              {settings.paydayDay
                ? t("Payday is the {v1} of each month.", { v1: ordinal(settings.paydayDay) })
                : t("This counts to the end of the month.")}
            </p>
            <Link to="/dashboard/bills#bills-payday" className="btn-link">
              {settings.paydayDay ? t("Change payday") : t("Set payday")}
            </Link>
          </div>
          <p>
            {lastBankSync
              ? t("Uses what you've logged and bank data from {v1}.", { v1: new Date(lastBankSync).toLocaleDateString(appLocale(), DATE_FMT) })
              : t("Uses only what you've logged.")}{' '}
            {t("Spending you haven't added isn't counted yet. Information only, not financial advice.")}
          </p>
        </div>
      </BottomSheet>
    </>
  );
}

/** "today", "tomorrow", "in 3 days", or a date once it's more than a week off. */
function whenText(inDays: number, date: Date): string {
  if (inDays <= 0) return t("today");
  if (inDays === 1) return t("tomorrow");
  if (inDays <= 7) return `in ${inDays} days`;
  return date.toLocaleDateString(appLocale(), DATE_FMT);
}

/** A minus sign before an amount taken off, but not before zero. */
function minus(n: number): string {
  return n > 0 ? '−' : '';
}
