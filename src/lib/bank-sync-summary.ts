import { t } from '@/i18n/app';

/** One plain message for what a bank link or Sync brought in. */
export function syncSummary(data: any): string {
  const counted = Number(data?.expenses_added || 0);
  const income = Number(data?.income_added || 0);
  const pending = Number(data?.pending_added || 0);
  const lines: string[] = [];
  if (counted === 1) lines.push(t('1 new payment was added to Expenses.'));
  else if (counted) lines.push(t('{n} new payments were added to Expenses.', { n: String(counted) }));
  if (income === 1) lines.push(t('1 payment into your account was added as income.'));
  else if (income) lines.push(t('{n} payments into your account were added as income.', { n: String(income) }));
  if (pending === 1) lines.push(t('1 older payment is waiting in Expenses for you to check.'));
  else if (pending) lines.push(t('{n} older payments are waiting in Expenses for you to check.', { n: String(pending) }));
  if (!lines.length) lines.push(t('No new payments since the last sync.'));
  if (data?.note) lines.push(t(data.note));
  return lines.join('\n\n');
}

