-- ============================================================================
-- Universal Business Catalogue — Live Subscription, 7-Day Trial & Storage Quota
-- Project: Your cataloguerough (hbsvhyiasgpuwxbkytkd)
-- ============================================================================

-- 1. User Subscriptions & 7-Day Free Trial State
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_key text NOT NULL UNIQUE,
  user_id uuid,
  store_id text,
  session_id text NOT NULL,
  plan_code text NOT NULL DEFAULT 'trial_7d',
  plan_type text NOT NULL DEFAULT 'trial',
  price_inr integer NOT NULL DEFAULT 0,
  storage_quota_bytes bigint NOT NULL DEFAULT 104857600, -- 100 MB trial / 1 GB (1073741824) paid
  status text NOT NULL DEFAULT 'trialing',
  trial_started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  subscription_started_at timestamptz,
  subscription_ends_at timestamptz,
  contact_email text,
  contact_phone text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT user_sub_account_key_chk CHECK (
    char_length(account_key) BETWEEN 6 AND 128
  ),
  CONSTRAINT user_sub_session_id_chk CHECK (
    char_length(session_id) BETWEEN 8 AND 128
  ),
  CONSTRAINT user_sub_store_id_chk CHECK (
    store_id IS NULL OR char_length(store_id) <= 64
  ),
  CONSTRAINT user_sub_plan_price_quota_chk CHECK (
    (plan_code = 'trial_7d' AND plan_type = 'trial' AND price_inr = 0 AND storage_quota_bytes = 104857600) OR
    (plan_code = '1_month_199' AND plan_type = 'subscription' AND price_inr = 199 AND storage_quota_bytes = 1073741824) OR
    (plan_code = '3_month_499' AND plan_type = 'subscription' AND price_inr = 499 AND storage_quota_bytes = 1073741824) OR
    (plan_code = '6_month_799' AND plan_type = 'subscription' AND price_inr = 799 AND storage_quota_bytes = 1073741824) OR
    (plan_code = '1_year_1500' AND plan_type = 'subscription' AND price_inr = 1500 AND storage_quota_bytes = 1073741824)
  ),
  CONSTRAINT user_sub_status_chk CHECK (
    status IN ('trialing', 'active', 'expired', 'upgrade_pending')
  ),
  CONSTRAINT user_sub_email_chk CHECK (
    contact_email IS NULL OR (
      char_length(contact_email) BETWEEN 5 AND 254
      AND contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    )
  ),
  CONSTRAINT user_sub_phone_chk CHECK (
    contact_phone IS NULL OR contact_phone ~ '^\+?[0-9]{10,15}$'
  ),
  CONSTRAINT user_sub_metadata_chk CHECK (
    jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 4096
  )
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_id
  ON public.user_subscriptions (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_store_id
  ON public.user_subscriptions (store_id)
  WHERE store_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status_ends
  ON public.user_subscriptions (status, trial_ends_at, subscription_ends_at);


-- 2. Storage Usage Tracking Table
CREATE TABLE IF NOT EXISTS public.subscription_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_key text NOT NULL UNIQUE,
  user_id uuid,
  store_id text,
  session_id text NOT NULL,
  used_bytes bigint NOT NULL DEFAULT 0,
  quota_bytes bigint NOT NULL DEFAULT 104857600,
  product_count integer NOT NULL DEFAULT 0,
  image_count integer NOT NULL DEFAULT 0,
  last_calculated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sub_usage_account_key_chk CHECK (
    char_length(account_key) BETWEEN 6 AND 128
  ),
  CONSTRAINT sub_usage_session_id_chk CHECK (
    char_length(session_id) BETWEEN 8 AND 128
  ),
  CONSTRAINT sub_usage_store_id_chk CHECK (
    store_id IS NULL OR char_length(store_id) <= 64
  ),
  CONSTRAINT sub_usage_used_bytes_chk CHECK (
    used_bytes >= 0 AND used_bytes <= 10737418240
  ),
  CONSTRAINT sub_usage_quota_bytes_chk CHECK (
    quota_bytes IN (104857600, 1073741824)
  ),
  CONSTRAINT sub_usage_counts_chk CHECK (
    product_count >= 0 AND image_count >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_subscription_usage_user_id
  ON public.subscription_usage (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscription_usage_store_id
  ON public.subscription_usage (store_id)
  WHERE store_id IS NOT NULL;


-- 3. Subscription Upgrade Requests / Plan Interest Table (Retained & Updated)
CREATE TABLE IF NOT EXISTS public.subscription_waitlist (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_code text NOT NULL,
  price_inr integer NOT NULL,
  contact_email text,
  contact_phone text,
  contact_info text,
  user_id uuid,
  store_id text,
  session_id text NOT NULL,
  status text NOT NULL DEFAULT 'upgrade_requested',
  source text NOT NULL DEFAULT 'catalogue_web',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sub_waitlist_plan_price_chk CHECK (
    (plan_code = '1_month_199' AND price_inr = 199) OR
    (plan_code = '3_month_499' AND price_inr = 499) OR
    (plan_code = '6_month_799' AND price_inr = 799) OR
    (plan_code = '1_year_1500' AND price_inr = 1500)
  ),
  CONSTRAINT sub_waitlist_email_chk CHECK (
    contact_email IS NULL OR (
      char_length(contact_email) BETWEEN 5 AND 254
      AND contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    )
  ),
  CONSTRAINT sub_waitlist_phone_chk CHECK (
    contact_phone IS NULL OR contact_phone ~ '^\+?[0-9]{10,15}$'
  ),
  CONSTRAINT sub_waitlist_contact_info_chk CHECK (
    contact_info IS NULL OR char_length(contact_info) <= 254
  ),
  CONSTRAINT sub_waitlist_store_id_chk CHECK (
    store_id IS NULL OR char_length(store_id) <= 64
  ),
  CONSTRAINT sub_waitlist_session_id_chk CHECK (
    char_length(session_id) BETWEEN 8 AND 128
  ),
  CONSTRAINT sub_waitlist_source_chk CHECK (
    char_length(source) BETWEEN 1 AND 64
  ),
  CONSTRAINT sub_waitlist_metadata_chk CHECK (
    jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 4096
  )
);

ALTER TABLE public.subscription_waitlist
  DROP CONSTRAINT IF EXISTS sub_waitlist_status_chk;

ALTER TABLE public.subscription_waitlist
  ALTER COLUMN status SET DEFAULT 'upgrade_requested';

ALTER TABLE public.subscription_waitlist
  ADD CONSTRAINT sub_waitlist_status_chk CHECK (
    status IN ('upgrade_requested', 'coming_soon_interest', 'activated')
  );

CREATE INDEX IF NOT EXISTS idx_subscription_waitlist_plan_created
  ON public.subscription_waitlist (plan_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_waitlist_session
  ON public.subscription_waitlist (session_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_waitlist_unique_email_plan
  ON public.subscription_waitlist (lower(contact_email), plan_code)
  WHERE contact_email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_waitlist_unique_phone_plan
  ON public.subscription_waitlist (contact_phone, plan_code)
  WHERE contact_phone IS NOT NULL;


-- 4. Subscription & Trial Tracking Events Table
CREATE TABLE IF NOT EXISTS public.subscription_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_name text NOT NULL,
  plan_code text,
  price_inr integer,
  session_id text NOT NULL,
  user_id uuid,
  store_id text,
  page_path text,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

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
      'subscription_notify_error'
    )
  );

ALTER TABLE public.subscription_events
  DROP CONSTRAINT IF EXISTS sub_events_plan_price_chk;

ALTER TABLE public.subscription_events
  ADD CONSTRAINT sub_events_plan_price_chk CHECK (
    (plan_code IS NULL AND price_inr IS NULL) OR
    (plan_code = 'trial_7d' AND (price_inr IS NULL OR price_inr = 0)) OR
    (plan_code = '1_month_199' AND (price_inr IS NULL OR price_inr = 199)) OR
    (plan_code = '3_month_499' AND (price_inr IS NULL OR price_inr = 499)) OR
    (plan_code = '6_month_799' AND (price_inr IS NULL OR price_inr = 799)) OR
    (plan_code = '1_year_1500' AND (price_inr IS NULL OR price_inr = 1500))
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sub_events_session_id_chk'
      AND conrelid = 'public.subscription_events'::regclass
  ) THEN
    ALTER TABLE public.subscription_events
      ADD CONSTRAINT sub_events_session_id_chk CHECK (char_length(session_id) BETWEEN 8 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sub_events_store_id_chk'
      AND conrelid = 'public.subscription_events'::regclass
  ) THEN
    ALTER TABLE public.subscription_events
      ADD CONSTRAINT sub_events_store_id_chk CHECK (store_id IS NULL OR char_length(store_id) <= 64);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sub_events_page_path_chk'
      AND conrelid = 'public.subscription_events'::regclass
  ) THEN
    ALTER TABLE public.subscription_events
      ADD CONSTRAINT sub_events_page_path_chk CHECK (page_path IS NULL OR char_length(page_path) <= 255);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sub_events_context_chk'
      AND conrelid = 'public.subscription_events'::regclass
  ) THEN
    ALTER TABLE public.subscription_events
      ADD CONSTRAINT sub_events_context_chk CHECK (jsonb_typeof(context) = 'object' AND octet_length(context::text) <= 2048);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_subscription_events_name_created
  ON public.subscription_events (event_name, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_events_plan_created
  ON public.subscription_events (plan_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_events_session_created
  ON public.subscription_events (session_id, created_at DESC);


-- 5. Least-Privilege Grants & Row Level Security (RLS)

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_subscriptions FROM PUBLIC;
REVOKE ALL ON TABLE public.user_subscriptions FROM anon, authenticated;
GRANT INSERT ON TABLE public.user_subscriptions TO anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_subscriptions TO authenticated;

DROP POLICY IF EXISTS "user_sub_anon_insert_trial" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_sub_auth_select_own" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_sub_auth_insert_own" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_sub_auth_update_own" ON public.user_subscriptions;

CREATE POLICY "user_sub_anon_insert_trial"
  ON public.user_subscriptions
  FOR INSERT
  TO anon
  WITH CHECK (
    user_id IS NULL
    AND (
      (plan_code = 'trial_7d' AND plan_type = 'trial' AND price_inr = 0 AND storage_quota_bytes = 104857600 AND status IN ('trialing', 'expired')) OR
      (plan_type = 'subscription' AND status IN ('active', 'upgrade_pending') AND storage_quota_bytes = 1073741824)
    )
  );

CREATE POLICY "user_sub_auth_select_own"
  ON public.user_subscriptions
  FOR SELECT
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));

CREATE POLICY "user_sub_auth_insert_own"
  ON public.user_subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id IS NOT NULL
    AND user_id = (SELECT auth.uid())
    AND (
      (plan_code = 'trial_7d' AND plan_type = 'trial' AND status IN ('trialing', 'expired')) OR
      (plan_type = 'subscription' AND status IN ('active', 'upgrade_pending'))
    )
  );

CREATE POLICY "user_sub_auth_update_own"
  ON public.user_subscriptions
  FOR UPDATE
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id IS NOT NULL
    AND user_id = (SELECT auth.uid())
    AND status IN ('trialing', 'active', 'expired', 'upgrade_pending')
  );


ALTER TABLE public.subscription_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_usage FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_usage FROM PUBLIC;
REVOKE ALL ON TABLE public.subscription_usage FROM anon, authenticated;
GRANT INSERT ON TABLE public.subscription_usage TO anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.subscription_usage TO authenticated;

DROP POLICY IF EXISTS "sub_usage_anon_insert" ON public.subscription_usage;
DROP POLICY IF EXISTS "sub_usage_auth_select_own" ON public.subscription_usage;
DROP POLICY IF EXISTS "sub_usage_auth_insert_own" ON public.subscription_usage;
DROP POLICY IF EXISTS "sub_usage_auth_update_own" ON public.subscription_usage;

CREATE POLICY "sub_usage_anon_insert"
  ON public.subscription_usage
  FOR INSERT
  TO anon
  WITH CHECK (
    user_id IS NULL
    AND quota_bytes IN (104857600, 1073741824)
    AND used_bytes >= 0
  );

CREATE POLICY "sub_usage_auth_select_own"
  ON public.subscription_usage
  FOR SELECT
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));

CREATE POLICY "sub_usage_auth_insert_own"
  ON public.subscription_usage
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));

CREATE POLICY "sub_usage_auth_update_own"
  ON public.subscription_usage
  FOR UPDATE
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()))
  WITH CHECK (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));


ALTER TABLE public.subscription_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_waitlist FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_waitlist FROM PUBLIC;
REVOKE ALL ON TABLE public.subscription_waitlist FROM anon, authenticated;
GRANT INSERT ON TABLE public.subscription_waitlist TO anon, authenticated;
GRANT SELECT ON TABLE public.subscription_waitlist TO authenticated;

DROP POLICY IF EXISTS "sub_waitlist_insert_public" ON public.subscription_waitlist;
DROP POLICY IF EXISTS "sub_waitlist_select_own" ON public.subscription_waitlist;

CREATE POLICY "sub_waitlist_insert_public"
  ON public.subscription_waitlist
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    status IN ('activated', 'upgrade_requested', 'coming_soon_interest')
    AND (
      (plan_code = '1_month_199' AND price_inr = 199) OR
      (plan_code = '3_month_499' AND price_inr = 499) OR
      (plan_code = '6_month_799' AND price_inr = 799) OR
      (plan_code = '1_year_1500' AND price_inr = 1500)
    )
    AND (user_id IS NULL OR user_id = (SELECT auth.uid()))
  );

CREATE POLICY "sub_waitlist_select_own"
  ON public.subscription_waitlist
  FOR SELECT
  TO authenticated
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));


ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_events FROM PUBLIC;
REVOKE ALL ON TABLE public.subscription_events FROM anon, authenticated;
GRANT INSERT ON TABLE public.subscription_events TO anon, authenticated;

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
      'subscription_notify_error'
    )
    AND (user_id IS NULL OR user_id = (SELECT auth.uid()))
  );
