import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-razorpay-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUB_QUOTA_BYTES = 1073741824; // 1 GB (1024 MB)
const MS_PER_DAY = 86400000;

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

function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length === 0 || normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function activatePaidSubscription(params: {
  supabaseAdmin: SupabaseClient;
  orderRow: Record<string, unknown>;
  plan: PlanSpec;
  paymentId: string;
  signature: string;
  userId: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  paymentMethod: string | null;
  usedBytes: number;
  productCount: number;
  imageCount: number;
}) {
  const {
    supabaseAdmin,
    orderRow,
    plan,
    paymentId,
    signature,
    userId,
    contactEmail,
    contactPhone,
    paymentMethod,
    usedBytes,
    productCount,
    imageCount,
  } = params;

  const orderId = String(orderRow.razorpay_order_id);
  const userIdentifier = String(orderRow.user_identifier);
  const storeId = typeof orderRow.store_id === "string" ? orderRow.store_id : null;
  const sessionId = String(orderRow.session_id);

  // Idempotency: return active subscription if already marked paid
  if (orderRow.status === "paid") {
    const { data: existingSub } = await supabaseAdmin
      .from("user_subscriptions")
      .select("*")
      .eq("account_key", userIdentifier)
      .maybeSingle();

    return {
      alreadyProcessed: true,
      subscription: existingSub
        ? {
            accountKey: existingSub.account_key,
            planCode: existingSub.plan_code,
            planType: existingSub.plan_type,
            status: existingSub.status,
            trialStartedAt: existingSub.trial_started_at,
            trialEndsAt: existingSub.trial_ends_at,
            subscriptionStartedAt: existingSub.subscription_started_at,
            subscriptionEndsAt: existingSub.subscription_ends_at,
            quotaBytes: existingSub.storage_quota_bytes,
            storageLimitMb: 1024,
          }
        : null,
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const { data: existingSub } = await supabaseAdmin
    .from("user_subscriptions")
    .select("trial_started_at, trial_ends_at, subscription_started_at, subscription_ends_at, status, plan_type")
    .eq("account_key", userIdentifier)
    .maybeSingle();

  let baseMs = nowMs;
  if (
    existingSub?.plan_type === "subscription" &&
    existingSub?.status === "active" &&
    existingSub?.subscription_ends_at
  ) {
    const prevEndMs = new Date(existingSub.subscription_ends_at).getTime();
    if (Number.isFinite(prevEndMs) && prevEndMs > nowMs) {
      baseMs = prevEndMs;
    }
  }

  const subStartedIso =
    existingSub?.subscription_started_at && baseMs > nowMs ? existingSub.subscription_started_at : nowIso;
  const subEndsIso = new Date(baseMs + plan.days * MS_PER_DAY).toISOString();
  const trialStartedIso = existingSub?.trial_started_at || nowIso;
  const trialEndsIso = existingSub?.trial_ends_at || nowIso;

  const existingMeta =
    typeof orderRow.metadata === "object" && orderRow.metadata !== null
      ? (orderRow.metadata as Record<string, unknown>)
      : {};

  const { error: orderUpdateErr } = await supabaseAdmin
    .from("payment_orders")
    .update({
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
      status: "paid",
      verified_at: nowIso,
      updated_at: nowIso,
      contact_email: contactEmail,
      contact_phone: contactPhone,
      metadata: {
        ...existingMeta,
        payment_method: paymentMethod,
      },
    })
    .eq("razorpay_order_id", orderId);

  if (orderUpdateErr) {
    throw new Error(`Failed to update payment order: ${orderUpdateErr.message}`);
  }

  const { error: subUpsertErr } = await supabaseAdmin.from("user_subscriptions").upsert(
    [
      {
        account_key: userIdentifier,
        user_id: userId,
        store_id: storeId,
        session_id: sessionId,
        plan_code: plan.id,
        plan_type: "subscription",
        price_inr: plan.amountInr,
        storage_quota_bytes: SUB_QUOTA_BYTES,
        status: "active",
        trial_started_at: trialStartedIso,
        trial_ends_at: trialEndsIso,
        subscription_started_at: subStartedIso,
        subscription_ends_at: subEndsIso,
        contact_email: contactEmail,
        contact_phone: contactPhone,
        metadata: {
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          payment_method: paymentMethod,
          storage_limit_mb: 1024,
        },
        updated_at: nowIso,
      },
    ],
    { onConflict: "account_key" },
  );

  if (subUpsertErr) {
    throw new Error(`Failed to activate subscription: ${subUpsertErr.message}`);
  }

  await supabaseAdmin.from("subscription_usage").upsert(
    [
      {
        account_key: userIdentifier,
        user_id: userId,
        store_id: storeId,
        session_id: sessionId,
        used_bytes: Math.max(0, usedBytes),
        quota_bytes: SUB_QUOTA_BYTES,
        product_count: Math.max(0, productCount),
        image_count: Math.max(0, imageCount),
        last_calculated_at: nowIso,
        updated_at: nowIso,
      },
    ],
    { onConflict: "account_key" },
  );

  try {
    await supabaseAdmin.from("subscription_waitlist").insert([
      {
        plan_code: plan.id,
        price_inr: plan.amountInr,
        contact_email: contactEmail,
        contact_phone: contactPhone,
        contact_info: contactEmail || contactPhone,
        user_id: userId,
        store_id: storeId,
        session_id: sessionId,
        status: "activated",
        source: "razorpay_checkout",
        metadata: {
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          payment_method: paymentMethod,
        },
      },
    ]);
  } catch (_) {}

  try {
    await supabaseAdmin.from("subscription_events").insert([
      {
        event_name: "payment_verified",
        plan_code: plan.id,
        price_inr: plan.amountInr,
        session_id: sessionId,
        user_id: userId,
        store_id: storeId,
        page_path: "/",
        context: {
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          payment_method: paymentMethod,
          storage_limit_mb: 1024,
        },
      },
    ]);
  } catch (_) {}

  return {
    alreadyProcessed: false,
    subscription: {
      accountKey: userIdentifier,
      planCode: plan.id,
      planType: "subscription",
      status: "active",
      trialStartedAt: trialStartedIso,
      trialEndsAt: trialEndsIso,
      subscriptionStartedAt: subStartedIso,
      subscriptionEndsAt: subEndsIso,
      quotaBytes: SUB_QUOTA_BYTES,
      storageLimitMb: 1024,
    },
  };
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
    const webhookSecret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET")?.trim() ?? "";

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Supabase service environment is not configured." }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const rawBody = await req.text();
    const webhookSigHeader = req.headers.get("x-razorpay-signature")?.trim() ?? "";

    // Optional Razorpay Webhook flow (order.paid / payment.captured)
    if (webhookSigHeader) {
      if (!webhookSecret) {
        return jsonResponse({ error: "RAZORPAY_WEBHOOK_SECRET is not configured." }, 500);
      }
      const expectedWebhookSig = await computeHmacSha256Hex(webhookSecret, rawBody);
      if (!timingSafeEqualHex(expectedWebhookSig, webhookSigHeader)) {
        return jsonResponse({ verified: false, error: "Invalid webhook signature." }, 400);
      }

      const evt = JSON.parse(rawBody);
      const eventType = String(evt?.event ?? "");
      if (!["payment.captured", "order.paid"].includes(eventType)) {
        return jsonResponse({ received: true, ignored: eventType });
      }

      const payEntity = evt?.payload?.payment?.entity ?? {};
      const orderId = String(payEntity.order_id ?? evt?.payload?.order?.entity?.id ?? "").trim();
      const paymentId = String(payEntity.id ?? "").trim();
      if (!orderId || !paymentId) {
        return jsonResponse({ error: "Webhook payload missing order_id or payment_id." }, 400);
      }

      const { data: orderRow } = await supabaseAdmin
        .from("payment_orders")
        .select("*")
        .eq("razorpay_order_id", orderId)
        .maybeSingle();

      if (!orderRow) {
        return jsonResponse({ received: true, warning: "Order not found locally." });
      }

      const plan = PLANS[String(orderRow.plan_id)];
      if (!plan) {
        return jsonResponse({ error: "Order references invalid plan." }, 400);
      }

      const result = await activatePaidSubscription({
        supabaseAdmin,
        orderRow,
        plan,
        paymentId,
        signature: webhookSigHeader,
        userId: (orderRow.user_id as string | null) ?? null,
        contactEmail: (orderRow.contact_email as string | null) ?? sanitizeEmail(payEntity.email),
        contactPhone: (orderRow.contact_phone as string | null) ?? sanitizePhone(payEntity.contact),
        paymentMethod: typeof payEntity.method === "string" ? payEntity.method : null,
        usedBytes: 0,
        productCount: 0,
        imageCount: 0,
      });

      return jsonResponse({ verified: true, via: "webhook", ...result });
    }

    // Standard client Checkout verification flow
    if (!razorpayKeyId || !razorpayKeySecret) {
      return jsonResponse(
        { error: "RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET is missing in Supabase Edge Function Secrets." },
        500,
      );
    }

    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(rawBody);
    } catch (_) {
      body = null;
    }
    if (!body || typeof body !== "object") {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }

    const orderId = typeof body.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
    const paymentId = typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
    const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";

    if (!orderId || !paymentId || !signature) {
      return jsonResponse({ error: "Missing razorpay_order_id, razorpay_payment_id, or razorpay_signature." }, 400);
    }

    const { data: orderRow, error: orderFetchErr } = await supabaseAdmin
      .from("payment_orders")
      .select("*")
      .eq("razorpay_order_id", orderId)
      .maybeSingle();

    if (orderFetchErr || !orderRow) {
      return jsonResponse({ error: "Payment order not found." }, 404);
    }

    const plan = PLANS[String(orderRow.plan_id)];
    if (!plan) {
      return jsonResponse({ error: "Order references an invalid plan." }, 400);
    }

    const expectedSig = await computeHmacSha256Hex(razorpayKeySecret, `${orderId}|${paymentId}`);
    if (!timingSafeEqualHex(expectedSig, signature)) {
      if (orderRow.status !== "paid") {
        const prevMeta =
          typeof orderRow.metadata === "object" && orderRow.metadata !== null
            ? (orderRow.metadata as Record<string, unknown>)
            : {};
        await supabaseAdmin
          .from("payment_orders")
          .update({
            status: "failed",
            razorpay_payment_id: paymentId,
            metadata: { ...prevMeta, error_code: "SIGNATURE_MISMATCH" },
            updated_at: new Date().toISOString(),
          })
          .eq("razorpay_order_id", orderId);
      }
      return jsonResponse({ verified: false, error: "Payment signature verification failed." }, 400);
    }

    // Cross-check payment directly with Razorpay Payments API
    let paymentMethod: string | null = null;
    const basicAuth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    const rzpPayRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      method: "GET",
      headers: { Authorization: `Basic ${basicAuth}` },
    });

    if (rzpPayRes.ok) {
      const payData = await rzpPayRes.json().catch(() => null);
      if (payData) {
        if (payData.order_id && payData.order_id !== orderId) {
          return jsonResponse({ verified: false, error: "Payment does not belong to this order." }, 400);
        }
        if (typeof payData.amount === "number" && payData.amount !== orderRow.amount_paise) {
          return jsonResponse({ verified: false, error: "Payment amount mismatch." }, 400);
        }
        if (payData.status && !["captured", "authorized"].includes(String(payData.status))) {
          return jsonResponse({ verified: false, error: `Payment status is ${payData.status}.` }, 400);
        }
        paymentMethod = typeof payData.method === "string" ? payData.method : null;
      }
    }

    let userId: string | null = (orderRow.user_id as string | null) ?? null;
    const authHeader = req.headers.get("authorization") ?? "";
    if (!userId && authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token && !token.startsWith("sb_publishable_") && token.split(".").length === 3) {
        const { data: userData } = await supabaseAdmin.auth.getUser(token);
        if (userData?.user?.id) userId = userData.user.id;
      }
    }

    const contactEmail = sanitizeEmail(body.contact_email) ?? (orderRow.contact_email as string | null) ?? null;
    const contactPhone = sanitizePhone(body.contact_phone) ?? (orderRow.contact_phone as string | null) ?? null;

    const activation = await activatePaidSubscription({
      supabaseAdmin,
      orderRow,
      plan,
      paymentId,
      signature,
      userId,
      contactEmail,
      contactPhone,
      paymentMethod,
      usedBytes: Math.max(0, Number(body.used_bytes) || 0),
      productCount: Math.max(0, Math.round(Number(body.product_count) || 0)),
      imageCount: Math.max(0, Math.round(Number(body.image_count) || 0)),
    });

    return jsonResponse({
      verified: true,
      alreadyProcessed: activation.alreadyProcessed,
      orderId,
      paymentId,
      subscription: activation.subscription,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected verification error.";
    return jsonResponse({ error: message }, 500);
  }
});
