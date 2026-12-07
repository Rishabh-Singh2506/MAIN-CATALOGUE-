/* ==========================================================================
   JEWEL CATALOGUE — SEARCH DROPDOWN & 3-CHAR SUGGESTIONS
   (catalogue-ui/search-autocomplete.js)
   Enhances #clientProductSearchInput with:
   1. Full A-Z alphabetical product dropdown for the current store/account.
   2. Filtered suggestions once 3+ characters are entered.
   Does NOT modify script.js, API calls, or existing search logic.
   ========================================================================== */

(function () {
  'use strict';

  const MIN_SUGGEST_CHARS = 3;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightMatch(text, query) {
    const safe = escapeHtml(text);
    const q = (query || '').trim();
    if (q.length < MIN_SUGGEST_CHARS) return safe;
    const re = new RegExp(`(${escapeRegex(q)})`, 'ig');
    return safe.replace(re, '<mark class="cat-search-mark">$1</mark>');
  }

  function getStoreProductsSorted() {
    let raw = [];
    if (typeof productsList !== 'undefined' && Array.isArray(productsList)) {
      raw = productsList.slice();
    }
    raw.sort((a, b) =>
      String(a?.name || '').localeCompare(String(b?.name || ''), undefined, {
        sensitivity: 'base',
        numeric: true
      })
    );
    return raw;
  }

  function formatProductCode(p) {
    if (!p) return '';
    if (typeof pcode === 'function') return pcode(p);
    return p.code || (p.id ? `#${String(p.id).padStart(4, '0')}` : '');
  }

  function getProductThumb(p) {
    if (!p) return '';
    if (typeof pimg === 'function') return pimg(p);
    return (Array.isArray(p.images) && p.images[0]) || '';
  }

  function ensureDropdownStyles() {
    if (document.getElementById('catSearchFallbackStyle')) return;
    const probe = document.createElement('div');
    probe.className = 'cat-search-dropdown';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    const pos = window.getComputedStyle(probe).position;
    probe.remove();
    if (pos === 'absolute') return;

    const style = document.createElement('style');
    style.id = 'catSearchFallbackStyle';
    style.textContent = `
      .cat-search-host { position: relative; }
      .cat-search-host #clientProductSearchInput { padding-right: 2.6rem; }
      .cat-live-search-clear { position: absolute; right: 0.45rem; top: 50%; transform: translateY(-50%); width: 32px; height: 32px; border: 0; border-radius: 9999px; background: transparent; color: #6b5b4f; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
      .cat-live-search-clear[hidden] { display: none; }
      .cat-search-dropdown { position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 45; background: #ffffff; border: 1px solid #c8b691; border-radius: 16px; box-shadow: 0 20px 44px -10px rgba(35,26,22,0.22); overflow: hidden; }
      .cat-search-dropdown[hidden] { display: none; }
      .cat-search-dropdown-head { padding: 0.55rem 0.85rem; background: #faf6ee; border-bottom: 1px solid #dfd3b9; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem; }
      .cat-search-dropdown-title { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: #5c1d24; }
      .cat-search-dropdown-hint { font-size: 0.7rem; font-weight: 600; color: #6b5b4f; }
      .cat-search-dropdown-list { max-height: 290px; overflow-y: auto; display: flex; flex-direction: column; }
      .cat-search-option { width: 100%; min-height: 52px; padding: 0.55rem 0.85rem; border: 0; border-bottom: 1px solid rgba(223,211,185,0.65); background: transparent; color: #231a16; text-align: left; display: flex; align-items: center; gap: 0.7rem; cursor: pointer; }
      .cat-search-option:hover, .cat-search-option.is-highlighted { background: #f6eedb; }
      .cat-search-option-img { width: 38px; height: 38px; border-radius: 8px; object-fit: cover; border: 1px solid #dfd3b9; flex-shrink: 0; }
      .cat-search-option-info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .cat-search-option-name { font-size: 0.84rem; font-weight: 700; color: #231a16; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cat-search-option-meta { font-size: 0.72rem; color: #6b5b4f; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cat-search-option-price { font-size: 0.82rem; font-weight: 800; color: #5c1d24; flex-shrink: 0; }
      .cat-search-mark { background: rgba(184,147,66,0.35); color: #231a16; border-radius: 3px; padding: 0 2px; }
      .cat-search-empty { padding: 1.25rem 1rem; text-align: center; font-size: 0.8rem; font-weight: 600; color: #6b5b4f; }
    `;
    document.head.appendChild(style);
  }

  function initSearchAutocomplete() {
    const input = document.getElementById('clientProductSearchInput');
    const container = document.getElementById('clientSearchBarContainer');
    if (!input || !container) return;

    ensureDropdownStyles();

    let host = input.parentElement;
    if (!host || !host.classList.contains('cat-search-host')) {
      host = document.createElement('div');
      host.className = 'cat-search-host';
      input.parentNode.insertBefore(host, input);
      host.appendChild(input);
    }

    // Clear button inside search field
    let clearBtn = document.getElementById('catLiveSearchClear');
    if (!clearBtn) {
      clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.id = 'catLiveSearchClear';
      clearBtn.className = 'cat-live-search-clear';
      clearBtn.setAttribute('aria-label', 'Clear search');
      clearBtn.hidden = true;
      clearBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      host.appendChild(clearBtn);
    }

    // Dropdown listbox container
    let dropdown = document.getElementById('catSearchDropdown');
    if (!dropdown) {
      dropdown = document.createElement('div');
      dropdown.id = 'catSearchDropdown';
      dropdown.className = 'cat-search-dropdown';
      dropdown.setAttribute('role', 'listbox');
      dropdown.hidden = true;
      host.appendChild(dropdown);
    }

    let activeIndex = -1;

    function syncClearBtn() {
      clearBtn.hidden = !input.value;
    }

    function closeDropdown() {
      dropdown.hidden = true;
      activeIndex = -1;
    }

    function selectProduct(product) {
      if (!product) return;
      input.value = product.name || '';
      syncClearBtn();
      if (typeof window.filterCatalogueProductsBySearch === 'function') {
        window.filterCatalogueProductsBySearch(input.value);
      }
      closeDropdown();
    }

    function renderDropdown() {
      const allSorted = getStoreProductsSorted();
      const rawQuery = input.value || '';
      const q = rawQuery.trim().toLowerCase();
      const isSuggestMode = q.length >= MIN_SUGGEST_CHARS;

      const items = isSuggestMode
        ? allSorted.filter((p) => {
            const haystack = `${p.name || ''} ${p.category || ''} ${p.group_name || ''} ${formatProductCode(p)}`.toLowerCase();
            return haystack.includes(q);
          })
        : allSorted;

      const headerTitle = isSuggestMode
        ? `Suggestions (${items.length})`
        : `All Store Products A–Z (${items.length})`;
      const headerHint = isSuggestMode
        ? 'Showing matching items'
        : 'Type 3+ characters for suggestions';

      const rowsHtml = items.length
        ? items
            .map((p, idx) => {
              const thumb = getProductThumb(p);
              const code = formatProductCode(p);
              const meta = [p.category, p.group_name, code].filter(Boolean).join(' • ');
              return `
                <button type="button"
                  class="cat-search-option ${idx === activeIndex ? 'is-highlighted' : ''}"
                  role="option"
                  aria-selected="${idx === activeIndex}"
                  data-prod-idx="${idx}">
                  <img class="cat-search-option-img" width="38" height="38" src="${escapeHtml(thumb)}" alt="" loading="lazy" decoding="async" />
                  <span class="cat-search-option-info">
                    <span class="cat-search-option-name">${highlightMatch(p.name || '', q)}</span>
                    ${meta ? `<span class="cat-search-option-meta">${escapeHtml(meta)}</span>` : ''}
                  </span>
                  ${p.price ? `<span class="cat-search-option-price">${escapeHtml(p.price)}</span>` : ''}
                </button>`;
            })
            .join('')
        : `<div class="cat-search-empty">${
            allSorted.length === 0
              ? 'No products available in this store yet.'
              : 'No matching suggestions found.'
          }</div>`;

      dropdown.innerHTML = `
        <div class="cat-search-dropdown-head">
          <span class="cat-search-dropdown-title">${escapeHtml(headerTitle)}</span>
          <span class="cat-search-dropdown-hint">${escapeHtml(headerHint)}</span>
        </div>
        <div class="cat-search-dropdown-list">${rowsHtml}</div>`;

      dropdown._currentItems = items;
      dropdown.hidden = false;
    }

    function updateHighlight(nextIdx) {
      const options = dropdown.querySelectorAll('.cat-search-option');
      if (!options.length) return;
      activeIndex = (nextIdx + options.length) % options.length;
      options.forEach((opt, i) => {
        const active = i === activeIndex;
        opt.classList.toggle('is-highlighted', active);
        opt.setAttribute('aria-selected', String(active));
        if (active) opt.scrollIntoView({ block: 'nearest' });
      });
    }

    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', 'catSearchDropdown');

    input.addEventListener('focus', () => {
      activeIndex = -1;
      syncClearBtn();
      renderDropdown();
    });

    input.addEventListener('click', () => {
      if (dropdown.hidden) {
        activeIndex = -1;
        renderDropdown();
      }
    });

    input.addEventListener('input', () => {
      activeIndex = -1;
      syncClearBtn();
      renderDropdown();
    });

    input.addEventListener('keydown', (e) => {
      if (dropdown.hidden) return;
      const items = dropdown._currentItems || [];
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateHighlight(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateHighlight(activeIndex - 1);
      } else if (e.key === 'Enter' && activeIndex >= 0 && items[activeIndex]) {
        e.preventDefault();
        selectProduct(items[activeIndex]);
      } else if (e.key === 'Escape') {
        closeDropdown();
      }
    });

    // Use mousedown so selection fires before input blur
    dropdown.addEventListener('mousedown', (e) => {
      const opt = e.target.closest('[data-prod-idx]');
      if (!opt) return;
      e.preventDefault();
      const idx = Number(opt.getAttribute('data-prod-idx'));
      const items = dropdown._currentItems || [];
      if (items[idx]) selectProduct(items[idx]);
    });

    clearBtn.addEventListener('click', () => {
      input.value = '';
      syncClearBtn();
      if (typeof window.filterCatalogueProductsBySearch === 'function') {
        window.filterCatalogueProductsBySearch('');
      }
      renderDropdown();
      input.focus();
    });

    document.addEventListener('click', (e) => {
      if (!container.contains(e.target) && !e.target.closest('[onclick*="toggleClientSearchBar"]')) {
        closeDropdown();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSearchAutocomplete);
  } else {
    initSearchAutocomplete();
  }
})();
