/* ==========================================================================
   JEWEL CATALOGUE — MEDIA & IMAGE POLISH CONTROLLER
   (catalogue-ui/media-polish.js)
   - Ensures consistent Tailwind image classes, lazy-loading, and async decoding
     on dynamically rendered product cards and detail galleries.
   - Provides a lightweight, zero-network inline SVG fallback on image errors
     so no broken image icons or layout shifts ever occur.
   - Preserves script.js, scriptwthsecurity.js, and script without any change.js.
   ========================================================================== */

(function () {
  'use strict';

  const FALLBACK_SVG =
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">' +
        '<defs>' +
          '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0%" stop-color="#faf6ee"/>' +
            '<stop offset="100%" stop-color="#f3ead8"/>' +
          '</linearGradient>' +
        '</defs>' +
        '<rect width="400" height="400" fill="url(#g)"/>' +
        '<circle cx="200" cy="172" r="46" fill="none" stroke="#b89342" stroke-width="4" opacity="0.75"/>' +
        '<path d="M168 232l24-28 20 22 18-18 22 24z" fill="#b89342" opacity="0.55"/>' +
        '<text x="200" y="282" text-anchor="middle" font-family="Georgia,serif" font-size="18" font-weight="bold" fill="#7a5b18">Image Unavailable</text>' +
      '</svg>'
    );

  function applyImageFallback(img) {
    if (!img || img.dataset.catFallbackApplied === '1') return;
    img.dataset.catFallbackApplied = '1';
    img.src = FALLBACK_SVG;
    img.classList.add('object-cover', 'bg-[#f3ead8]', 'opacity-95');
    if (!img.alt) img.alt = 'Product preview unavailable';
  }

  function enhanceDynamicImages(root) {
    const scope = root || document;
    const productImgs = scope.querySelectorAll('#catalogueProductsArea img');
    productImgs.forEach((img) => {
      if (!img.getAttribute('loading')) img.setAttribute('loading', 'lazy');
      if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
      img.classList.add(
        'w-full',
        'aspect-square',
        'object-cover',
        'bg-[#f3ead8]',
        'transition-transform',
        'duration-300',
        'hover:scale-[1.03]'
      );
      if (img.parentElement) {
        img.parentElement.classList.add('overflow-hidden', 'rounded-t-xl', 'bg-[#f3ead8]');
      }
      if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
        applyImageFallback(img);
      }
    });

    const detailImgs = scope.querySelectorAll('#productDetailScreen img');
    detailImgs.forEach((img) => {
      if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
      img.classList.add('object-cover', 'rounded-xl', 'bg-[#f3ead8]', 'transition-transform', 'duration-300');
      if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
        applyImageFallback(img);
      }
    });
  }

  // Global capture listener catches image load errors on static & dynamic <img> tags
  document.addEventListener(
    'error',
    (e) => {
      const target = e && e.target;
      if (target && target.tagName === 'IMG') {
        applyImageFallback(target);
      }
    },
    true
  );

  function observeDynamicContainers() {
    enhanceDynamicImages(document);

    if (typeof MutationObserver === 'undefined') return;
    const targets = ['catalogueProductsArea', 'productDetailScreen', 'appMainContainer']
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    targets.forEach((node) => {
      const obs = new MutationObserver(() => enhanceDynamicImages(node));
      obs.observe(node, { childList: true, subtree: true });
    });
  }

  window.UBCMediaPolish = {
    fallbackSrc: FALLBACK_SVG,
    applyFallback: applyImageFallback,
    enhance: enhanceDynamicImages
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observeDynamicContainers);
  } else {
    observeDynamicContainers();
  }
})();
