import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Admin-only actions for the Admin page: grant Pro, revoke Pro, delete a user.
//
// Who counts as an admin: a user whose app_metadata has
// budgetwise_admin = true. Only the server can set app_metadata (see the
// 20261212170000_security_hardening.sql migration), so a user can't make
// themselves an admin, and no admin email list lives in the code.
//
// Deploy with verify_jwt on (the default).

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";

const ALLOWED_ORIGINS = new Set([
  "https://budget-wise-react.vercel.app",
  "https://budget-wise-ruby.vercel.app",
  "http://localhost:5173",
  "http://localhost:4173",
  // Capacitor Android app
  "https://localhost",
  "capacitor://localhost",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeadersFor(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : "";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
}

function json(origin: string | null, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(origin), "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeadersFor(origin) });
  }
  if (req.method !== "POST") return json(origin, 405, { error: "Method not allowed" });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await anonClient.auth.getUser();

    if (!caller || caller.app_metadata?.budgetwise_admin !== true) {
      return json(origin, 403, { error: "Forbidden" });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { action, target_user_id } = await req.json();

    if (typeof target_user_id !== "string" || !UUID_RE.test(target_user_id)) {
      return json(origin, 400, { error: "target_user_id required" });
    }

    let result: string;
    switch (action) {
      case "grant_pro": {
        const end = new Date();
        end.setDate(end.getDate() + 30);
        const { error } = await admin
          .from("user_settings")
          .update({ is_pro: true, has_paid: true, subscription_end: end.toISOString() })
          .eq("user_id", target_user_id);
        if (error) throw error;
        result = "Pro granted for 30 days";
        break;
      }

      case "revoke_pro": {
        const { error } = await admin
          .from("user_settings")
          .update({ is_pro: false, has_paid: false, subscription_end: null })
          .eq("user_id", target_user_id);
        if (error) throw error;
        result = "Pro revoked";
        break;
      }

      case "delete_user": {
        if (target_user_id === caller.id) {
          return json(origin, 400, { error: "You can't delete your own admin account here" });
        }
        // Same clean-up as before; most tables also cascade on auth delete.
        for (const table of ["expenses", "savings_goals", "user_settings", "login_events"]) {
          await admin.from(table).delete().eq("user_id", target_user_id);
        }
        const { error } = await admin.auth.admin.deleteUser(target_user_id);
        if (error) throw error;
        result = "User deleted";
        break;
      }

      default:
        return json(origin, 400, { error: "Unknown action" });
    }

    return json(origin, 200, { ok: true, result });
  } catch (err) {
    console.error("admin-actions failed", err);
    return json(origin, 500, { error: "Something went wrong" });
  }
});
