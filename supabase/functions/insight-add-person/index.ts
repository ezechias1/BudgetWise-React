import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Insight (the admin website): add a person who may open it.
//
// Only Insight staff who passed the 6-digit code step (token aal = "aal2")
// can call this. Staff is read live from auth.users app_metadata:
// budgetwise_admin (the founder) or insight_access (people he added).
//
// - Email already has a BudgetWise account: we switch on insight_access.
//   They log in to Insight with their own password and set up the code.
// - New email: we make an account with a one-time temporary password and
//   return it once, for the founder to pass on. The person must change it
//   and set up the 6-digit code on first login. The account is marked
//   insight_created so it never counts as a BudgetWise user.
//
// Deploy with verify_jwt on.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";

const ALLOWED_ORIGINS = new Set([
  "https://insight.budgetwiseglobal.com",
  "https://budgetwise-insight.vercel.app",
  "http://localhost:5174",
]);
// Vercel test addresses for this project only.
const PREVIEW_RE = /^https:\/\/budgetwise-insight-[a-z0-9-]+-ezechias1s-projects\.vercel\.app$/;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function corsHeadersFor(origin: string | null): Record<string, string> {
  const ok = !!origin && (ALLOWED_ORIGINS.has(origin) || PREVIEW_RE.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(origin: string | null, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// The gateway already checked the token's signature (verify_jwt), so
// reading its claims here is safe.
function claimsOf(authHeader: string): Record<string, unknown> | null {
  try {
    const token = authHeader.replace(/^Bearer\s+/i, "");
    const part = token.split(".")[1];
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
  } catch {
    return null;
  }
}

function isStaff(meta: Record<string, unknown> | undefined): boolean {
  return meta?.budgetwise_admin === true || meta?.insight_access === true;
}

function tempPassword(): string {
  // 18 characters from a set without look-alikes (no 0/O, 1/l/I).
  const set = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let out = "";
  for (const b of bytes) out += set[b % set.length];
  return out.slice(0, 6) + "-" + out.slice(6, 12) + "-" + out.slice(12);
}

serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(origin) });
  if (req.method !== "POST") return json(origin, 405, { error: "Method not allowed" });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await anonClient.auth.getUser();
    if (!caller) return json(origin, 401, { error: "Please log in again" });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Read staff status live, not from the token.
    const { data: live } = await admin.auth.admin.getUserById(caller.id);
    if (!isStaff(live?.user?.app_metadata) || claimsOf(authHeader)?.aal !== "aal2") {
      return json(origin, 403, { error: "Forbidden" });
    }

    const body = await req.json().catch(() => ({}));
    const email = String(body?.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return json(origin, 400, { error: "That email doesn't look right" });
    }
    if (email.endsWith("@budgetwise.app")) {
      return json(origin, 400, { error: "That address can't be added" });
    }

    // Is there an account with this email already?
    const { data: existingId } = await admin.rpc("insight_user_id_by_email", { p_email: email });

    if (existingId) {
      const { data: found } = await admin.auth.admin.getUserById(existingId as string);
      const meta = found?.user?.app_metadata ?? {};
      if (isStaff(meta)) return json(origin, 200, { ok: true, existing: true, already: true });
      const { error } = await admin.auth.admin.updateUserById(existingId as string, {
        app_metadata: { ...meta, insight_access: true },
      });
      if (error) throw error;
      return json(origin, 200, { ok: true, existing: true });
    }

    const password = tempPassword();
    const { error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { insight_access: true, insight_created: true, insight_must_reset: true },
    });
    if (error) throw error;

    return json(origin, 200, { ok: true, existing: false, temp_password: password });
  } catch (err) {
    console.error("insight-add-person failed", err);
    return json(origin, 500, { error: "Something went wrong" });
  }
});
