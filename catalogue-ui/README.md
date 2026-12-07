# Catalogue UI Design System (`catalogue-ui/`)

Self-contained, responsive static HTML + CSS + Vanilla JS product catalogue UI designed for **Universal Business / Jewel Catalogue** using `ui-ux-pro-max`, `ui-styling`, and `design-system` principles.

## Files Created

- `design-tokens.css` — CSS custom properties for the Vintage Heritage Gold & Maroon palette, WCAG AA+ contrast ink tokens (`#231a16`, `#53443a`, `#6b5b4f`), typography (`Playfair Display` + `Plus Jakarta Sans`), spacing, radii, shadows, and `prefers-reduced-motion` support.
- `catalogue.css` — Responsive stylesheet covering `375px` mobile, `768px` tablet, and `1024px`–`1440px+` desktop layouts, plus a hook-compatibility layer that directly upgrades `#viewCatalogueScreen`, `#catalogueSlideshow`, `#catalogueCategoriesBar`, `#catalogueProductsArea`, `#productDetailScreen`, and `#catalogueOptionsMenu`.
- `catalogue-layout.html` — Drop-in responsive `#viewCatalogueScreen` markup preserving every DOM ID and inline JS handler expected by `script.js`, `scriptwthsecurity.js`, and `script without any change.js` (`#catStoreLogo`, `#catStoreName`, `#catalogueBackBtn`, `#cartBadge`, `#catalogueOptionsMenu`, `#clientSearchBarContainer`, `#clientProductSearchInput`, `#registerStoreMainBanner`, `#catalogueSlideshowWrapper`, `#catalogueCategoriesBar`, `#catalogueProductsArea`, `#ownerReturnFooterBtn`).
- `catalogue-view.html` — Standalone preview page demonstrating the full design system (inline desktop search, collapsible mobile search, metal/sort filters, product grid, quick-view modal, and WhatsApp shortlist drawer).
- `catalogue-ui.js` — Standalone Vanilla JS controller for `catalogue-view.html` (isolated from `script.js`).
- `subscription.css` — Responsive styles for the Subscription & Upgrade Plans section, 7-day trial & storage meter, 2-day expiry/expired non-blocking banners, 4 plan cards (`1 Month ₹199`, `3 Months ₹499`, `6 Months ₹799`, `1 Year ₹1500` — each with `1 GB` storage), and upgrade modal.
- `subscription-coming-soon.html` — Standalone preview page for the Subscription & Upgrade Plans component.
- `subscription.js` — Modular JS controller handling 7-day free trial (`100 MB` quota) vs paid plans (`1 GB` quota), 2-day expiry warnings, non-blocking catalogue with upload/add quota & expiry blocking, plan selection, upgrade requests, and Supabase tracking (`user_subscriptions`, `subscription_usage`, `subscription_events`) without breaking `script.js`.
- `media-polish.js` — Lightweight image enhancement and zero-network inline SVG fallback controller for product cards, hero banners, and detail galleries across `index.html`, `indexp.html`, and `catalogue-view.html`.

## Contrast & Accessibility Highlights

- **Primary text (`#231a16`) on card (`#fffdf8`)**: > 14:1 contrast.
- **Muted metadata (`#6b5b4f`) on ivory (`#faf6ee`)**: > 5.5:1 contrast.
- **Heritage Maroon (`#5c1d24`) with inverse text (`#fffdf8`)**: > 10.5:1 contrast.
- **Icons**: Consistent `24x24` inline SVGs with `aria-hidden="true"` and descriptive `aria-label` attributes on icon buttons.
- **Keyboard & Motion**: Visible `:focus-visible` outlines, `Escape` key dismissal for overlays, and `prefers-reduced-motion` transition collapse.

## Integrating with `index.html` (Non-Breaking)

When ready to mount into `index.html`:
1. Link `./catalogue-ui/design-tokens.css` and `./catalogue-ui/catalogue.css` after `style.css`.
2. Replace the `#viewCatalogueScreen` block in `index.html` with the contents of `catalogue-ui/catalogue-layout.html` (all existing JS hooks remain identical).
