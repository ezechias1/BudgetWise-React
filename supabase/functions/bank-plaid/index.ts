// Plaid bank linking for the USA and Canada. TEST COPY ONLY for now.
//
// One function, three actions (POST body { action }):
//   link_token  -> a Plaid Link token for the signed-in person
//   exchange    -> swap Link's public_token for an access token, save the
//                  accounts in linked_accounts, then pull transactions
//   sync        -> pull the last 90 days of transactions for every Plaid
//                  account this person has, and refresh balances
//
// Safety:
//   - Runs against Plaid's free Sandbox (fake banks) unless PLAID_ENV says
//     otherwise. Going to real banks is a separate step that needs a yes.
//   - Only the test copy (Vercel preview addresses) and local dev may call it
//     from a browser. The live app addresses are not on the list.
//   - The caller must be signed in; every row written is the caller's own.
//   - Money in (salary, refunds) is skipped. Money out lands as "pending"
//     expenses, so the person confirms each one in the review inbox.
//
// Secrets (set by the owner in Supabase, never in code):
//   PLAID_CLIENT_ID, PLAID_SECRET, optional PLAID_ENV (default "sandbox").

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const PLAID_CLIENT_ID = Deno.env.get("PLAID_CLIENT_ID") || "";
const PLAID_SECRET = Deno.env.get("PLAID_SECRET") || "";
const PLAID_ENV = (Deno.env.get("PLAID_ENV") || "sandbox").toLowerCase();
const PLAID_BASE = PLAID_ENV === "production"
  ? "https://production.plaid.com"
  : "https://sandbox.plaid.com";

// Test copy only: Vercel preview addresses of the app, and local dev.
const PREVIEW_ORIGIN = /^https:\/\/budget-wise-react-[a-z0-9-]+\.vercel\.app$/;
const LOCAL_ORIGINS = new Set(["http://localhost:5173", "http://localhost:4173"]);
function originAllowed(origin: string | null): boolean {
  return !!origin && (PREVIEW_ORIGIN.test(origin) || LOCAL_ORIGINS.has(origin));
}

function cors(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": originAllowed(origin) ? origin! : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
}

function json(origin: string | null, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json" },
  });
}

async function plaid(path: string, body: Record<string, unknown>) {
  const res = await fetch(`${PLAID_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: PLAID_CLIENT_ID, secret: PLAID_SECRET, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error_message || `Plaid error ${res.status}`);
    (err as Error & { code?: string }).code = data?.error_code;
    throw err;
  }
  return data;
}

// Plaid's spending groups -> BudgetWise personal categories.
const CATEGORY_MAP: Record<string, string> = {
  FOOD_AND_DRINK: "Food",
  TRANSPORTATION: "Transport",
  TRAVEL: "Transport",
  RENT_AND_UTILITIES: "Utilities",
  ENTERTAINMENT: "Entertainment",
  GENERAL_MERCHANDISE: "Shopping",
  HOME_IMPROVEMENT: "Shopping",
  MEDICAL: "Health",
  PERSONAL_CARE: "Personal",
};

function categoryFor(tx: any, mode: string): string {
  if (mode === "business") return "Miscellaneous";
  const primary = tx?.personal_finance_category?.primary || "";
  const detailed = tx?.personal_finance_category?.detailed || "";
  if (mode === "personal") {
    if (detailed === "RENT_AND_UTILITIES_RENT") return "Housing";
    if (CATEGORY_MAP[primary]) return CATEGORY_MAP[primary];
  }
  return "Other";
}

function isPlaidToken(token: string | null): boolean {
  return !!token && token.startsWith("access-");
}

const DAY = 24 * 60 * 60 * 1000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json(origin, 405, { error: "POST only" });
  if (!originAllowed(origin)) return json(origin, 403, { error: "Bank linking is only open on the test copy for now." });
  if (!PLAID_CLIENT_ID || !PLAID_SECRET) {
    return json(origin, 503, { error: "Plaid keys are not set up yet." });
  }

  try {
    const anon = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data: { user } } = await anon.auth.getUser();
    if (!user) return json(origin, 401, { error: "Not signed in" });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "link_token") {
      const country = body.country === "CA" ? "CA" : "US";
      const language = body.language === "fr" ? "fr" : "en";
      const data = await plaid("/link/token/create", {
        user: { client_user_id: user.id },
        client_name: "BudgetWise",
        products: ["transactions"],
        transactions: { days_requested: 90 },
        country_codes: [country],
        language,
      });
      return json(origin, 200, { link_token: data.link_token, env: PLAID_ENV });
    }

    if (action === "exchange" || action === "sandbox_item") {
      const mode = ["personal", "family", "business"].includes(body.mode) ? body.mode : "personal";
      let publicToken = String(body.public_token || "");
      let institution = String(body.institution_name || "").slice(0, 120) || null;
      if (action === "sandbox_item") {
        // Test copy only: link Plaid's fake "First Platypus Bank" without the
        // Plaid window, to test everything after the bank login. Never in
        // production.
        if (PLAID_ENV === "production") return json(origin, 403, { error: "Only in test mode." });
        const pt = await plaid("/sandbox/public_token/create", {
          institution_id: "ins_109508",
          initial_products: ["transactions"],
        });
        publicToken = pt.public_token;
        institution = "First Platypus Bank (test)";
      }
      if (!publicToken) return json(origin, 400, { error: "Missing public_token" });

      const ex = await plaid("/item/public_token/exchange", { public_token: publicToken });
      const accessToken: string = ex.access_token;
      const acc = await plaid("/accounts/get", { access_token: accessToken });

      // Everyday money only: current, savings and credit cards. Loans,
      // mortgages and investments would make the balance look wrong.
      const rows = (acc.accounts || []).filter((a: any) => a.type === "depository" || a.type === "credit").map((a: any) => ({
        user_id: user.id,
        plaid_access_token: accessToken,
        account_id: a.account_id,
        account_name: (a.official_name || a.name || "Account").slice(0, 120),
        account_type: a.type === "credit" ? "credit" : "depository",
        account_subtype: a.subtype || "checking",
        institution_name: institution,
        mask: a.mask || null,
        balance_current: a.balances?.current ?? null,
        balance_available: a.balances?.available ?? null,
        currency_code: a.balances?.iso_currency_code || "USD",
        last_synced: new Date().toISOString(),
        account_mode: mode,
        is_business: false,
      }));
      if (rows.length) {
        const { error } = await admin.from("linked_accounts").insert(rows);
        if (error) throw new Error("Could not save the accounts: " + error.message);
      }
      const added = await syncUser(admin, user.id);
      return json(origin, 200, { accounts: rows.length, expenses_added: added.added, note: added.note });
    }

    if (action === "sync") {
      const added = await syncUser(admin, user.id);
      return json(origin, 200, { expenses_added: added.added, note: added.note });
    }

    return json(origin, 400, { error: "Unknown action" });
  } catch (e) {
    const err = e as Error & { code?: string };
    console.error("[bank-plaid]", err.code, err.message);
    return json(origin, 500, { error: err.message, code: err.code || null });
  }
});

// Pull the last 90 days for every Plaid item this person has. Money out only,
// saved as pending so the person confirms it. external_id stops duplicates.
async function syncUser(admin: any, userId: string): Promise<{ added: number; note: string | null }> {
  const { data: accounts, error } = await admin
    .from("linked_accounts")
    .select("id, account_id, account_mode, plaid_access_token")
    .eq("user_id", userId);
  if (error) throw new Error("Could not read linked accounts: " + error.message);

  const byToken = new Map<string, any[]>();
  for (const a of accounts || []) {
    if (!isPlaidToken(a.plaid_access_token)) continue;
    const list = byToken.get(a.plaid_access_token) || [];
    list.push(a);
    byToken.set(a.plaid_access_token, list);
  }

  let added = 0;
  let note: string | null = null;
  const end = new Date();
  const start = new Date(end.getTime() - 90 * DAY);

  for (const [token, accs] of byToken) {
    const byAccountId = new Map(accs.map((a: any) => [a.account_id, a]));
    let transactions: any[] = [];
    try {
      let offset = 0;
      for (let page = 0; page < 10; page++) {
        const data = await plaid("/transactions/get", {
          access_token: token,
          start_date: ymd(start),
          end_date: ymd(end),
          options: { count: 500, offset },
        });
        transactions = transactions.concat(data.transactions || []);
        // Refresh balances while we are here.
        for (const a of data.accounts || []) {
          const row = byAccountId.get(a.account_id);
          if (!row) continue;
          await admin.from("linked_accounts").update({
            balance_current: a.balances?.current ?? null,
            balance_available: a.balances?.available ?? null,
            last_synced: new Date().toISOString(),
          }).eq("id", row.id).eq("user_id", userId);
        }
        offset = transactions.length;
        if (offset >= (data.total_transactions || 0)) break;
      }
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "PRODUCT_NOT_READY") {
        note = "The bank is still sending its history. Try Sync again in a minute.";
        continue;
      }
      throw e;
    }

    const rows = transactions
      .filter((t) => typeof t.amount === "number" && t.amount > 0 && !t.pending)
      .filter((t) => byAccountId.has(t.account_id))
      .map((t) => {
        const acc = byAccountId.get(t.account_id);
        return {
          user_id: userId,
          category: categoryFor(t, acc.account_mode || "personal"),
          description: String(t.merchant_name || t.name || "Bank payment").slice(0, 200),
          amount: Math.round(t.amount * 100) / 100,
          date: t.date,
          account_mode: acc.account_mode || "personal",
          source: "plaid",
          review_status: "pending",
          external_id: "plaid:" + t.transaction_id,
          linked_account_id: acc.id,
        };
      });

    added += await insertNew(admin, userId, rows);
  }
  return { added, note };
}

// Insert only rows whose external_id this person doesn't have yet. (The
// unique index on (user_id, external_id) is partial, which upsert can't
// target, so we check first; the index still blocks any race.)
async function insertNew(admin: any, userId: string, rows: any[]): Promise<number> {
  let added = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const ids = chunk.map((r) => r.external_id);
    const { data: have, error: readErr } = await admin
      .from("expenses").select("external_id").eq("user_id", userId).in("external_id", ids);
    if (readErr) throw new Error("Could not check transactions: " + readErr.message);
    const seen = new Set((have || []).map((h: any) => h.external_id));
    const fresh = chunk.filter((r) => !seen.has(r.external_id));
    if (!fresh.length) continue;
    const { error } = await admin.from("expenses").insert(fresh);
    if (error && error.code !== "23505") throw new Error("Could not save transactions: " + error.message);
    if (!error) added += fresh.length;
  }
  return added;
}
