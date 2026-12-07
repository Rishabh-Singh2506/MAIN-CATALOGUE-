import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface PlanSpec {
  id: string;
  label: string;
  amountInr: number;
  amountPaise: number;
  days: number;
}

const PLANS: Record<string, PlanSpec> = {
  "1_month_199": { id: "1_month_199", label: "1 Month", amountInr: 199, amountPaise: 19900, days: 30 },
  "3_month_499": { id: "3_month_499", label: "3 Months", amountInr: 499, amountPaise: 49900, days: 90 },
  "6_month_799": { id: "6_month_799", label: "6 Months", amountInr: 799, amountPaise: 79900, days: 180 },
  "1_year_1500": { id: "1_year_1500", label: "1 Year", amountInr: 1500, amountPaise: 150000, days: 365 },
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function sanitizeEmail(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const email = val.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

function sanitizePhone(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const phone = val.replace(/[\s\-().]/g, "");
  return /^\+?[0-9]{10,15}$/.test(phone) ? phone : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
    const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID")?.trim() ?? "";
    const razorpayKeySecret = Deno.env.get("RAZORPAY_KEY_SECRET")?.trim() ?? "";

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Supabase service environment is not configured." }, 500);
    }
    if (!razorpayKeyId || !razorpayKeySecret) {
      return jsonResponse(
        { error: "RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET is missing in Supabase Edge Function Secrets." },
        500,
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }

    const rawPlanId =
      typeof body.plan_id === "string"
        ? body.plan_id.trim()
        : (typeof body.plan_code === "string" ? body.plan_code.trim() : "");
    const plan = PLANS[rawPlanId];
    if (!plan) {
      return jsonResponse({ error: "Invalid subscription plan selected." }, 400);
    }

    const sessionIdRaw = typeof body.session_id === "string" ? body.session_id.trim() : "";
    const sessionId = sessionIdRaw.length >= 8 ? sessionIdRaw.slice(0, 128) : `ubc_${crypto.randomUUID()}`.slice(0, 64);

    const storeIdRaw = typeof body.store_id === "string" ? body.store_id.trim() : "";
    const storeId = storeIdRaw ? storeIdRaw.slice(0, 64) : null;

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Resolve authenticated user strictly from verified JWT if present
    let userId: string | null = null;
    const authHeader = req.headers.get("authorization") ?? "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token && !token.startsWith("sb_publishable_") && token.split(".").length === 3) {
        const { data: userData } = await supabaseAdmin.auth.getUser(token);
        if (userData?.user?.id) {
          userId = userData.user.id;
        }
      }
    }

    const rawIdentifier =
      typeof body.user_identifier === "string"
        ? body.user_identifier.trim()
        : (typeof body.account_key === "string" ? body.account_key.trim() : "");

    let userIdentifier = "";
    if (userId) {
      userIdentifier = `user_${userId}`.slice(0, 128);
    } else if (rawIdentifier.length >= 6 && rawIdentifier.length <= 128) {
      userIdentifier = rawIdentifier;
    } else if (storeId && storeId !== "1") {
      userIdentifier = `store_${storeId}`.slice(0, 128);
    } else {
      userIdentifier = `sess_${sessionId}`.slice(0, 128);
    }

    const contactEmail = sanitizeEmail(body.contact_email);
    const contactPhone = sanitizePhone(body.contact_phone);
    const receipt = `ubc_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`.slice(0, 40);

    // Server-side authoritative amount — never trust client-sent price
    const basicAuth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: plan.amountPaise,
        currency: "INR",
        receipt,
        notes: {
          plan_id: plan.id,
          plan_label: plan.label,
          user_identifier: userIdentifier,
          store_id: storeId ?? "",
          user_id: userId ?? "",
        },
      }),
    });

    const rzpData = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !rzpData?.id) {
      const msg = rzpData?.error?.description || "Failed to create Razorpay order.";
      return jsonResponse({ error: msg, razorpay_status: rzpRes.status }, 502);
    }

    const { error: insertErr } = await supabaseAdmin.from("payment_orders").insert([
      {
        razorpay_order_id: String(rzpData.id),
        user_identifier: userIdentifier,
        user_id: userId,
        store_id: storeId,
        session_id: sessionId,
        plan_id: plan.id,
        amount_paise: plan.amountPaise,
        currency: "INR",
        status: "created",
        receipt,
        contact_email: contactEmail,
        contact_phone: contactPhone,
        metadata: {
          mode: razorpayKeyId.startsWith("rzp_test_") ? "test" : "live",
          plan_label: plan.label,
          amount_inr: plan.amountInr,
        },
      },
    ]);

    if (insertErr) {
      return jsonResponse({ error: `Could not record payment order: ${insertErr.message}` }, 500);
    }

    return jsonResponse({
      orderId: rzpData.id,
      amount: rzpData.amount,
      currency: rzpData.currency ?? "INR",
      keyId: razorpayKeyId,
      planId: plan.id,
      planLabel: plan.label,
      amountInr: plan.amountInr,
      userIdentifier,
      receipt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error.";
    return jsonResponse({ error: message }, 500);
  }
});
