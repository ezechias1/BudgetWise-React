/**
 * Demo mode (TEST COPY only, never in the live app).
 *
 * Opens BudgetWise as a made-up person with made-up money for the country
 * picked in the test switch, so every page can be tried without an account
 * or a password. The demo person's data lives only in this browser; the
 * real database is never contacted while demo mode is on.
 *
 * Turn it on with the switch in the corner, or by opening the test copy
 * with ?demo=1 in the address. Signing out turns it off.
 */
import { MARKET_SWITCH_ENABLED, getLang, getMarket, getMarketInfo, type MarketCode } from '@/lib/market';
import { createDemoClient } from './mockClient';

const DEMO_KEY = 'bw-demo';
const dbKey = (m: string) => `bw-demo-db-${m}-v1`;

function readFlag(): boolean {
  if (!MARKET_SWITCH_ENABLED || typeof window === 'undefined') return false;
  try {
    const url = new URL(window.location.href);
    const q = url.searchParams.get('demo');
    if (q === '1') window.localStorage.setItem(DEMO_KEY, '1');
    if (q === '0') window.localStorage.removeItem(DEMO_KEY);
    return window.localStorage.getItem(DEMO_KEY) === '1';
  } catch {
    return false;
  }
}

export const DEMO_MODE: boolean = readFlag();

export function setDemoMode(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(DEMO_KEY, '1');
    else window.localStorage.removeItem(DEMO_KEY);
  } catch {
    // ignore
  }
  window.location.href = on ? '/dashboard' : '/';
}

/** Start the demo person again with fresh made-up data. */
export function resetDemoData(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      // The made-up data, plus the "already agreed" and "already saw the
      // walkthrough" marks of the demo people, so the demo starts from the top.
      if (
        k &&
        (k.startsWith('bw-demo-db-') ||
          k.startsWith('bw-test-consent-') ||
          k.startsWith('budgetwise-tour-layout2:00000000-0000-4000-8000-0000000000d'))
      ) {
        keys.push(k);
      }
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore
  }
  window.location.reload();
}

// ---------------------------------------------------------------------------
// Made-up people and money, one per country
// ---------------------------------------------------------------------------

interface Persona {
  name: string;
  email: string;
  income: number;
  savingsGoal: number;
  payday: number;
  rent: number;
  bills: [string, number, number, string][]; // name, amount, due day, category
  spends: [string, string, number][]; // category, description, amount
  goals: [string, number, number, number][]; // name, target, saved, monthly
}

const PERSONAS: Record<string, Persona> = {
  ZA: {
    name: 'Thandi Demo',
    email: 'demo.za@example.com',
    income: 28000,
    savingsGoal: 3000,
    payday: 25,
    rent: 8500,
    bills: [['Rent', 8500, 1, 'Housing'], ['Cellphone contract', 499, 5, 'Utilities'], ['Fibre', 699, 7, 'Utilities'], ['Gym', 450, 3, 'Health'], ['Streaming', 199, 12, 'Subscriptions']],
    spends: [['Food', 'Groceries', 1450], ['Food', 'Groceries', 980], ['Transport', 'Petrol', 1100], ['Transport', 'Taxi fare', 240], ['Entertainment', 'Movies', 260], ['Food', 'Takeaway', 320], ['Shopping', 'New shoes', 899], ['Personal', 'Haircut', 250], ['Health', 'Pharmacy', 185], ['Other', 'Gift for a friend', 350]],
    goals: [['Emergency fund', 30000, 12500, 1500], ['Holiday', 15000, 4000, 1000]],
  },
  US: {
    name: 'Jordan Demo',
    email: 'demo.us@example.com',
    income: 5200,
    savingsGoal: 500,
    payday: 1,
    rent: 1650,
    bills: [['Rent', 1650, 1, 'Housing'], ['Phone plan', 65, 8, 'Utilities'], ['Internet', 70, 10, 'Utilities'], ['Car insurance', 140, 15, 'Transport'], ['Streaming', 16, 20, 'Subscriptions']],
    spends: [['Food', 'Groceries', 142.5], ['Food', 'Groceries', 96.2], ['Transport', 'Gas', 48], ['Transport', 'Gas', 52.3], ['Food', 'Coffee shop', 6.75], ['Entertainment', 'Concert tickets', 85], ['Shopping', 'Online order', 39.99], ['Health', 'Pharmacy', 18.4], ['Food', 'Dinner out', 64], ['Personal', 'Haircut', 35]],
    goals: [['Emergency fund', 10000, 3200, 300], ['New laptop', 1500, 450, 150]],
  },
  CA: {
    name: 'Alex Demo',
    email: 'demo.ca@example.com',
    income: 4800,
    savingsGoal: 450,
    payday: 15,
    rent: 1750,
    bills: [['Rent', 1750, 1, 'Housing'], ['Cell plan', 55, 6, 'Utilities'], ['Internet', 80, 9, 'Utilities'], ['Hydro', 95, 18, 'Utilities'], ['Transit pass', 156, 1, 'Transport']],
    spends: [['Food', 'Groceries', 168.4], ['Food', 'Groceries', 112.9], ['Food', 'Coffee', 5.25], ['Transport', 'Taxi', 23], ['Entertainment', 'Hockey game', 95], ['Shopping', 'Winter boots', 159.99], ['Health', 'Pharmacy', 22.5], ['Food', 'Restaurant', 58], ['Personal', 'Haircut', 40], ['Other', 'Gift', 45]],
    goals: [['Emergency fund', 9000, 2600, 300], ['Trip to Montreal', 1200, 300, 100]],
  },
  DE: {
    name: 'Lena Demo',
    email: 'demo.de@example.com',
    income: 3400,
    savingsGoal: 400,
    payday: 30,
    rent: 950,
    bills: [['Miete', 950, 1, 'Housing'], ['Handyvertrag', 25, 5, 'Utilities'], ['Internet', 40, 10, 'Utilities'], ['Strom', 85, 15, 'Utilities'], ['Deutschlandticket', 58, 1, 'Transport']],
    spends: [['Food', 'Supermarkt', 74.3], ['Food', 'Supermarkt', 52.8], ['Food', 'Bäckerei', 6.4], ['Transport', 'Tanken', 61], ['Entertainment', 'Kino', 24], ['Shopping', 'Kleidung', 79.99], ['Health', 'Apotheke', 12.5], ['Food', 'Restaurant', 42], ['Personal', 'Friseur', 32], ['Other', 'Geschenk', 30]],
    goals: [['Notgroschen', 6000, 2100, 200], ['Urlaub', 1500, 500, 150]],
  },
};

const FRENCH_CA: Partial<Persona> = {
  name: 'Camille Démo',
  bills: [['Loyer', 1750, 1, 'Housing'], ['Forfait cellulaire', 55, 6, 'Utilities'], ['Internet', 80, 9, 'Utilities'], ['Hydro', 95, 18, 'Utilities'], ['Passe de transport', 156, 1, 'Transport']],
  spends: [['Food', 'Épicerie', 168.4], ['Food', 'Épicerie', 112.9], ['Food', 'Café', 5.25], ['Transport', 'Taxi', 23], ['Entertainment', 'Match de hockey', 95], ['Shopping', 'Bottes d’hiver', 159.99], ['Health', 'Pharmacie', 22.5], ['Food', 'Restaurant', 58], ['Personal', 'Coiffeur', 40], ['Other', 'Cadeau', 45]],
  goals: [['Fonds d’urgence', 9000, 2600, 300], ['Voyage à Québec', 1200, 300, 100]],
};

const pad = (n: number) => String(n).padStart(2, '0');
function day(offsetMonths: number, d: number): string {
  const now = new Date();
  const dt = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(Math.min(d, last))}`;
}

function seed(market: MarketCode, userId: string, currency: string): Record<string, unknown[]> {
  const base = PERSONAS[market];
  const p: Persona = market === 'CA' && getLang() === 'fr' ? { ...base, ...FRENCH_CA } : base;
  const today = new Date().getDate();
  const now = new Date().toISOString();
  const thisMonth = day(0, 1).slice(0, 7);

  const expenses = [
    // This month: spread over the days so far.
    ...p.spends.map(([category, description, amount], i) => ({
      category,
      description,
      amount,
      date: day(0, Math.max(1, Math.round(((i + 1) * today) / p.spends.length))),
    })),
    // Last month, a little different, so the month-to-month compare has data.
    ...p.spends.map(([category, description, amount], i) => ({
      category,
      description,
      amount: Math.round(amount * (0.85 + (i % 4) * 0.1) * 100) / 100,
      date: day(-1, 2 + i * 3),
    })),
    // Rent paid this month and last.
    { category: 'Housing', description: p.bills[0][0], amount: p.rent, date: day(0, 1) },
    { category: 'Housing', description: p.bills[0][0], amount: p.rent, date: day(-1, 1) },
  ].map((e, i) => ({
    id: `demo-exp-${i}`,
    user_id: userId,
    recurring: 'no',
    account_mode: 'personal',
    source: 'manual',
    review_status: 'confirmed',
    group_id: null,
    trip_id: null,
    business_expense: null,
    created_at: now,
    ...e,
  }));

  return {
    user_settings: [
      {
        id: 'demo-settings',
        user_id: userId,
        currency,
        income: p.income,
        savings_goal: p.savingsGoal,
        account_mode: 'personal',
        biz_income: 0,
        biz_savings_goal: 0,
        fam_income: 0,
        fam_savings_goal: 0,
        setup_done: true,
        budget_limits: {},
        tithe_personal: true,
        wishes: [],
        recurring_dismissed: [],
        tour_done: { personal: true },
        hints_dismissed: {},
        summary_dismissed: {},
        budget_alerts: {},
        country: market,
        stokvels: [],
        automations: {},
        is_pro: false,
        payday_day: p.payday,
        popia_consent_version: null,
        onboarding_done_at: now,
        bill_reminder_days: 2,
        created_at: now,
      },
    ],
    expenses,
    bills: p.bills.map(([name, amount, due, category], i) => ({
      id: `demo-bill-${i}`,
      user_id: userId,
      account_mode: 'personal',
      name,
      amount,
      due_day: due,
      category,
      // Bills already due this month are paid, so the demo shows none late;
      // the rest are still to come.
      last_paid_month: i === 0 || due <= today ? thisMonth : null,
      group_id: null,
      created_at: now,
    })),
    savings_goals: p.goals.map(([name, target, saved, monthly], i) => ({
      id: `demo-goal-${i}`,
      user_id: userId,
      name,
      target_amount: target,
      saved_amount: saved,
      monthly_contribution: monthly,
      deadline: day(12, 1),
      account_mode: 'personal',
      group_id: null,
      created_at: now,
    })),
  };
}

// ---------------------------------------------------------------------------
// Block calls to the real backend while demo mode is on
// ---------------------------------------------------------------------------

function blockRealBackend(): void {
  const backend = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!backend || typeof window === 'undefined') return;
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(backend)) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: 'This is not available in demo mode.' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    return realFetch(input, init);
  };
}

export function createDemoSupabase(): unknown {
  blockRealBackend();
  const market = getMarket();
  const info = getMarketInfo();
  const base = PERSONAS[market];
  const name = market === 'CA' && getLang() === 'fr' ? FRENCH_CA.name! : base.name;
  // French Canada gets its own demo person, so its walkthrough shows once
  // too, apart from English Canada.
  const n = market === 'CA' && getLang() === 'fr' ? 5 : { ZA: 1, US: 2, CA: 3, DE: 4 }[market];
  const userId = `00000000-0000-4000-8000-0000000000d${n}`;
  const user = {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email: base.email,
    created_at: new Date().toISOString(),
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: name, account_type: 'personal', country: market },
  };
  const key = dbKey(`${market}-${getLang()}`);
  const store = {
    load() {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) return JSON.parse(raw);
      } catch {
        // fall through to a fresh seed
      }
      const fresh = seed(market, userId, info.currency);
      try {
        window.localStorage.setItem(key, JSON.stringify(fresh));
      } catch {
        // ignore
      }
      return fresh;
    },
    save(db: unknown) {
      try {
        window.localStorage.setItem(key, JSON.stringify(db));
      } catch {
        // ignore
      }
    },
  };
  return createDemoClient({
    store: store as never,
    user,
    currency: info.currency,
    onSignOut: () => setDemoMode(false),
  });
}
