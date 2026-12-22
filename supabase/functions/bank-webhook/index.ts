// Instant bank updates: Plaid and Salt Edge call this when a linked bank has
// new payments. TEST COPY ONLY for now (only test-copy links point here).
//
//   POST ?p=plaid     Plaid webhook. Checked with Plaid's signature (the
//                     Plaid-Verification header) before anything is done.
//   POST ?p=saltedge  Salt Edge callback. Treated only as a hint: we read the
//                     connection back from Salt Edge with our own keys and use
//                     only what Salt Edge's API says, so a fake message can at
//                     worst cause a harmless re-check.
//
// What gets added follows the shared rules in ../_shared/bank-import.ts:
// new card payments count at once, extra money in raises Safe to spend,
// salary and own transfers are skipped. The phone gets one alert per batch.
//
// Deployed with verify_jwt off: the callers are Plaid and Salt Edge, not
// signed-in people. Secrets: PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV,
// SALTEDGE_APP_ID, SALTEDGE_SECRET, VAPID_* (all already set).

import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { alertLang, fromPlaid, fromSaltEdge, importBankTransactions, sendAlert, type LinkedAcc } from "../_shared/bank-import.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PLAID_CLIENT_ID = Deno.env.get("PLAID_CLIENT_ID") || "";
const PLAID_SECRET = Deno.env.get("PLAID_SECRET") || "";
const PLAID_ENV = (Deno.env.get("PLAID_ENV") || "sandbox").toLowerCase();
const PLAID_BASE = PLAID_ENV === "production" ? "https://production.plaid.com" : "https://sandbox.plaid.com";
const SE_APP_ID = Deno.env.get("SALTEDGE_APP_ID") || "";
const SE_SECRET = Deno.env.get("SALTEDGE_SECRET") || "";
const SE_BASE = "https://www.saltedge.com/api/v6";

const VAPID_OK = !!(Deno.env.get("VAPID_SUBJECT") && Deno.env.get("VAPID_PUBLIC_KEY") && Deno.env.get("VAPID_PRIVATE_KEY"));
if (VAPID_OK) {
  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT")!,
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const DAY = 24 * 60 * 60 * 1000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const ok = (body: unknown = { ok: true }) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const no = (status: number, msg: string) => new Response(msg, { status });

Deno.serve(async (req) => {
  if (req.method !== "POST") return no(405, "POST only");
  const p = new URL(req.url).searchParams.get("p");
  const raw = await req.text();
  if (raw.length > 100_000) return no(413, "too big");
  try {
    if (p === "plaid") return await handlePlaid(req, raw);
    if (p === "saltedge") return await handleSaltEdge(raw);
    return no(404, "unknown");
  } catch (e) {
    console.error("[bank-webhook]", p, (e as Error).message);
    // 500 lets the bank company try again later.
    return no(500, "error");
  }
});

// ---------- Plaid ----------

const keyCache = new Map<string, CryptoKey>();

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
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

// Plaid's signature check: ES256 JWT in Plaid-Verification, signed by a key
// we fetch from Plaid by its id; issued within 5 minutes; body hash matches.
async function plaidVerified(req: Request, raw: string): Promise<boolean> {
  const jwt = req.headers.get("plaid-verification") || "";
  const parts = jwt.split(".");
  if (parts.length !== 3) return false;
  let header: any, claims: any;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch {
    return false;
  }
  if (header?.alg !== "ES256" || typeof header?.kid !== "string") return false;

  let key = keyCache.get(header.kid);
  if (!key) {
    const res = await plaid("/webhook_verification_key/get", { key_id: header.kid });
    const jwk = res.key;
    if (!jwk || jwk.expired_at) return false;
    key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    keyCache.set(header.kid, key);
  }
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    b64urlToBytes(parts[2]) as BufferSource,
    signed,
  );
  if (!valid) return false;
  if (typeof claims?.iat !== "number" || Math.abs(Date.now() / 1000 - claims.iat) > 5 * 60) return false;

  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  const want = String(claims?.request_body_sha256 || "");
  if (hex.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

const PLAID_TX_CODES = new Set([
  "SYNC_UPDATES_AVAILABLE",
  "DEFAULT_UPDATE",
  "INITIAL_UPDATE",
  "HISTORICAL_UPDATE",
]);

async function handlePlaid(req: Request, raw: string): Promise<Response> {
  if (!PLAID_CLIENT_ID || !PLAID_SECRET) return no(503, "not set up");
  if (!(await plaidVerified(req, raw))) return no(401, "bad signature");
  const body = JSON.parse(raw);
  if (body.webhook_type !== "TRANSACTIONS" || !PLAID_TX_CODES.has(body.webhook_code)) {
    return ok({ ignored: true });
  }
  const itemId = String(body.item_id || "");
  const { data: link } = await admin.from("bank_links_private")
    .select("user_id, access_token, lang").eq("provider", "plaid").eq("ref", itemId).maybeSingle();
  if (!link?.access_token) return ok({ ignored: "unknown item" });

  const { data: accounts } = await admin.from("linked_accounts")
    .select("id, account_id, account_mode, created_at")
    .eq("user_id", link.user_id).eq("plaid_access_token", "plaid:" + itemId);
  const byAccountId = new Map<string, LinkedAcc>((accounts || []).map((a: any) => [a.account_id, a]));
  if (!byAccountId.size) return ok({ ignored: "no accounts" });

  const end = new Date();
  const start = new Date(end.getTime() - 30 * DAY);
  let txs: any[] = [];
  let offset = 0;
  try {
    for (let page = 0; page < 10; page++) {
      const data = await plaid("/transactions/get", {
        access_token: link.access_token,
        start_date: ymd(start),
        end_date: ymd(end),
        options: { count: 500, offset, include_personal_finance_category: true },
      });
      txs = txs.concat(data.transactions || []);
      for (const a of data.accounts || []) {
        const row = byAccountId.get(a.account_id);
        if (!row) continue;
        await admin.from("linked_accounts").update({
          balance_current: a.balances?.current ?? null,
          balance_available: a.balances?.available ?? null,
          last_synced: new Date().toISOString(),
        }).eq("id", row.id).eq("user_id", link.user_id);
      }
      offset = txs.length;
      if (offset >= (data.total_transactions || 0)) break;
    }
  } catch (e) {
    if ((e as { code?: string }).code === "PRODUCT_NOT_READY") return ok({ later: true });
    throw e;
  }

  const bankTxs = txs
    .filter((t) => !t.pending && byAccountId.has(t.account_id))
    .map((t) => fromPlaid(t, byAccountId.get(t.account_id)!.account_mode || "personal"));
  const res = await importBankTransactions(admin, link.user_id, "plaid", bankTxs, byAccountId);
  const devices = VAPID_OK ? await sendAlert(admin, webpush, link.user_id, res, alertLang(link.lang)) : 0;
  console.log("[bank-webhook] plaid", { expenses: res.expenses.length, income: res.income.length, pending: res.pending, devices });
  return ok({ expenses: res.expenses.length, income: res.income.length });
}

// ---------- Salt Edge ----------

async function se(path: string) {
  const res = await fetch(`${SE_BASE}${path}`, {
    headers: { Accept: "application/json", "App-id": SE_APP_ID, Secret: SE_SECRET },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Salt Edge error ${res.status}`);
  return data;
}
async function seList(path: string): Promise<any[]> {
  let out: any[] = [];
  let next: string | null = null;
  for (let page = 0; page < 20; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const data = await se(next ? `${path}${sep}from_id=${encodeURIComponent(next)}` : path);
    out = out.concat(data.data || []);
    next = data.meta?.next_id || null;
    if (!next) break;
  }
  return out;
}

async function handleSaltEdge(raw: string): Promise<Response> {
  if (!SE_APP_ID || !SE_SECRET) return no(503, "not set up");
  let body: any;
  try { body = JSON.parse(raw); } catch { return no(400, "bad body"); }
  const stage = body?.data?.stage;
  if (stage && stage !== "success") return ok({ ignored: stage });
  const connId = String(body?.data?.connection_id || "");
  if (!/^[0-9]{1,30}$/.test(connId)) return ok({ ignored: "no connection" });

  // Ask Salt Edge itself; ignore everything else in the message.
  const conn = (await se(`/connections/${connId}`)).data;
  const customerId = String(conn?.customer_id || "");
  const { data: link } = await admin.from("bank_links_private")
    .select("user_id, lang").eq("provider", "saltedge").eq("ref", customerId).maybeSingle();
  if (!link) return ok({ ignored: "unknown customer" });

  // Only accounts the person already has in the app. New accounts are added
  // by the app itself when they come back from Salt Edge's page.
  const { data: existing } = await admin.from("linked_accounts")
    .select("id, account_id, account_mode, created_at")
    .eq("user_id", link.user_id).eq("plaid_access_token", "saltedge:" + connId);
  const mine = new Map<string, LinkedAcc>((existing || []).map((r: any) => [r.account_id, r]));
  if (!mine.size) return ok({ ignored: "no accounts yet" });

  const accounts = await seList(`/accounts?connection_id=${encodeURIComponent(connId)}`);
  const bankTxs: any[] = [];
  for (const a of accounts) {
    const row = mine.get("se:" + a.id);
    if (!row) continue;
    await admin.from("linked_accounts").update({
      balance_current: typeof a.balance === "number" ? a.balance : null,
      balance_available: a.extra?.available_amount ?? (typeof a.balance === "number" ? a.balance : null),
      last_synced: new Date().toISOString(),
    }).eq("id", row.id).eq("user_id", link.user_id);
    const txs = await seList(
      `/transactions?connection_id=${encodeURIComponent(connId)}&account_id=${encodeURIComponent(String(a.id))}`,
    );
    for (const t of txs) {
      if (typeof t.amount !== "number" || t.status === "pending") continue;
      bankTxs.push(fromSaltEdge(t, a, row.account_mode || "personal"));
    }
  }
  const res = await importBankTransactions(admin, link.user_id, "saltedge", bankTxs, mine);
  const devices = VAPID_OK ? await sendAlert(admin, webpush, link.user_id, res, alertLang(link.lang)) : 0;
  console.log("[bank-webhook] saltedge", { expenses: res.expenses.length, income: res.income.length, pending: res.pending, devices });
  return ok({ expenses: res.expenses.length, income: res.income.length });
}

