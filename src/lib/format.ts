// Currency + date helpers ported from js/app.js so formatting stays
// identical between the vanilla app and the React port.

import { CURRENCY_INFO } from './currencies';
import { appLocale, isSouthAfrica } from './market';

/** Matches `getCurrencySymbol()` in js/app.js. */
export function getCurrencySymbol(currency: string): string {
  if (!isSouthAfrica()) {
    // Country test copy: the symbol people there expect ("$" in Canada).
    try {
      const part = new Intl.NumberFormat(appLocale(), { style: 'currency', currency })
        .formatToParts(0)
        .find((p) => p.type === 'currency');
      if (part) return part.value;
    } catch {
      // Unknown code: fall through to the table.
    }
  }
  return CURRENCY_INFO[currency]?.symbol ?? `${currency} `;
}

/** Matches `fmt()` in js/app.js line 2191. */
export function formatCurrency(amount: number, currency: string): string {
  if (!isSouthAfrica()) {
    // Country test copy: local style, e.g. $1,234.56 (US), 1 234,56 $ (French
    // Canada), 1.234,56 € (Germany). South Africa keeps the original below.
    try {
      return new Intl.NumberFormat(appLocale(), {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number(amount));
    } catch {
      // Unknown code: fall through.
    }
  }
  return (
    getCurrencySymbol(currency) +
    Number(amount).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/** ISO date for an `<input type="date">` default value.
 *  AUDIT Imp #12: compute from local year/month/day. `toISOString()` uses
 *  UTC, which rolls over to "tomorrow" after 22:00 SA time and silently
 *  mis-dates any expense added late in the evening.
 */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Month key used by the vanilla app for filtering, e.g. "2026-04". */
export function monthKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Totals in more than one currency, e.g. "$1,200.00 · €300.00".
 *  A total with no currency ('') uses the person's own currency. */
export function formatTotals(totals: { currency: string; total: number }[], fallback: string): string {
  if (!totals.length) return formatCurrency(0, fallback);
  const merged = new Map<string, number>();
  for (const { currency, total } of totals) {
    const c = currency || fallback;
    merged.set(c, (merged.get(c) || 0) + total);
  }
  return [...merged].map(([c, n]) => formatCurrency(n, c)).join(' · ');
}
