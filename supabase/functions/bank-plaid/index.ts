// Plaid bank linking for the USA and Canada. TEST COPY ONLY for now.
//
// One function, a few actions (POST body { action }):
//   link_token   -> a Plaid Link token for the signed-in person
//   exchange     -> swap Link's public_token for an access token, save the
//                   accounts in linked_accounts, then pull transactions
//   sync         -> pull the last 90 days for every Plaid account this person
//                   has, and refresh balances
//   forget       -> after the person removes a bank's accounts, stop Plaid's
//                   access for that bank and delete its private key
//   sandbox_item / sandbox_fire -> test copy only, never in production
//
// Safety:
//   - Runs against Plaid's free Sandbox (fake banks) unless PLAID_ENV says
//     otherwise. Going to real banks is a separate step that needs a yes.
//   - Only the test copy (Vercel preview addresses) and local dev may call it
//     from a browser. The live app addresses are not on the list.
//   - The caller must be signed in; every row written is the caller's own.
//   - What gets added follows ../_shared/bank-import.ts.
//   - The bank's secret access key is kept only in bank_links_private, which
//     only the server can read. linked_accounts holds "plaid:<item id>", a
//     plain reference with no access in it.
//
// Secrets (set by the owner in Supabase, never in code):
//   PLAID_CLIENT_ID, PLAID_SECRET, optional PLAID_ENV (default "sandbox").

import { createClient } from "@supabase/supabase-js";
import { alertLang, fromPlaid, importBankTransactions, type LinkedAcc } from "../_shared/bank-import.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const PLAID_CLIENT_ID = Deno.env.get("PLAID_CLIENT_ID") || "";
const PLAID_SECRET = Deno.env.get("PLAID_SECRET") || "";
const PLAID_ENV = (Deno.env.get("PLAID_ENV") || "sandbox").toLowerCase();
const PLAID_BASE = PLAID_ENV === "production"
  ? "https://production.plaid.com"
  : "https://sandbox.plaid.com";

// Where Plaid sends "new payments" messages (instant updates).
const WEBHOOK_URL = `${SUPABASE_URL}/functions/v1/bank-webhook?p=plaid`;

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

// linked_accounts.plaid_access_token holds "plaid:<item id>" for Plaid banks.
function plaidItemRef(value: string | null): string | null {
  return value && value.startsWith("plaid:") ? value.slice(6) : null;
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
        webhook: WEBHOOK_URL,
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
          options: { webhook: WEBHOOK_URL },
        });
        publicToken = pt.public_token;
        institution = "First Platypus Bank (test)";
      }
      if (!publicToken) return json(origin, 400, { error: "Missing public_token" });

      const ex = await plaid("/item/public_token/exchange", { public_token: publicToken });
      const accessToken: string = ex.access_token;
      const itemId = String(ex.item_id);
      // The key lives only here, where only the server can read it. Also how
      // Plaid's "new payments" message finds this person.
      const { error: linkErr } = await admin.from("bank_links_private").upsert({
        provider: "plaid",
        ref: itemId,
        user_id: user.id,
        access_token: accessToken,
        lang: alertLang(body.language),
      });
      if (linkErr) throw new Error("Could not save the bank link: " + linkErr.message);
      const acc = await plaid("/accounts/get", { access_token: accessToken });
      const brand = await bankBrand(acc.item?.institution_id || (action === "sandbox_item" ? "ins_109508" : null));

      // Everyday money only: current, savings and credit cards. Loans,
      // mortgages and investments would make the balance look wrong.
      const rows = (acc.accounts || []).filter((a: any) => a.type === "depository" || a.type === "credit").map((a: any) => ({
        user_id: user.id,
        plaid_access_token: "plaid:" + itemId,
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
        brand_color: brand.color,
        logo: brand.logo,
      }));
      if (rows.length) {
        const { error } = await admin.from("linked_accounts").insert(rows);
        if (error) throw new Error("Could not save the accounts: " + error.message);
      }
      const added = await syncUser(admin, user.id);
      return json(origin, 200, { accounts: rows.length, ...added });
    }

    if (action === "sandbox_fire") {
      // Test copy only: ask Plaid's fake bank to send its "new payments"
      // message for this person's latest test bank, to test instant updates.
      if (PLAID_ENV === "production") return json(origin, 403, { error: "Only in test mode." });
      const { data: link } = await admin.from("bank_links_private")
        .select("access_token").eq("provider", "plaid").eq("user_id", user.id)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!link?.access_token) return json(origin, 400, { error: "Link the Plaid test bank first." });
      await plaid("/sandbox/item/fire_webhook", {
        access_token: link.access_token,
        webhook_type: "TRANSACTIONS",
        webhook_code: "DEFAULT_UPDATE",
      });
      return json(origin, 200, { fired: true });
    }

    if (action === "forget") {
      const forgotten = await forgetRemovedBanks(admin, user.id);
      return json(origin, 200, { forgotten });
    }

    if (action === "sync") {
      const added = await syncUser(admin, user.id);
      return json(origin, 200, added);
    }

    return json(origin, 400, { error: "Unknown action" });
  } catch (e) {
    const err = e as Error & { code?: string };
    console.error("[bank-plaid]", err.code, err.message);
    return json(origin, 500, { error: err.message, code: err.code || null });
  }
});

// The bank's own logo and main colour, so its card looks like that bank.
async function bankBrand(institutionId: string | null): Promise<{ color: string | null; logo: string | null }> {
  if (!institutionId) return { color: null, logo: null };
  try {
    const r = await plaid("/institutions/get_by_id", {
      institution_id: institutionId,
      country_codes: ["US", "CA"],
      options: { include_optional_metadata: true },
    });
    const color = /^#[0-9a-fA-F]{6}$/.test(r.institution?.primary_color || "") ? r.institution.primary_color : null;
    const logo = typeof r.institution?.logo === "string" && r.institution.logo.length < 60_000
      ? "data:image/png;base64," + r.institution.logo
      : null;
    return { color, logo };
  } catch {
    return { color: null, logo: null };
  }
}

// Pull the last 90 days for every Plaid item this person has and apply the
// shared rules (../_shared/bank-import.ts): payments since the link day count
// at once, older ones wait in the review inbox, extra money in becomes income.
async function syncUser(admin: any, userId: string) {
  const { data: accounts, error } = await admin
    .from("linked_accounts")
    .select("id, account_id, account_mode, plaid_access_token, created_at")
    .eq("user_id", userId);
  if (error) throw new Error("Could not read linked accounts: " + error.message);

  const byItem = new Map<string, any[]>();
  for (const a of accounts || []) {
    const ref = plaidItemRef(a.plaid_access_token);
    if (!ref) continue;
    const list = byItem.get(ref) || [];
    list.push(a);
    byItem.set(ref, list);
  }
  const keys = new Map<string, string>();
  if (byItem.size) {
    const { data: links, error: keyErr } = await admin.from("bank_links_private")
      .select("ref, access_token").eq("provider", "plaid").eq("user_id", userId).in("ref", [...byItem.keys()]);
    if (keyErr) throw new Error("Could not read the bank links: " + keyErr.message);
    for (const l of links || []) if (l.access_token) keys.set(l.ref, l.access_token);
  }

  let added = 0, income = 0, pending = 0;
  let note: string | null = null;
  const end = new Date();
  const start = new Date(end.getTime() - 90 * DAY);

  for (const [ref, accs] of byItem) {
    const token = keys.get(ref);
    if (!token) continue;
    const byAccountId = new Map<string, LinkedAcc>(accs.map((a: any) => [a.account_id, a]));
    let transactions: any[] = [];
    try {
      let offset = 0;
      for (let page = 0; page < 10; page++) {
        const data = await plaid("/transactions/get", {
          access_token: token,
          start_date: ymd(start),
          end_date: ymd(end),
          options: { count: 500, offset, include_personal_finance_category: true },
        });
        transactions = transactions.concat(data.transactions || []);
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
    const bankTxs = transactions
      .filter((t) => !t.pending && byAccountId.has(t.account_id))
      .map((t) => fromPlaid(t, byAccountId.get(t.account_id)!.account_mode || "personal"));
    const res = await importBankTransactions(admin, userId, "plaid", bankTxs, byAccountId);
    added += res.expenses.length;
    income += res.income.length;
    pending += res.pending;
  }
  return { expenses_added: added, income_added: income, pending_added: pending, note };
}

// After the person removes a bank's accounts in the app: tell Plaid to stop
// access for that bank (so it isn't read or charged for any more) and delete
// its private key. Only banks of this person with no accounts left.
async function forgetRemovedBanks(admin: any, userId: string): Promise<number> {
  const { data: links } = await admin.from("bank_links_private")
    .select("ref, access_token").eq("provider", "plaid").eq("user_id", userId);
  if (!links?.length) return 0;
  const { data: accounts } = await admin.from("linked_accounts")
    .select("plaid_access_token").eq("user_id", userId).like("plaid_access_token", "plaid:%");
  const inUse = new Set((accounts || []).map((a: any) => plaidItemRef(a.plaid_access_token)));
  let n = 0;
  for (const l of links) {
    if (inUse.has(l.ref)) continue;
    try {
      if (l.access_token) await plaid("/item/remove", { access_token: l.access_token });
    } catch (e) {
      // Already removed at Plaid is fine; anything else: keep the key and try next time.
      if ((e as { code?: string }).code !== "ITEM_NOT_FOUND") continue;
    }
    await admin.from("bank_links_private").delete().eq("provider", "plaid").eq("ref", l.ref).eq("user_id", userId);
    n++;
  }
  return n;
}
