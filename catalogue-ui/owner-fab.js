/* ==========================================================================
   OWNER FLOATING + ACTION BUTTON & POPUP MENU (catalogue-ui/owner-fab.js)
   - Single floating "+" button shown ONLY when owner is logged in (isOwner).
   - Opens an extensible popup menu (Add Product, Dashboard, future actions).
   - Non-destructive: preserves script.js updateAuthUIVisibility() & switchScreen().
   ========================================================================== */

(function () {
  'use strict';

  const HIDE_ON_SCREENS = new Set([
    'addProductScreen',
    'editProfileScreen',
    'categoriesScreen',
    'metalRatesScreen',
    'settingsScreen'
  ]);

  const ACTIONS = {
    'add-product': function () {
      if (typeof window.switchScreen === 'function') {
        window.switchScreen('addProductScreen');
      }
    },
    'dashboard': function () {
      if (typeof window.switchScreen === 'function') {
        window.switchScreen('dashboardScreen');
      }
    }
  };

  function getElements() {
    return {
      root: document.getElementById('ownerReturnFooterBtn'),
      menu: document.getElementById('ownerFabMenu'),
      toggleBtn: document.getElementById('ownerFabToggleBtn')
    };
  }

  function isOpen() {
    const { menu } = getElements();
    return Boolean(menu && !menu.classList.contains('hidden'));
  }

  function openMenu() {
    const { menu, toggleBtn } = getElements();
    if (!menu || !toggleBtn) return;
    menu.classList.remove('hidden');
    menu.classList.add('flex', 'is-open');
    toggleBtn.classList.add('is-open');
    toggleBtn.setAttribute('aria-expanded', 'true');
    toggleBtn.setAttribute('aria-label', 'Close Quick Actions');
  }

  function closeMenu() {
    const { menu, toggleBtn } = getElements();
    if (!menu || !toggleBtn) return;
    menu.classList.add('hidden');
    menu.classList.remove('flex', 'is-open');
    toggleBtn.classList.remove('is-open');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-label', 'Open Quick Actions');
  }

  function toggleMenu() {
    if (isOpen()) closeMenu();
    else openMenu();
  }

  function syncFabScreenVisibility() {
    const { root } = getElements();
    if (!root) return;

    let shouldHideForScreen = false;
    for (const screenId of HIDE_ON_SCREENS) {
      const el = document.getElementById(screenId);
      if (el && !el.classList.contains('hidden')) {
        shouldHideForScreen = true;
        break;
      }
    }

    root.classList.toggle('owner-fab-screen-hidden', shouldHideForScreen);
    if (shouldHideForScreen) closeMenu();
  }

  function addAction(actionKey, config) {
    if (!actionKey || !config || typeof config.onClick !== 'function') return;
    ACTIONS[actionKey] = config.onClick;

    const { menu } = getElements();
    if (!menu || menu.querySelector(`[data-fab-action="${actionKey}"]`)) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-fab-action', actionKey);
    btn.setAttribute('role', 'menuitem');
    btn.className = config.primary ? 'owner-fab-item owner-fab-item--primary' : 'owner-fab-item';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'owner-fab-item-label';
    labelSpan.textContent = String(config.label || actionKey);

    const iconSpan = document.createElement('span');
    iconSpan.className = 'owner-fab-item-icon';
    const icon = document.createElement('i');
    icon.className = String(config.iconClass || 'fa-solid fa-bolt');
    iconSpan.appendChild(icon);

    btn.appendChild(labelSpan);
    btn.appendChild(iconSpan);
    menu.appendChild(btn);
  }

  function installSwitchScreenHook() {
    if (typeof window.switchScreen === 'function' && !window.switchScreen.__ubcFabWrapped) {
      const origSwitch = window.switchScreen;
      const wrapped = function () {
        closeMenu();
        const res = origSwitch.apply(this, arguments);
        syncFabScreenVisibility();
        return res;
      };
      wrapped.__ubcFabWrapped = true;
      window.switchScreen = wrapped;
    }

    if (typeof window.updateAuthUIVisibility === 'function' && !window.updateAuthUIVisibility.__ubcFabWrapped) {
      const origAuthVis = window.updateAuthUIVisibility;
      const wrappedAuthVis = function () {
        const res = origAuthVis.apply(this, arguments);
        if (typeof isOwner !== 'undefined' && !isOwner) {
          closeMenu();
        }
        syncFabScreenVisibility();
        return res;
      };
      wrappedAuthVis.__ubcFabWrapped = true;
      window.updateAuthUIVisibility = wrappedAuthVis;
    }
  }

  function init() {
    const { root, menu, toggleBtn } = getElements();
    if (!root || !menu || !toggleBtn) return;

    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleMenu();
    });

    menu.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('[data-fab-action]');
      if (!actionBtn) return;
      e.preventDefault();
      e.stopPropagation();
      const actionKey = actionBtn.getAttribute('data-fab-action');
      closeMenu();
      if (actionKey && typeof ACTIONS[actionKey] === 'function') {
        ACTIONS[actionKey]();
      }
    });

    document.addEventListener('click', (e) => {
      if (isOpen() && !root.contains(e.target)) {
        closeMenu();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        closeMenu();
        toggleBtn.focus();
      }
    });

    installSwitchScreenHook();
    syncFabScreenVisibility();
  }

  window.UBCOwnerFab = {
    open: openMenu,
    close: closeMenu,
    toggle: toggleMenu,
    addAction,
    syncVisibility: syncFabScreenVisibility
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
