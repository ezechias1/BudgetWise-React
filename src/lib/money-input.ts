import { t } from '@/i18n/app';
// Reading money typed by a person.
//
// Fields use type="text" with a decimal keypad rather than type="number":
// a number field hands the app an empty string when the browser can't read
// what was typed (for example "1e309" or "12,50" in some browsers), so a
// typo was silently ignored instead of being pointed out.

/** Bigger than any real monthly bill, income or goal in the pilot. */
export const MAX_AMOUNT = 99_999_999.99;

/**
 * "18 000", "18000.50", "18,000.50" and "12,50" all read as numbers.
 * Returns null when the text isn't a plain amount.
 */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/^R\s*/i, '').replace(/[\s ]/g, '');
  if (!s) return null;
  if (s.includes(',') && !s.includes('.') && /,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** An error sentence for an amount field, or '' when it's fine. */
export function amountProblem(raw: string, opts: { allowZero?: boolean } = {}): string {
  const n = parseAmount(raw);
  if (n === null) return t('Enter an amount as a number, like 1500 or 1500.50.');
  if (n === 0 && !opts.allowZero) return t('Enter an amount above zero.');
  if (n > MAX_AMOUNT) return t('That amount looks too big. Check it and try again.');
  return '';
}
