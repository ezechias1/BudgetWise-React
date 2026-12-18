// Overspend and bill-due alerts.
//
// For the pilot these run on the device: when the app opens, the
// safe-to-spend card works out what's worth a heads-up and, if the person
// has already allowed notifications, shows each one at most once a day.
// The same messages also show inside the card itself, so nobody misses
// them for having said no to notifications.
//
// Alerts that arrive while the app is closed need a scheduled server job
// that sends web push; that is a later step and reuses this wording.

import { t } from '@/i18n/app';
import { appLocale } from '@/lib/market';
import { swReadyOrNull } from './push-subscription';
import { formatCurrency } from './format';
import type { SafeToSpend } from './safe-to-spend';
import type { Bill } from '@/types';

export interface MoneyAlert {
  /** Stable id: the same alert is never shown twice on one day. */
  key: string;
  tone: 'warn' | 'danger';
  title: string;
  body: string;
  /** For a bill alert: the bill and the payment it's about, for one-tap "Mark paid". */
  bill?: Bill;
  dueDate?: Date;
}

const DATE_FMT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/**
 * reminderDays is the person's choice (1, 2 or 3): a bill shows up here
 * that many days ahead, the same as the phone reminder.
 */
export function buildMoneyAlerts(s: SafeToSpend, currency: string, reminderDays = 2): MoneyAlert[] {
  const alerts: MoneyAlert[] = [];
  if (s.status === 'short') {
    alerts.push({
      key: 'short',
      tone: 'danger',
      title: t("You're {v1} short before payday", { v1: formatCurrency(Math.abs(s.safe), currency) }),
      body: t("Your bills and savings target add up to more than is left this cycle."),
    });
  }
  for (const d of s.billsDue) {
    const when =
      d.inDays < 0
        ? `was due ${d.dueDate.toLocaleDateString(appLocale(), DATE_FMT)}`
        : d.inDays === 0
          ? 'is due today'
          : d.inDays === 1
            ? 'is due tomorrow'
            : d.inDays <= reminderDays
              ? `is due in ${d.inDays} days`
              : null;
    if (!when) continue;
    alerts.push({
      key: `bill-${d.bill.id}-${d.dueDate.getMonth()}`,
      tone: d.inDays < 0 ? 'danger' : 'warn',
      title: `${d.bill.name} ${when}`,
      body:
        d.inDays < 0
          ? t("{v1}. Mark it paid once it has gone off.", { v1: formatCurrency(d.bill.amount, currency) })
          : t("{v1} goes off soon.", { v1: formatCurrency(d.bill.amount, currency) }),
      bill: d.bill,
      dueDate: d.dueDate,
    });
  }
  return alerts;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Shows each alert as a phone/desktop notification at most once a day. */
export async function notifyOncePerDay(userId: string, alerts: MoneyAlert[]): Promise<void> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await swReadyOrNull();
  for (const a of alerts) {
    const seenKey = `bw_alert_${userId}_${a.key}_${todayKey()}`;
    try {
      if (localStorage.getItem(seenKey)) continue;
      localStorage.setItem(seenKey, '1');
    } catch {
      continue; // can't remember it, so don't risk repeating it
    }
    try {
      if (reg) {
        await reg.showNotification(a.title, {
          body: a.body,
          icon: '/icons/icon-192.png',
          tag: `bw-${a.key}`,
          data: '/dashboard/bills', // sw.js opens notification.data as the URL
        });
      } else {
        new Notification(a.title, { body: a.body, icon: '/icons/icon-192.png' });
      }
    } catch (err) {
      console.warn('[money alerts] notification failed', err);
    }
  }
}
