/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * PREVIEW SANDBOX ONLY. NEVER MERGE THIS BRANCH.
 *
 * Stands in for Supabase so the Night design can be looked at on a phone
 * preview without real keys or a real account. Everything here is made-up
 * example data; no network call reaches a database. Writes are no-ops.
 */
const USER = {
  id: 'demo-user',
  email: 'demo@example.com',
  user_metadata: { full_name: 'Demo User' },
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-01-01T00:00:00Z',
};
// Add ?signedout to the address to see the sign-in page instead.
const SIGNED_OUT = typeof window !== 'undefined' && /[?&]signedout/.test(window.location.search);
const SESSION = { access_token: 'demo', refresh_token: 'demo', expires_in: 3600, token_type: 'bearer', user: USER };

const now = new Date();
const ym = (m: number) => {
  const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const day = (m: number, d: number) => `${ym(m)}-${String(Math.min(d, 28)).padStart(2, '0')}`;
const today = now.getDate();

const rows: [number, number, number, string, string][] = [
  // [monthsAgo, day, amount, category, description]
  [0, today, 184.5, 'Food', 'Woolworths groceries'],
  [0, today - 1, 62, 'Transport', 'Uber to work'],
  [0, today - 2, 449, 'Utilities', 'Fibre internet'],
  [0, today - 3, 129.9, 'Entertainment', 'Streaming'],
  [0, Math.max(1, today - 5), 2350, 'Utilities', 'Electricity prepaid'],
  [0, Math.max(1, today - 6), 312.4, 'Food', 'Checkers'],
  [0, Math.max(1, today - 8), 780, 'Transport', 'Petrol'],
  [0, 1, 7500, 'Housing', 'Rent'],
  [1, 3, 7500, 'Housing', 'Rent'],
  [1, 9, 2140, 'Food', 'Groceries'],
  [1, 14, 1650, 'Transport', 'Petrol and taxis'],
  [1, 20, 2900, 'Utilities', 'Electricity and fibre'],
  [1, 24, 860, 'Entertainment', 'Weekend out'],
  [2, 2, 7500, 'Housing', 'Rent'],
  [2, 12, 2480, 'Food', 'Groceries'],
  [2, 18, 1320, 'Transport', 'Petrol'],
  [2, 22, 2710, 'Utilities', 'Electricity and fibre'],
  [3, 2, 7200, 'Housing', 'Rent'],
  [3, 15, 2300, 'Food', 'Groceries'],
  [3, 21, 2600, 'Utilities', 'Electricity and water'],
  [4, 2, 7200, 'Housing', 'Rent'],
  [4, 16, 2550, 'Food', 'Groceries'],
  [5, 2, 7200, 'Housing', 'Rent'],
  [5, 17, 2050, 'Food', 'Groceries'],
];
const EXPENSES = rows.map(([m, d, amount, category, description], i) => ({
  id: `e${i}`, user_id: USER.id, amount, category, description,
  date: day(m, d), recurring: 'no', account_mode: 'personal', group_id: null,
  trip_id: null, business_expense: null, created_at: `${day(m, d)}T09:00:00Z`,
  source: 'manual', review_status: 'confirmed',
}));

const TABLES: Record<string, any[]> = {
  expenses: EXPENSES,
  user_settings: [{
    user_id: USER.id, currency: 'ZAR', avatar_url: null, is_pro: false,
    company_name: null, family_name: null, income: 24000, savings_goal: 3000,
    biz_income: 0, biz_savings_goal: 0, fam_income: 0, fam_savings_goal: 0,
  }],
  savings_goals: [
    { id: 'g1', user_id: USER.id, name: 'Emergency fund', target_amount: 20000, saved_amount: 8600, monthly_contribution: 1500, deadline: null, account_mode: 'personal', created_at: '2026-06-01T00:00:00Z' },
    { id: 'g2', user_id: USER.id, name: 'December trip', target_amount: 9000, saved_amount: 6750, monthly_contribution: 1200, deadline: null, account_mode: 'personal', created_at: '2026-06-01T00:00:00Z' },
  ],
};

function query(table: string) {
  let data: any = TABLES[table] ?? [];
  let single = false;
  const q: any = {};
  const chain = () => q;
  for (const k of ['select', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'is', 'or', 'not', 'like', 'ilike', 'order', 'limit', 'range', 'filter', 'match', 'contains', 'overlaps', 'textSearch', 'returns'])
    q[k] = chain;
  for (const k of ['insert', 'update', 'upsert', 'delete']) q[k] = () => { data = null; return q; };
  q.single = () => { single = true; return q; };
  q.maybeSingle = () => { single = true; return q; };
  q.abortSignal = chain;
  q.then = (res: any, rej: any) => {
    const out = single ? (Array.isArray(data) ? data[0] ?? null : data) : data;
    return Promise.resolve({ data: out, error: null, count: Array.isArray(data) ? data.length : 0, status: 200 }).then(res, rej);
  };
  return q;
}

const ok = (data: any = null) => Promise.resolve({ data, error: null });

import type { SupabaseClient } from '@supabase/supabase-js';
const mock: any = {
  auth: {
    getSession: () => ok({ session: SIGNED_OUT ? null : SESSION }),
    getUser: () => ok({ user: SIGNED_OUT ? null : USER }),
    onAuthStateChange: (cb: any) => {
      if (!SIGNED_OUT) setTimeout(() => cb('SIGNED_IN', SESSION), 0);
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signInWithPassword: () => ok({ session: SESSION, user: USER }),
    signInWithOAuth: () => ok(),
    signUp: () => ok({ user: USER, session: SESSION }),
    signOut: () => Promise.resolve({ error: null }),
    resetPasswordForEmail: () => ok(),
    updateUser: () => ok({ user: USER }),
  },
  from: (t: string) => query(t),
  rpc: () => ok(null),
  functions: { invoke: () => ok(null) },
  storage: { from: () => ({ upload: () => ok(), getPublicUrl: () => ({ data: { publicUrl: '' } }), remove: () => ok() }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  removeChannel: () => {},
};
export const supabase = mock as SupabaseClient;
