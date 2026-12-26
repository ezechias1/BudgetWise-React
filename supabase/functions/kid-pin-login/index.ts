import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Kid PIN sign-in with lockout.
//
// The kid app sends { member_id, pin }. This function checks the PIN against a
// keyed hash (kid_pin_secrets.pin_hmac), counts wrong PINs, locks the kid out
// after 5 in a row, and only on a correct PIN hands back the kid's real auth
// password, which the app then uses with supabase.auth.signInWithPassword.
// That sign-in still runs from the kid's own device, so Supabase's per-IP
// limit stays per device.
//
// The auth password is an HMAC of the PIN keyed by KID_PIN_PEPPER, so it can't
// be worked out from the PIN and the member id the way the old
// kid_<pin>_<8 hex> password could. Kids created before this change still have
// the old password: their first correct PIN here moves them to the new one.
//
// Deploy with verify_jwt = false (kids have no session yet). Needs the secrets
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY and KID_PIN_PEPPER
// (a long random string; the same value in create-kid-user and reset-kid-pin).

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const PEPPER = Deno.env.get("KID_PIN_PEPPER") || "";

const ALLOWED_ORIGINS = new Set([
  "https://app.budgetwiseglobal.com",
  "https://budget-wise-react.vercel.app",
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

async function hmac(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(PEPPER),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)),
  );
  return btoa(String.fromCharCode(...sig))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Keep these two in step with create-kid-user and reset-kid-pin.
const pinHmac = (memberId: string, pin: string) => hmac(`pin:${memberId}:${pin}`);
const authPassword = async (memberId: string, pin: string) =>
  `kid2_${(await hmac(`pw:${memberId}:${pin}`)).slice(0, 40)}`;

// The password scheme used before this change. Only used to move old kids over.
function legacyPassword(pin: string, memberId: string): string {
  return `kid_${pin}_${memberId.replace(/-/g, "").slice(0, 8)}`;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeadersFor(origin) });
  }
  if (req.method !== "POST") return json(origin, 405, { status: "error" });
  if (!PEPPER || PEPPER.length < 32) {
    console.error("[kid-pin-login] KID_PIN_PEPPER is missing or too short");
    return json(origin, 500, { status: "error" });
  }

  try {
    const { member_id, pin } = (await req.json()) as { member_id?: string; pin?: string };
    if (!member_id || !UUID_RE.test(member_id) || !pin || !/^\d{4}$/.test(pin)) {
      return json(origin, 400, { status: "wrong_pin" });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: member } = await admin
      .from("family_members")
      .select("id, auth_user_id")
      .eq("id", member_id)
      .maybeSingle();
    // Same answer as a wrong PIN, so the endpoint doesn't reveal which ids exist.
    if (!member?.auth_user_id) return json(origin, 401, { status: "wrong_pin" });

    // Count this try before checking it. The database does this one try at a
    // time, so many tries sent at once can't all slip past the lock: the 5th
    // wrong try in a row sets the lock and every try after it is refused.
    const { data: claimRows, error: claimErr } = await admin.rpc("kid_pin_claim_attempt", {
      p_member: member.id,
    });
    if (claimErr) {
      console.error("[kid-pin-login] could not count the try", { member: member.id, error: claimErr });
      return json(origin, 500, { status: "error" });
    }
    const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
    if (!claim?.allowed) {
      return json(origin, 423, { status: "locked", locked_until: claim?.locked_until ?? null });
    }

    const { data: secret } = await admin
      .from("kid_pin_secrets")
      .select("pin_hmac")
      .eq("member_id", member.id)
      .maybeSingle();

    const givenHmac = await pinHmac(member.id, pin);
    let ok = false;

    if (secret?.pin_hmac) {
      ok = timingSafeEqual(secret.pin_hmac, givenHmac);
    } else {
      // Kid made before this change: check the PIN the old way, once, then
      // move them to the new password so the old one stops working.
      const anon = createClient(SUPABASE_URL, ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await anon.auth.signInWithPassword({
        email: `kid-${member.id}@budgetwise.app`,
        password: legacyPassword(pin, member.id),
      });
      if (!error) {
        ok = true;
        await anon.auth.signOut().catch(() => {});
        const { error: updErr } = await admin.auth.admin.updateUserById(
          member.auth_user_id,
          { password: await authPassword(member.id, pin) },
        );
        if (updErr) {
          console.error("[kid-pin-login] could not move kid to new password", { member: member.id, error: updErr });
          return json(origin, 500, { status: "error" });
        }
      } else if (error.status === 429) {
        return json(origin, 429, { status: "rate_limited" });
      }
    }

    if (!ok) {
      // This try was already counted above.
      if (claim.locked_until && new Date(claim.locked_until) > new Date()) {
        return json(origin, 423, { status: "locked", locked_until: claim.locked_until });
      }
      return json(origin, 401, {
        status: "wrong_pin",
        attempts_left: 5 - ((claim.failed_count ?? 0) % 5),
      });
    }

    // Correct PIN: store the keyed hash and clear the counter.
    const { error: upErr } = await admin.from("kid_pin_secrets").upsert({
      member_id: member.id,
      pin_hmac: givenHmac,
      failed_count: 0,
      locked_until: null,
      updated_at: new Date().toISOString(),
    });
    if (upErr) {
      console.error("[kid-pin-login] could not save PIN state", { member: member.id, error: upErr });
      return json(origin, 500, { status: "error" });
    }

    return json(origin, 200, {
      status: "ok",
      email: `kid-${member.id}@budgetwise.app`,
      password: await authPassword(member.id, pin),
    });
  } catch (err) {
    console.error("[kid-pin-login] unhandled", err);
    return json(origin, 500, { status: "error" });
  }
});
