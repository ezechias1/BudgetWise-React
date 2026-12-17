// "Safe to spend": how much someone can spend between today and their next
// payday without missing a bill or their savings target.
//
//   safe = income this cycle
//        − already spent this cycle
//        − bills still due before payday (not yet marked paid)
//        − what's left of this cycle's savings target
//
// Everything here is plain functions on plain data so it can be checked
// without a browser or a database.

import type { Bill, Expense } from '@/types';

/** Local-date ISO string (YYYY-MM-DD). Never toISOString(): that's UTC. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function monthOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** The date `day` falls on in a given month, clamped to the month's end. */
export function dayInMonth(year: number, monthIndex: number, day: number): Date {
  // Normalise month overflow first (monthIndex 12 → next January).
  const first = new Date(year, monthIndex, 1);
  const y = first.getFullYear();
  const m = first.getMonth();
  return new Date(y, m, Math.min(Math.max(1, day), daysInMonth(y, m)));
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(a: Date, b: Date): number {
  // Round, not floor: a daylight-saving shift makes some days 23 or 25 hours.
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY_MS);
}

export interface PayCycle {
  /** First day of the current cycle (the last payday, inclusive). */
  start: Date;
  /** The next payday (exclusive end of this cycle). */
  nextPayday: Date;
  /** Days from today until the next payday, at least 1. */
  daysLeft: number;
}

/**
 * The pay cycle `today` sits in. With no payday set, the cycle is the
 * calendar month (payday on the 1st).
 */
export function payCycle(today: Date, paydayDay: number | null): PayCycle {
  const p = paydayDay ?? 1;
  const t = startOfDay(today);
  const thisMonths = dayInMonth(t.getFullYear(), t.getMonth(), p);
  let start: Date;
  let nextPayday: Date;
  if (t >= thisMonths) {
    start = thisMonths;
    nextPayday = dayInMonth(t.getFullYear(), t.getMonth() + 1, p);
  } else {
    start = dayInMonth(t.getFullYear(), t.getMonth() - 1, p);
    nextPayday = thisMonths;
  }
  return { start, nextPayday, daysLeft: Math.max(1, daysBetween(t, nextPayday)) };
}

export interface BillDue {
  bill: Bill;
  /** The date this bill goes off within the current cycle. */
  dueDate: Date;
  /** Whole days from today (0 = today). */
  inDays: number;
}

/**
 * The dates a bill goes off inside a pay cycle. A cycle runs payday to
 * payday, so it nearly always holds exactly one; at a month end with a
 * short month it can hold none.
 */
export function billDatesInCycle(bill: Bill, cycle: PayCycle): Date[] {
  const out: Date[] = [];
  for (const offset of [0, 1]) {
    const due = dayInMonth(cycle.start.getFullYear(), cycle.start.getMonth() + offset, bill.due_day);
    if (due >= cycle.start && due < cycle.nextPayday) out.push(due);
  }
  return out;
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * True when an expense named like the bill is already logged in this
 * cycle (for example "Rent" logged by hand, or by "Mark paid"). Its money
 * is already in "spent", so counting the bill again would take it off
 * twice.
 */
export function billLoggedInCycle(bill: Bill, cycle: PayCycle, expenses: Expense[]): boolean {
  const name = norm(bill.name);
  if (!name) return false;
  const from = isoDate(cycle.start);
  const to = isoDate(cycle.nextPayday);
  return expenses.some((e) => e.date >= from && e.date < to && norm(e.description) === name);
}

export type BillState =
  | { kind: 'paid'; date: Date; logged: boolean }
  | { kind: 'due'; date: Date; inDays: number }
  | { kind: 'none'; date: Date };

/**
 * Where one bill stands in this cycle: paid, still due (a negative inDays
 * means its date passed without it being marked paid), or not going off
 * before payday at all.
 */
export function billState(bill: Bill, cycle: PayCycle, today: Date, expenses: Expense[] = []): BillState {
  const t = startOfDay(today);
  const dates = billDatesInCycle(bill, cycle);
  if (dates.length === 0) return { kind: 'none', date: nextDueDate(bill, cycle.nextPayday) };
  const logged = billLoggedInCycle(bill, cycle, expenses);
  const unpaid = dates.filter((d) => bill.last_paid_month !== monthOf(d));
  if (unpaid.length === 0 || logged) return { kind: 'paid', date: dates[0], logged };
  return { kind: 'due', date: unpaid[0], inDays: daysBetween(t, unpaid[0]) };
}

/**
 * Bills that still go off before the next payday and haven't been marked
 * paid for that month (or logged as an expense with the same name this
 * cycle). A bill whose date passed without being marked paid is treated
 * as still owed and shows with inDays below 0.
 */
export function billsStillDue(
  bills: Bill[],
  cycle: PayCycle,
  today: Date,
  expenses: Expense[] = [],
): BillDue[] {
  const out: BillDue[] = [];
  for (const bill of bills) {
    const st = billState(bill, cycle, today, expenses);
    if (st.kind === 'due') out.push({ bill, dueDate: st.date, inDays: st.inDays });
  }
  return out.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

/** When a bill next goes off on or after today, ignoring whether it's paid. */
export function nextDueDate(bill: Bill, today: Date): Date {
  const t = startOfDay(today);
  const thisMonth = dayInMonth(t.getFullYear(), t.getMonth(), bill.due_day);
  return thisMonth >= t ? thisMonth : dayInMonth(t.getFullYear(), t.getMonth() + 1, bill.due_day);
}

export type SafeStatus = 'good' | 'low' | 'short';

export interface SafeToSpend {
  cycle: PayCycle;
  income: number;
  spent: number;
  savingsReserved: number;
  billsDue: BillDue[];
  billsDueTotal: number;
  safe: number;
  /** Per day until payday; 0 when nothing is safe to spend. */
  perDay: number;
  status: SafeStatus;
}

export interface SafeToSpendInput {
  today: Date;
  paydayDay: number | null;
  /** Monthly take-home income for the current mode. */
  income: number;
  /** Monthly savings target for the current mode. */
  savingsGoal: number;
  expenses: Expense[];
  bills: Bill[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeSafeToSpend(input: SafeToSpendInput): SafeToSpend {
  const cycle = payCycle(input.today, input.paydayDay);
  const from = isoDate(cycle.start);
  const to = isoDate(cycle.nextPayday);
  const inCycle = input.expenses.filter((e) => e.date >= from && e.date < to);
  const spent = round2(inCycle.reduce((s, e) => s + Number(e.amount), 0));
  const savedThisCycle = inCycle
    .filter((e) => e.category === 'Savings')
    .reduce((s, e) => s + Number(e.amount), 0);
  const savingsReserved = round2(Math.max(0, input.savingsGoal - savedThisCycle));
  const billsDue = billsStillDue(input.bills, cycle, input.today, input.expenses);
  const billsDueTotal = round2(billsDue.reduce((s, b) => s + Number(b.bill.amount), 0));
  const safe = round2(input.income - spent - billsDueTotal - savingsReserved);
  const perDay = safe > 0 ? Math.floor((safe / cycle.daysLeft) * 100) / 100 : 0;
  // "Low" once less than a tenth of the month's income is left to cover the
  // rest of the cycle. A rough line, easy to tune after the pilot.
  const status: SafeStatus = safe < 0 ? 'short' : safe < input.income * 0.1 ? 'low' : 'good';
  return {
    cycle,
    income: input.income,
    spent,
    savingsReserved,
    billsDue,
    billsDueTotal,
    safe,
    perDay,
    status,
  };
}

export interface UpcomingBill {
  bill: Bill;
  dueDate: Date;
  /** Whole days from today (0 = today). Never below 0 here. */
  inDays: number;
}

/**
 * The next few bills still to go off, soonest first, for the home block.
 * Late bills are left out because the block already flags them. A bill
 * already paid this cycle shows at its next date, so the list doesn't run
 * dry near the end of a cycle.
 */
export function upcomingBills(
  bills: Bill[],
  cycle: PayCycle,
  today: Date,
  expenses: Expense[] = [],
  limit = 3,
): UpcomingBill[] {
  const t = startOfDay(today);
  const out: UpcomingBill[] = [];
  for (const bill of bills) {
    if (!bill.due_day) continue;
    const st = billState(bill, cycle, t, expenses);
    let date: Date | null = null;
    if (st.kind === 'due') {
      if (st.inDays < 0) continue;
      date = st.date;
    } else if (st.kind === 'none') {
      date = st.date;
    } else {
      // Paid: the next time it goes off after this payment.
      const after = new Date(st.date.getFullYear(), st.date.getMonth(), st.date.getDate() + 1);
      date = nextDueDate(bill, after < t ? t : after);
      if (date < t) continue;
    }
    out.push({ bill, dueDate: date, inDays: daysBetween(t, date) });
  }
  return out
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.bill.name.localeCompare(b.bill.name))
    .slice(0, limit);
}
