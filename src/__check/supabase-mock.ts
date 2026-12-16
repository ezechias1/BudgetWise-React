// Temporary visual-check harness: fake Supabase with sample data. Never merge.
const today = new Date();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (n: number) => { const d = new Date(today); d.setDate(d.getDate() - n); return iso(d); };
const uid = '00000000-0000-0000-0000-000000000001';
const cats = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Health'];
const expenses = Array.from({ length: 24 }, (_, i) => ({
  id: 'e' + i, user_id: uid, amount: [120, 85, 430, 999, 60, 250][i % 6] + i * 7,
  category: cats[i % 6], description: ['Checkers', 'Uber', 'Takealot', 'Electricity', 'Netflix', 'Clicks'][i % 6],
  date: day(i * 4), recurring: 'no', account_mode: 'personal', group_id: null, trip_id: null,
  business_expense: null, created_at: day(i * 4) + 'T10:00:00Z', source: 'manual', review_status: 'confirmed',
  external_id: null, linked_account_id: null,
}));
const tables: Record<string, any[]> = {
  expenses,
  user_settings: [{ user_id: uid, currency: 'ZAR', monthly_income: 18000, monthly_savings_goal: 3000, account_type: 'personal',
    is_pro: true, subscription_end: '2030-01-01', has_paid: true, country: 'ZA', full_name: 'Test User', company_name: null,
    family_name: null, automations: {}, created_at: '2026-01-01T00:00:00Z', onboarding_complete: true, tour_completed: true }],
  savings_goals: [{ id: 'g1', user_id: uid, name: 'Emergency fund', target_amount: 20000, current_amount: 8200, deadline: '2027-06-01', created_at: '2026-01-01' }],
};
function builder(table: string) {
  let single = false; let rows = tables[table] ?? [];
  const q: any = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === 'then') {
        const res = single ? { data: rows[0] ?? null, error: null } : { data: rows, error: null, count: rows.length };
        return (ok: any, bad: any) => Promise.resolve(res).then(ok, bad);
      }
      if (prop === 'single' || prop === 'maybeSingle') return () => { single = true; return q; };
      if (prop === 'insert' || prop === 'update' || prop === 'upsert' || prop === 'delete') return () => { rows = []; return q; };
      return () => q;
    },
  });
  return q;
}
const session = {
  access_token: 'x', refresh_token: 'x', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer',
  user: { id: uid, email: 'test@example.com', user_metadata: { full_name: 'Test User' }, app_metadata: {}, aud: 'authenticated', created_at: '2026-01-01' },
};
const channel: any = { on: () => channel, subscribe: () => channel, unsubscribe: () => {} };
export const supabase: any = {
  from: builder,
  rpc: () => builder('__rpc'),
  functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => channel,
  removeChannel: () => {},
  storage: { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: '' } }), createSignedUrl: async () => ({ data: null, error: null }) }) },
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user: session.user }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    signOut: async () => ({ error: null }),
  },
};
export default supabase;
