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
 * Bills that still go off before the next payday and haven't been marked
 * paid for that month. A bill due earlier in the cycle that was never
 * marked paid is treated as still owed (its date has passed but the money
 * hasn't been recorded), so it shows with inDays below 0.
 */
export function billsStillDue(bills: Bill[], cycle: PayCycle, today: Date): BillDue[] {
  const t = startOfDay(today);
  const out: BillDue[] = [];
  for (const bill of bills) {
    // A cycle spans at most two calendar months; check both occurrences.
    const candidates = [
      dayInMonth(cycle.start.getFullYear(), cycle.start.getMonth(), bill.due_day),
      dayInMonth(cycle.start.getFullYear(), cycle.start.getMonth() + 1, bill.due_day),
    ];
    for (const due of candidates) {
      if (due < cycle.start || due >= cycle.nextPayday) continue;
      if (bill.last_paid_month === monthOf(due)) continue;
      out.push({ bill, dueDate: due, inDays: daysBetween(t, due) });
    }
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
  const billsDue = billsStillDue(input.bills, cycle, input.today);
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
