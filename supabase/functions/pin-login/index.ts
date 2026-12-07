import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Owner PIN login: verifies email/mobile + 6-digit PIN on the server
// (hashed PIN, per-user lockout, per-IP limit) and returns a real
// Supabase session. The PIN never leaves the server side for checking.

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// Read the session id from a Supabase access token (no signature check needed:
// the token was just issued to us by Supabase).
function sessionIdFromJwt(token: string): string | null {
  try {
    const part = token.split(".")[1] || "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4);
    const payload = JSON.parse(atob(b64));
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch {
    return null;
  }
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const first = fwd.split(",")[0].trim();
  return first || req.headers.get("cf-connecting-ip") || "unknown";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceKey) return json({ error: "Server not configured." }, 500);

    let body: { identifier?: unknown; pin?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid request." }, 400);
    }
    const identifier = typeof body.identifier === "string" ? body.identifier.trim().slice(0, 254) : "";
    const pin = typeof body.pin === "string" ? body.pin.trim() : "";
    if (!identifier || !/^\d{6}$/.test(pin)) {
      return json({ error: "Enter your email / mobile and 6-digit PIN." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: check, error: checkErr } = await admin.rpc("pin_login_check", {
      p_identifier: identifier,
      p_pin: pin,
      p_ip: clientIp(req),
    });
    if (checkErr) {
      console.error("pin_login_check error", checkErr.message);
      return json({ error: "Login failed. Please try again." }, 500);
    }

    const status = check?.status;
    if (status === "rate_limited") {
      return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
    }
    if (status === "locked") {
      return json({ error: "PIN locked after 5 wrong attempts. Try after 15 minutes or use Forgot PIN.", code: "locked" }, 423);
    }
    if (status === "reverify" && check?.email) {
      // PIN is correct but the 2-day email KYC is due: app must verify by email OTP.
      return json({
        error: "Please verify your email with OTP (required every 2 days).",
        code: "reverify",
        email: check.email,
      }, 403);
    }
    if (status !== "ok" || !check?.email) {
      const left = typeof check?.left === "number" ? check.left : null;
      return json({
        error: left !== null ? `Wrong email/mobile or PIN. ${left} attempt(s) left.` : "Wrong email/mobile or PIN.",
        code: "invalid",
      }, 401);
    }

    // Mint a session for the verified owner (no email is sent).
    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: check.email,
    });
    const tokenHash = link?.properties?.hashed_token;
    if (linkErr || !tokenHash) {
      console.error("generateLink error", linkErr?.message);
      return json({ error: "Login failed. Please try again." }, 500);
    }

    const verifier = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: sess, error: verifyErr } = await verifier.auth.verifyOtp({
      token_hash: tokenHash,
      type: "email",
    });
    if (verifyErr || !sess?.session) {
      console.error("verifyOtp error", verifyErr?.message);
      return json({ error: "Login failed. Please try again." }, 500);
    }

    // Remember that this session came from PIN (it cannot be used for email KYC).
    const sid = sessionIdFromJwt(sess.session.access_token);
    if (!sid) {
      console.error("no session_id in token");
      return json({ error: "Login failed. Please try again." }, 500);
    }
    const { error: regErr } = await admin.rpc("register_pin_session", {
      p_session_id: sid,
      p_user_id: sess.session.user.id,
    });
    if (regErr) {
      console.error("register_pin_session error", regErr.message);
      return json({ error: "Login failed. Please try again." }, 500);
    }

    return json({
      access_token: sess.session.access_token,
      refresh_token: sess.session.refresh_token,
      user_id: sess.session.user.id,
    });
  } catch (err) {
    console.error("pin-login unexpected", err instanceof Error ? err.message : String(err));
    return json({ error: "Login failed. Please try again." }, 500);
  }
});
