-- ============================================================================
-- Razorpay Payment Orders Table & Subscription RLS Hardening
-- ============================================================================

-- 1. Razorpay Orders / Payment Transactions Table
CREATE TABLE IF NOT EXISTS public.razorpay_orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  razorpay_order_id text NOT NULL UNIQUE,
  razorpay_payment_id text UNIQUE,
  razorpay_signature text,
  account_key text NOT NULL,
  user_id uuid,
  store_id text,
  session_id text NOT NULL,
  plan_code text NOT NULL,
  amount_paise integer NOT NULL,
  amount_inr integer NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'created',
  contact_email text,
  contact_phone text,
  receipt text NOT NULL,
  error_code text,
  error_description text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT rzp_orders_order_id_chk CHECK (char_length(razorpay_order_id) BETWEEN 6 AND 128),
  CONSTRAINT rzp_orders_payment_id_chk CHECK (razorpay_payment_id IS NULL OR char_length(razorpay_payment_id) BETWEEN 6 AND 128),
  CONSTRAINT rzp_orders_account_key_chk CHECK (char_length(account_key) BETWEEN 6 AND 128),
  CONSTRAINT rzp_orders_session_id_chk CHECK (char_length(session_id) BETWEEN 8 AND 128),
  CONSTRAINT rzp_orders_store_id_chk CHECK (store_id IS NULL OR char_length(store_id) <= 64),
  CONSTRAINT rzp_orders_plan_amount_chk CHECK (
    (plan_code = '1_month_199' AND amount_inr = 199 AND amount_paise = 19900) OR
    (plan_code = '3_month_499' AND amount_inr = 499 AND amount_paise = 49900) OR
    (plan_code = '6_month_799' AND amount_inr = 799 AND amount_paise = 79900) OR
    (plan_code = '1_year_1500' AND amount_inr = 1500 AND amount_paise = 150000)
  ),
  CONSTRAINT rzp_orders_currency_chk CHECK (currency = 'INR'),
  CONSTRAINT rzp_orders_status_chk CHECK (status IN ('created', 'paid', 'failed', 'cancelled')),
  CONSTRAINT rzp_orders_email_chk CHECK (
    contact_email IS NULL OR (
      char_length(contact_email) BETWEEN 5 AND 254
      AND contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    )
  ),
  CONSTRAINT rzp_orders_phone_chk CHECK (
    contact_phone IS NULL OR contact_phone ~ '^\+?[0-9]{10,15}$'
  ),
  CONSTRAINT rzp_orders_metadata_chk CHECK (
    jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 4096
  )
);

CREATE INDEX IF NOT EXISTS idx_razorpay_orders_account_created
  ON public.razorpay_orders (account_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_razorpay_orders_user_id
  ON public.razorpay_orders (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_razorpay_orders_status_created
  ON public.razorpay_orders (status, created_at DESC);

ALTER TABLE public.razorpay_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.razorpay_orders FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.razorpay_orders FROM PUBLIC;
REVOKE ALL ON TABLE public.razorpay_orders FROM anon, authenticated;
GRANT SELECT ON TABLE public.razorpay_orders TO authenticated;

DROP POLICY IF EXISTS "razorpay_orders_auth_select_own" ON public.razorpay_orders;
CREATE POLICY "razorpay_orders_auth_select_own"
  ON public.razorpay_orders
  FOR SELECT
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));

-- 2. Expand subscription_events allowed event names for payment lifecycle
ALTER TABLE public.subscription_events
  DROP CONSTRAINT IF EXISTS sub_events_name_chk;

ALTER TABLE public.subscription_events
  ADD CONSTRAINT sub_events_name_chk CHECK (
    event_name IN (
      'trial_started',
      'trial_expiring_soon',
      'trial_expired',
      'upload_blocked_upgrade_prompt',
      'upgrade_cta_clicked',
      'plan_selected',
      'subscription_section_viewed',
      'subscription_plan_clicked',
      'subscription_notify_submitted',
      'subscription_notify_success',
      'subscription_notify_error',
      'payment_order_created',
      'payment_checkout_opened',
      'payment_verified',
      'payment_failed',
      'payment_cancelled'
    )
  );

DROP POLICY IF EXISTS "sub_events_insert_public" ON public.subscription_events;
CREATE POLICY "sub_events_insert_public"
  ON public.subscription_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    event_name IN (
      'trial_started',
      'trial_expiring_soon',
      'trial_expired',
      'upload_blocked_upgrade_prompt',
      'upgrade_cta_clicked',
      'plan_selected',
      'subscription_section_viewed',
      'subscription_plan_clicked',
      'subscription_notify_submitted',
      'subscription_notify_success',
      'subscription_notify_error',
      'payment_order_created',
      'payment_checkout_opened',
      'payment_verified',
      'payment_failed',
      'payment_cancelled'
    )
    AND (user_id IS NULL OR user_id = (SELECT auth.uid()))
  );

-- 3. Harden user_subscriptions & subscription_usage RLS so clients cannot self-activate paid plans
DROP POLICY IF EXISTS "user_sub_anon_insert_trial" ON public.user_subscriptions;
CREATE POLICY "user_sub_anon_insert_trial"
  ON public.user_subscriptions
  FOR INSERT
  TO anon
  WITH CHECK (
    user_id IS NULL
    AND plan_code = 'trial_7d'
    AND plan_type = 'trial'
    AND price_inr = 0
    AND storage_quota_bytes = 104857600
    AND status IN ('trialing', 'expired')
  );

DROP POLICY IF EXISTS "user_sub_auth_insert_own" ON public.user_subscriptions;
CREATE POLICY "user_sub_auth_insert_own"
  ON public.user_subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id IS NOT NULL
    AND user_id = (SELECT auth.uid())
    AND plan_code = 'trial_7d'
    AND plan_type = 'trial'
    AND price_inr = 0
    AND storage_quota_bytes = 104857600
    AND status IN ('trialing', 'expired')
  );

DROP POLICY IF EXISTS "user_sub_auth_update_own" ON public.user_subscriptions;
CREATE POLICY "user_sub_auth_update_own"
  ON public.user_subscriptions
  FOR UPDATE
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id IS NOT NULL
    AND user_id = (SELECT auth.uid())
    AND plan_code = 'trial_7d'
    AND plan_type = 'trial'
    AND price_inr = 0
    AND storage_quota_bytes = 104857600
    AND status IN ('trialing', 'expired')
  );

DROP POLICY IF EXISTS "sub_usage_anon_insert" ON public.subscription_usage;
CREATE POLICY "sub_usage_anon_insert"
  ON public.subscription_usage
  FOR INSERT
  TO anon
  WITH CHECK (
    user_id IS NULL
    AND quota_bytes = 104857600
    AND used_bytes >= 0
  );

DROP POLICY IF EXISTS "sub_usage_auth_insert_own" ON public.subscription_usage;
CREATE POLICY "sub_usage_auth_insert_own"
  ON public.subscription_usage
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id IS NOT NULL
    AND user_id = (SELECT auth.uid())
    AND (
      quota_bytes = 104857600
      OR EXISTS (
        SELECT 1
        FROM public.user_subscriptions us
        WHERE us.account_key = subscription_usage.account_key
          AND us.user_id = (SELECT auth.uid())
          AND us.plan_type = 'subscription'
          AND us.status = 'active'
      )
    )
  );

DROP POLICY IF EXISTS "sub_usage_auth_update_own" ON public.subscription_usage;
CREATE POLICY "sub_usage_auth_update_own"
  ON public.subscription_usage
  FOR UPDATE
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id IS NOT NULL
    AND user_id = (SELECT auth.uid())
    AND (
      quota_bytes = 104857600
      OR EXISTS (
        SELECT 1
        FROM public.user_subscriptions us
        WHERE us.account_key = subscription_usage.account_key
          AND us.user_id = (SELECT auth.uid())
          AND us.plan_type = 'subscription'
          AND us.status = 'active'
      )
    )
  );
