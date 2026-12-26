// Banklink bank linking for South Africa: FNB, Standard Bank, Nedbank and
// Capitec. TEST COPY ONLY for now, with Banklink's free pretend banks.
//
// Actions (POST body { action }):
//   connect -> make a Banklink sign-in page for one bank and return its address.
//              With link_id: the person signs in again on a bank they already have.
//   status  -> has the person finished on Banklink's page? If so, collect the
//              accounts and payments and save them.
//   sync    -> fetch again. Answers bit by bit (event stream), because a bank
//              can ask for approval in its app or show a QR code (Capitec).
//   links   -> when each bank was last updated, and if it needs a new sign-in.
//   cancel  -> stop a sign-in page that isn't finished.
//   forget  -> delete the saved bank link at Banklink once its last account is
//              removed in the app.
//
// Cost once real banks are used: every good fetch costs money (also one with
// nothing new). A failed fetch is free. So nothing here fetches by itself.
//
// Safety:
//   - Only a sandbox key (sk_test_) is accepted. A live key is refused.
//   - Only the test copy (Vercel preview addresses) and local dev may call it.
//   - The caller must be signed in, and only ever reaches their own links.
//   - The person types their bank login on Banklink's page. We never see it.
//   - Account numbers, sign-in addresses and payments are never logged.
//
// Secret (set by the owner in Supabase): BANKLINK_TEST_KEY.

import { createClient } from "@supabase/supabase-js";
import "./buffer.ts";
import { BanklinkV2, bindHostedUrl } from "@banklink/sdk/v2";
import { importBankTransactions, type LinkedAcc } from "../_shared/bank-rules.ts";
import { accountKey, addDays, cents, fromBanklink, keyRows, readRow, saToday } from "./read.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const KEY = (Deno.env.get("BANKLINK_TEST_KEY") || "").trim();

const BANKS: Record<string, { name: string; color: string }> = {
  fnb: { name: "FNB", color: "#009639" },
  standard_bank: { name: "Standard Bank", color: "#0038a8" },
  nedbank: { name: "Nedbank", color: "#006341" },
  capitec: { name: "Capitec", color: "#c8102e" },
};
const FIRST_DAYS = 90;    // how far back the first fetch goes
const OVERLAP_DAYS = 3;   // banks add late payments, so look back a little
const SEEN_DAYS = 14;     // how long handled payments are remembered
const ONE_AT_A_TIME_MS = 150_000;

const PREVIEW_ORIGIN = /^https:\/\/budget-wise-react-[a-z0-9-]+\.vercel\.app$/;
const LOCAL_ORIGINS = new Set(["http://localhost:5173", "http://localhost:4173"]);
const originAllowed = (o: string | null) => !!o && (PREVIEW_ORIGIN.test(o) || LOCAL_ORIGINS.has(o));
function cors(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": originAllowed(origin) ? origin! : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
}
const json = (origin: string | null, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

// ---------- Banklink ----------

// The key that locks each saved bank login and opens the answers. For the
// pretend banks it is worked out from the test key, so there is nothing extra
// to store. Real banks need their own random one, saved as a secret and backed
// up: if it is lost, everyone has to link again.
async function testSeed(): Promise<string> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(KEY), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode("budgetwise banklink test seed v1") },
    base, 256,
  );
  const b64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
  return "blseed_v1_" + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const bl = new BanklinkV2({ apiKey: KEY || "none", keyProvider: testSeed, timeoutMs: 125_000 });
const codeOf = (e: unknown) => String((e as { code?: string })?.code || "error");

async function newPage(reference: string, bankId: string, dateFrom: string, dateTo: string) {
  const input = {
    reference, bankId, dateFrom, dateTo, fetchTransactions: true,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  try {
    return await bl.linkRequests.create(input);
  } catch (e) {
    // First use ever: tell Banklink our public key, then try again.
    if (codeOf(e) !== "key_required" && codeOf(e) !== "kid_mismatch") throw e;
    await bl.keys.init(await testSeed());
    return await bl.linkRequests.create(input);
  }
}

// Signing in again on a saved bank link. Banklink's toolkit has no call for
// this yet, so it goes straight to their address; the link keeps its id.
async function samePage(reference: string, bankId: string, profileId: string, dateFrom: string, dateTo: string) {
  const mine = (await bl.profiles.list()).find((p) => p.id === profileId);
  if (!mine) return null; // the saved link is gone at Banklink: make a new one
  const res = await fetch("https://api.banklink.co.za/v2/link-requests", {
    method: "POST",
    headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      reference, bankId, profileId, dateFrom, dateTo, fetchTransactions: true, customerKeyId: mine.kid,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error("banklink"), { code: body?.error?.code || body?.code || `http_${res.status}` });
  const made = body?.data ?? body;
  const url = new URL(String(made.url));
  if (url.origin !== "https://link.banklink.co.za" || !/^lr2_test_[0-9a-f]{48}$/.test(url.searchParams.get("request") || "")) {
    throw Object.assign(new Error("banklink"), { code: "hosted_url_invalid" });
  }
  return { id: String(made.id), url: bindHostedUrl(url.toString(), mine.kid) };
}

// ---------- saving ----------

interface Link {
  id: string; user_id: string; bank_id: string; mode: string; status: string;
  request_id: string | null; profile_id: string | null; last_day: string | null;
  last_try_at: string | null; last_error: string | null; open_job: string | null;
  seen: Array<[string, string]>; lang: string;
}

async function save(admin: any, link: Link, data: any, addAccounts: boolean, fetchedTo: string) {
  const list = Array.isArray(data?.accounts) ? data.accounts : null;
  if (!list || (data.type && data.type !== "success")) throw Object.assign(new Error("bad result"), { code: "bad_result" });

  const { data: have, error } = await admin.from("linked_accounts")
    .select("id, account_id, account_mode, created_at").eq("user_id", link.user_id);
  if (error) throw new Error("read accounts: " + error.message);
  const mine = new Map<string, LinkedAcc>((have || []).map((a: any) => [a.account_id, a]));

  let accountsAdded = 0, failed = 0, read = 0;
  const txs = [];
  for (const item of list) {
    const a = item?.account || {};
    const number = String(a.accountNumber || "").replace(/\s/g, "");
    if (!number || ["loan", "investment"].includes(a.accountType)) continue;
    const key = await accountKey(link.user_id, link.bank_id, number);
    // A part of the bank that couldn't be read keeps its old numbers.
    if (item.status && item.status !== "ok") { failed++; continue; }
    read++;
    const current = cents(a.ledgerBalance ?? a.currentBalance);
    const available = cents(a.availableBalance);
    const fields: Record<string, unknown> = {
      plaid_access_token: "banklink:" + link.id,
      last_synced: new Date().toISOString(),
      ...(current !== null ? { balance_current: current / 100 } : {}),
      ...(available !== null ? { balance_available: available / 100 } : {}),
    };
    let row = mine.get(key);
    if (row) {
      await admin.from("linked_accounts").update(fields).eq("id", row.id).eq("user_id", link.user_id);
    } else if (addAccounts) {
      const { data: ins, error: insErr } = await admin.from("linked_accounts").insert({
        user_id: link.user_id,
        account_id: key,
        account_name: String(a.nickname || a.accountName || "Account").slice(0, 120),
        account_type: a.accountType === "credit" ? "credit" : "depository",
        account_subtype: a.accountType === "credit" ? "credit card" : a.accountType === "current" ? "cheque" : a.accountType || "account",
        institution_name: BANKS[link.bank_id].name,
        brand_color: BANKS[link.bank_id].color,
        mask: number.slice(-4),
        currency_code: /^[A-Z]{3}$/.test(a.currency) ? a.currency : "ZAR",
        account_mode: link.mode,
        is_business: false,
        ...fields,
      }).select("id, account_id, account_mode, created_at").single();
      if (insErr) throw new Error("save account: " + insErr.message);
      row = ins as LinkedAcc;
      mine.set(key, row);
      accountsAdded++;
    } else {
      continue; // the person removed this account in the app: leave it out
    }
    const rows = (item.transactions || []).map(readRow).filter((r: unknown) => r !== null);
    for (const { key: txKey, row: r } of await keyRows(key, rows)) {
      txs.push(fromBanklink(r, txKey, key, row!.account_mode || link.mode));
    }
  }

  const seen = new Map<string, string>(link.seen || []);
  const res = await importBankTransactions(admin, link.user_id, "banklink", txs, mine, new Set(seen.keys()));

  // Only move the "last updated" day on when every account could be read, so
  // the next fetch goes back far enough for the one that failed.
  const lastDay = failed || !read ? link.last_day : fetchedTo;
  for (const t of txs) seen.set(t.key, t.date);
  const oldest = addDays(lastDay || fetchedTo, -SEEN_DAYS);
  const { error: saveErr } = await admin.from("banklink_links").update({
    last_day: lastDay,
    last_error: failed ? "some_accounts_failed" : null,
    open_job: null,
    seen: [...seen].filter(([, day]) => day >= oldest),
  }).eq("id", link.id);
  if (saveErr) throw new Error("save link: " + saveErr.message);

  return {
    accounts_added: accountsAdded,
    accounts_failed: failed,
    expenses_added: res.expenses.length,
    income_added: res.income.length,
    pending_added: res.pending,
  };
}

// One worker per bank link at a time, so two taps never pay for two fetches.
async function claim(admin: any, id: string): Promise<boolean> {
  const free = new Date(Date.now() - ONE_AT_A_TIME_MS).toISOString();
  const { data } = await admin.from("banklink_links").update({ last_try_at: new Date().toISOString() })
    .eq("id", id).or(`last_try_at.is.null,last_try_at.lt.${free}`).select("id");
  return !!data?.length;
}
const release = (admin: any, id: string) => admin.from("banklink_links").update({ last_try_at: null }).eq("id", id);

// Has the person finished on Banklink's page? If so, save what came back.
async function collect(admin: any, link: Link) {
  if (!link.request_id) return { state: link.status === "linked" ? "linked" : "none", link_id: link.id };
  const req = await bl.linkRequests.get(link.request_id);
  if (req.status === "pending") return { state: "waiting", link_id: link.id, last_error: req.lastError };
  if (req.status !== "completed") {
    await drop(admin, link);
    return { state: "expired", link_id: link.id };
  }
  if (!(await claim(admin, link.id))) return { state: "waiting", link_id: link.id, last_error: null };
  try {
    let result = null;
    try {
      result = await bl.linkRequests.result(link.request_id);
    } catch (e) {
      // Already opened once but not saved: keep the link, the next Sync fetches it all again.
      if (codeOf(e) !== "result_unavailable" || !req.profileId) throw e;
    }
    const profileId = result?.profileId ?? req.profileId;
    await admin.from("banklink_links")
      .update({ profile_id: profileId, request_id: null, status: "linked", last_error: null }).eq("id", link.id);
    const done = { ...link, profile_id: profileId, request_id: null, status: "linked" };
    const summary = result ? await save(admin, done, result.data, true, saToday()) : {};
    await forget(admin, link.user_id, link.id);
    return { state: "linked", link_id: link.id, ...summary };
  } finally {
    await release(admin, link.id);
  }
}

// A sign-in page that won't be used any more. A bank that was already linked stays.
async function drop(admin: any, link: Link) {
  if (link.profile_id) await admin.from("banklink_links").update({ request_id: null }).eq("id", link.id);
  else await admin.from("banklink_links").delete().eq("id", link.id);
}

// Bank links with no account left in the app: delete the saved login at
// Banklink first, then our own row. If Banklink can't be reached the row stays,
// and this runs again next time.
async function forget(admin: any, userId: string, keep?: string) {
  const { data: links } = await admin.from("banklink_links").select("*").eq("user_id", userId).not("profile_id", "is", null);
  const { data: accs } = await admin.from("linked_accounts").select("plaid_access_token")
    .eq("user_id", userId).like("plaid_access_token", "banklink:%");
  const used = new Set((accs || []).map((a: any) => a.plaid_access_token));
  let removed = 0;
  for (const l of (links || []) as Link[]) {
    if (l.id === keep || used.has("banklink:" + l.id)) continue;
    if (l.request_id) await bl.linkRequests.revoke(l.request_id).catch(() => {});
    try {
      await bl.profiles.delete(l.profile_id!);
    } catch (e) {
      if (!["profile_not_found", "not_found"].includes(codeOf(e))) throw e;
    }
    await admin.from("banklink_links").delete().eq("id", l.id);
    removed++;
  }
  return removed;
}

const NEEDS_LOGIN = new Set(["bank_login_failed", "choice_required", "profile_not_found", "kid_mismatch"]);

async function sync(admin: any, link: Link, tell: (e: unknown) => void) {
  if (!link.profile_id) return { state: "error", code: "not_linked" };
  if (link.status === "needs_login") return { state: "error", code: "bank_login_failed" };
  if (!(await claim(admin, link.id))) return { state: "error", code: "busy" };
  const today = saToday();
  try {
    // An earlier fetch that finished without us: take its answer, it is already paid for.
    if (link.open_job) {
      try {
        const old = await bl.profiles.result(link.open_job);
        if (old.profileId !== link.profile_id) throw Object.assign(new Error("mismatch"), { code: "bad_result" });
        return { state: "done", ...(await save(admin, link, old.data, !link.last_day, today)) };
      } catch (e) {
        if (["job_not_finished", "transport_error"].includes(codeOf(e))) return { state: "error", code: "busy" };
        await admin.from("banklink_links").update({ open_job: null }).eq("id", link.id);
      }
    }
    const data = await bl.profiles.sync(link.profile_id, {
      fromDate: link.last_day ? addDays(link.last_day, -OVERLAP_DAYS) : addDays(today, -FIRST_DAYS),
      toDate: today,
      onStatus: (s) => tell(
        s.stage === "awaiting_qr_scan" ? { stage: s.stage, image: s.image, expires_at: s.expiresAt }
          : s.stage === "awaiting_approval" ? { stage: s.stage, expires_at: s.expiresAt }
          : { stage: s.stage },
      ),
    });
    return { state: "done", ...(await save(admin, link, data, !link.last_day, today)) };
  } catch (e) {
    const code = codeOf(e);
    const jobId = (e as { jobId?: string }).jobId;
    console.error("[bank-banklink] sync", code);
    await admin.from("banklink_links").update({
      last_error: code,
      ...(NEEDS_LOGIN.has(code) ? { status: "needs_login" } : {}),
      ...(jobId && ["timeout", "transport_error"].includes(code) ? { open_job: jobId } : {}),
    }).eq("id", link.id);
    return { state: "error", code };
  } finally {
    await release(admin, link.id);
  }
}

// ---------- requests ----------

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json(origin, 405, { error: "POST only" });
  if (!originAllowed(origin)) return json(origin, 403, { error: "Bank linking is only open on the test copy for now." });
  if (!KEY.startsWith("sk_test_")) return json(origin, 503, { error: "The Banklink test key is not set up." });

  try {
    const anon = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });
    const { data: { user } } = await anon.auth.getUser();
    if (!user) return json(origin, 401, { error: "Not signed in" });
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    const { data: rows, error } = await admin.from("banklink_links").select("*").eq("user_id", user.id).order("created_at");
    if (error) throw new Error("read links: " + error.message);
    const links = (rows || []) as Link[];
    const link = links.find((l) => l.id === body.link_id);

    if (action === "links") {
      return json(origin, 200, {
        links: links.map((l) => ({
          id: l.id, bank: l.bank_id, status: l.status, last_day: l.last_day,
          last_error: l.last_error, waiting: !!l.request_id,
        })),
      });
    }

    if (action === "connect") {
      const bankId = link ? link.bank_id : String(body.bank || "");
      if (!BANKS[bankId]) return json(origin, 400, { error: "Unknown bank" });
      const mode = ["personal", "family", "business"].includes(body.mode) ? body.mode : "personal";
      // One open sign-in page per bank: close the older one.
      for (const l of links) {
        if (!l.request_id || l.bank_id !== bankId) continue;
        await bl.linkRequests.revoke(l.request_id).catch(() => {});
        await drop(admin, l);
      }
      const to = saToday();
      if (link?.profile_id) {
        const from = link.last_day ? addDays(link.last_day, -OVERLAP_DAYS) : addDays(to, -FIRST_DAYS);
        const page = await samePage(link.id, bankId, link.profile_id, from, to);
        if (page) {
          await admin.from("banklink_links").update({ request_id: page.id }).eq("id", link.id);
          return json(origin, 200, { link_id: link.id, url: page.url });
        }
      }
      const id = crypto.randomUUID();
      const page = await newPage(id, bankId, addDays(to, -FIRST_DAYS), to);
      const { error: insErr } = await admin.from("banklink_links").insert({
        id, user_id: user.id, bank_id: bankId, mode: link?.mode || mode, request_id: page.id,
      });
      if (insErr) {
        await bl.linkRequests.revoke(page.id).catch(() => {});
        throw new Error("save link: " + insErr.message);
      }
      return json(origin, 200, { link_id: id, url: page.url });
    }

    if (action === "status") {
      if (link) return json(origin, 200, await collect(admin, link));
      if (body.link_id) return json(origin, 200, { state: "expired" });
      // The person came back later: pick up every page they finished.
      const done = [];
      for (const l of links) if (l.request_id) done.push(await collect(admin, l));
      return json(origin, 200, { links: done });
    }

    if (action === "cancel") {
      if (link?.request_id) {
        await bl.linkRequests.revoke(link.request_id).catch(() => {});
        await drop(admin, link);
      }
      return json(origin, 200, { ok: true });
    }

    if (action === "forget") return json(origin, 200, { removed: await forget(admin, user.id) });

    if (action === "sync") {
      if (!link) return json(origin, 404, { error: "Unknown bank link" });
      const enc = new TextEncoder();
      let beat: ReturnType<typeof setInterval> | undefined;
      const stream = new ReadableStream({
        async start(ctrl) {
          let open = true;
          const tell = (e: unknown) => {
            if (!open) return;
            try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)); } catch { open = false; }
          };
          beat = setInterval(() => tell({ stage: "still_working" }), 10_000);
          tell({ stage: "preparing" });
          try {
            tell(await sync(admin, link, tell));
          } finally {
            clearInterval(beat);
            if (open) try { ctrl.close(); } catch { /* the person closed the page */ }
          }
        },
      });
      return new Response(stream, {
        headers: { ...cors(origin), "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
      });
    }

    return json(origin, 400, { error: "Unknown action" });
  } catch (e) {
    const code = codeOf(e);
    // Our own database messages say what broke; Banklink's come as short codes.
    console.error("[bank-banklink]", code, code === "error" ? (e as Error).message : "");
    return json(origin, 500, { error: "Something went wrong with the bank link. Please try again.", code });
  }
});
