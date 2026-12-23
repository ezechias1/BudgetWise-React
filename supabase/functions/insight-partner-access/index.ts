// Insight (the admin website): partners join by invite, and the founder is
// their second sign-in step. See migration 20261223090000_insight_partner_approval.
//
// Actions (POST JSON):
//   invite         { email }                 founder only, signed in with his code
//   invite_check   { token }                 invite page: whose invite, still valid?
//   invite_accept  { token, name, password } partner sets up their account (waits for founder)
//   begin          { device }                partner signed in with password: in, or ask the founder
//   status         {}                        partner's waiting screen: approved / declined / waiting
//   approval_check { token }                 founder's Confirm page: who, which device, when
//   decide         { token, decision }       founder taps Confirm or Decline
//
// Deploy with verify_jwt OFF: invite pages and the founder's Confirm page work
// without a login. Actions that need a login check it with auth.getUser.
// All links carry a random 256-bit token; only its SHA-256 is stored. Every
// link works once and runs out (invite 3 days, new account 24 hours,
// sign-in 15 minutes).
//
// Secrets: RESEND_ALERTS_KEY (Resend, sending on budgetwiseglobal.com),
// SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (built in).

import { createClient, type User } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const RESEND_KEY = Deno.env.get("RESEND_ALERTS_KEY") || "";

const FROM_HELLO = "BudgetWise <hello@budgetwiseglobal.com>";
const FROM_INSIGHT = "BudgetWise Insight <noreply@budgetwiseglobal.com>";
const LIVE_URL = "https://insight.budgetwiseglobal.com";
const TZ = "Africa/Johannesburg";
const DAY = 86_400_000;
const LIFETIME = { invite: 3 * DAY, account: DAY, signin: 15 * 60_000 };
const DEVICE_DAYS = 7;
const MAX_ASKS_PER_HOUR = 5;

const ALLOWED_ORIGINS = new Set([LIVE_URL, "http://localhost:5174"]);
// Vercel test addresses for this project only (branch previews).
const PREVIEW_RE = /^https:\/\/budgetwise-insight-[a-z0-9-]+-ezechias1s-projects\.vercel\.app$/;
const originOk = (o: string | null) => !!o && (ALLOWED_ORIGINS.has(o) || PREVIEW_RE.test(o));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

class Fail extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

function cors(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": originOk(origin) ? origin! : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ------------------------------------------------------------------ helpers

function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function claimsOf(jwt: string): Record<string, unknown> {
  try {
    const b64 = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
  } catch {
    return {};
  }
}

/** "Chrome on Mac", "Safari on iPhone": rough, so a person can recognise it. */
function deviceName(ua: string): string {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Macintosh|Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [br, os].filter(Boolean).join(" on ") || "an unknown device";
}

const saTime = (iso: string | Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(iso));

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const isStaff = (m: Record<string, unknown>) => m.budgetwise_admin === true || m.insight_access === true;

/** The founder: the one account marked budgetwise_admin. Confirm emails go to him. */
async function founder(): Promise<{ id: string; email: string }> {
  const { data, error } = await admin.rpc("insight_founder");
  if (error || !data?.[0]?.email) throw new Error("founder not found");
  return data[0];
}

async function approvalsApply(userId: string): Promise<boolean> {
  const { data: s } = await admin.from("insight_settings").select("approvals_on").eq("id", 1).maybeSingle();
  if (s?.approvals_on) return true;
  const { data } = await admin.auth.admin.getUserById(userId);
  return data?.user?.app_metadata?.insight_approval_test === true;
}

async function signedIn(req: Request): Promise<{ user: User; jwt: string; meta: Record<string, unknown> }> {
  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  const client = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: { user } } = await client.auth.getUser(jwt);
  if (!user) throw new Fail(401, "signed_out");
  const { data: live } = await admin.auth.admin.getUserById(user.id); // live, not from the token
  return { user, jwt, meta: live?.user?.app_metadata ?? {} };
}

function page(lines: string[], button: { text: string; href: string } | null, foot: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">` +
    lines.map((l) => `<p>${l}</p>`).join("") +
    (button
      ? `<p style="margin:24px 0"><a href="${esc(button.href)}" style="background:#111;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(button.text)}</a></p>`
      : "") +
    `<p style="color:#666;font-size:13px">${foot}</p></div>`;
}

async function sendMail(m: { from: string; to: string; cc?: string[]; subject: string; html: string; text: string }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: m.from, to: [m.to], ...(m.cc?.length ? { cc: m.cc } : {}),
      reply_to: "hello@budgetwiseglobal.com", subject: m.subject, html: m.html, text: m.text,
    }),
  });
  if (!res.ok) {
    console.error("insight-partner-access: Resend refused", res.status, (await res.text()).slice(0, 200));
    throw new Fail(502, "send_failed");
  }
}

// ------------------------------------------------------------------ invite

async function invite(req: Request, body: Record<string, unknown>, base: string) {
  const { user, meta, jwt } = await signedIn(req);
  // Only the founder, signed in with his code.
  if (meta.budgetwise_admin !== true || claimsOf(jwt).aal !== "aal2") throw new Fail(403, "forbidden");

  const email = String(body.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254 || email.endsWith("@budgetwise.app")) throw new Fail(400, "bad_email");
  if (email === (user.email ?? "").toLowerCase()) throw new Fail(400, "bad_email");

  const { data: existingId } = await admin.rpc("insight_user_id_by_email", { p_email: email });
  if (existingId) {
    const { data } = await admin.auth.admin.getUserById(existingId as string);
    if (isStaff(data?.user?.app_metadata ?? {})) throw new Fail(400, "already");
  }

  // A new invite replaces any older one for the same email.
  await admin.from("insight_invites").update({ used_at: new Date().toISOString() })
    .ilike("email", email).is("used_at", null);
  const token = newToken();
  const { data: st } = await admin.from("insight_settings").select("approvals_on").eq("id", 1).maybeSingle();
  const { error } = await admin.from("insight_invites").insert({
    email, token_hash: await sha256(token), invited_by: user.id, test: !st?.approvals_on,
    expires_at: new Date(Date.now() + LIFETIME.invite).toISOString(),
  });
  if (error) throw error;

  const link = `${base}/#invite=${token}`;
  await sendMail({
    from: FROM_HELLO,
    to: email,
    cc: [user.email!],
    subject: "You're invited to BudgetWise Insight",
    text:
      `Hi,\n\nYou're invited to Insight, BudgetWise's private team site.\n\n` +
      `Open this link to set up your account. It works once, for 3 days:\n${link}\n\n` +
      `After you set it up, I'll confirm it's you, and then you can sign in.\n\nEzechias\nBudgetWise\n`,
    html: page(
      ["Hi,", "You're invited to Insight, BudgetWise's private team site.",
        "Tap the button to set up your account. The link works once, for 3 days."],
      { text: "Set up my account", href: link },
      "After you set it up, I'll confirm it's you, and then you can sign in.<br><br>Ezechias<br>BudgetWise",
    ),
  });
  return { ok: true, has_account: !!existingId };
}

async function findInvite(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const { data } = await admin.from("insight_invites")
    .select("id, email, expires_at, used_at, test").eq("token_hash", await sha256(token)).maybeSingle();
  return data;
}

async function inviteCheck(body: Record<string, unknown>) {
  const inv = await findInvite(String(body.token ?? ""));
  if (!inv) return { state: "invalid" };
  if (inv.used_at) return { state: "used" };
  if (new Date(inv.expires_at).getTime() < Date.now()) return { state: "expired" };
  const { data: existingId } = await admin.rpc("insight_user_id_by_email", { p_email: inv.email });
  return { state: "ok", email: inv.email, has_account: !!existingId };
}

async function inviteAccept(body: Record<string, unknown>) {
  const inv = await findInvite(String(body.token ?? ""));
  if (!inv || inv.used_at || new Date(inv.expires_at).getTime() < Date.now()) throw new Fail(400, "invite_gone");
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  const password = String(body.password ?? "");
  if (name.length < 2 || name.length > 60 || /[<>]/.test(name)) throw new Fail(400, "bad_name");

  const { data: existingId } = await admin.rpc("insight_user_id_by_email", { p_email: inv.email });
  let userId: string;
  if (existingId) {
    // Already has a BudgetWise account: they prove it with that password.
    const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
    const { data: s, error } = await anon.auth.signInWithPassword({ email: inv.email, password });
    if (error || !s.user) throw new Fail(400, "wrong_password");
    await anon.auth.signOut({ scope: "local" }); // ends only this check, not their app logins
    userId = s.user.id;
    const { data } = await admin.auth.admin.getUserById(userId);
    const u = data!.user!;
    const { error: upErr } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: { ...u.app_metadata, insight_pending: true, ...(inv.test ? { insight_approval_test: true } : {}) },
      user_metadata: { ...u.user_metadata, insight_name: name },
    });
    if (upErr) throw upErr;
  } else {
    // Same rule as the project's sign-in settings: 12+ characters with a
    // small letter, a capital letter and a number.
    if (password.length < 12) throw new Fail(400, "short_password");
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      throw new Fail(400, "weak_password");
    }
    const { data, error } = await admin.auth.admin.createUser({
      email: inv.email,
      password,
      email_confirm: true,
      user_metadata: { insight_name: name },
      app_metadata: { insight_pending: true, insight_created: true, ...(inv.test ? { insight_approval_test: true } : {}) },
    });
    if (error || !data.user) {
      if (/password/i.test(error?.message ?? "")) throw new Fail(400, "weak_password");
      throw new Fail(400, "create_failed");
    }
    userId = data.user.id;
  }

  // Single use: only the first one wins.
  const { data: won } = await admin.from("insight_invites")
    .update({ used_at: new Date().toISOString(), user_id: userId })
    .eq("id", inv.id).is("used_at", null).select("id");
  if (!won?.length) throw new Fail(400, "invite_gone");
  return { ok: true, email: inv.email };
}

// ------------------------------------------------------------------ partner sign-in

async function begin(req: Request, body: Record<string, unknown>, base: string) {
  const { user, jwt, meta } = await signedIn(req);
  const pending = meta.insight_pending === true;
  if (meta.budgetwise_admin === true) throw new Fail(400, "founder_uses_code");
  if (!isStaff(meta) && !pending) throw new Fail(403, "forbidden");
  if (!(await approvalsApply(user.id))) throw new Fail(403, "off");

  const sessionId = String(claimsOf(jwt).session_id ?? "");
  const device = String(body.device ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(sessionId) || !TOKEN_RE.test(device)) throw new Fail(400, "bad_request");
  const deviceHash = await sha256(`${user.id}:${device}`);
  const devName = deviceName(req.headers.get("User-Agent") || "");

  // Approved on this device in the last 7 days: straight in.
  if (!pending) {
    const { data: dev } = await admin.from("insight_devices").select("approved_at")
      .eq("user_id", user.id).eq("device_hash", deviceHash).maybeSingle();
    if (dev && Date.now() - new Date(dev.approved_at).getTime() < DEVICE_DAYS * DAY) {
      await admin.from("insight_verified_sessions")
        .upsert({ session_id: sessionId, user_id: user.id, verified_at: new Date().toISOString() });
      return { state: "in" };
    }
  }

  // Already asked for this login and still open: keep waiting.
  const { data: open } = await admin.from("insight_approvals").select("id")
    .eq("session_id", sessionId).is("decided_at", null).gt("expires_at", new Date().toISOString()).limit(1);
  if (open?.length && body.again !== true) return { state: "waiting" };

  const { count } = await admin.from("insight_approvals").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).gte("requested_at", new Date(Date.now() - 3_600_000).toISOString());
  if ((count ?? 0) >= MAX_ASKS_PER_HOUR) throw new Fail(429, "too_many");

  const kind = pending ? "account" : "signin";
  const token = newToken();
  const { error } = await admin.from("insight_approvals").insert({
    kind, user_id: user.id, session_id: sessionId, device_hash: deviceHash, device: devName,
    token_hash: await sha256(token),
    expires_at: new Date(Date.now() + LIFETIME[kind]).toISOString(),
  });
  if (error) throw error;

  const f = await founder();
  const name = String(user.user_metadata?.insight_name ?? "") || user.email;
  const link = `${base}/#approve=${token}`;
  const when = saTime(new Date());
  const what = kind === "account" ? "set up a new Insight account" : "is signing in to Insight";
  const lasts = kind === "account" ? "24 hours" : "15 minutes";
  await sendMail({
    from: FROM_INSIGHT,
    to: f.email,
    subject: kind === "account" ? `Confirm ${name}'s new Insight account` : `Confirm ${name}'s sign-in to Insight`,
    text:
      `${name} (${user.email}) ${what}.\nWhen: ${when} (South Africa time)\nDevice: ${devName}\n\n` +
      `If you expected this, open the link and tap Confirm. It works once, for ${lasts}:\n${link}\n\n` +
      `If you didn't expect it, tap Decline or just ignore this email. Nothing opens without your Confirm.\n`,
    html: page(
      [`<b>${esc(name)}</b> (${esc(user.email)}) ${esc(what)}.`,
        `When: <b>${esc(when)}</b> (South Africa time)<br>Device: <b>${esc(devName)}</b>`,
        `If you expected this, tap the button and then Confirm. The link works once, for ${lasts}.`],
      { text: "Review and confirm", href: link },
      "If you didn't expect it, tap Decline or just ignore this email. Nothing opens without your Confirm.",
    ),
  });
  return { state: "waiting" };
}

async function status(req: Request) {
  const { jwt } = await signedIn(req);
  const sessionId = String(claimsOf(jwt).session_id ?? "");
  const { data } = await admin.from("insight_approvals").select("decision, decided_at, expires_at")
    .eq("session_id", sessionId).order("requested_at", { ascending: false }).limit(1).maybeSingle();
  if (!data) return { state: "none" };
  if (data.decision === "approved") return { state: "approved" };
  if (data.decision === "declined") return { state: "declined" };
  if (new Date(data.expires_at).getTime() < Date.now()) return { state: "expired" };
  return { state: "waiting" };
}

// ------------------------------------------------------------------ founder's Confirm page

async function findApproval(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const { data } = await admin.from("insight_approvals")
    .select("id, kind, user_id, session_id, device_hash, device, requested_at, expires_at, decided_at, decision")
    .eq("token_hash", await sha256(token)).maybeSingle();
  return data;
}

async function approvalCheck(body: Record<string, unknown>) {
  const a = await findApproval(String(body.token ?? ""));
  if (!a) return { state: "invalid" };
  if (a.decided_at) return { state: "used", decision: a.decision };
  if (new Date(a.expires_at).getTime() < Date.now()) return { state: "expired" };
  const { data } = await admin.auth.admin.getUserById(a.user_id);
  return {
    state: "ok", kind: a.kind, device: a.device, requested_at: a.requested_at,
    email: data?.user?.email ?? "", name: data?.user?.user_metadata?.insight_name ?? "",
  };
}

async function decide(body: Record<string, unknown>) {
  const a = await findApproval(String(body.token ?? ""));
  const decision = body.decision === "approved" ? "approved" : body.decision === "declined" ? "declined" : null;
  if (!a || !decision) return { state: "invalid" };
  const now = new Date().toISOString();
  // Single use, and only while it hasn't run out. Only the first tap wins.
  const { data: won } = await admin.from("insight_approvals")
    .update({ decided_at: now, decision }).eq("id", a.id).is("decided_at", null).gt("expires_at", now).select("id");
  if (!won?.length) return { state: a.decided_at ? "used" : "expired" };

  const { data } = await admin.auth.admin.getUserById(a.user_id);
  const u = data?.user;
  if (!u) return { state: "invalid" };

  if (decision === "declined") {
    // That login ends now. A declined new account gets no access and can't
    // keep asking (they would need a new invite).
    if (a.kind === "account") {
      await admin.auth.admin.updateUserById(u.id, { app_metadata: { insight_pending: null } });
    }
    await admin.rpc("insight_end_session", { p_session: a.session_id });
    return { state: "declined" };
  }

  const meta = { ...u.app_metadata };
  if (a.kind === "account") {
    if (meta.insight_pending !== true) return { state: "invalid" }; // removed in the meantime
    // Supabase merges app_metadata, so a key is removed by setting it to null.
    meta.insight_pending = null;
    meta.insight_access = true;
    const { error } = await admin.auth.admin.updateUserById(u.id, { app_metadata: meta });
    if (error) throw error;
  } else if (!isStaff(meta)) {
    return { state: "invalid" }; // access was taken away in the meantime
  }
  await admin.from("insight_devices")
    .upsert({ user_id: u.id, device_hash: a.device_hash, device: a.device, approved_at: now });
  await admin.from("insight_verified_sessions")
    .upsert({ session_id: a.session_id, user_id: u.id, verified_at: now });
  return { state: "approved" };
}

// ------------------------------------------------------------------ server

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
  if (!RESEND_KEY) return new Response(JSON.stringify({ error: "Email is not set up" }), { status: 500, headers });

  // Links go back to the site the request came from (live site or a test copy).
  const base = originOk(origin) ? origin! : LIVE_URL;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const out = await (async () => {
      switch (body.action) {
        case "invite": return invite(req, body, base);
        case "invite_check": return inviteCheck(body);
        case "invite_accept": return inviteAccept(body);
        case "begin": return begin(req, body, base);
        case "status": return status(req);
        case "approval_check": return approvalCheck(body);
        case "decide": return decide(body);
        default: throw new Fail(400, "unknown_action");
      }
    })();
    return new Response(JSON.stringify(out), { status: 200, headers });
  } catch (err) {
    if (err instanceof Fail) return new Response(JSON.stringify({ error: err.code }), { status: err.status, headers });
    console.error("insight-partner-access failed", err);
    return new Response(JSON.stringify({ error: "server" }), { status: 500, headers });
  }
});
