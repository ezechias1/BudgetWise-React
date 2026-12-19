// Salt Edge bank linking for Germany. TEST COPY ONLY for now.
//
// Two actions (POST body { action }):
//   connect -> make (or find) this person's Salt Edge customer and return a
//              Salt Edge page address. The person picks their bank there and
//              Salt Edge sends them back to the Bank page.
//   sync    -> read this person's connections, save each account in
//              linked_accounts, and pull money-out transactions as pending
//              expenses (the person confirms each one).
//
// Safety:
//   - While the Salt Edge account is in Pending status, only Salt Edge's fake
//     banks work. Real banks need Salt Edge's review and the owner's yes.
//   - Only the test copy (Vercel preview addresses) and local dev may call it.
//   - The caller must be signed in; every row written is the caller's own.
//   - The return address must be the calling test copy, so the page can't be
//     used to send people to another site.
//
// Secrets (set by the owner in Supabase): SALTEDGE_APP_ID, SALTEDGE_SECRET.

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const APP_ID = Deno.env.get("SALTEDGE_APP_ID") || "";
const SECRET = Deno.env.get("SALTEDGE_SECRET") || "";
const BASE = "https://www.saltedge.com/api/v6";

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

async function se(method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "App-id": APP_ID,
      Secret: SECRET,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Salt Edge error ${res.status}`);
    (err as Error & { code?: string }).code = data?.error?.class;
    throw err;
  }
  return data;
}

// Every page of a Salt Edge list.
async function seList(path: string): Promise<any[]> {
  let out: any[] = [];
  let next: string | null = null;
  for (let page = 0; page < 20; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const data = await se("GET", next ? `${path}${sep}from_id=${encodeURIComponent(next)}` : path);
    out = out.concat(data.data || []);
    next = data.meta?.next_id || null;
    if (!next) break;
  }
  return out;
}

async function customerFor(userId: string): Promise<string> {
  try {
    const made = await se("POST", "/customers", { data: { identifier: userId } });
    const id = made.data?.customer_id || made.data?.id;
    if (id) return String(id);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "DuplicatedCustomer" && code !== "CustomerDuplicate") throw e;
  }
  const all = await seList("/customers");
  const hit = all.find((c) => c.identifier === userId);
  if (!hit) throw new Error("Could not find this person at Salt Edge.");
  return String(hit.customer_id || hit.id);
}

// Salt Edge categories -> BudgetWise personal categories.
function categoryFor(cat: string, mode: string): string {
  if (mode === "business") return "Miscellaneous";
  if (mode !== "personal") return "Other";
  const c = (cat || "").toLowerCase();
  if (/(food|grocer|restaurant|cafe|coffee|alcohol)/.test(c)) return "Food";
  if (/(transport|car|fuel|gas|parking|taxi|travel|flight|public)/.test(c)) return "Transport";
  if (/(rent|mortgage|home|housing)/.test(c)) return "Housing";
  if (/(bill|utilit|phone|internet|electric|water)/.test(c)) return "Utilities";
  if (/(entertain|leisure|hobby|sport|game)/.test(c)) return "Entertainment";
  if (/(shop|clothing|electronics|gift)/.test(c)) return "Shopping";
  if (/(health|medical|pharma|doctor)/.test(c)) return "Health";
  if (/(education|school|book)/.test(c)) return "Education";
  if (/(subscription|software|stream)/.test(c)) return "Subscriptions";
  if (/(beauty|personal_care|wellness)/.test(c)) return "Personal";
  return "Other";
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json(origin, 405, { error: "POST only" });
  if (!originAllowed(origin)) return json(origin, 403, { error: "Bank linking is only open on the test copy for now." });
  if (!APP_ID || !SECRET) return json(origin, 503, { error: "Salt Edge keys are not set up yet." });

  try {
    const anon = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data: { user } } = await anon.auth.getUser();
    if (!user) return json(origin, 401, { error: "Not signed in" });
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const mode = ["personal", "family", "business"].includes(body.mode) ? body.mode : "personal";

    if (action === "connect") {
      const customerId = await customerFor(user.id);
      const returnTo = `${origin}/dashboard/bank?saltedge=1&mode=${mode}`;
      const locale = body.language === "de" ? "de" : "en";
      const data = await se("POST", "/connections/connect", {
        data: {
          customer_id: customerId,
          consent: { scopes: ["accounts", "transactions"], period_days: 90 },
          attempt: {
            fetch_scopes: ["accounts", "balance", "transactions"],
            return_to: returnTo,
            locale,
          },
          widget: { allowed_countries: ["DE", "XF"] },
          return_connection_id: true,
        },
      });
      const url = data.data?.connect_url;
      if (!url) throw new Error("Salt Edge did not return a page to open.");
      return json(origin, 200, { connect_url: url });
    }

    if (action === "sync") {
      const justLinked = /^[0-9]{1,30}$/.test(String(body.connection_id || "")) ? String(body.connection_id) : null;
      const result = await syncUser(admin, user.id, mode, justLinked);
      return json(origin, 200, result);
    }

    return json(origin, 400, { error: "Unknown action" });
  } catch (e) {
    const err = e as Error & { code?: string };
    console.error("[bank-saltedge]", err.code, err.message);
    return json(origin, 500, { error: err.message, code: err.code || null });
  }
});

async function syncUser(admin: any, userId: string, mode: string, justLinked: string | null = null) {
  const customerId = await customerFor(userId);
  const connections = await seList(`/connections?customer_id=${encodeURIComponent(customerId)}`);

  const { data: existing, error: readErr } = await admin
    .from("linked_accounts").select("id, account_id, account_mode").eq("user_id", userId);
  if (readErr) throw new Error("Could not read linked accounts: " + readErr.message);
  const mine = new Map((existing || []).map((r: any) => [r.account_id, r]));

  let accountsAdded = 0;
  let expensesAdded = 0;

  for (const conn of connections) {
    const connId = String(conn.id);
    const accounts = await seList(`/accounts?connection_id=${encodeURIComponent(connId)}`);
    for (const a of accounts) {
      // Everyday money only: skip loans, mortgages, investments and crypto.
      const nature = String(a.nature || "");
      const cur = String(a.currency_code || "");
      if (["loan", "mortgage", "investment", "insurance", "bonus"].includes(nature)) continue;
      if (cur && (cur.length !== 3 || ["BTC", "ETH", "XRP", "LTC", "BCH"].includes(cur))) continue;
      const key = "se:" + a.id;
      let row = mine.get(key) as any;
      const fields = {
        balance_current: typeof a.balance === "number" ? a.balance : null,
        balance_available: a.extra?.available_amount ?? (typeof a.balance === "number" ? a.balance : null),
        currency_code: a.currency_code || "EUR",
        last_synced: new Date().toISOString(),
      };
      if (!row) {
        const { data: ins, error } = await admin.from("linked_accounts").insert({
          user_id: userId,
          plaid_access_token: "saltedge:" + connId,
          account_id: key,
          account_name: String(a.name || "Account").slice(0, 120),
          account_type: a.nature === "credit_card" ? "credit" : "depository",
          account_subtype: a.nature || "account",
          institution_name: conn.provider_name || null,
          mask: a.extra?.iban ? String(a.extra.iban).slice(-4) : null,
          account_mode: mode,
          is_business: false,
          ...fields,
        }).select("id, account_id, account_mode").single();
        if (error) throw new Error("Could not save the account: " + error.message);
        row = ins;
        mine.set(key, row);
        accountsAdded++;
      } else {
        await admin.from("linked_accounts").update(fields).eq("id", row.id).eq("user_id", userId);
      }

      const txs = await seList(
        `/transactions?connection_id=${encodeURIComponent(connId)}&account_id=${encodeURIComponent(String(a.id))}`,
      );
      const rows = txs
        .filter((t) => typeof t.amount === "number" && t.amount < 0 && t.status !== "pending")
        .map((t) => ({
          user_id: userId,
          category: categoryFor(t.category, row.account_mode || mode),
          description: String(t.extra?.payee || t.description || "Bank payment").slice(0, 200),
          amount: Math.round(Math.abs(t.amount) * 100) / 100,
          date: t.made_on,
          account_mode: row.account_mode || mode,
          source: "saltedge",
          review_status: "pending",
          external_id: "saltedge:" + t.id,
          linked_account_id: row.id,
        }));
      expensesAdded += await insertNew(admin, userId, rows);
    }
  }
  // Coming back from Salt Edge's page: say plainly if that bank link failed,
  // instead of a calm "no new payments".
  let failed = false;
  if (justLinked) {
    const c = connections.find((x: any) => String(x.id) === justLinked);
    failed = !c || c.status !== "active" || !!c.last_attempt?.fail_at;
  }
  return {
    connections: connections.length,
    accounts_added: accountsAdded,
    expenses_added: expensesAdded,
    link_failed: failed,
  };
}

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
