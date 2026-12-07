/* ==========================================================================
   JEWEL CATALOGUE — MANDATORY POLICY & INFO MODALS (catalogue-ui/footer-modals.js)
   Self-contained modal controller for Privacy Policy, Terms & Conditions,
   Return & Refund Policy, Shipping Policy, About, and Disclaimer.
   Does NOT modify or depend on script.js / Supabase / auth state.
   ========================================================================== */

(function () {
  'use strict';

  const POLICIES = {
    privacy: {
      title: 'Privacy Policy',
      updated: 'Effective: December 2026',
      sections: [
        {
          heading: '1. Information We Collect',
          body: 'When you browse this digital catalogue, no account or payment card is required. Store owners signing in provide their business name, contact phone/WhatsApp number, email address (for OTP verification), and product listings.'
        },
        {
          heading: '2. How Your Information Is Used',
          body: 'Customer shortlist selections are stored locally in your browser (localStorage) purely for your convenience. Product enquiries sent via WhatsApp or phone connect you directly with the respective store.'
        },
        {
          heading: '3. Data Protection & Third Parties',
          body: 'We do not sell, rent, or trade your personal contact details to third-party advertisers. Store data is hosted securely and accessible only for storefront display and owner management.'
        },
        {
          heading: '4. Your Rights & Contact',
          body: 'You may clear local cart/shortlist data anytime from your browser settings or request store profile updates/removal directly through the store owner or support help desk.'
        }
      ]
    },
    terms: {
      title: 'Terms & Conditions',
      updated: 'Effective: December 2026',
      sections: [
        {
          heading: '1. Catalogue Usage',
          body: 'This digital storefront showcases products, weights, purity grades, and indicative pricing provided by the store owner. Final availability, making charges, and applicable taxes are confirmed directly by the store.'
        },
        {
          heading: '2. Store Owner Responsibility',
          body: 'Store owners are solely responsible for the accuracy of product descriptions, hallmark certifications, images, pricing, and compliance with local trade and consumer laws.'
        },
        {
          heading: '3. Orders & Enquiries',
          body: 'Adding items to the cart/shortlist prepares an enquiry summary for the store. Submitting an enquiry does not constitute a binding online payment transaction unless confirmed separately with the store.'
        },
        {
          heading: '4. Acceptable Use',
          body: 'Automated scraping, unauthorized modification, or misuse of storefront links and imagery is prohibited.'
        }
      ]
    },
    refund: {
      title: 'Return & Refund Policy',
      updated: 'Effective: December 2026',
      sections: [
        {
          heading: '1. Store-Level Return Window',
          body: 'Returns, exchanges, or buyback terms are governed by the store’s standard retail invoice policy. Please verify the exact exchange/return window with the store prior to completing payment.'
        },
        {
          heading: '2. Eligibility Conditions',
          body: 'Returned jewellery or merchandise must be unused, undamaged, with original tags, hallmark certificate, and original purchase invoice intact.'
        },
        {
          heading: '3. Custom & Made-to-Order Items',
          body: 'Custom-sized rings, engraved pieces, or made-to-order bridal sets may be eligible for exchange or adjustment rather than cash refund, subject to store terms.'
        }
      ]
    },
    shipping: {
      title: 'Shipping & Delivery Policy',
      updated: 'Effective: December 2026',
      sections: [
        {
          heading: '1. Dispatch & Pickup',
          body: 'Ready-stock items are typically prepared for store pickup or insured courier dispatch within 1–3 business days after order confirmation with the store.'
        },
        {
          heading: '2. Insured Transit',
          body: 'High-value jewellery shipments are dispatched via insured logistics partners where available, with delivery verification required at handover.'
        },
        {
          heading: '3. Inspection on Delivery',
          body: 'Customers are advised to inspect tamper-evident packaging at the time of delivery and report any discrepancy immediately to the store contact number.'
        }
      ]
    },
    about: {
      title: 'About Store & Catalogue',
      updated: 'Universal Business Catalogue',
      sections: [
        {
          heading: 'Digital Heritage Storefront',
          body: 'This online catalogue enables jewellery and retail businesses across India to present verified collections, transparent weights, purity grades, and instant WhatsApp customer enquiries in a clean, mobile-friendly experience.'
        },
        {
          heading: 'Direct Store Connection',
          body: 'Every enquiry goes directly to the store owner with zero middlemen—ensuring authentic pricing, personal assistance, and trusted service.'
        }
      ]
    },
    disclaimer: {
      title: 'Pricing & Purity Disclaimer',
      updated: 'Notice to Buyers',
      sections: [
        {
          heading: 'Live Bullion Rate Variations',
          body: 'Gold, silver, and gemstone prices fluctuate daily with market bullion rates. Displayed catalogue prices are indicative unless locked in on a confirmed store invoice.'
        },
        {
          heading: 'Product Representation',
          body: 'Product photographs are for visual reference; minor variations in artisan craftsmanship, stone shade, or exact gram weight (typically within ±0.1g–0.5g) may occur.'
        }
      ]
    }
  };

  function ensureModal() {
    let backdrop = document.getElementById('catPolicyBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'catPolicyBackdrop';
    backdrop.className = 'cat-policy-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'catPolicyTitle');

    backdrop.innerHTML = `
      <div class="cat-policy-modal">
        <div class="cat-policy-header">
          <div>
            <h2 id="catPolicyTitle" class="cat-policy-title">Policy</h2>
            <p id="catPolicyMeta" class="cat-policy-meta"></p>
          </div>
          <button type="button" id="catPolicyCloseBtn" class="cat-policy-close" aria-label="Close modal">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
        <div id="catPolicyBody" class="cat-policy-body"></div>
        <div class="cat-policy-footer">
          <button type="button" id="catPolicyDoneBtn" class="cat-policy-done">Close</button>
        </div>
      </div>`;

    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closePolicyModal();
    });
    document.getElementById('catPolicyCloseBtn').addEventListener('click', closePolicyModal);
    document.getElementById('catPolicyDoneBtn').addEventListener('click', closePolicyModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.hidden) closePolicyModal();
    });

    return backdrop;
  }

  function openPolicyModal(key) {
    const policy = POLICIES[key] || POLICIES.privacy;
    const backdrop = ensureModal();
    const storeEl = document.getElementById('catStoreName') || document.getElementById('catUiStoreName');
    const storeName = storeEl && storeEl.textContent.trim() ? storeEl.textContent.trim() : 'Store Catalogue';

    document.getElementById('catPolicyTitle').textContent = policy.title;
    document.getElementById('catPolicyMeta').textContent = `${storeName} • ${policy.updated}`;

    const body = document.getElementById('catPolicyBody');
    body.innerHTML = policy.sections.map((s) => `
      <section class="cat-policy-section">
        <h3>${s.heading}</h3>
        <p>${s.body}</p>
      </section>`).join('');

    backdrop.hidden = false;
    document.getElementById('catPolicyCloseBtn').focus();
  }

  function closePolicyModal() {
    const backdrop = document.getElementById('catPolicyBackdrop');
    if (backdrop) backdrop.hidden = true;
  }

  function scrollCatalogueToTop() {
    const screen = document.getElementById('viewCatalogueScreen');
    if (screen && typeof screen.scrollTo === 'function') {
      screen.scrollTo({ top: 0, behavior: 'smooth' });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  window.openPolicyModal = openPolicyModal;
  window.closePolicyModal = closePolicyModal;
  window.scrollCatalogueToTop = scrollCatalogueToTop;

  // Bind delegated clicks for data-policy attributes
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-policy]');
    if (!trigger) return;
    e.preventDefault();
    openPolicyModal(trigger.getAttribute('data-policy'));
  });
})();
