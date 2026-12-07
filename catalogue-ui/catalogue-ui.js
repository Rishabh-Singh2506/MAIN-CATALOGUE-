/* ==========================================================================
   JEWEL CATALOGUE — VANILLA JS UI CONTROLLER (catalogue-ui/catalogue-ui.js)
   Standalone UI interactions for catalogue-view.html.
   Does NOT modify or depend on script.js, scriptwthsecurity.js, or auth.
   ========================================================================== */

(function () {
  'use strict';

  const SAMPLE_PRODUCTS = [
    {
      id: 101,
      code: 'JWL-101',
      name: 'Rajwadi Kundan Choker Necklace',
      category: 'Necklaces',
      group_name: 'Bridal',
      metal_type: 'gold',
      purity: '22K',
      weight: '42.5',
      size: '16 in',
      price: '₹3,24,000',
      priceValue: 324000,
      description: 'Handcrafted 22K hallmark gold choker finished with uncut kundan stones and antique meenakari backing.',
      images: [
        'https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?w=640&auto=format&fit=crop&q=75',
        'https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 102,
      code: 'JWL-102',
      name: 'Filigree Heritage Gold Bangles (Pair)',
      category: 'Bangles',
      group_name: 'Festive',
      metal_type: 'gold',
      purity: '22K',
      weight: '28.2',
      size: '2.4',
      price: '₹2,15,500',
      priceValue: 215500,
      description: 'Traditional intricate filigree bangles with screw-lock clasp and satin heritage polish.',
      images: [
        'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=640&auto=format&fit=crop&q=75',
        'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 103,
      code: 'JWL-103',
      name: 'Temple Motif Jhumka Earrings',
      category: 'Earrings',
      group_name: 'Heritage',
      metal_type: 'gold',
      purity: '22K',
      weight: '14.8',
      size: 'Medium',
      price: '₹1,14,200',
      priceValue: 114200,
      description: 'Classic South Indian temple-inspired jhumkas featuring pearl drops and push-back comfort stems.',
      images: [
        'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 104,
      code: 'JWL-104',
      name: 'Sterling Oxidised Peacock Kada',
      category: 'Bangles',
      group_name: 'Daily Wear',
      metal_type: 'silver',
      purity: '925 Silver',
      weight: '36.0',
      size: 'Adjustable',
      price: '₹6,800',
      priceValue: 6800,
      description: 'Pure 925 sterling silver oxidised kada with sculpted peacock detailing for ethnic and fusion wear.',
      images: [
        'https://images.unsplash.com/photo-1602173574767-37ac01994b2a?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 105,
      code: 'JWL-105',
      name: 'Minimalist Solitaire Halo Ring',
      category: 'Rings',
      group_name: 'Engagement',
      metal_type: 'gold',
      purity: '18K',
      weight: '4.6',
      size: '14',
      price: '₹48,900',
      priceValue: 48900,
      description: 'Sleek 18K gold band crowned with a classic halo setting crafted for comfortable everyday wear.',
      images: [
        'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 106,
      code: 'JWL-106',
      name: 'Pure Silver Pooja Thali Gift Set',
      category: 'Silverware',
      group_name: 'Gifting',
      metal_type: 'silver',
      purity: '999 Silver',
      weight: '180.0',
      size: '8 in',
      price: '₹21,400',
      priceValue: 21400,
      description: 'Mirror-finish 999 fine silver pooja thali with diya, bell, and kumkum katori in velvet presentation box.',
      images: [
        'https://images.unsplash.com/photo-1617038224558-28ad3fb558a7?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 107,
      code: 'JWL-107',
      name: '24K Hallmarked Lakshmi Gold Coin',
      category: 'Coins',
      group_name: 'Investment',
      metal_type: 'gold',
      purity: '24K',
      weight: '10.0',
      size: '24 mm',
      price: '₹78,500',
      priceValue: 78500,
      description: '999.9 pure 24K minted gold coin sealed in tamper-evident assay card.',
      images: [
        'https://images.unsplash.com/photo-1610375461246-83df859d849d?w=640&auto=format&fit=crop&q=75'
      ]
    },
    {
      id: 108,
      code: 'JWL-108',
      name: 'Velvet Travel Jewellery Organiser',
      category: 'Accessories',
      group_name: 'Gifting',
      metal_type: 'general',
      purity: '',
      weight: '',
      size: 'Compact',
      price: '₹1,450',
      priceValue: 1450,
      description: 'Compartmentalised anti-tarnish velvet case for rings, chains, and stud earrings.',
      images: [
        'https://images.unsplash.com/photo-1584302179602-e4c3d3fd629d?w=640&auto=format&fit=crop&q=75'
      ]
    }
  ];

  const state = {
    products: SAMPLE_PRODUCTS.slice(),
    activeCategory: 'all',
    activeMetal: 'all',
    searchQuery: '',
    sortBy: 'featured',
    slideIndex: 0,
    cart: {}, // { [productId]: qty }
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatINR(num) {
    return '₹' + Number(num || 0).toLocaleString('en-IN');
  }

  function showToast(msg) {
    const toast = $('catToast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2400);
  }

  /* --- Filtering & Sorting --- */
  function getFilteredProducts() {
    const q = state.searchQuery.trim().toLowerCase();
    const list = state.products.filter((p) => {
      const matchCat = state.activeCategory === 'all' || p.category === state.activeCategory;
      const matchMetal = state.activeMetal === 'all' || p.metal_type === state.activeMetal;
      const haystack = `${p.name} ${p.category} ${p.group_name} ${p.code} ${p.purity}`.toLowerCase();
      const matchQuery = !q || haystack.includes(q);
      return matchCat && matchMetal && matchQuery;
    });

    if (state.sortBy === 'price-asc') list.sort((a, b) => a.priceValue - b.priceValue);
    else if (state.sortBy === 'price-desc') list.sort((a, b) => b.priceValue - a.priceValue);
    else if (state.sortBy === 'name-asc') list.sort((a, b) => a.name.localeCompare(b.name));

    return list;
  }

  function renderCategories() {
    const rail = $('catCategoryChips');
    if (!rail) return;

    const counts = state.products.reduce((acc, p) => {
      acc[p.category] = (acc[p.category] || 0) + 1;
      return acc;
    }, {});

    const categories = ['all', ...Object.keys(counts)];
    rail.innerHTML = categories.map((cat) => {
      const isAll = cat === 'all';
      const active = state.activeCategory === cat;
      const count = isAll ? state.products.length : counts[cat];
      const label = isAll ? 'All Designs' : cat;
      return `
        <button type="button"
          class="cat-chip ${active ? 'is-active' : ''}"
          role="tab"
          aria-selected="${active}"
          data-cat="${escapeHtml(cat)}">
          <span>${escapeHtml(label)}</span>
          <span class="cat-chip-count">${count}</span>
        </button>`;
    }).join('');
  }

  function renderGrid() {
    const grid = $('catProductGrid');
    const badge = $('catResultBadge');
    if (!grid) return;

    const items = getFilteredProducts();
    if (badge) {
      const label = state.activeCategory === 'all' ? 'All' : state.activeCategory;
      badge.textContent = `${label} (${items.length})`;
    }

    if (!items.length) {
      grid.innerHTML = `
        <div class="cat-empty">
          <div class="cat-empty-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          </div>
          <h3 class="cat-empty-title">No matching products found</h3>
          <p class="cat-empty-text">Try clearing your search term or switching back to all categories and metals.</p>
          <button type="button" class="cat-btn-secondary" data-action="reset-filters">Reset Filters</button>
        </div>`;
      return;
    }

    grid.innerHTML = items.map((p) => {
      const qty = state.cart[p.id] || 0;
      const specs = [p.weight ? `${p.weight}g` : '', p.purity, p.size].filter(Boolean).join(' • ');
      const imgUrl = (p.images && p.images[0]) || '';

      return `
        <article class="cat-card" data-product-id="${p.id}">
          <div class="cat-card-media">
            <button type="button" class="cat-card-img-btn" data-action="open-qv" data-id="${p.id}" aria-label="View ${escapeHtml(p.name)}">
              <img class="cat-card-img" src="${escapeHtml(imgUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" />
            </button>
            ${p.code ? `<span class="cat-card-code">${escapeHtml(p.code)}</span>` : ''}
            <button type="button" class="cat-card-quick-share" data-action="share-product" data-id="${p.id}" aria-label="Share ${escapeHtml(p.name)}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            </button>
          </div>

          <div class="cat-card-body">
            <div class="cat-card-tags">
              ${p.category ? `<span class="cat-tag cat-tag--category">${escapeHtml(p.category)}</span>` : ''}
              ${p.group_name ? `<span class="cat-tag cat-tag--group">${escapeHtml(p.group_name)}</span>` : ''}
            </div>

            <h3 class="cat-card-title">
              <button type="button" class="cat-card-title-btn" data-action="open-qv" data-id="${p.id}">${escapeHtml(p.name)}</button>
            </h3>

            ${specs ? `<p class="cat-card-specs">${escapeHtml(specs)}</p>` : ''}

            <div class="cat-card-price-row">
              <p class="cat-card-price">${escapeHtml(p.price)}</p>
            </div>

            <div class="cat-card-actions">
              ${qty > 0
                ? `<div class="cat-stepper" aria-label="Shortlist quantity for ${escapeHtml(p.name)}">
                    <button type="button" class="cat-stepper-btn" data-action="step-qty" data-id="${p.id}" data-delta="-1" aria-label="Decrease quantity">&minus;</button>
                    <span class="cat-stepper-val">${qty} in list</span>
                    <button type="button" class="cat-stepper-btn" data-action="step-qty" data-id="${p.id}" data-delta="1" aria-label="Increase quantity">+</button>
                  </div>`
                : `<button type="button" class="cat-btn-add" data-action="step-qty" data-id="${p.id}" data-delta="1">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
                    <span>Add to Shortlist</span>
                  </button>`
              }
            </div>
          </div>
        </article>`;
    }).join('');
  }

  /* --- Cart / Shortlist State --- */
  function updateCartBadge() {
    const totalQty = Object.values(state.cart).reduce((sum, q) => sum + q, 0);
    const badge = $('catCartBadge');
    if (!badge) return;
    badge.textContent = String(totalQty);
    badge.hidden = totalQty === 0;
  }

  function stepCartQty(id, delta) {
    const current = state.cart[id] || 0;
    const next = Math.max(0, current + delta);
    if (next === 0) {
      delete state.cart[id];
      showToast('Removed from shortlist');
    } else {
      state.cart[id] = next;
      showToast(current === 0 ? 'Added to shortlist' : `Shortlist updated (${next})`);
    }
    updateCartBadge();
    renderGrid();
    if (!$('catDrawerBackdrop').hidden) renderDrawer();
  }

  function renderDrawer() {
    const body = $('catDrawerBody');
    const footer = $('catDrawerFooter');
    const totalEl = $('catDrawerTotal');
    if (!body || !footer) return;

    const entries = Object.entries(state.cart)
      .map(([id, qty]) => ({ product: state.products.find((p) => String(p.id) === String(id)), qty }))
      .filter((item) => item.product && item.qty > 0);

    if (!entries.length) {
      footer.hidden = true;
      body.innerHTML = `
        <div class="cat-empty" style="margin-top: 1rem;">
          <div class="cat-empty-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
          </div>
          <h3 class="cat-empty-title">Your shortlist is empty</h3>
          <p class="cat-empty-text">Add designs you like to send a combined WhatsApp enquiry to the store.</p>
        </div>`;
      return;
    }

    let grandTotal = 0;
    body.innerHTML = entries.map(({ product: p, qty }) => {
      grandTotal += (p.priceValue || 0) * qty;
      return `
        <div class="cat-cart-item">
          <img class="cat-cart-thumb" src="${escapeHtml(p.images[0] || '')}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" />
          <div class="cat-cart-meta">
            <div>
              <h4 class="cat-cart-name">${escapeHtml(p.name)}</h4>
              <p class="cat-cart-price">${escapeHtml(p.price)} &times; ${qty}</p>
            </div>
            <div class="cat-stepper" style="max-width: 140px; min-height: 36px;">
              <button type="button" class="cat-stepper-btn" style="min-width: 36px; min-height: 36px;" data-action="step-qty" data-id="${p.id}" data-delta="-1" aria-label="Decrease quantity">&minus;</button>
              <span class="cat-stepper-val">${qty}</span>
              <button type="button" class="cat-stepper-btn" style="min-width: 36px; min-height: 36px;" data-action="step-qty" data-id="${p.id}" data-delta="1" aria-label="Increase quantity">+</button>
            </div>
          </div>
        </div>`;
    }).join('');

    if (totalEl) totalEl.textContent = formatINR(grandTotal);
    footer.hidden = false;
  }

  /* --- Quick-View Modal --- */
  function openQuickView(id) {
    const p = state.products.find((item) => String(item.id) === String(id));
    const backdrop = $('catQuickViewBackdrop');
    const body = $('catQvBody');
    if (!p || !backdrop || !body) return;

    const images = p.images && p.images.length ? p.images : [];
    const thumbsHtml = images.length > 1
      ? `<div class="cat-gallery-thumbs">${images.map((src, idx) => `
          <button type="button" class="cat-thumb-btn ${idx === 0 ? 'is-active' : ''}" data-action="switch-thumb" data-src="${escapeHtml(src)}" aria-label="View image ${idx + 1}">
            <img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" />
          </button>`).join('')}
        </div>`
      : '';

    const specs = [
      ['Category', p.category],
      ['Collection', p.group_name],
      ['Purity / Grade', p.purity],
      ['Weight', p.weight ? `${p.weight} g` : ''],
      ['Size', p.size],
      ['SKU Code', p.code]
    ].filter(([, val]) => Boolean(val));

    body.innerHTML = `
      <div>
        <div class="cat-gallery-main">
          <img id="catQvMainImg" src="${escapeHtml(images[0] || '')}" alt="${escapeHtml(p.name)}" decoding="async" />
        </div>
        ${thumbsHtml}
      </div>
      <div>
        <div class="cat-card-tags">
          ${p.category ? `<span class="cat-tag cat-tag--category">${escapeHtml(p.category)}</span>` : ''}
          ${p.group_name ? `<span class="cat-tag cat-tag--group">${escapeHtml(p.group_name)}</span>` : ''}
        </div>
        <h3 class="cat-detail-title">${escapeHtml(p.name)}</h3>
        <p class="cat-detail-price">${escapeHtml(p.price)}</p>

        <div class="cat-specs-grid">
          ${specs.map(([k, v]) => `
            <div class="cat-spec-box">
              <span class="cat-spec-key">${escapeHtml(k)}</span>
              <span class="cat-spec-val">${escapeHtml(v)}</span>
            </div>`).join('')}
        </div>

        ${p.description ? `<p class="cat-detail-desc">${escapeHtml(p.description)}</p>` : ''}

        <div class="cat-detail-cta-row">
          <button type="button" class="cat-btn-primary" data-action="step-qty" data-id="${p.id}" data-delta="1">
            <span>Add to Shortlist</span>
          </button>
          <button type="button" class="cat-btn-whatsapp" data-action="enquire-product" data-id="${p.id}">
            <span>Enquire on WhatsApp</span>
          </button>
        </div>
      </div>`;

    backdrop.hidden = false;
    $('catQvCloseBtn').focus();
  }

  function closeOverlays() {
    $('catQuickViewBackdrop').hidden = true;
    $('catDrawerBackdrop').hidden = true;
  }

  /* --- Hero Slideshow --- */
  function setSlide(nextIdx) {
    const slides = document.querySelectorAll('#catHeroSlider .cat-hero-slide');
    const dots = document.querySelectorAll('#catHeroDots .cat-hero-dot');
    if (!slides.length) return;
    state.slideIndex = (nextIdx + slides.length) % slides.length;
    slides.forEach((s, idx) => s.classList.toggle('is-active', idx === state.slideIndex));
    dots.forEach((d, idx) => d.classList.toggle('is-active', idx === state.slideIndex));
  }

  /* --- Search Sync --- */
  function syncSearch(val) {
    state.searchQuery = val;
    const dInput = $('catDesktopSearchInput');
    const mInput = $('catMobileSearchInput');
    const dClear = $('catDesktopClearBtn');
    const mClear = $('catMobileClearBtn');
    if (dInput && dInput.value !== val) dInput.value = val;
    if (mInput && mInput.value !== val) mInput.value = val;
    if (dClear) dClear.hidden = !val;
    if (mClear) mClear.hidden = !val;
    renderGrid();
  }

  function buildWhatsAppUrl(text) {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  /* --- Event Wiring --- */
  function bindEvents() {
    if ($('catFooterYear')) $('catFooterYear').textContent = String(new Date().getFullYear());

    // Search inputs & clear buttons
    ['catDesktopSearchInput', 'catMobileSearchInput'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', (e) => syncSearch(e.target.value));
    });
    ['catDesktopClearBtn', 'catMobileClearBtn'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('click', () => syncSearch(''));
    });

    // Mobile search bar toggle
    const mobileToggle = $('catMobileSearchToggle');
    const mobileBar = $('catMobileSearchBar');
    if (mobileToggle && mobileBar) {
      mobileToggle.addEventListener('click', () => {
        const willOpen = mobileBar.hidden;
        mobileBar.hidden = !willOpen;
        mobileToggle.setAttribute('aria-expanded', String(willOpen));
        if (willOpen && $('catMobileSearchInput')) $('catMobileSearchInput').focus();
      });
    }

    // Metal & sort selects
    if ($('catMetalFilter')) {
      $('catMetalFilter').addEventListener('change', (e) => {
        state.activeMetal = e.target.value;
        renderGrid();
      });
    }
    if ($('catSortSelect')) {
      $('catSortSelect').addEventListener('change', (e) => {
        state.sortBy = e.target.value;
        renderGrid();
      });
    }

    // Category chips
    if ($('catCategoryChips')) {
      $('catCategoryChips').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cat]');
        if (!btn) return;
        state.activeCategory = btn.getAttribute('data-cat');
        renderCategories();
        renderGrid();
      });
    }

    // Slideshow controls
    if ($('catHeroPrev')) $('catHeroPrev').addEventListener('click', () => setSlide(state.slideIndex - 1));
    if ($('catHeroNext')) $('catHeroNext').addEventListener('click', () => setSlide(state.slideIndex + 1));
    if ($('catHeroDots')) {
      $('catHeroDots').addEventListener('click', (e) => {
        const dot = e.target.closest('[data-slide-target]');
        if (dot) setSlide(Number(dot.getAttribute('data-slide-target')));
      });
    }

    // Share store button
    if ($('catShareStoreBtn')) {
      $('catShareStoreBtn').addEventListener('click', async () => {
        const url = window.location.href;
        try {
          if (navigator.share) await navigator.share({ title: 'Heritage Jewel Studio', url });
          else if (navigator.clipboard) {
            await navigator.clipboard.writeText(url);
            showToast('Catalogue link copied to clipboard');
          }
        } catch (_) {
          showToast('Ready to share catalogue link');
        }
      });
    }

    // Promo CTA -> open drawer or scroll to catalogue
    if ($('catPromoEnquiryBtn')) {
      $('catPromoEnquiryBtn').addEventListener('click', () => {
        renderDrawer();
        $('catDrawerBackdrop').hidden = false;
      });
    }

    // Open & close Cart Drawer / Quick View
    if ($('catOpenCartBtn')) {
      $('catOpenCartBtn').addEventListener('click', () => {
        renderDrawer();
        $('catDrawerBackdrop').hidden = false;
        $('catDrawerCloseBtn').focus();
      });
    }
    if ($('catQvCloseBtn')) $('catQvCloseBtn').addEventListener('click', closeOverlays);
    if ($('catDrawerCloseBtn')) $('catDrawerCloseBtn').addEventListener('click', closeOverlays);

    [$('catQuickViewBackdrop'), $('catDrawerBackdrop')].forEach((backdrop) => {
      if (backdrop) {
        backdrop.addEventListener('click', (e) => {
          if (e.target === backdrop) closeOverlays();
        });
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeOverlays();
    });

    // Delegated card / modal / drawer actions
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');

      if (action === 'open-qv') openQuickView(id);
      else if (action === 'step-qty') stepCartQty(id, Number(btn.getAttribute('data-delta')));
      else if (action === 'reset-filters') {
        state.activeCategory = 'all';
        state.activeMetal = 'all';
        state.sortBy = 'featured';
        if ($('catMetalFilter')) $('catMetalFilter').value = 'all';
        if ($('catSortSelect')) $('catSortSelect').value = 'featured';
        syncSearch('');
        renderCategories();
      } else if (action === 'switch-thumb') {
        const mainImg = $('catQvMainImg');
        if (mainImg) mainImg.src = btn.getAttribute('data-src');
        document.querySelectorAll('#catQvBody .cat-thumb-btn').forEach((t) => t.classList.remove('is-active'));
        btn.classList.add('is-active');
      } else if (action === 'share-product') {
        const p = state.products.find((item) => String(item.id) === String(id));
        if (p) showToast(`Shared "${p.name}" (${p.code})`);
      } else if (action === 'enquire-product') {
        const p = state.products.find((item) => String(item.id) === String(id));
        if (p) {
          const msg = `Hello, I would like to enquire about ${p.name} (${p.code}) priced at ${p.price}.`;
          window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
        }
      }
    });

    if ($('catDrawerWhatsappBtn')) {
      $('catDrawerWhatsappBtn').addEventListener('click', () => {
        const lines = Object.entries(state.cart).map(([id, qty]) => {
          const p = state.products.find((item) => String(item.id) === String(id));
          return p ? `- ${p.name} (${p.code}) x ${qty} — ${p.price}` : null;
        }).filter(Boolean);
        if (!lines.length) return;
        const msg = `Hello, I am interested in these catalogue items:\n${lines.join('\n')}`;
        window.open(buildWhatsAppUrl(msg), '_blank', 'noopener');
      });
    }
  }

  // Initialize UI
  renderCategories();
  renderGrid();
  updateCartBadge();
  bindEvents();
})();
