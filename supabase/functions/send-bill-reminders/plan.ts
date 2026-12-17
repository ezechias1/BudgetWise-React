// Pure planning for bill reminders: no network, no database. Given today's
// date in South Africa and a person's bills, settings and recent expenses,
// it says which reminders are due right now. Kept apart from index.ts so it
// can be checked on its own.
//
// The rules (from the pilot brief):
// - "before": N days before a bill is due (N = 1, 2 or 3, default 2),
//   unless the bill is already paid for that month.
// - "due_day": on the due day itself, once, if it still isn't paid.
// "Paid" means the same thing as on the Safe to spend card: marked paid
// for that month, or an expense with the bill's name logged in the pay
// cycle the due date falls in.

export type Kind = 'before' | 'due_day';

export interface PlanBill {
  id: string;
  user_id: string;
  account_mode: string;
  name: string;
  amount: number;
  due_day: number;
  last_paid_month: string | null;
  /** Set on Family bills shared with a household. */
  group_id?: string | null;
}

export interface PlanSettings {
  paydayDay: number | null;
  reminderDays: number;
  currency: string;
}

export interface PlanExpense {
  account_mode: string;
  description: string | null;
  date: string; // YYYY-MM-DD
}

export interface Reminder {
  billId: string;
  userId: string;
  kind: Kind;
  dueDate: string; // YYYY-MM-DD
  title: string;
  body: string;
  /** Matches the in-app alert's tag, so the phone shows one, not two. */
  tag: string;
}

/** Midnight UTC on a calendar day; all maths here is on whole days. */
type Day = Date;

const DAY_MS = 86_400_000;

export function day(y: number, monthIndex: number, d: number): Day {
  return new Date(Date.UTC(y, monthIndex, d));
}

function daysInMonth(y: number, monthIndex: number): number {
  return new Date(Date.UTC(y, monthIndex + 1, 0)).getUTCDate();
}

/** `d` in a month, clamped to its last day (the 31st in February is the 28th or 29th). */
export function dayInMonth(y: number, monthIndex: number, d: number): Day {
  const first = new Date(Date.UTC(y, monthIndex, 1));
  const yy = first.getUTCFullYear();
  const mm = first.getUTCMonth();
  return day(yy, mm, Math.min(Math.max(1, d), daysInMonth(yy, mm)));
}

export function iso(d: Day): string {
  return d.toISOString().slice(0, 10);
}

function monthOf(d: Day): string {
  return iso(d).slice(0, 7);
}

function between(a: Day, b: Day): number {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

/** Today's calendar date in South Africa, whatever the server's clock zone. */
export function todayInSA(now: Date = new Date()): Day {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now); // YYYY-MM-DD
  const [y, m, d] = parts.split('-').map(Number);
  return day(y, m - 1, d);
}

/** The pay cycle a day sits in: [start, nextPayday). No payday = calendar month. */
export function cycleOf(d: Day, paydayDay: number | null): { start: Day; end: Day } {
  const p = paydayDay ?? 1;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const thisMonths = dayInMonth(y, m, p);
  return d >= thisMonths
    ? { start: thisMonths, end: dayInMonth(y, m + 1, p) }
    : { start: dayInMonth(y, m - 1, p), end: thisMonths };
}

/** The bill's next due date on or after `today`. */
export function nextDue(bill: PlanBill, today: Day): Day {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const thisMonth = dayInMonth(y, m, bill.due_day);
  return thisMonth >= today ? thisMonth : dayInMonth(y, m + 1, bill.due_day);
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function isPaid(bill: PlanBill, due: Day, settings: PlanSettings, expenses: PlanExpense[]): boolean {
  if (bill.last_paid_month === monthOf(due)) return true;
  const name = norm(bill.name);
  if (!name) return false;
  const { start, end } = cycleOf(due, settings.paydayDay);
  const from = iso(start);
  const to = iso(end);
  const logged = expenses.filter(
    (e) => e.account_mode === bill.account_mode && e.date >= from && e.date < to && norm(e.description) === name,
  ).length;
  // A short month can put two of this bill's dates in one pay cycle
  // (payday on the 31st, bill on the 30th: 28 Feb and 30 Mar). Each logged
  // payment covers one date, in order, so paying the first doesn't count
  // as paying the second.
  let needed = 0;
  let marked = 0;
  for (const offset of [0, 1]) {
    const d = dayInMonth(start.getUTCFullYear(), start.getUTCMonth() + offset, bill.due_day);
    if (d >= start && d < end && d <= due) {
      needed++;
      if (bill.last_paid_month === monthOf(d)) marked++;
    }
  }
  return Math.max(logged, marked) >= Math.max(1, needed);
}

// Everyday names read better lower-case after "your" ("your rent"); a
// brand or anything unusual stays exactly as the person typed it.
const COMMON = new Set([
  'rent', 'wifi', 'wi-fi', 'internet', 'fibre', 'fiber', 'electricity', 'water', 'water and lights',
  'lights', 'insurance', 'car insurance', 'medical aid', 'phone', 'cellphone', 'phone contract',
  'gym', 'school fees', 'bond', 'car payment', 'levy', 'levies', 'rates', 'loan', 'savings',
  'tithe', 'debit order', 'transport', 'taxi', 'groceries',
]);

function billWords(name: string): string {
  const n = name.trim();
  const low = n.toLowerCase();
  if (low === 'wifi' || low === 'wi-fi') return 'your Wi-Fi';
  return COMMON.has(low) ? `your ${low}` : n;
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Same look as the app ("R6,500.00"): symbol, then the number with commas.
const SYMBOLS: Record<string, string> = { ZAR: 'R', USD: '$', EUR: '€', GBP: '£', NGN: '₦', KES: 'KSh', BWP: 'P', NAD: 'N$' };

export function money(amount: number, currency: string): string {
  const code = (currency || 'ZAR').toUpperCase();
  const num = Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${SYMBOLS[code] ?? `${code} `}${num}`;
}

function dateWords(d: Day): string {
  // "Sun 20 Dec"
  const wd = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(d);
  const dm = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(d);
  return `${wd} ${dm}`;
}

export function planReminders(
  today: Day,
  bills: PlanBill[],
  settings: PlanSettings,
  expenses: PlanExpense[],
  /** Who gets the alert. Family bills go to every member of the household,
   *  so this can differ from the person who added the bill. */
  recipientId?: string,
): Reminder[] {
  const n = [1, 2, 3].includes(settings.reminderDays) ? settings.reminderDays : 2;
  const out: Reminder[] = [];
  for (const bill of bills) {
    if (!bill.due_day || !bill.name?.trim()) continue;
    const due = nextDue(bill, today);
    const inDays = between(today, due);
    const what = billWords(bill.name);
    const amount = money(Number(bill.amount), settings.currency);
    const tag = `bw-bill-${bill.id}-${due.getUTCMonth()}`;
    if (inDays === n && !isPaid(bill, due, settings, expenses)) {
      out.push({
        billId: bill.id,
        userId: recipientId ?? bill.user_id,
        kind: 'before',
        dueDate: iso(due),
        title: n === 1 ? `${capital(what)} is due tomorrow` : `${n} days until ${what} is due`,
        body: `${amount} on ${dateWords(due)}.`,
        tag,
      });
    } else if (inDays === 0 && !isPaid(bill, due, settings, expenses)) {
      out.push({
        billId: bill.id,
        userId: recipientId ?? bill.user_id,
        kind: 'due_day',
        dueDate: iso(due),
        title: `${capital(what)} is due today`,
        body: `${amount}. It isn't marked paid yet. Tap to mark it paid once it has gone off.`,
        tag,
      });
    }
  }
  return out;
}
