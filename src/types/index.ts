// Shared types for the BudgetWise React app.
// These mirror the shapes used by the vanilla app so queries are compatible.

export type Mode = 'personal' | 'business' | 'family';
export type Theme = 'dark' | 'light';

export interface UserSettings {
  user_id: string;
  currency: string;
  monthly_income: number;
  monthly_savings_goal: number;
  account_type: Mode;
  is_pro: boolean;
  subscription_end: string | null;
  has_paid: boolean;
  country: string | null;
  full_name: string | null;
  company_name: string | null;
  family_name: string | null;
  automations: Record<string, unknown> | null;
  created_at: string;
}

export interface Expense {
  id: string;
  user_id: string;
  amount: number;
  category: string;
  description: string;
  date: string; // ISO date (YYYY-MM-DD)
  recurring: 'no' | 'weekly' | 'monthly';
  account_mode: Mode;
  group_id: string | null;
  trip_id: string | null;
  /** null = needs review; only meaningful for expenses tagged to a trip. */
  business_expense: boolean | null;
  created_at: string;
  /** How this row got here. Defaults to 'manual' for anything hand-entered. */
  source: ExpenseSource;
  /**
   * Whether this row counts in the ledger. Imported rows arrive 'pending'
   * and are excluded from totals/charts until confirmed — see useExpenses.
   */
  review_status: ExpenseReviewStatus;
  /** Provider transaction id, unique per user. Null for anything not imported. */
  external_id: string | null;
  /** Which linked bank account this came from, if any. */
  linked_account_id: string | null;
}

export type ExpenseSource =
  | 'manual'
  | 'csv'
  | 'mono'
  | 'alert'
  | 'stokvel' | 'plaid' | 'saltedge' | 'banklink';

export type ExpenseReviewStatus = 'pending' | 'confirmed' | 'dismissed';

/** Trips are scoped to Personal and Family modes only — no Business trips. */
export type TripMode = 'personal' | 'family';

export interface Trip {
  id: string;
  user_id: string;
  name: string;
  start_date: string; // ISO date (YYYY-MM-DD)
  end_date: string; // ISO date (YYYY-MM-DD)
  account_mode: TripMode;
  group_id: string | null;
  created_at: string;
}

export interface NewTrip {
  name: string;
  start_date: string;
  end_date: string;
}

export interface NewExpense {
  amount: number;
  category: string;
  description: string;
  date: string;
  recurring: 'no' | 'weekly' | 'monthly';
}

export interface SavingsGoal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  saved_amount: number;
  monthly_contribution: number;
  deadline: string | null;
  account_mode: Mode;
  created_at: string;
}

export interface NewSavingsGoal {
  name: string;
  target_amount: number;
  monthly_contribution: number;
  deadline: string | null;
}

/**
 * A regular bill (rent, debit order, loan, subscription) with the day of
 * the month it goes off. Used by the Bills page and the safe-to-spend sum.
 */
export interface Bill {
  id: string;
  user_id: string;
  account_mode: Mode;
  name: string;
  amount: number;
  /** 1–31. A day past the month's end means the month's last day. */
  due_day: number;
  category: string;
  /** 'YYYY-MM' of the last month this bill was marked paid, or null. */
  last_paid_month: string | null;
  /** The family group a Family bill is shared with, or null. */
  group_id?: string | null;
  created_at: string;
}

export interface NewBill {
  name: string;
  amount: number;
  due_day: number;
  category: string;
}
