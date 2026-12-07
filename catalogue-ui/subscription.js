/* ==========================================================================
   JEWEL CATALOGUE — LIVE SUBSCRIPTION, 7-DAY TRIAL & STORAGE QUOTA CONTROLLER
   (catalogue-ui/subscription.js)
   - Bottom section shows ONLY the real Plan + Storage Usage Bar + Upgrade CTA
   - 7-Day Free Trial (100 MB) -> Upgrades to 1 GB Active Plan (hides plans!)
   - <= 2 Days Expiry Warning + Expired Notice (Catalogue stays visible!)
   - Blocks new uploads/additions when expired or quota exceeded with Upgrade Modal
   ========================================================================== */

(function () {
  'use strict';

  const FALLBACK_SUPABASE_URL = 'https://hbsvhyiasgpuwxbkytkd.supabase.co';
  const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_D9T2ML4EXmx1mdu6qwkMVQ_WU49_Z6M';
  const RAZORPAY_KEY_ID = 'rzp_test_U7zKn5nFI0YLGr';
  const RAZORPAY_CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

  const TRIAL_DAYS = 7;
  const EXPIRY_WARNING_DAYS = 2;
  const TRIAL_QUOTA_BYTES = 100 * 1024 * 1024; // 100 MB
  const SUB_QUOTA_BYTES = 1024 * 1024 * 1024;  // 1 GB
  const ESTIMATED_IMAGE_BYTES = 180 * 1024;    // Conservative baseline per existing product image
  const MS_PER_DAY = 86400000;

  const SESSION_STORAGE_KEY = 'ubc_sub_session_id';
  const STATE_STORAGE_PREFIX = 'ubc_sub_state_v2:';
  const EVENT_DEDUPE_PREFIX = 'ubc_sub_evt_once:';
  const SUBMIT_COOLDOWN_MS = 3000;

  const PLANS = [
    {
      code: '1_month_199',
      duration: '1 Month',
      days: 30,
      price: 199,
      priceDisplay: '₹199',
      periodLabel: '/ month',
      storageBytes: SUB_QUOTA_BYTES,
      storageLabel: '1 GB Storage',
      tag: 'Starter',
      tagVariant: 'default',
      description: 'Flexible monthly plan with 1 GB catalogue storage and unlimited product uploads.'
    },
    {
      code: '3_month_499',
      duration: '3 Months',
      days: 90,
      price: 499,
      priceDisplay: '₹499',
      periodLabel: '/ 3 months',
      storageBytes: SUB_QUOTA_BYTES,
      storageLabel: '1 GB Storage',
      tag: 'Popular',
      tagVariant: 'default',
      description: 'Save ₹98 vs monthly billing with 1 GB storage and priority WhatsApp enquiry tools.'
    },
    {
      code: '6_month_799',
      duration: '6 Months',
      days: 180,
      price: 799,
      priceDisplay: '₹799',
      periodLabel: '/ 6 months',
      storageBytes: SUB_QUOTA_BYTES,
      storageLabel: '1 GB Storage',
      tag: 'Smart Save',
      tagVariant: 'default',
      description: 'Save ₹395 over 6 months with 1 GB storage and live gold/silver rate calculator.'
    },
    {
      code: '1_year_1500',
      duration: '1 Year',
      days: 365,
      price: 1500,
      priceDisplay: '₹1500',
      periodLabel: '/ year',
      storageBytes: SUB_QUOTA_BYTES,
      storageLabel: '1 GB Storage',
      tag: 'Best Value',
      tagVariant: 'best',
      description: 'Full-year storefront membership — 1 GB storage and save ₹888 annually.'
    }
  ];

  const PLAN_BY_CODE = PLANS.reduce((acc, p) => {
    acc[p.code] = p;
    return acc;
  }, {});

  const runtime = {
    selectedPlanCode: '3_month_499',
    isSubmitting: false,
    lastSubmitAt: 0,
    lastSubmittedKey: '',
    pendingUploadBytes: 0,
    blockReasonMessage: '',
    forceShowPlansInModal: false,
    justUpgradedMessage: '',
    fallbackClient: null,
    cachedUserId: null,
    lastSyncedAccountKey: null,
    state: null
  };

  /* --- Utility Helpers --- */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b >= 1024 * 1024 * 1024) return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
    if (b >= 1024) return Math.round(b / 1024) + ' KB';
    return b + ' B';
  }

  function formatDateShort(iso) {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (_) {
      return '';
    }
  }

  function getSessionId() {
    try {
      let id = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (id && id.length >= 8) return id;
      const rand = (window.crypto && typeof window.crypto.randomUUID === 'function')
        ? window.crypto.randomUUID()
        : `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      id = `ubc_${rand}`.slice(0, 64);
      sessionStorage.setItem(SESSION_STORAGE_KEY, id);
      return id;
    } catch (_) {
      return `ubc_${Date.now().toString(36)}_mem`;
    }
  }

  function getSupabaseClient() {
    try {
      if (typeof supabaseClient !== 'undefined' && supabaseClient && typeof supabaseClient.from === 'function') {
        return supabaseClient;
      }
    } catch (_) {}

    if (window.supabaseClient && typeof window.supabaseClient.from === 'function') {
      return window.supabaseClient;
    }

    if (!runtime.fallbackClient && window.supabase && typeof window.supabase.createClient === 'function') {
      runtime.fallbackClient = window.supabase.createClient(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY);
    }
    return runtime.fallbackClient;
  }

  function getStoreContext() {
    let storeId = null;
    try {
      if (typeof currentStoreId !== 'undefined' && currentStoreId !== null) {
        storeId = String(currentStoreId).slice(0, 64);
      }
    } catch (_) {}

    let isOwnerLoggedIn = false;
    try {
      if (typeof isOwner !== 'undefined') isOwnerLoggedIn = Boolean(isOwner);
    } catch (_) {}

    let productCount = 0;
    let imageCount = 0;
    try {
      if (typeof productsList !== 'undefined' && Array.isArray(productsList)) {
        productCount = productsList.length;
        imageCount = productsList.reduce((sum, p) => sum + (Array.isArray(p?.images) ? p.images.length : 0), 0);
      }
    } catch (_) {}

    return { storeId, isOwnerLoggedIn, productCount, imageCount };
  }

  async function resolveAuthUserId(client) {
    if (!client || !client.auth || typeof client.auth.getSession !== 'function') return null;
    try {
      const { data } = await client.auth.getSession();
      const uid = data && data.session && data.session.user ? data.session.user.id : null;
      runtime.cachedUserId = uid;
      return uid;
    } catch (_) {
      return runtime.cachedUserId;
    }
  }

  function buildAccountKey(userId, storeId) {
    if (userId) return `user_${String(userId)}`.slice(0, 128);
    if (storeId && storeId !== '1') return `store_${String(storeId)}`.slice(0, 128);
    return `sess_${getSessionId()}`.slice(0, 128);
  }

  function getSessionContactPrefill() {
    try {
      const raw = localStorage.getItem('ubc_owner_session') || localStorage.getItem('ubc_landing_draft');
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      return String(parsed?.email || parsed?.mobile || parsed?.username || '').trim();
    } catch (_) {
      return '';
    }
  }

  function getCheckoutPrefill(parsedContact) {
    let name = '';
    let email = parsedContact && parsedContact.email ? parsedContact.email : '';
    let contact = parsedContact && parsedContact.phone ? parsedContact.phone : '';

    try {
      const sessionRaw = localStorage.getItem('ubc_owner_session');
      if (sessionRaw) {
        const s = JSON.parse(sessionRaw);
        if (!name && (s?.owner_name || s?.store_name || s?.name)) {
          name = String(s.owner_name || s.store_name || s.name).trim();
        }
        if (!email && s?.email) email = String(s.email).trim();
        if (!contact && (s?.mobile || s?.whatsapp)) contact = String(s.mobile || s.whatsapp).trim();
      }
      const draftRaw = localStorage.getItem('ubc_landing_draft');
      if (draftRaw) {
        const d = JSON.parse(draftRaw);
        if (!name && (d?.ownerName || d?.derivedStoreName)) {
          name = String(d.ownerName || d.derivedStoreName).trim();
        }
        if (!email && d?.email) email = String(d.email).trim();
        if (!contact && d?.mobile) contact = String(d.mobile).trim();
      }
    } catch (_) {}

    try {
      if (!name) {
        const ownerEl = document.getElementById('storeOwnerInput') || document.getElementById('storeNameInput');
        if (ownerEl && ownerEl.value) name = String(ownerEl.value).trim();
      }
    } catch (_) {}

    return {
      name: name || undefined,
      email: email || undefined,
      contact: contact || undefined
    };
  }

  function parseContactInput(rawValue) {
    const val = String(rawValue || '').trim();
    if (!val) {
      return { valid: true, email: null, phone: null, raw: null, type: 'anonymous' };
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (val.includes('@')) {
      if (val.length > 254 || !emailRegex.test(val)) {
        return { valid: false, error: 'Please enter a valid email address (e.g. owner@store.com).' };
      }
      return { valid: true, email: val.toLowerCase(), phone: null, raw: val.toLowerCase(), type: 'email' };
    }

    const digitsOnly = val.replace(/[\s\-().]/g, '');
    if (!/^\+?[0-9]{10,15}$/.test(digitsOnly)) {
      return {
        valid: false,
        error: 'Enter a valid email address or 10-digit mobile/WhatsApp number, or leave blank.'
      };
    }

    return { valid: true, email: null, phone: digitsOnly, raw: digitsOnly, type: 'phone' };
  }

  /* --- Local & Computed Trial/Quota State --- */
  function readStoredState(accountKey) {
    try {
      const raw = localStorage.getItem(STATE_STORAGE_PREFIX + accountKey);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeStoredState(accountKey, data) {
    try {
      localStorage.setItem(STATE_STORAGE_PREFIX + accountKey, JSON.stringify(data));
    } catch (_) {}
  }

  function computeDerivedState(raw) {
    const now = Date.now();
    const trialStartedMs = new Date(raw.trialStartedAt || now).getTime() || now;
    const trialEndsMs = new Date(raw.trialEndsAt || (trialStartedMs + TRIAL_DAYS * MS_PER_DAY)).getTime();
    const isActiveSub = raw.planType === 'subscription' && raw.status === 'active' && Boolean(raw.subscriptionEndsAt);
    const subEndsMs = isActiveSub ? new Date(raw.subscriptionEndsAt).getTime() : 0;
    const activeEndMs = isActiveSub ? subEndsMs : trialEndsMs;

    const msRemaining = activeEndMs - now;
    const daysRemaining = msRemaining <= 0 ? 0 : Math.ceil(msRemaining / MS_PER_DAY);
    const isExpired = msRemaining <= 0 || raw.status === 'expired';
    const isExpiringSoon = !isExpired && msRemaining <= EXPIRY_WARNING_DAYS * MS_PER_DAY;

    const quotaBytes = isActiveSub && !isExpired ? SUB_QUOTA_BYTES : TRIAL_QUOTA_BYTES;
    const ctx = getStoreContext();
    const productCount = ctx.productCount > 0 ? ctx.productCount : (Number(raw.lastProductCount) || 0);
    const imageCount = ctx.imageCount > 0 ? ctx.imageCount : (Number(raw.lastImageCount) || 0);
    const baselineBytes = imageCount * ESTIMATED_IMAGE_BYTES;
    const trackedBytes = Math.max(0, Number(raw.usedBytes) || 0);
    const effectiveUsedBytes = Math.max(trackedBytes, baselineBytes);

    const rawPercent = quotaBytes > 0 ? (effectiveUsedBytes / quotaBytes) * 100 : 0;
    const usagePercent = effectiveUsedBytes > 0
      ? Math.min(100, Math.max(1, Math.round(rawPercent)))
      : 0;
    const barFillPercent = effectiveUsedBytes > 0 ? Math.min(100, Math.max(2, rawPercent)) : 0;
    const isQuotaExceeded = effectiveUsedBytes >= quotaBytes;
    const canUpload = !isExpired && !isQuotaExceeded;

    return Object.assign({}, raw, {
      trialStartedMs,
      trialEndsMs,
      activeEndMs,
      msRemaining,
      daysRemaining,
      isActiveSub: isActiveSub && !isExpired,
      isExpired,
      isExpiringSoon,
      quotaBytes,
      usedBytes: effectiveUsedBytes,
      trackedBytes,
      productCount,
      imageCount,
      usagePercent,
      barFillPercent,
      isQuotaExceeded,
      canUpload
    });
  }

  function ensureLocalState(accountKey) {
    let stored = readStoredState(accountKey);
    let isBrandNew = false;

    if (!stored || !stored.trialStartedAt) {
      const now = Date.now();
      stored = {
        accountKey,
        planCode: 'trial_7d',
        planType: 'trial',
        status: 'trialing',
        trialStartedAt: new Date(now).toISOString(),
        trialEndsAt: new Date(now + TRIAL_DAYS * MS_PER_DAY).toISOString(),
        subscriptionStartedAt: null,
        subscriptionEndsAt: null,
        usedBytes: 0,
        quotaBytes: TRIAL_QUOTA_BYTES
      };
      isBrandNew = true;
      writeStoredState(accountKey, stored);
    }

    const computed = computeDerivedState(stored);
    runtime.state = computed;
    return { computed, isBrandNew };
  }

  /* --- Supabase Tracking & Sync --- */
  function shouldEmitOnce(key) {
    try {
      const fullKey = EVENT_DEDUPE_PREFIX + key;
      if (sessionStorage.getItem(fullKey) === '1') return false;
      sessionStorage.setItem(fullKey, '1');
      return true;
    } catch (_) {
      return true;
    }
  }

  async function trackSubscriptionEvent(eventName, planCode, extraContext) {
    const client = getSupabaseClient();
    if (!client) return;

    const plan = planCode && PLAN_BY_CODE[planCode] ? PLAN_BY_CODE[planCode] : null;
    const { storeId, isOwnerLoggedIn } = getStoreContext();
    const userId = runtime.cachedUserId || (await resolveAuthUserId(client));
    const pagePath = (typeof window !== 'undefined' && window.location && window.location.pathname)
      ? String(window.location.pathname)
      : '/';

    const payload = {
      event_name: eventName,
      plan_code: plan ? plan.code : (planCode === 'trial_7d' ? 'trial_7d' : null),
      price_inr: plan ? plan.price : (planCode === 'trial_7d' ? 0 : null),
      session_id: getSessionId(),
      user_id: userId,
      store_id: storeId,
      page_path: pagePath.slice(0, 255),
      context: Object.assign(
        {
          viewport_w: (typeof window !== 'undefined' && window.innerWidth) || 0,
          is_owner: isOwnerLoggedIn,
          days_remaining: runtime.state ? runtime.state.daysRemaining : TRIAL_DAYS,
          used_bytes: runtime.state ? runtime.state.usedBytes : 0,
          quota_bytes: runtime.state ? runtime.state.quotaBytes : TRIAL_QUOTA_BYTES,
          lang: (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || 'en'
        },
        extraContext || {}
      )
    };

    try {
      const { error } = await client.from('subscription_events').insert([payload]);
      if (error && window.console) {
        console.debug('[SubscriptionTracking] event skipped:', error.message);
      }
    } catch (err) {
      if (window.console) console.debug('[SubscriptionTracking] network skip:', err);
    }
  }

  async function syncWithSupabase(isInitialNewTrial) {
    const client = getSupabaseClient();
    if (!client || !runtime.state) return;

    const userId = await resolveAuthUserId(client);
    const { storeId, productCount, imageCount } = getStoreContext();
    const accountKey = buildAccountKey(userId, storeId);

    if (accountKey !== runtime.state.accountKey) {
      const prevStored = readStoredState(runtime.state.accountKey);
      const nextStored = readStoredState(accountKey);
      // Carry forward an active local upgrade if user upgraded before auth/store context settled
      if (prevStored && prevStored.planType === 'subscription' && prevStored.status === 'active' &&
          (!nextStored || nextStored.planType !== 'subscription')) {
        const migrated = Object.assign({}, prevStored, { accountKey });
        writeStoredState(accountKey, migrated);
        runtime.state = computeDerivedState(migrated);
      } else {
        const res = ensureLocalState(accountKey);
        if (res.isBrandNew) isInitialNewTrial = true;
      }
    }

    const s = runtime.state;

    // 1. Authenticated owner reads & syncs authoritative subscription + usage state
    if (userId) {
      try {
        const { data: subRow } = await client
          .from('user_subscriptions')
          .select('plan_code, plan_type, status, storage_quota_bytes, trial_started_at, trial_ends_at, subscription_started_at, subscription_ends_at')
          .eq('account_key', accountKey)
          .maybeSingle();

        const localStored = readStoredState(accountKey) || {};
        if (subRow && (subRow.status === 'active' || localStored.status !== 'active')) {
          const merged = Object.assign({}, localStored, {
            accountKey,
            planCode: subRow.plan_code,
            planType: subRow.plan_type,
            status: subRow.status,
            trialStartedAt: subRow.trial_started_at,
            trialEndsAt: subRow.trial_ends_at,
            subscriptionStartedAt: subRow.subscription_started_at,
            subscriptionEndsAt: subRow.subscription_ends_at,
            quotaBytes: subRow.storage_quota_bytes
          });
          writeStoredState(accountKey, merged);
          runtime.state = computeDerivedState(merged);
        } else if (!subRow) {
          await client.from('user_subscriptions').insert([{
            account_key: accountKey,
            user_id: userId,
            store_id: storeId,
            session_id: getSessionId(),
            plan_code: s.planCode || 'trial_7d',
            plan_type: s.planType || 'trial',
            price_inr: s.isActiveSub && PLAN_BY_CODE[s.planCode] ? PLAN_BY_CODE[s.planCode].price : 0,
            storage_quota_bytes: s.quotaBytes || TRIAL_QUOTA_BYTES,
            status: s.isActiveSub ? 'active' : (s.isExpired ? 'expired' : 'trialing'),
            trial_started_at: s.trialStartedAt,
            trial_ends_at: s.trialEndsAt,
            subscription_started_at: s.subscriptionStartedAt || null,
            subscription_ends_at: s.subscriptionEndsAt || null
          }]);
        }

        const { data: usageRow } = await client
          .from('subscription_usage')
          .select('used_bytes, quota_bytes')
          .eq('account_key', accountKey)
          .maybeSingle();

        if (usageRow) {
          const cur = readStoredState(accountKey) || {};
          cur.usedBytes = Math.max(Number(cur.usedBytes) || 0, Number(usageRow.used_bytes) || 0);
          writeStoredState(accountKey, cur);
          runtime.state = computeDerivedState(cur);
        } else {
          await client.from('subscription_usage').insert([{
            account_key: accountKey,
            user_id: userId,
            store_id: storeId,
            session_id: getSessionId(),
            used_bytes: runtime.state.usedBytes,
            quota_bytes: runtime.state.quotaBytes,
            product_count: productCount,
            image_count: imageCount
          }]);
        }
      } catch (err) {
        console.debug('[SubscriptionSync] auth sync skipped:', err);
      }
    } else if (isInitialNewTrial && runtime.lastSyncedAccountKey !== accountKey) {
      runtime.lastSyncedAccountKey = accountKey;
      try {
        await client.from('user_subscriptions').insert([{
          account_key: accountKey,
          user_id: null,
          store_id: storeId,
          session_id: getSessionId(),
          plan_code: 'trial_7d',
          plan_type: 'trial',
          price_inr: 0,
          storage_quota_bytes: TRIAL_QUOTA_BYTES,
          status: s.isExpired ? 'expired' : 'trialing',
          trial_started_at: s.trialStartedAt,
          trial_ends_at: s.trialEndsAt
        }]);
        await client.from('subscription_usage').insert([{
          account_key: accountKey,
          user_id: null,
          store_id: storeId,
          session_id: getSessionId(),
          used_bytes: s.usedBytes,
          quota_bytes: TRIAL_QUOTA_BYTES,
          product_count: productCount,
          image_count: imageCount
        }]);
      } catch (_) {}
    }

    // Lifecycle tracking events (deduped per session)
    const cur = runtime.state;
    if (isInitialNewTrial && !cur.isActiveSub && shouldEmitOnce(`trial_started:${accountKey}`)) {
      trackSubscriptionEvent('trial_started', 'trial_7d', {
        trial_ends_at: cur.trialEndsAt
      });
    }
    if (cur.isExpired && shouldEmitOnce(`trial_expired:${accountKey}`)) {
      trackSubscriptionEvent('trial_expired', cur.planCode, {
        is_quota_exceeded: cur.isQuotaExceeded
      });
    } else if (cur.isExpiringSoon && shouldEmitOnce(`trial_expiring_soon:${accountKey}`)) {
      trackSubscriptionEvent('trial_expiring_soon', cur.planCode, {
        days_remaining: cur.daysRemaining
      });
    }

    renderAllSubscriptionSurfaces();
  }

  async function syncUsageToSupabase() {
    const client = getSupabaseClient();
    if (!client || !runtime.state) return;
    const s = runtime.state;
    const userId = runtime.cachedUserId || (await resolveAuthUserId(client));
    const { storeId, productCount, imageCount } = getStoreContext();
    if (!userId) return;

    try {
      await client
        .from('subscription_usage')
        .upsert([{
          account_key: s.accountKey,
          user_id: userId,
          store_id: storeId,
          session_id: getSessionId(),
          used_bytes: s.usedBytes,
          quota_bytes: s.quotaBytes,
          product_count: productCount,
          image_count: imageCount,
          last_calculated_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }], { onConflict: 'account_key' });
    } catch (_) {}
  }

  /* --- Markup Builders --- */
  function getPlanDisplayMeta(s) {
    const activePlan = PLAN_BY_CODE[s.planCode];
    if (s.isActiveSub && !s.isExpired) {
      return {
        pillClass: s.isExpiringSoon ? 'cat-sub-trial-pill cat-sub-trial-pill--warn' : 'cat-sub-trial-pill cat-sub-trial-pill--active',
        pillText: `${activePlan ? activePlan.duration : 'Pro'} Plan • ${s.daysRemaining} day${s.daysRemaining === 1 ? '' : 's'} left`,
        dateText: `Active until ${formatDateShort(s.subscriptionEndsAt)} • 1 GB Storage`,
        hintText: 'Your 1 GB plan is active with unlimited product uploads.',
        quotaLabel: '1 GB Plan'
      };
    }
    if (s.isExpired) {
      return {
        pillClass: 'cat-sub-trial-pill cat-sub-trial-pill--expired',
        pillText: s.planType === 'subscription' ? 'Plan Expired • Renew Now' : 'Trial Expired • Upgrade Required',
        dateText: `Ended on ${formatDateShort(s.activeEndMs)} — Catalogue remains live for shoppers`,
        hintText: 'Upgrade to a 1 GB plan to resume uploading new products and images.',
        quotaLabel: s.planType === 'subscription' ? 'Expired Plan' : '100 MB Trial'
      };
    }
    if (s.isExpiringSoon) {
      return {
        pillClass: 'cat-sub-trial-pill cat-sub-trial-pill--warn',
        pillText: `Expiring Soon • ${s.daysRemaining} day${s.daysRemaining === 1 ? '' : 's'} left`,
        dateText: `Trial ends ${formatDateShort(s.trialEndsAt)} (≤ 2 days remaining)`,
        hintText: 'Upgrade now to keep uploading products and unlock 1 GB storage.',
        quotaLabel: '100 MB Trial'
      };
    }
    return {
      pillClass: 'cat-sub-trial-pill',
      pillText: `7-Day Free Trial • ${s.daysRemaining} day${s.daysRemaining === 1 ? '' : 's'} left`,
      dateText: `Trial active until ${formatDateShort(s.trialEndsAt)}`,
      hintText: 'Includes 100 MB free storage. Upgrade anytime for 1 GB storage.',
      quotaLabel: '100 MB Trial'
    };
  }

  function buildMeterCardHtml(s) {
    const meta = getPlanDisplayMeta(s);
    const stateClass = s.isExpired || s.isQuotaExceeded
      ? 'cat-sub-meter-card cat-sub-meter-card--expired'
      : (s.isExpiringSoon || s.usagePercent >= 80
          ? 'cat-sub-meter-card cat-sub-meter-card--warn'
          : 'cat-sub-meter-card');

    const barClass = s.isQuotaExceeded
      ? 'cat-sub-meter-fill is-danger'
      : (s.usagePercent >= 80 ? 'cat-sub-meter-fill is-warning' : 'cat-sub-meter-fill');

    return `
      <div class="${stateClass}">
        <div class="cat-sub-trial-status">
          <span class="${meta.pillClass}">${escapeHtml(meta.pillText)}</span>
          <p class="cat-sub-trial-dates">${escapeHtml(meta.dateText)}</p>
          <p class="cat-sub-trial-hint">${escapeHtml(meta.hintText)}</p>
        </div>
        <div class="cat-sub-storage-wrap">
          <div class="cat-sub-meter-row">
            <span>Storage Used (${escapeHtml(meta.quotaLabel)})</span>
            <span>${escapeHtml(formatBytes(s.usedBytes))} / ${escapeHtml(formatBytes(s.quotaBytes))} (${s.usagePercent}%)</span>
          </div>
          <div class="cat-sub-meter-track" role="progressbar" aria-valuenow="${s.usagePercent}" aria-valuemin="0" aria-valuemax="100" aria-label="Storage usage">
            <div class="${barClass}" style="width: ${s.barFillPercent}%;"></div>
          </div>
          <div class="cat-sub-meter-row" style="font-size: 0.72rem; color: var(--cat-ink-muted, #6b5b4f);">
            <span>${s.productCount} products • ${s.imageCount} images</span>
            <span>${s.isQuotaExceeded ? 'Quota Reached — Upgrade for 1 GB' : `${formatBytes(Math.max(0, s.quotaBytes - s.usedBytes))} free`}</span>
          </div>
        </div>
      </div>`;
  }

  /* --- Bottom Section: Bar ONLY + Upgrade Button (Plans Hidden!) --- */
  function buildBottomBarMarkup(s) {
    const meta = getPlanDisplayMeta(s);
    const cardClass = s.isExpired || s.isQuotaExceeded
      ? 'cat-sub-bar-card cat-sub-bar-card--expired'
      : (s.isExpiringSoon || s.usagePercent >= 80
          ? 'cat-sub-bar-card cat-sub-bar-card--warn'
          : (s.isActiveSub ? 'cat-sub-bar-card cat-sub-bar-card--active' : 'cat-sub-bar-card'));

    const barClass = s.isQuotaExceeded
      ? 'cat-sub-meter-fill is-danger'
      : (s.usagePercent >= 80 ? 'cat-sub-meter-fill is-warning' : 'cat-sub-meter-fill');

    const ctaMarkup = s.isActiveSub && !s.isExpiringSoon
      ? `<button type="button" class="cat-sub-btn-secondary" data-sub-open="bottom_bar_manage">
           <span>Plan Active • Details</span>
         </button>`
      : `<button type="button" class="cat-sub-alert-cta" data-sub-open="bottom_bar_upgrade">
           <span>${s.isExpired ? 'Renew / Upgrade' : 'Upgrade'}</span>
         </button>`;

    return `
      <div class="${cardClass}" data-sub-bottom-bar>
        <div class="cat-sub-bar-info">
          <span class="${meta.pillClass}">${escapeHtml(meta.pillText)}</span>
          <p class="cat-sub-trial-dates" style="margin-top:0.25rem;">${escapeHtml(meta.dateText)}</p>
        </div>

        <div class="cat-sub-bar-meter">
          <div class="cat-sub-meter-row">
            <span>Storage (${escapeHtml(meta.quotaLabel)})</span>
            <span>${escapeHtml(formatBytes(s.usedBytes))} / ${escapeHtml(formatBytes(s.quotaBytes))} (${s.usagePercent}%)</span>
          </div>
          <div class="cat-sub-meter-track" role="progressbar" aria-valuenow="${s.usagePercent}" aria-valuemin="0" aria-valuemax="100" aria-label="Storage usage">
            <div class="${barClass}" style="width: ${s.barFillPercent}%;"></div>
          </div>
          <div class="cat-sub-meter-row" style="font-size: 0.72rem; color: var(--cat-ink-muted, #6b5b4f);">
            <span>${s.productCount} products • ${s.imageCount} images</span>
            <span>${s.isQuotaExceeded ? 'Quota Full — Upgrade for 1 GB' : `${formatBytes(Math.max(0, s.quotaBytes - s.usedBytes))} free`}</span>
          </div>
        </div>

        <div class="cat-sub-bar-actions">
          ${ctaMarkup}
        </div>
      </div>`;
  }

  /* --- Modal View: Active Upgraded Panel (Plans Hidden) OR 4-Plan Picker --- */
  function buildSubscriptionModalMarkup(blockMessage) {
    const s = runtime.state || computeDerivedState(ensureLocalState('sess_default').computed);

    // When user has an active upgraded plan (and didn't explicitly ask to switch plans), HIDE all plans!
    if (s.isActiveSub && !s.isExpired && !runtime.forceShowPlansInModal) {
      const activePlan = PLAN_BY_CODE[s.planCode];
      const planTitle = activePlan ? `${activePlan.duration} (${activePlan.priceDisplay})` : 'Active Plan';
      const bannerMsg = runtime.justUpgradedMessage ||
        `Your ${planTitle} plan is active with 1 GB storage until ${formatDateShort(s.subscriptionEndsAt)}.`;

      return `
        <div class="cat-sub-card-shell" data-sub-scope="modal_active">
          <div class="cat-sub-header">
            <div class="cat-sub-header-copy">
              <span class="cat-sub-badge" style="background:#dcfce7;border-color:#86efac;color:#166534;">
                <span class="cat-sub-badge-dot" style="background:#16a34a;" aria-hidden="true"></span>
                <span>Active Store Membership</span>
              </span>
              <h2 class="cat-sub-title">${escapeHtml(planTitle)}</h2>
              <p class="cat-sub-subtitle">
                Your storefront has full 1 GB storage and uninterrupted product uploads.
              </p>
            </div>
          </div>

          <div class="cat-sub-active-panel">
            <div class="cat-sub-active-banner" role="status" aria-live="polite">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              <div>
                <div style="font-weight:800;font-size:0.88rem;">Plan Upgraded &amp; Active</div>
                <div style="font-size:0.81rem;font-weight:600;margin-top:0.15rem;">${escapeHtml(bannerMsg)}</div>
              </div>
            </div>

            ${buildMeterCardHtml(s)}

            <div class="cat-sub-active-actions">
              <button type="button" class="cat-sub-btn-secondary" data-sub-switch-plans="1">
                Switch / Extend Plan
              </button>
              <button type="button" class="cat-sub-submit" onclick="closeSubscriptionModal()">
                <span>Done</span>
              </button>
            </div>
          </div>
        </div>`;
    }

    const selectedPlan = PLAN_BY_CODE[runtime.selectedPlanCode] || PLANS[1];
    const prefill = escapeHtml(getSessionContactPrefill());

    const cardsHtml = PLANS.map((plan) => {
      const isSelected = plan.code === selectedPlan.code;
      const tagClass = plan.tagVariant === 'best' ? 'cat-sub-plan-tag cat-sub-plan-tag--best' : 'cat-sub-plan-tag';
      return `
        <button type="button"
          class="cat-sub-plan ${isSelected ? 'is-selected' : ''}"
          role="radio"
          aria-checked="${isSelected ? 'true' : 'false'}"
          data-sub-plan="${escapeHtml(plan.code)}">
          <div>
            <div class="cat-sub-plan-top">
              <h3 class="cat-sub-plan-duration">${escapeHtml(plan.duration)}</h3>
              <span class="${tagClass}">${escapeHtml(plan.tag)}</span>
            </div>
            <div class="cat-sub-plan-price-row">
              <span class="cat-sub-plan-price">${escapeHtml(plan.priceDisplay)}</span>
              <span class="cat-sub-plan-period">${escapeHtml(plan.periodLabel)}</span>
            </div>
            <span class="cat-sub-plan-storage">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>
              <span>${escapeHtml(plan.storageLabel)}</span>
            </span>
            <p class="cat-sub-plan-desc">${escapeHtml(plan.description)}</p>
          </div>
          <div class="cat-sub-plan-foot">
            <span>${isSelected ? 'Selected Plan' : 'Select Plan'}</span>
            <span class="cat-sub-radio-dot" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </span>
          </div>
        </button>`;
    }).join('');

    const blockHtml = blockMessage
      ? `<div class="cat-sub-block-notice" role="alert">
           <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
           <span>${escapeHtml(blockMessage)}</span>
         </div>`
      : '';

    return `
      <div class="cat-sub-card-shell" data-sub-scope="modal">
        ${blockHtml}
        <div class="cat-sub-header">
          <div class="cat-sub-header-copy">
            <span class="cat-sub-badge">
              <span class="cat-sub-badge-dot" aria-hidden="true"></span>
              <span>Store Membership &amp; Storage Plans</span>
            </span>
            <h2 class="cat-sub-title">Upgrade Your Digital Storefront</h2>
            <p class="cat-sub-subtitle">
              Choose a plan below to upgrade from your 100 MB trial to 1 GB storage and uninterrupted uploads.
            </p>
          </div>
          <div class="cat-sub-perks" aria-label="Included Membership Benefits">
            <span class="cat-sub-perk-pill">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
              <span>1 GB Storage</span>
            </span>
            <span class="cat-sub-perk-pill">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
              <span>Unlimited Uploads</span>
            </span>
            <span class="cat-sub-perk-pill">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
              <span>Catalogue Always Live</span>
            </span>
          </div>
        </div>

        ${buildMeterCardHtml(s)}

        <div class="cat-sub-grid" role="radiogroup" aria-label="Choose a Subscription Plan">
          ${cardsHtml}
        </div>

        <div class="cat-sub-notify-box">
          <div class="cat-sub-selected-bar">
            <div class="cat-sub-selected-summary">
              <span>Selected Plan:</span>
              <span class="cat-sub-selected-pill" data-sub-selected-label>
                ${escapeHtml(selectedPlan.duration)} — ${escapeHtml(selectedPlan.priceDisplay)} (1 GB)
              </span>
            </div>
            <span class="cat-sub-active-note">UPI, Cards &amp; Netbanking • 1 GB Storage</span>
          </div>

          <form class="cat-sub-form" data-sub-form novalidate>
            <div class="cat-sub-form-row">
              <div class="cat-sub-field">
                <label class="cat-sub-label" for="modalSubContactInput">
                  Owner Email or WhatsApp / Mobile (Optional)
                </label>
                <input
                  id="modalSubContactInput"
                  type="text"
                  inputmode="email"
                  autocomplete="email"
                  maxlength="254"
                  value="${prefill}"
                  placeholder="e.g. owner@store.com or 9876543210 (optional)"
                  class="cat-sub-input"
                  data-sub-contact />
              </div>
              <button type="submit" class="cat-sub-submit" data-sub-submit>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
                <span data-sub-btn-text>Upgrade / Pay Now (${escapeHtml(selectedPlan.priceDisplay)})</span>
              </button>
            </div>

            <div class="cat-sub-status" data-sub-status role="status" aria-live="polite" hidden></div>

            <p class="cat-sub-privacy-hint">
              Secured by Razorpay. Your public catalogue remains live at all times, and 1 GB storage activates immediately once payment is verified.
            </p>
          </form>
        </div>
      </div>
    `;
  }

  /* --- Render Non-Blocking Banners, Nav Buttons & Dashboard Card --- */
  function renderTopAlertSlot() {
    const slot = document.getElementById('catSubAlertSlot');
    if (!slot || !runtime.state) return;
    const s = runtime.state;

    let stripClass = '';
    let message = '';
    let metaBadge = '';
    let triggerSource = 'alert_banner';

    if (s.isExpired) {
      stripClass = 'cat-sub-alert-strip cat-sub-alert-strip--expired';
      message = s.planType === 'subscription'
        ? 'Your subscription plan has expired. Your storefront stays visible, but new uploads require renewing.'
        : 'Your 7-day free trial has expired. Your storefront stays visible, but new uploads require an upgrade.';
      metaBadge = 'Expired';
      triggerSource = 'expired_banner';
    } else if (s.isQuotaExceeded) {
      stripClass = 'cat-sub-alert-strip cat-sub-alert-strip--expired';
      message = `Storage limit reached (${formatBytes(s.usedBytes)} / ${formatBytes(s.quotaBytes)}). Upgrade to get 1 GB storage for new uploads.`;
      metaBadge = 'Storage Full';
      triggerSource = 'quota_banner';
    } else if (s.isExpiringSoon) {
      stripClass = 'cat-sub-alert-strip cat-sub-alert-strip--warn';
      message = `Heads up: Only ${s.daysRemaining} day${s.daysRemaining === 1 ? '' : 's'} left in your ${s.isActiveSub ? 'plan' : '7-day free trial'}. Upgrade to keep uploads uninterrupted.`;
      metaBadge = `${s.daysRemaining}d left`;
      triggerSource = 'expiry_warning_banner';
    } else {
      slot.hidden = true;
      slot.innerHTML = '';
      return;
    }

    slot.hidden = false;
    slot.innerHTML = `
      <div class="${stripClass}" role="region" aria-label="Subscription Status Notice">
        <div class="cat-container" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.65rem 1rem;">
          <div class="cat-sub-alert-copy">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span>${escapeHtml(message)}</span>
          </div>
          <div class="cat-sub-alert-actions">
            <span class="cat-sub-alert-meta">${escapeHtml(metaBadge)}</span>
            <button type="button" class="cat-sub-alert-cta" data-sub-open="${escapeHtml(triggerSource)}">
              <span>Upgrade Now</span>
            </button>
          </div>
        </div>
      </div>`;
  }

  function renderNavUpgradeButtons() {
    const s = runtime.state;
    if (!s) return;
    const isUrgent = s.isExpired || s.isExpiringSoon || s.isQuotaExceeded;
    const isActiveClean = s.isActiveSub && !isUrgent;

    document.querySelectorAll('[data-sub-nav-upgrade]').forEach((btn) => {
      btn.classList.toggle('cat-nav-upgrade-btn--urgent', isUrgent);
      btn.classList.toggle('cat-nav-upgrade-btn--active', isActiveClean);
      const textEl = btn.querySelector('[data-sub-nav-label]');
      if (textEl) {
        if (s.isActiveSub && !s.isExpired) {
          textEl.textContent = s.isExpiringSoon ? `Renew (${s.daysRemaining}d)` : '1 GB Pro';
        } else if (s.isExpired) {
          textEl.textContent = 'Upgrade';
        } else if (s.isExpiringSoon) {
          textEl.textContent = `Upgrade (${s.daysRemaining}d)`;
        } else {
          textEl.textContent = 'Upgrade';
        }
      }
    });
  }

  function renderDashboardQuotaWidget() {
    const host = document.getElementById('ownerDashSubWidget');
    if (!host || !runtime.state) return;
    const s = runtime.state;
    const activePlan = PLAN_BY_CODE[s.planCode];

    const cardClass = s.isExpired || s.isQuotaExceeded
      ? 'cat-dash-sub-card cat-dash-sub-card--expired'
      : (s.isExpiringSoon || s.usagePercent >= 80 ? 'cat-dash-sub-card cat-dash-sub-card--warn' : 'cat-dash-sub-card');

    const titleText = s.isActiveSub && !s.isExpired
      ? `${activePlan ? activePlan.duration : 'Pro'} Plan Active • ${s.daysRemaining} days left`
      : (s.isExpired
          ? 'Trial Expired — Upgrade to Upload'
          : (s.isExpiringSoon
              ? `Trial Expiring Soon (${s.daysRemaining} day${s.daysRemaining === 1 ? '' : 's'} left)`
              : `7-Day Free Trial • ${s.daysRemaining} days left`));

    const barClass = s.isQuotaExceeded
      ? 'cat-sub-meter-fill is-danger'
      : (s.usagePercent >= 80 ? 'cat-sub-meter-fill is-warning' : 'cat-sub-meter-fill');

    const btnText = s.isActiveSub && !s.isExpired && !s.isExpiringSoon ? 'Plan Active' : 'Upgrade';
    const btnClass = s.isActiveSub && !s.isExpired && !s.isExpiringSoon ? 'cat-sub-btn-secondary' : 'cat-sub-alert-cta';

    host.innerHTML = `
      <div class="${cardClass}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
          <div>
            <p style="margin:0;font-size:0.78rem;font-weight:800;color:var(--cat-ink,#231a16);">${escapeHtml(titleText)}</p>
            <p style="margin:0.15rem 0 0;font-size:0.72rem;color:var(--cat-ink-muted,#6b5b4f);">
              Storage: ${escapeHtml(formatBytes(s.usedBytes))} / ${escapeHtml(formatBytes(s.quotaBytes))} (${s.usagePercent}%)
            </p>
          </div>
          <button type="button" class="${btnClass}" data-sub-open="dashboard_card">
            <span>${escapeHtml(btnText)}</span>
          </button>
        </div>
        <div class="cat-sub-meter-track">
          <div class="${barClass}" style="width:${s.barFillPercent}%;"></div>
        </div>
      </div>`;
  }

  function syncPlanSelectionUI() {
    const selectedPlan = PLAN_BY_CODE[runtime.selectedPlanCode] || PLANS[1];
    document.querySelectorAll('[data-sub-plan]').forEach((btn) => {
      const code = btn.getAttribute('data-sub-plan');
      const isSelected = code === selectedPlan.code;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
      const footText = btn.querySelector('.cat-sub-plan-foot > span:first-child');
      if (footText) footText.textContent = isSelected ? 'Selected Plan' : 'Select Plan';
    });

    document.querySelectorAll('[data-sub-selected-label]').forEach((pill) => {
      pill.textContent = `${selectedPlan.duration} — ${selectedPlan.priceDisplay} (1 GB)`;
    });

    if (!runtime.isSubmitting) {
      document.querySelectorAll('[data-sub-btn-text]').forEach((lbl) => {
        lbl.textContent = `Upgrade / Pay Now (${selectedPlan.priceDisplay})`;
      });
    }
  }

  function renderAllSubscriptionSurfaces() {
    if (runtime.state) {
      runtime.state = computeDerivedState(runtime.state);
    }
    const s = runtime.state;
    if (!s) return;

    renderTopAlertSlot();
    renderNavUpgradeButtons();
    renderDashboardQuotaWidget();

    // Bottom section: ONLY the real plan & storage bar + Upgrade button (no plans grid!)
    const mount = document.getElementById('catSubscriptionMount');
    if (mount) {
      mount.innerHTML = buildBottomBarMarkup(s);
    }

    const modalMount = document.getElementById('catSubModalMount');
    const backdrop = document.getElementById('catSubModalBackdrop');
    if (modalMount && backdrop && !backdrop.hidden) {
      modalMount.innerHTML = buildSubscriptionModalMarkup(runtime.blockReasonMessage);
      bindScopeEvents(modalMount);
    }

    syncPlanSelectionUI();
  }

  /* --- Status Feedback & Live Upgrade Activation --- */
  function setStatusInScope(scopeEl, type, message) {
    if (!scopeEl) return;
    const statusEl = scopeEl.querySelector('[data-sub-status]');
    const inputEl = scopeEl.querySelector('[data-sub-contact]');
    if (!statusEl) return;

    statusEl.className = 'cat-sub-status';
    if (!type || !message) {
      statusEl.hidden = true;
      statusEl.innerHTML = '';
      if (inputEl) inputEl.removeAttribute('aria-invalid');
      return;
    }

    statusEl.hidden = false;
    statusEl.classList.add(`cat-sub-status--${type}`);

    let iconSvg = '';
    if (type === 'loading') {
      iconSvg = '<span class="cat-sub-spinner" aria-hidden="true"></span>';
    } else if (type === 'success') {
      iconSvg = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
    } else {
      iconSvg = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
      if (inputEl) inputEl.setAttribute('aria-invalid', 'true');
    }

    if (type !== 'error' && inputEl) inputEl.removeAttribute('aria-invalid');
    statusEl.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  }

  function setSubmittingUI(isBusy, busyLabel) {
    runtime.isSubmitting = isBusy;
    const selectedPlan = PLAN_BY_CODE[runtime.selectedPlanCode] || PLANS[1];
    document.querySelectorAll('[data-sub-submit]').forEach((btn) => {
      btn.disabled = isBusy;
      const label = btn.querySelector('[data-sub-btn-text]');
      if (label) {
        label.textContent = isBusy
          ? (busyLabel || 'Opening Checkout...')
          : `Upgrade / Pay Now (${selectedPlan.priceDisplay})`;
      }
    });
  }

  function ensureRazorpayLoaded() {
    if (typeof window !== 'undefined' && typeof window.Razorpay === 'function') {
      return Promise.resolve(window.Razorpay);
    }
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${RAZORPAY_CHECKOUT_SRC}"]`);
      if (existing) {
        existing.addEventListener('load', () => {
          if (typeof window.Razorpay === 'function') resolve(window.Razorpay);
          else reject(new Error('Razorpay SDK failed to initialize.'));
        }, { once: true });
        existing.addEventListener('error', () => reject(new Error('Could not load Razorpay Checkout.')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = RAZORPAY_CHECKOUT_SRC;
      script.async = true;
      script.onload = () => {
        if (typeof window.Razorpay === 'function') resolve(window.Razorpay);
        else reject(new Error('Razorpay SDK failed to initialize.'));
      };
      script.onerror = () => reject(new Error('Could not load Razorpay Checkout.'));
      document.head.appendChild(script);
    });
  }

  async function extractFunctionError(fnError, fallbackMsg) {
    if (!fnError) return fallbackMsg;
    try {
      if (fnError.context && typeof fnError.context.json === 'function') {
        const errBody = await fnError.context.json();
        if (errBody && errBody.error) return String(errBody.error);
      }
    } catch (_) {}
    return fnError.message ? String(fnError.message) : fallbackMsg;
  }

  function selectPlan(planCode, source) {
    if (!PLAN_BY_CODE[planCode]) return;
    runtime.selectedPlanCode = planCode;
    syncPlanSelectionUI();
    trackSubscriptionEvent('plan_selected', planCode, {
      source: source || 'card_click',
      storage_quota_bytes: SUB_QUOTA_BYTES
    });
  }

  async function handleFormSubmit(formEl) {
    if (runtime.isSubmitting) return;

    const scopeEl = formEl.closest('[data-sub-scope]');
    const inputEl = formEl.querySelector('[data-sub-contact]');
    const rawContact = inputEl ? inputEl.value : '';
    const plan = PLAN_BY_CODE[runtime.selectedPlanCode] || PLANS[1];

    trackSubscriptionEvent('upgrade_cta_clicked', plan.code, {
      source: 'upgrade_form',
      has_contact: Boolean(String(rawContact || '').trim())
    });

    const parsed = parseContactInput(rawContact);
    if (!parsed.valid) {
      setStatusInScope(scopeEl, 'error', parsed.error);
      if (inputEl) inputEl.focus();
      return;
    }

    const now = Date.now();
    const dedupeKey = `${plan.code}::${parsed.raw || 'anon'}`;
    if (runtime.lastSubmittedKey === dedupeKey && now - runtime.lastSubmitAt < SUBMIT_COOLDOWN_MS) {
      return;
    }

    const client = getSupabaseClient();
    if (!client || !client.functions) {
      setStatusInScope(scopeEl, 'error', 'Payment service is unavailable right now. Please refresh and try again.');
      return;
    }

    setSubmittingUI(true, 'Creating Order...');
    setStatusInScope(scopeEl, 'loading', `Creating secure Razorpay order for ${plan.duration} (${plan.priceDisplay})...`);

    try {
      const { storeId, productCount, imageCount } = getStoreContext();
      const userId = await resolveAuthUserId(client);
      const accountKey = runtime.state ? runtime.state.accountKey : buildAccountKey(userId, storeId);
      const sessionId = getSessionId();

      const [RazorpayCtor, orderRes] = await Promise.all([
        ensureRazorpayLoaded(),
        client.functions.invoke('create-razorpay-order', {
          body: {
            plan_id: plan.code,
            user_identifier: accountKey,
            session_id: sessionId,
            store_id: storeId,
            contact_email: parsed.email,
            contact_phone: parsed.phone
          }
        })
      ]);

      const orderData = orderRes.data || {};
      const resolvedOrderId = orderData.orderId || orderData.order_id;
      if (orderRes.error || !resolvedOrderId) {
        const errMsg = await extractFunctionError(orderRes.error, 'Could not initialize Razorpay order. Please try again.');
        setStatusInScope(scopeEl, 'error', errMsg);
        setSubmittingUI(false);
        return;
      }

      const canonicalAccountKey = orderData.userIdentifier || orderData.account_key || accountKey;
      const checkoutPrefill = getCheckoutPrefill(parsed);

      trackSubscriptionEvent('payment_order_created', plan.code, {
        order_id: resolvedOrderId,
        amount_inr: plan.price
      });

      setSubmittingUI(true, 'Awaiting Payment...');
      setStatusInScope(scopeEl, 'loading', 'Complete your payment in the Razorpay checkout window...');

      let paymentHandled = false;
      const rzp = new RazorpayCtor({
        key: orderData.keyId || orderData.key_id || RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'Jewel Catalogue',
        description: `${plan.duration} Plan • 1 GB Storage`,
        order_id: resolvedOrderId,
        prefill: checkoutPrefill,
        notes: {
          plan_id: plan.code,
          user_identifier: canonicalAccountKey
        },
        theme: {
          color: '#b89342'
        },
        modal: {
          ondismiss: () => {
            if (paymentHandled) return;
            setSubmittingUI(false);
            setStatusInScope(scopeEl, 'error', 'Payment was cancelled. Select a plan and click Upgrade / Pay Now to retry.');
            trackSubscriptionEvent('payment_cancelled', plan.code, {
              order_id: resolvedOrderId
            });
          }
        },
        handler: async (rzpResponse) => {
          paymentHandled = true;
          setSubmittingUI(true, 'Verifying Payment...');
          setStatusInScope(scopeEl, 'loading', 'Verifying payment signature and activating 1 GB storage...');

          try {
            const verifyRes = await client.functions.invoke('verify-razorpay-payment', {
              body: {
                razorpay_order_id: rzpResponse.razorpay_order_id,
                razorpay_payment_id: rzpResponse.razorpay_payment_id,
                razorpay_signature: rzpResponse.razorpay_signature,
                user_identifier: canonicalAccountKey,
                session_id: sessionId,
                store_id: storeId,
                contact_email: parsed.email || checkoutPrefill.email || null,
                contact_phone: parsed.phone || checkoutPrefill.contact || null,
                used_bytes: runtime.state ? runtime.state.usedBytes : 0,
                product_count: productCount,
                image_count: imageCount
              }
            });

            if (verifyRes.error || !verifyRes.data || !verifyRes.data.verified) {
              const verifyErr = await extractFunctionError(
                verifyRes.error,
                `Payment verification failed. Reference ID: ${rzpResponse.razorpay_payment_id}`
              );
              setStatusInScope(scopeEl, 'error', verifyErr);
              setSubmittingUI(false);
              return;
            }

            const sub = verifyRes.data.subscription || {};
            const startIso = sub.subscriptionStartedAt || new Date().toISOString();
            const endIso = sub.subscriptionEndsAt || new Date(Date.now() + plan.days * MS_PER_DAY).toISOString();
            const existing = readStoredState(canonicalAccountKey) || {};

            const upgradedState = Object.assign({}, existing, {
              accountKey: canonicalAccountKey,
              planCode: sub.planCode || plan.code,
              planType: 'subscription',
              status: 'active',
              trialStartedAt: sub.trialStartedAt || existing.trialStartedAt || startIso,
              trialEndsAt: sub.trialEndsAt || existing.trialEndsAt || startIso,
              subscriptionStartedAt: startIso,
              subscriptionEndsAt: endIso,
              quotaBytes: sub.quotaBytes || SUB_QUOTA_BYTES,
              lastProductCount: productCount,
              lastImageCount: imageCount,
              usedBytes: Math.max(Number(existing.usedBytes) || 0, runtime.state ? runtime.state.usedBytes : 0),
              razorpayOrderId: rzpResponse.razorpay_order_id,
              razorpayPaymentId: rzpResponse.razorpay_payment_id
            });

            writeStoredState(canonicalAccountKey, upgradedState);
            runtime.state = computeDerivedState(upgradedState);
            runtime.forceShowPlansInModal = false;
            runtime.blockReasonMessage = '';
            runtime.justUpgradedMessage = `Payment verified (${rzpResponse.razorpay_payment_id}). ${plan.duration} (${plan.priceDisplay}) is now active with 1 GB Storage!`;
            runtime.lastSubmittedKey = dedupeKey;
            runtime.lastSubmitAt = Date.now();

            renderAllSubscriptionSurfaces();
          } catch (verifyCatchErr) {
            const msg = verifyCatchErr && verifyCatchErr.message ? verifyCatchErr.message : 'Verification error.';
            setStatusInScope(scopeEl, 'error', `${msg} Payment ID: ${rzpResponse.razorpay_payment_id}`);
          } finally {
            setSubmittingUI(false);
          }
        }
      });

      rzp.on('payment.failed', (failEvent) => {
        paymentHandled = true;
        const errDesc = failEvent && failEvent.error && failEvent.error.description
          ? failEvent.error.description
          : 'Payment failed. Please try again.';
        setSubmittingUI(false);
        setStatusInScope(scopeEl, 'error', errDesc);
        trackSubscriptionEvent('payment_failed', plan.code, {
          order_id: resolvedOrderId,
          code: failEvent && failEvent.error ? failEvent.error.code : null,
          reason: errDesc
        });
      });

      trackSubscriptionEvent('checkout_opened', plan.code, {
        order_id: resolvedOrderId
      });
      rzp.open();
    } catch (err) {
      const message = err && err.message ? err.message : 'Could not start Razorpay checkout right now. Please try again.';
      setStatusInScope(scopeEl, 'error', message);
      setSubmittingUI(false);
    }
  }

  function bindScopeEvents(containerEl) {
    if (!containerEl || containerEl.dataset.subBound === '1') return;
    containerEl.dataset.subBound = '1';

    containerEl.addEventListener('click', (e) => {
      const switchBtn = e.target.closest('[data-sub-switch-plans]');
      if (switchBtn) {
        runtime.forceShowPlansInModal = true;
        renderAllSubscriptionSurfaces();
        return;
      }

      const planBtn = e.target.closest('[data-sub-plan]');
      if (!planBtn) return;
      selectPlan(planBtn.getAttribute('data-sub-plan'), 'modal');
    });

    containerEl.addEventListener('submit', (e) => {
      const formEl = e.target.closest('[data-sub-form]');
      if (!formEl) return;
      e.preventDefault();
      handleFormSubmit(formEl);
    });
  }

  /* --- Modal Controller --- */
  function ensureSubscriptionModal() {
    let backdrop = document.getElementById('catSubModalBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'catSubModalBackdrop';
    backdrop.className = 'cat-sub-modal-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Subscription & Storage Details');

    backdrop.innerHTML = `
      <div class="cat-sub-modal-dialog">
        <button type="button" id="catSubModalCloseBtn" class="cat-sub-modal-close" aria-label="Close subscription dialog">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
        <div id="catSubModalMount"></div>
      </div>`;

    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeSubscriptionModal();
    });
    document.getElementById('catSubModalCloseBtn').addEventListener('click', closeSubscriptionModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.hidden) closeSubscriptionModal();
    });

    return backdrop;
  }

  function openSubscriptionModal(triggerSource, blockMessage) {
    runtime.blockReasonMessage = blockMessage || '';
    runtime.forceShowPlansInModal = false;
    runtime.justUpgradedMessage = '';

    // Refresh derived storage count from latest productsList before rendering
    if (runtime.state) {
      runtime.state = computeDerivedState(runtime.state);
    }

    const backdrop = ensureSubscriptionModal();
    const mount = document.getElementById('catSubModalMount');
    if (mount) {
      mount.innerHTML = buildSubscriptionModalMarkup(runtime.blockReasonMessage);
      bindScopeEvents(mount);
      syncPlanSelectionUI();
    }
    backdrop.hidden = false;

    if (!blockMessage) {
      trackSubscriptionEvent('upgrade_cta_clicked', runtime.selectedPlanCode, {
        source: triggerSource || 'modal'
      });
    }

    const closeBtn = document.getElementById('catSubModalCloseBtn');
    if (closeBtn) closeBtn.focus();
  }

  function closeSubscriptionModal() {
    runtime.blockReasonMessage = '';
    runtime.forceShowPlansInModal = false;
    const backdrop = document.getElementById('catSubModalBackdrop');
    if (backdrop) backdrop.hidden = true;
  }

  /* --- Non-Blocking Catalogue / Upload Quota Guard --- */
  function getUploadBlockReason(incomingBytes) {
    const s = runtime.state;
    if (!s) return null;
    if (s.isExpired) {
      return 'Your trial or plan has expired. Your catalogue remains visible to customers, but uploading new products requires upgrading to a 1 GB plan.';
    }
    if (s.isQuotaExceeded) {
      return `Storage quota reached (${formatBytes(s.usedBytes)} of ${formatBytes(s.quotaBytes)} used). Upgrade to a 1 GB plan to continue adding products.`;
    }
    if (incomingBytes > 0 && s.usedBytes + incomingBytes > s.quotaBytes) {
      return `Selected files (${formatBytes(incomingBytes)}) exceed your remaining storage (${formatBytes(Math.max(0, s.quotaBytes - s.usedBytes))} left of ${formatBytes(s.quotaBytes)}). Upgrade to 1 GB to upload.`;
    }
    return null;
  }

  function promptUploadBlocked(reason, source) {
    trackSubscriptionEvent('upload_blocked_upgrade_prompt', runtime.state ? runtime.state.planCode : 'trial_7d', {
      source: source || 'upload_guard',
      reason
    });
    openSubscriptionModal(source || 'upload_blocked', reason);
  }

  function installNonDestructiveHooks() {
    // 1. Wrap menuAction('Subscription')
    if (typeof window.menuAction === 'function' && !window.menuAction.__ubcSubWrapped) {
      const origMenuAction = window.menuAction;
      const wrappedMenu = function (featureName) {
        if (featureName === 'Subscription') {
          openSubscriptionModal('menu_action');
          return;
        }
        return origMenuAction.apply(this, arguments);
      };
      wrappedMenu.__ubcSubWrapped = true;
      window.menuAction = wrappedMenu;
    }

    // 2. Guard switchScreen('addProductScreen') when expired or quota full (catalogue stays 100% open)
    if (typeof window.switchScreen === 'function' && !window.switchScreen.__ubcSubWrapped) {
      const origSwitchScreen = window.switchScreen;
      const wrappedSwitch = function (screenId) {
        const ownerActive = typeof isOwner === 'undefined' || Boolean(isOwner);
        if (screenId === 'addProductScreen' && ownerActive) {
          const reason = getUploadBlockReason(0);
          if (reason) {
            promptUploadBlocked(reason, 'add_product_screen');
            return;
          }
        }
        const res = origSwitchScreen.apply(this, arguments);
        if (screenId === 'dashboardScreen' || screenId === 'viewCatalogueScreen') {
          renderAllSubscriptionSurfaces();
        }
        return res;
      };
      wrappedSwitch.__ubcSubWrapped = true;
      window.switchScreen = wrappedSwitch;
    }

    // 3. Guard handleImageUpload(event) for file byte size against remaining storage
    if (typeof window.handleImageUpload === 'function' && !window.handleImageUpload.__ubcSubWrapped) {
      const origHandleUpload = window.handleImageUpload;
      const wrappedUpload = function (event) {
        const files = event && event.target && event.target.files ? Array.from(event.target.files) : [];
        const totalBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
        const reason = getUploadBlockReason(totalBytes);
        if (reason) {
          if (event && event.target) event.target.value = '';
          runtime.pendingUploadBytes = 0;
          promptUploadBlocked(reason, 'file_picker');
          return;
        }
        runtime.pendingUploadBytes = totalBytes;
        return origHandleUpload.apply(this, arguments);
      };
      wrappedUpload.__ubcSubWrapped = true;
      window.handleImageUpload = wrappedUpload;
    }

    // 4. Guard saveAndUploadProduct() and track storage delta upon successful upload
    if (typeof window.saveAndUploadProduct === 'function' && !window.saveAndUploadProduct.__ubcSubWrapped) {
      const origSaveUpload = window.saveAndUploadProduct;
      const wrappedSave = async function () {
        const fileInput = document.getElementById('productImageInput');
        const files = fileInput && fileInput.files ? Array.from(fileInput.files) : [];
        const totalBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0) || runtime.pendingUploadBytes || 0;
        const reason = getUploadBlockReason(totalBytes);
        if (reason) {
          promptUploadBlocked(reason, 'save_product_submit');
          return;
        }

        const beforeCount = getStoreContext().productCount;
        const result = await origSaveUpload.apply(this, arguments);
        const afterCount = getStoreContext().productCount;

        if (afterCount > beforeCount && runtime.state) {
          const addedBytes = totalBytes > 0 ? totalBytes : ESTIMATED_IMAGE_BYTES;
          const stored = readStoredState(runtime.state.accountKey) || {};
          stored.usedBytes = (Number(stored.usedBytes) || 0) + addedBytes;
          writeStoredState(runtime.state.accountKey, stored);
          runtime.pendingUploadBytes = 0;
          runtime.state = computeDerivedState(stored);
          renderAllSubscriptionSurfaces();
          syncUsageToSupabase();
        }
        return result;
      };
      wrappedSave.__ubcSubWrapped = true;
      window.saveAndUploadProduct = wrappedSave;
    }

    // 5. Refresh storage bar after product render/deletion
    if (typeof window.renderCatalogueProducts === 'function' && !window.renderCatalogueProducts.__ubcSubWrapped) {
      const origRenderProducts = window.renderCatalogueProducts;
      const wrappedRender = function () {
        const res = origRenderProducts.apply(this, arguments);
        renderAllSubscriptionSurfaces();
        return res;
      };
      wrappedRender.__ubcSubWrapped = true;
      window.renderCatalogueProducts = wrappedRender;
    }
  }

  function bindGlobalTriggers() {
    document.addEventListener('click', (e) => {
      const trigger = e.target.closest('[data-sub-open]');
      if (!trigger) return;
      e.preventDefault();
      openSubscriptionModal(trigger.getAttribute('data-sub-open') || 'trigger');
    });
  }

  /* --- QA / Diagnostic Helper & Public API --- */
  function simulateTrialState(opts) {
    const options = opts || {};
    const key = runtime.state ? runtime.state.accountKey : buildAccountKey(null, null);
    const cur = readStoredState(key) || {};
    const now = Date.now();

    if (typeof options.daysLeft === 'number') {
      cur.planCode = 'trial_7d';
      cur.planType = 'trial';
      cur.status = options.daysLeft <= 0 ? 'expired' : 'trialing';
      cur.trialStartedAt = new Date(now - (TRIAL_DAYS - options.daysLeft) * MS_PER_DAY).toISOString();
      cur.trialEndsAt = new Date(now + options.daysLeft * MS_PER_DAY).toISOString();
      cur.subscriptionEndsAt = null;
    }
    if (options.expired === true) {
      cur.status = 'expired';
      cur.trialEndsAt = new Date(now - 3600000).toISOString();
    }
    if (typeof options.usedMB === 'number') {
      cur.usedBytes = Math.max(0, Math.round(options.usedMB * 1024 * 1024));
    }
    if (options.activePlanCode && PLAN_BY_CODE[options.activePlanCode]) {
      const p = PLAN_BY_CODE[options.activePlanCode];
      cur.planCode = p.code;
      cur.planType = 'subscription';
      cur.status = 'active';
      cur.subscriptionStartedAt = new Date(now).toISOString();
      cur.subscriptionEndsAt = new Date(now + p.days * MS_PER_DAY).toISOString();
      cur.quotaBytes = SUB_QUOTA_BYTES;
    }

    writeStoredState(key, cur);
    runtime.state = computeDerivedState(cur);
    renderAllSubscriptionSurfaces();

    if (runtime.state.isExpired) {
      trackSubscriptionEvent('trial_expired', runtime.state.planCode, { simulated: true });
    } else if (runtime.state.isExpiringSoon) {
      trackSubscriptionEvent('trial_expiring_soon', runtime.state.planCode, { simulated: true });
    }

    return runtime.state;
  }

  function init() {
    const { storeId } = getStoreContext();
    const accountKey = buildAccountKey(runtime.cachedUserId, storeId);
    const { isBrandNew } = ensureLocalState(accountKey);

    renderAllSubscriptionSurfaces();
    installNonDestructiveHooks();
    bindGlobalTriggers();
    syncWithSupabase(isBrandNew);

    // Periodic expiry & product-storage check
    setInterval(() => {
      if (!runtime.state) return;
      const stored = readStoredState(runtime.state.accountKey);
      if (!stored) return;
      const next = computeDerivedState(stored);
      const changed = next.isExpired !== runtime.state.isExpired ||
        next.isExpiringSoon !== runtime.state.isExpiringSoon ||
        next.daysRemaining !== runtime.state.daysRemaining ||
        next.usedBytes !== runtime.state.usedBytes ||
        next.quotaBytes !== runtime.state.quotaBytes;
      runtime.state = next;
      if (changed) renderAllSubscriptionSurfaces();
    }, 60000);
  }

  window.openSubscriptionModal = openSubscriptionModal;
  window.closeSubscriptionModal = closeSubscriptionModal;
  window.UBCSubscription = {
    plans: PLANS.slice(),
    getState: () => runtime.state,
    canUpload: () => !getUploadBlockReason(0),
    getUploadBlockReason,
    openModal: openSubscriptionModal,
    closeModal: closeSubscriptionModal,
    openUpgradePrompt: promptUploadBlocked,
    selectPlan,
    refresh: () => syncWithSupabase(false),
    simulateTrialState,
    trackEvent: trackSubscriptionEvent
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
