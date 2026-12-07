/* ==========================================
   0. SUPABASE CONFIGURATION (SECURE CLIENT)
========================================== */
const SUPABASE_URL = 'https://hbsvhyiasgpuwxbkytkd.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_D9T2ML4EXmx1mdu6qwkMVQ_WU49_Z6M';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* ==========================================
   1. APPLICATION STATE (MULTI-STORE & DATA)
========================================== */
let currentStoreId = '1';
let loggedInStoreId = null;
let isOwner = false;
let authMode = 'login';

let productsList = [];
let deletedProductsList = [];
let groupsList = [];
let categoriesList = [];
let uploadedImagesList = [];
let calcExpression = "";

let storeLogoData = null;
let ownerPhotoData = null;
let storeBannerData = null;

let currentSlideIndex = 0;
let heroSlideTimer = null;

// OTP state
let otpSending = false;
let otpVerifying = false;
let otpLastSentAt = 0;
let otpLastEmail = '';
const OTP_RESEND_SECONDS = 60;

const $ = id => document.getElementById(id);
const q = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');
// Safe JS string argument inside an HTML attribute, e.g. onclick="fn(${jsq(x)})"
const jsq = s => q(JSON.stringify(String(s ?? '')));
// Only allow safe image URLs (https / data:image / blob)
const safeUrl = u => {
  const s = String(u ?? '').trim();
  return /^(https:\/\/|data:image\/|blob:)/i.test(s) ? s : '';
};
// Store id from URL must be a plain id (letters, digits, - or _)
const validStoreId = id => /^[A-Za-z0-9_-]{1,64}$/.test(String(id ?? ''));
const IMG = 'https://placehold.co/300x300/d4af37/ffffff?text=Product';

// Schema ke hisab se products, groups, ledger_entries ka store_id bigint (number) hai
function numericStoreId(id) {
  const str = String(id ?? '').trim();
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    return Number.isSafeInteger(num) && num > 0 ? num : 1;
  }
  return 1;
}

const PUBLIC_STORE_FIELDS = 'id, store_name, owner_name, mobile, whatsapp, address, logo_url, owner_photo_url, banner_url, gold_rate_24k, silver_rate_kg, extra, updated_at';
function currentStoreRefId() {
  const id = String(currentStoreId ?? '').trim();
  return id && id !== '1' ? id : null;
}
// Filter a query to the current store only (text store id or legacy numeric id)
function scopeToStore(query) {
  const ref = currentStoreRefId();
  return ref && !/^\d+$/.test(ref)
    ? query.eq('store_ref_id', ref)
    : query.eq('store_id', numericStoreId(currentStoreId));
}

const DEF = {
  theme: '#b89342',
  live: true,
  view: { price: true, weight: true, category: true, code: true },
  slider: { on: true, sec: 3 },
  units: ['piece', 'pc', 'cm', 'm', 'kg', 'foot', 'fit', 'g'],
  sizes: ['S', 'M', 'L', 'XL', 'Free Size', '10 cm', '1 ft', '1 pc'],
  productTypes: ['General / Other', 'Gold', 'Silver'],
  gold: { '24K': 100, '22K': 91.67, '18K': 75, '14K': 58.33, '9K': 37.5 },
  silver: { '999 Fine': 100, '958 Britannia': 95.8, '925 Sterling': 92.5, '800 European': 80 }
};

/* ==========================================
   SAFE STORE FILTER & LANDING PREFILL HANDLER
========================================== */
function applyLandingPrefillIfPresent() {
  try {
    const raw = localStorage.getItem('ubc_landing_draft');
    if (!raw) return;
    const draft = JSON.parse(raw);
    if (draft && draft.email) {
      if ($('authUsernameInput') && !$('authUsernameInput').value) {
        $('authUsernameInput').value = draft.email;
      }
      if (draft.mobile && $('authMobileInput') && !$('authMobileInput').value) {
        $('authMobileInput').value = draft.mobile;
      }
      if (draft.derivedStoreName && $('authStoreNameInput') && !$('authStoreNameInput').value) {
        $('authStoreNameInput').value = draft.derivedStoreName;
      }
      if (draft.addProductAfterAuth) {
        window.__ubcForwardToAddProduct = true;
      }
      if (draft.lang && !localStorage.getItem('ubc_lang') && typeof applyClientTranslation === 'function') {
        applyClientTranslation(draft.lang);
      }
    }
  } catch (e) {
    console.warn('Landing draft read skipped:', e);
  }
}

async function fetchStoreProductsSafe(storeId) {
  const res = await scopeToStore(supabaseClient
    .from('products')
    .select('*'))
    .is('deleted_at', null)
    .order('id', { ascending: false });

  if (res.error) {
    console.error('Products load error:', res.error.message);
    return [];
  }
  return res.data || [];
}

async function fetchDeletedProductsSafe(storeId) {
  const { data, error } = await scopeToStore(supabaseClient
    .from('products')
    .select('*'))
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false });
  if (error) {
    console.warn('Deleted products load skipped:', error.message);
    return [];
  }
  return data || [];
}

function parseExtra(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch (e) { value = null; }
  }
  if (value && typeof value === 'object' && value['0'] === '{') {
    const rebuilt = Object.keys(value)
      .filter(key => /^\d+$/.test(key))
      .sort((a, b) => Number(a) - Number(b))
      .map(key => value[key])
      .join('');
    try {
      const parsed = JSON.parse(rebuilt);
      value = Object.assign({}, parsed, {
        groups: value.groups,
        categories: value.categories
      });
    } catch (e) {
      value = { groups: value.groups, categories: value.categories };
    }
  }
  return JSON.parse(JSON.stringify(Object.assign({}, DEF, value || {})));
}

let S = {
  name: 'Your Store Name',
  owner: '',
  mobile: '',
  email: '',
  address: '',
  extra: parseExtra(null)
};

let cart = JSON.parse(localStorage.getItem('cart') || '[]');
let customers = [];
let stack = [];
let _cat = null;

const BASE = () => location.origin + location.pathname;
const catLink = () => `${BASE()}?store=${encodeURIComponent(currentStoreId)}`;
const prodLink = id => `${BASE()}?store=${encodeURIComponent(currentStoreId)}&product=${encodeURIComponent(id)}`;
const pcode = p => p.code || '#' + String(p.id).padStart(4, '0');
const pnum = p => parseFloat(String(p.price).replace(/[^\d.]/g, '')) || 0;
const pimg = p => safeUrl(p.images && p.images[0]) || IMG;
const ownerNo = () => (S.mobile || '').replace(/\D/g, '').slice(-10);
const wa = (num, text) => window.open(
  'https://wa.me/' + (num ? '91' + String(num).replace(/\D/g, '').slice(-10) : '') +
  '?text=' + encodeURIComponent(text),
  '_blank'
);

/* ==========================================
   2. INITIALIZATION ON PAGE LOAD
========================================== */
const APP_I18N = {
  hi: {
    'Catalogue': 'कैटलॉग',
    'Customers': 'ग्राहक',
    'Finance': 'हिसाब-किताब',
    'My Profile': 'मेरी प्रोफ़ाइल',
    'Quick Bulk Upload': 'तेज़ बल्क अपलोड',
    'Settings': 'सेटिंग्स',
    'Metal Rates': 'सोना-चांदी भाव',
    'Subscription': 'सब्सक्रिप्शन',
    'View Catalogue': 'कैटलॉग देखें',
    'Store Profile': 'स्टोर प्रोफ़ाइल',
    'Privacy Policy': 'प्राइवेसी पॉलिसी',
    'Logout': 'लॉगआउट',
    'Buy Licence': 'लाइसेंस खरीदें',
    'Coming Soon': 'जल्द आ रहा है',
    'QUICK ACTIONS': 'त्वरित कार्य',
    'CONFIGURATION': 'सेटिंग्स',
    'DISPLAY & PREVIEW': 'प्रदर्शन व प्रीव्यू',
    'Add Product': 'प्रोडक्ट जोड़ें',
    'Add New Product': 'नया प्रोडक्ट जोड़ें',
    'View Products': 'प्रोडक्ट्स देखें',
    'Bulk Upload': 'बल्क अपलोड',
    'Store QR': 'स्टोर क्यूआर',
    'Daily Post': 'दैनिक पोस्ट',
    'Jewel Estimate': 'अनुमानित बिल',
    'Gallery': 'गैलरी',
    'Deleted Products': 'हटाए गए प्रोडक्ट्स',
    'Redeploy': 'पुनः लाइव करें',
    'Delete Forever': 'हमेशा के लिए हटाएं',
    'Undo': 'वापस लाएं',
    'Home': 'होम',
    'Upload Product': 'प्रोडक्ट अपलोड करें',
    'Manage Categories': 'श्रेणियां प्रबंधित करें',
    'Product Catalogue': 'प्रोडक्ट कैटलॉग',
    'Edit Profile': 'प्रोफ़ाइल संपादित करें',
    'Save Profile': 'प्रोफ़ाइल सेव करें',
    'Live Metal Rates': 'लाइव धातु भाव',
    'Product Images * (MAX 7)': 'प्रोडक्ट फ़ोटो * (अधिकतम 7)',
    'Tap to select images': 'फ़ोटो चुनने के लिए टैप करें',
    'Up to 7 images · first is primary': '7 तक फ़ोटो · पहली मुख्य फ़ोटो होगी',
    'BASIC INFO': 'बुनियादी जानकारी',
    'CATEGORY *': 'श्रेणी *',
    'GROUP': 'ग्रुप',
    'Add / Manage': 'जोड़ें / प्रबंधित करें',
    'Select category': 'श्रेणी चुनें',
    'Select group (optional)': 'ग्रुप चुनें (वैकल्पिक)',
    'PRODUCT NAME *': 'प्रोडक्ट का नाम *',
    'PRODUCT TYPE *': 'प्रोडक्ट प्रकार *',
    'PRODUCT TYPE & MEASUREMENTS': 'प्रोडक्ट प्रकार और माप',
    'CARAT / PURITY': 'कैरेट / शुद्धता',
    'SIZE': 'साइज़',
    'UNIT': 'इकाई',
    '+ Add Size': '+ साइज़ जोड़ें',
    '+ Add Unit': '+ इकाई जोड़ें',
    '+ Add Type': '+ प्रकार जोड़ें',
    'Select Size': 'साइज़ चुनें',
    'Unit': 'इकाई',
    'WEIGHT(G)': 'वज़न (ग्राम)',
    'PRICE(₹) *': 'कीमत (₹) *',
    'G. PRICE(₹) *': 'सोने की कीमत (₹) *',
    'EXTRA DETAILS': 'अतिरिक्त जानकारी',
    'Owner Login': 'ओनर लॉगिन',
    'Sign Up (Register Store)': 'नया स्टोर रजिस्टर करें',
    'Owner Dashboard': 'ओनर डैशबोर्ड',
    'Share / Copy Link': 'लिंक शेयर / कॉपी करें',
    'Want your own online catalogue?': 'क्या आप अपना ऑनलाइन कैटलॉग चाहते हैं?',
    'Register Your Store': 'अपना स्टोर रजिस्टर करें',
    'All': 'सभी',
    'Add': 'जोड़ें',
    'No products found': 'कोई प्रोडक्ट नहीं मिला',
    'Login': 'लॉगिन',
    'Register Store': 'स्टोर रजिस्टर करें',
    'Send OTP': 'OTP भेजें',
    'Or Login with 6-Digit PIN': 'या 6-अंकों के PIN से लॉगिन करें',
    'PIN Login': 'PIN लॉगिन'
  },
  bn: {
    'Catalogue': 'ক্যাটালগ',
    'Customers': 'গ্রাহক',
    'Finance': 'হিসাব',
    'My Profile': 'আমার প্রোফাইল',
    'Quick Bulk Upload': 'দ্রুত বাল্ক আপলোড',
    'Settings': 'সেটিংস',
    'Metal Rates': 'ধাতুর দর',
    'Subscription': 'সাবস্ক্রিপশন',
    'View Catalogue': 'ক্যাটালগ দেখুন',
    'Store Profile': 'স্টোর প্রোফাইল',
    'Privacy Policy': 'গোপনীয়তা নীতি',
    'Logout': 'লগআউট',
    'Buy Licence': 'লাইসেন্স কিনুন',
    'Coming Soon': 'শীঘ্রই আসছে',
    'Add Product': 'প্রোডাক্ট যোগ করুন',
    'Upload Product': 'প্রোডাক্ট আপলোড করুন',
    'Manage Categories': 'ক্যাটাগরি পরিচালনা'
  },
  ta: {
    'Catalogue': 'பட்டியல்',
    'Customers': 'வாடிக்கையாளர்கள்',
    'Finance': 'நிதி',
    'My Profile': 'என் சுயவிவரம்',
    'Quick Bulk Upload': 'விரைவு பதிவேற்றம்',
    'Settings': 'அமைப்புகள்',
    'Metal Rates': 'உலோக விலை',
    'Subscription': 'சந்தா',
    'View Catalogue': 'பட்டியலைப் பார்',
    'Store Profile': 'கடை சுயவிவரம்',
    'Privacy Policy': 'தனியுரிமைக் கொள்கை',
    'Logout': 'வெளியேறு',
    'Buy Licence': 'உரிமம் வாங்கு',
    'Coming Soon': 'விரைவில்',
    'Add Product': 'தயாரிப்பு சேர்',
    'Upload Product': 'தயாரிப்பு பதிவேற்று',
    'Manage Categories': 'வகைகளை நிர்வகி'
  }
};

function changeAppLanguage(lang) {
  localStorage.setItem('ubc_lang', lang);
  try {
    const raw = localStorage.getItem('ubc_landing_draft');
    if (raw) {
      const draft = JSON.parse(raw);
      draft.lang = lang;
      localStorage.setItem('ubc_landing_draft', JSON.stringify(draft));
    }
  } catch (e) {}
  applyClientTranslation(lang);
}

function applyClientTranslation(lang) {
  const chosen = lang || localStorage.getItem('ubc_lang') || 'en';
  document.documentElement.lang = chosen;
  localStorage.setItem('ubc_lang', chosen);
  document.querySelectorAll('.app-lang-select').forEach(sel => {
    if (sel.value !== chosen) sel.value = chosen;
  });
  renderGroupsAndCategories();
  renderSizeAndUnitDropdowns();
  renderProductTypeDropdown();
  const dict = APP_I18N[chosen] || null;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE' || parent.tagName === 'OPTION') continue;
    if (node._origText === undefined) {
      node._origText = node.nodeValue;
    }
    const orig = node._origText;
    const trimmed = orig.trim();
    if (!trimmed) continue;

    if (chosen === 'en' || !dict) {
      node.nodeValue = orig;
    } else if (dict[trimmed]) {
      node.nodeValue = orig.replace(trimmed, dict[trimmed]);
    }
  }

  const phMap = {
    'Enter Product Name': 'प्रोडक्ट का नाम लिखें',
    'Enter Price (e.g. ₹1500)': 'कीमत लिखें (जैसे ₹1500)',
    'Search products by name or category...': 'नाम या श्रेणी से प्रोडक्ट खोजें...',
    'Address / Location (optional)': 'पता / स्थान (वैकल्पिक)',
    'Product Description (optional)': 'प्रोडक्ट विवरण (वैकल्पिक)'
  };
  document.querySelectorAll('input[placeholder], textarea[placeholder]').forEach(el => {
    if (el.dataset.origPh === undefined) {
      el.dataset.origPh = el.getAttribute('placeholder') || '';
    }
    const origPh = el.dataset.origPh;
    if (chosen === 'hi' && phMap[origPh]) {
      el.setAttribute('placeholder', phMap[origPh]);
    } else {
      el.setAttribute('placeholder', origPh);
    }
  });
}

window.addEventListener('DOMContentLoaded', async () => {
  const initParams = new URLSearchParams(window.location.search);
  const hasEntryParam =
    initParams.has('store') ||
    initParams.has('product') ||
    initParams.has('catalogue') ||
    initParams.has('addProduct') ||
    initParams.has('from') ||
    sessionStorage.getItem('ubc_landing_seen') === '1' ||
    hasRememberedPinAccount();
  if (!hasEntryParam && !/\/landing(\.html)?$/i.test(window.location.pathname)) {
    window.location.replace('landing.html');
    return;
  }

  await initializeMultiStoreSession();
  await loadAllDataFromSupabase();
  maybeLockApp();
  applyLandingPrefillIfPresent();
  applyClientTranslation(localStorage.getItem('ubc_lang') || 'hi');
  startHeroSlideshow();
});

async function initializeMultiStoreSession() {
  const params = new URLSearchParams(window.location.search);
  const rawStore = params.get('store');
  const urlStore = validStoreId(rawStore) ? rawStore : null;

  let savedSession = null;
  try {
    savedSession = JSON.parse(localStorage.getItem('ubc_owner_session') || 'null');
  } catch (e) {
    localStorage.removeItem('ubc_owner_session');
  }

  const { data: { session } } = await supabaseClient.auth.getSession();

  if (session && session.user) {
    if (savedSession && savedSession.store_id && savedSession.user_id === session.user.id) {
      loggedInStoreId = String(savedSession.store_id);
    } else {
      const { data: storeData } = await supabaseClient
        .from('store_settings')
        .select('id')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (storeData) { loggedInStoreId = String(storeData.id); }
    }
  } else {
    localStorage.removeItem('ubc_owner_session');
  }

  if (urlStore) { currentStoreId = String(urlStore); }
  else if (loggedInStoreId) { currentStoreId = String(loggedInStoreId); }
  else {
    // Device that logged in before: show that store's catalogue, not a random one
    let lastStore = '';
    try { lastStore = localStorage.getItem('ubc_last_store') || ''; } catch (e) {}
    currentStoreId = validStoreId(lastStore) ? lastStore : '1';
  }

  isOwner = Boolean(loggedInStoreId && String(loggedInStoreId) === String(currentStoreId));
  updateAuthUIVisibility();
}

function updateAuthUIVisibility() {
  const ownerWrapper = $('ownerDashboardWrapper');
  const backBtn = $('catalogueBackBtn');
  const guestMenu = $('guestAuthMenuLinks');
  const ownerMenu = $('ownerAuthMenuLinks');
  const regBanner = $('registerStoreMainBanner');
  const ownerFooterBtn = $('ownerReturnFooterBtn');

  if (isOwner) {
    if (backBtn) backBtn.classList.remove('hidden');
    if (guestMenu) guestMenu.classList.add('hidden');
    if (ownerMenu) ownerMenu.classList.remove('hidden');
    if (regBanner) regBanner.classList.add('hidden');
    if (ownerFooterBtn) ownerFooterBtn.classList.remove('hidden');
  } else {
    if (ownerWrapper) {
      ownerWrapper.classList.add('hidden');
      ownerWrapper.classList.remove('flex');
    }
    if (backBtn) backBtn.classList.add('hidden');
    if (guestMenu) guestMenu.classList.remove('hidden');
    if (ownerMenu) ownerMenu.classList.add('hidden');
    if (regBanner) regBanner.classList.remove('hidden');
    if (ownerFooterBtn) ownerFooterBtn.classList.add('hidden');
  }
}

/* ==========================================
   3. FETCH STORE-SPECIFIC DATA FROM SUPABASE
========================================== */
async function loadAllDataFromSupabase() {
  try {
    let settings = null;
    if (isOwner) {
      const { data: mine } = await supabaseClient.rpc('get_my_store');
      settings = Array.isArray(mine) ? (mine[0] || null) : (mine || null);
    }
    if (!settings) {
      const { data: pub } = await supabaseClient
        .from('store_settings')
        .select(PUBLIC_STORE_FIELDS)
        .eq('id', String(currentStoreId))
        .maybeSingle();
      settings = pub || null;
    }

    if (!settings && !isOwner) {
      const { data: firstStore } = await supabaseClient
        .from('store_settings')
        .select(PUBLIC_STORE_FIELDS)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (firstStore) {
        settings = firstStore;
        currentStoreId = String(firstStore.id);
      }
    }

    if (settings) {
      S.name = settings.store_name || 'Your Store Name';
      S.owner = settings.owner_name !== 'Not Provided' ? (settings.owner_name || '') : '';
      S.mobile = settings.mobile !== 'Not Provided' ? (settings.mobile || '') : '';
      S.email = settings.email !== 'Not Provided' ? (settings.email || '') : '';
      S.address = settings.address !== 'Not Provided' ? (settings.address || '') : '';
      S.extra = parseExtra(settings.extra);

      if ($('inputStoreName')) $('inputStoreName').value = S.name !== 'Your Store Name' ? S.name : '';
      if ($('inputOwnerName')) $('inputOwnerName').value = S.owner;
      if ($('inputMobile')) $('inputMobile').value = S.mobile;
      if ($('inputEmail')) $('inputEmail').value = S.email;
      if ($('inputAddress')) $('inputAddress').value = S.address;

      if ($('headerStoreName')) $('headerStoreName').innerText = S.name;
      if ($('profileStoreName')) $('profileStoreName').innerText = S.name;
      if ($('catStoreName')) $('catStoreName').innerText = S.name;
      document.title = S.name;

      if ($('profileOwnerName')) $('profileOwnerName').innerText = S.owner || 'Not Provided';
      if ($('profileMobile')) $('profileMobile').innerText = S.mobile || 'Not Provided';
      if ($('profileWhatsapp')) $('profileWhatsapp').innerText = settings.whatsapp || S.mobile || 'Not Provided';
      if ($('profileEmail')) $('profileEmail').innerText = S.email || 'Not Provided';
      if ($('profileStoreAddress')) $('profileStoreAddress').innerText = S.address || 'Not Provided';

      if ($('sidebarMobileDisplay')) $('sidebarMobileDisplay').innerText = S.mobile ? S.mobile : "Add Mobile No.";
      if ($('sidebarEmailDisplay')) $('sidebarEmailDisplay').innerText = S.email ? S.email : "Add Email in Profile";

      const defaultLogo = "https://placehold.co/100x100/d4af37/ffffff?text=Logo";
      if ($('storeLogoPreview')) $('storeLogoPreview').src = settings.logo_url || defaultLogo;
      if ($('storeProfileAvatar')) $('storeProfileAvatar').src = settings.logo_url || defaultLogo;
      if ($('catStoreLogo')) $('catStoreLogo').src = settings.logo_url || defaultLogo;

      if ($('ownerPhotoPreview')) $('ownerPhotoPreview').src = settings.owner_photo_url || "https://placehold.co/100x100/d4af37/ffffff?text=Owner";
      const defaultBanner = "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=500&auto=format&fit=crop&q=60";
      const bannerUrl = settings.banner_url || defaultBanner;
      if ($('storePhotoPreview')) $('storePhotoPreview').src = bannerUrl;
      if ($('profileBannerImg')) $('profileBannerImg').src = bannerUrl;
      if ($('slideImg1')) $('slideImg1').src = bannerUrl;

      if ($('baseGoldRateInput')) $('baseGoldRateInput').value = settings.gold_rate_24k || '';
      if ($('baseSilverRateInput')) $('baseSilverRateInput').value = settings.silver_rate_kg || '';
      recalculateMetalRates();
    }

    const numStoreId = numericStoreId(currentStoreId);

    if (usesLocalCatalogLists()) {
      groupsList = Array.isArray(S.extra.groups) ? S.extra.groups : [];
      categoriesList = Array.isArray(S.extra.categories) ? S.extra.categories : [];
    } else {
      const { data: groups } = await supabaseClient
        .from('groups')
        .select('*')
        .eq('store_id', numStoreId)
        .order('id');
      groupsList = groups || [];

      const { data: categories } = await supabaseClient
        .from('categories')
        .select('*')
        .eq('store_id', numStoreId)
        .order('id');
      categoriesList = categories || [];
    }

    productsList = await fetchStoreProductsSafe(currentStoreId);
    deletedProductsList = isOwner ? await fetchDeletedProductsSafe(currentStoreId) : [];

    if ($('dashProdCountBadge')) $('dashProdCountBadge').innerText = productsList.length;
    if ($('profileTotalProdCount')) $('profileTotalProdCount').innerText = productsList.length;
    if ($('dashDeletedCountBadge')) $('dashDeletedCountBadge').innerText = deletedProductsList.length;

    if (isOwner) {
      const { data: ledger } = await scopeToStore(supabaseClient
        .from('ledger_entries')
        .select('*'))
        .order('id');
      const storeLedger = ledger || [];
      const tbody = $('ledgerTableBody');
      if (tbody) {
        tbody.innerHTML = '';
        storeLedger.forEach((entry, idx) => renderLedgerRowUI(entry, idx + 1));
        calculateLedgerTotals();
      }
      await loadCustomers();
    }

    renderGroupsAndCategories();
    renderSizeAndUnitDropdowns();
    renderProductTypeDropdown();
    onProductTypeChange();
    renderCatalogueCategories();
    renderCatalogueProducts();
    updateSlideshowWithProducts();
    wireExtraControls();
    applyExtra();
    updateCartBadge();
    buildRates();
    routeInitialScreen();
  } catch (err) {
    console.error("Supabase data load error:", err);
  }
}

function routeInitialScreen() {
  navReplaceMode = true;
  const params = new URLSearchParams(window.location.search);
  const hashTarget = navParseHash();
  const pid = params.get('product');
  const forceCat = params.get('catalogue');
  const openAddProduct = params.get('addProduct') === '1';
  const authParam = params.get('auth');

  if (openAddProduct && !pid) {
    if (isOwner) {
      window.__ubcForwardToAddProduct = false;
      switchScreen('addProductScreen');
    } else {
      window.__ubcForwardToAddProduct = true;
      switchScreen('viewCatalogueScreen');
      openAuthModal(authParam === 'login' ? 'login' : 'signup');
    }
  } else if (window.__ubcForwardToAddProduct && isOwner && !pid) {
    window.__ubcForwardToAddProduct = false;
    switchScreen('addProductScreen');
  } else if ((authParam === 'signup' || authParam === 'login') && !pid) {
    if (isOwner) {
      window.__ubcForwardToAddProduct = false;
      switchScreen('addProductScreen');
    } else {
      window.__ubcForwardToAddProduct = true;
      switchScreen('viewCatalogueScreen');
      openAuthModal(authParam);
    }
  } else if (!pid && hashTarget && navGo(hashTarget)) {
    // Restored the screen the user was on before refresh.
  } else if (isOwner && !forceCat && !pid) {
    switchScreen('dashboardScreen');
  } else {
    switchScreen('viewCatalogueScreen');
  }

  if (pid) { openProduct(Number(pid)); }

  if (isOwner) {
    let t = null;
    try { t = sessionStorage.getItem('ubc_tab'); } catch (e) {}
    if (t === 'customers' || t === 'finance') switchTab(t);
  }

  // One-time URL flags are done now; remove them so a refresh does not repeat them.
  try {
    const clean = new URLSearchParams(window.location.search);
    ['addProduct', 'auth', 'forgotPin', 'from', 'product', 'catalogue'].forEach(k => clean.delete(k));
    const qs = clean.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  } catch (e) {}
  navReplaceMode = false;

  if (params.get('forgotPin') === '1' && !isOwner) {
    startForgotPin();
  } else if (isOwner) {
    maybePromptCreatePin();
  }
}

/* ==========================================
   4. SCREEN & TAB NAVIGATION
========================================== */
function switchTab(tabName) {
  const catTab = $('tabCatalogue');
  const custTab = $('tabCustomers');
  const finTab = $('tabFinance');

  const catContent = $('contentCatalogue');
  const custContent = $('contentCustomers');
  const finContent = $('contentFinance');

  const inactiveClass = "inline-flex items-center space-x-1 py-3 text-slate-500 font-medium text-sm px-4 hover:text-slate-700 transition flex-shrink-0";
  const activeClass = "inline-flex items-center space-x-1 py-3 border-b-2 border-amber-600 text-amber-700 font-bold text-sm px-4 transition flex-shrink-0";

  if (catTab) catTab.className = inactiveClass;
  if (custTab) custTab.className = inactiveClass;
  if (finTab) finTab.className = inactiveClass;

  if (catContent) catContent.classList.add('hidden');
  if (custContent) custContent.classList.add('hidden');
  if (finContent) finContent.classList.add('hidden');

  try { sessionStorage.setItem('ubc_tab', tabName); } catch (e) {}

  if (tabName === 'catalogue') {
    if (catTab) catTab.className = activeClass;
    if (catContent) catContent.classList.remove('hidden');
  } else if (tabName === 'customers') {
    if (custTab) custTab.className = activeClass;
    if (custContent) custContent.classList.remove('hidden');
  } else if (tabName === 'finance') {
    if (finTab) finTab.className = activeClass;
    if (finContent) finContent.classList.remove('hidden');
  }
}

function switchScreen(screenId) {
  const ownerOnlyScreens = ['dashboardScreen', 'editProfileScreen', 'categoriesScreen', 'metalRatesScreen', 'settingsScreen'];
  if (screenId === 'addProductScreen' && !isOwner) {
    window.__ubcForwardToAddProduct = true;
    openAuthModal('signup');
    return;
  }
  if (!isOwner && ownerOnlyScreens.includes(screenId)) {
    screenId = 'viewCatalogueScreen';
  }

  const overlayScreens = [
    'addProductScreen', 'editProfileScreen', 'categoriesScreen', 'metalRatesScreen',
    'viewCatalogueScreen', 'storeProfileScreen', 'settingsScreen', 'productDetailScreen'
  ];
  overlayScreens.forEach(id => {
    const el = $(id);
    if (el) el.classList.add('hidden');
  });

  const ownerWrapper = $('ownerDashboardWrapper');
  if (screenId === 'dashboardScreen') {
    if (ownerWrapper) {
      ownerWrapper.classList.remove('hidden');
      ownerWrapper.classList.add('flex');
    }
  } else {
    if (!isOwner && ownerWrapper) {
      ownerWrapper.classList.add('hidden');
      ownerWrapper.classList.remove('flex');
    }
    const target = $(screenId);
    if (target) {
      target.classList.remove('hidden');
      target.scrollTop = 0;
    }
  }

  if (screenId === 'viewCatalogueScreen') {
    updateAuthUIVisibility();
    renderCatalogueCategories();
    renderCatalogueProducts(_cat);
  } else if (screenId === 'addProductScreen') {
    renderGroupsAndCategories();
    renderSizeAndUnitDropdowns();
    renderProductTypeDropdown();
    onProductTypeChange();
  }
  navRecord(screenId);
}

/* ---------- URL router: refresh keeps screen, Back button works ---------- */
const NAV_HASH = {
  dashboardScreen: 'dashboard', addProductScreen: 'add-product', viewCatalogueScreen: 'catalogue',
  storeProfileScreen: 'profile', editProfileScreen: 'edit-profile', categoriesScreen: 'categories',
  metalRatesScreen: 'rates', settingsScreen: 'settings', productDetailScreen: 'product'
};
let navCurrent = null, navFromPop = false, navReplaceMode = false;

function navStateFor(screenId) {
  const h = NAV_HASH[screenId];
  if (!h) return null;
  if (screenId === 'productDetailScreen') {
    const pid = $('productDetailScreen')?.dataset.pid;
    return pid ? { screen: screenId, pid, hash: 'product-' + pid } : null;
  }
  return { screen: screenId, hash: h };
}

function navParseHash() {
  const h = decodeURIComponent((location.hash || '').slice(1));
  const m = /^product-(\d+)$/.exec(h);
  if (m) return { screen: 'productDetailScreen', pid: m[1], hash: h };
  const id = Object.keys(NAV_HASH).find(k => NAV_HASH[k] === h && k !== 'productDetailScreen');
  return id ? { screen: id, hash: h } : null;
}

function navRecord(screenId) {
  const st = navStateFor(screenId);
  if (!st) return;
  if (!navFromPop) {
    const url = location.pathname + location.search + '#' + st.hash;
    try {
      if (navReplaceMode || !navCurrent) history.replaceState(st, '', url);
      else if (navCurrent.hash !== st.hash) history.pushState(st, '', url);
    } catch (e) {}
  }
  navCurrent = st;
}

// Opens a screen from a saved state. Returns false if it cannot be shown.
function navGo(st) {
  if (!st || !st.screen) return false;
  if (st.screen === 'productDetailScreen') {
    if (!productsList.some(x => String(x.id) === String(st.pid))) return false;
    openProduct(Number(st.pid));
    return true;
  }
  if (st.screen === 'settingsScreen') { if (!isOwner) return false; settingsScreen(); return true; }
  if (st.screen === 'addProductScreen' && !isOwner) return false;
  switchScreen(st.screen);
  return true;
}

function navOverlayOpen() {
  const open = id => { const el = $(id); return !!el && !el.classList.contains('hidden'); };
  const sb = $('hamburgerSidebar');
  return open('uiModal') || open('modalOverlay') || open('lightbox') || (!!sb && !sb.classList.contains('-translate-x-full'));
}

function navCloseOverlays() {
  try { closeModals(); } catch (e) {}
  try { closeUI(); } catch (e) {}
  if ($('lightbox')) $('lightbox').classList.add('hidden');
  const sb = $('hamburgerSidebar');
  if (sb && !sb.classList.contains('-translate-x-full')) toggleHamburgerMenu();
}

window.addEventListener('popstate', e => {
  // Back while a popup is open: just close the popup and stay on the same screen.
  if (navOverlayOpen()) {
    navCloseOverlays();
    if (navCurrent) {
      try { history.pushState(navCurrent, '', location.pathname + location.search + '#' + navCurrent.hash); } catch (err) {}
    }
    return;
  }
  const target = (e.state && e.state.screen) ? e.state : navParseHash();
  navFromPop = true;
  try {
    if (!navGo(target)) switchScreen(isOwner ? 'dashboardScreen' : 'viewCatalogueScreen');
  } finally {
    navFromPop = false;
  }
});

// Links with href="#" must not change the URL (they broke Back/refresh).
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href="#"]');
  if (a) e.preventDefault();
}, true);

function toggleHamburgerMenu() {
  const sidebar = $('hamburgerSidebar');
  const overlay = $('sidebarOverlay');
  if (!sidebar || !overlay) return;
  if (sidebar.classList.contains('-translate-x-full')) {
    sidebar.classList.remove('-translate-x-full');
    overlay.classList.remove('hidden');
  } else {
    sidebar.classList.add('-translate-x-full');
    overlay.classList.add('hidden');
  }
}

/* ==========================================
   5. HAMBURGER MENU ACTIONS (OWNER SIDE)
========================================== */
function openMyProfileFromMenu() {
  const editBtnWrap = $('ownerEditProfileBtnWrapper');
  if (editBtnWrap) { editBtnWrap.classList.toggle('hidden', !isOwner); }
  switchScreen('storeProfileScreen');
}

function openReadOnlyStoreProfile() {
  const editBtnWrap = $('ownerEditProfileBtnWrapper');
  if (editBtnWrap) { editBtnWrap.classList.add('hidden'); }
  switchScreen('storeProfileScreen');
}

function goBackFromStoreProfile() {
  if (isOwner) { switchScreen('dashboardScreen'); }
  else { switchScreen('viewCatalogueScreen'); }
}

function openOwnerClientCatalog() { switchScreen('viewCatalogueScreen'); }

function openSettingsPage() { settingsScreen(); }

function openLogoutConfirmModal() {
  closeModals();
  if ($('modalOverlay')) $('modalOverlay').classList.remove('hidden');
  if ($('logoutConfirmModal')) $('logoutConfirmModal').classList.remove('hidden');
}

async function confirmFullLogout() {
  closeModals();
  localStorage.removeItem('ubc_owner_session');
  try { sessionStorage.removeItem('ubc_unlocked'); sessionStorage.setItem('ubc_pin_prompted', '1'); } catch (e) {}
  try { await supabaseClient.auth.signOut(); } catch (e) {}
  loggedInStoreId = null;
  isOwner = false;
  updateAuthUIVisibility();
  switchScreen('viewCatalogueScreen');
  alertBox('Logged out successfully! Returned to Client Catalogue.');
}

function menuAction(featureName) {
  if (featureName === 'Subscription' || featureName === 'Privacy Policy') {
    alertBox(`${featureName}: Coming Soon!`);
  } else if (featureName === 'Logout') {
    openLogoutConfirmModal();
  } else {
    alertBox(`${featureName}: Coming Soon!`);
  }
}

function alertBox(message) {
  const banner = document.createElement('div');
  banner.className = 'fixed top-4 left-1/2 transform -translate-x-1/2 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-full shadow-2xl z-[100] transition-all';
  banner.innerText = message;
  document.body.appendChild(banner);
  setTimeout(() => {
    banner.style.opacity = '0';
    setTimeout(() => banner.remove(), 300);
  }, 2500);
}

/* ==========================================
   6. SECURE AUTHENTICATION (SUPABASE EMAIL OTP)
========================================== */
let authMethod = 'otp';          // kept for compatibility
let authResetPinFlow = false;    // came via "Forgot PIN"
let authKycFlow = false;         // 2-day email check before PIN login
let authLockMode = false;        // app lock: owner session exists, PIN needed to open
let authPinFromEmail = false;    // PIN pad opened from the email step
let otpCountdownTimer = null;
let pinPadMode = 'login';        // 'login' | 'create' | 'confirm'
let pinPadPurpose = 'create';    // 'create' | 'change' | 'reset'
let pinFirstEntry = '';
let pinBusy = false;
let authAfterPin = null;         // runs after a new PIN is saved

const WEAK_PINS = ['123456', '654321', '012345', '543210', '123123', '112233', '121212', '696969'];

function rememberedLoginId() {
  try { return localStorage.getItem('ubc_last_login_id') || ''; } catch (e) { return ''; }
}
function hasRememberedPinAccount() {
  try { return Boolean(rememberedLoginId()) && localStorage.getItem('ubc_has_pin') === '1'; } catch (e) { return false; }
}
function maskLoginId(id) {
  const s = String(id || '');
  if (s.includes('@')) {
    const [u, d] = s.split('@');
    return (u.length <= 2 ? u[0] || '' : u.slice(0, 2)) + '•••@' + d;
  }
  const digits = s.replace(/\D/g, '');
  return digits ? '••••••' + digits.slice(-4) : s;
}

function openAuthShell() {
  closeModals();
  const ov = $('modalOverlay');
  if (ov) { ov.classList.remove('hidden'); ov.classList.add('auth-open'); }
  if ($('authModal')) $('authModal').classList.remove('hidden');
}

function closeAuth() {
  if (authLockMode) return;
  closeModals();
}

function setAuthCloseable(on) {
  if ($('authCloseBtn')) $('authCloseBtn').classList.toggle('invisible', !on);
}

function setAuthTitle(title, subtitle) {
  if ($('authModalTitle')) $('authModalTitle').innerText = title;
  if ($('authModalSubtitle')) $('authModalSubtitle').innerText = subtitle || '';
}

function setAuthAvatar(letter) {
  const a = $('authAvatar');
  if (!a) return;
  a.innerHTML = letter ? `<span>${q(letter.toUpperCase())}</span>` : '<i class="fa-solid fa-store"></i>';
}

let authCurrentStep = 'email';
function showAuthStep(step) {
  authCurrentStep = step;
  ['email', 'otp', 'pin', 'busy'].forEach(s => {
    const el = $(s === 'email' ? 'emailStep' : s === 'busy' ? 'authBusyStep' : s + 'Step');
    if (el) el.classList.toggle('hidden', s !== step);
  });
  if (step === 'email' && $('authOtpInput')) $('authOtpInput').value = '';
  const canBack = (step === 'otp' && !authKycFlow) ||
    (step === 'pin' && (pinPadMode === 'confirm' || (pinPadMode === 'login' && authPinFromEmail)));
  if ($('authBackBtn')) $('authBackBtn').classList.toggle('invisible', !canBack);
}

function authGoBack() {
  if (authCurrentStep === 'otp') return backToEmailStep();
  if (authCurrentStep === 'pin' && pinPadMode === 'confirm') return startPinCreate();
  if (authCurrentStep === 'pin' && authPinFromEmail) {
    authPinFromEmail = false;
    return switchAuthTab('login');
  }
}

function showAuthBusy(text) {
  if ($('authBusyText')) $('authBusyText').textContent = text || 'Please wait...';
  showAuthStep('busy');
}

/* ---------- Open login ---------- */
function openAuthModal(mode = 'login', method) {
  authResetPinFlow = false;
  authKycFlow = false;
  authLockMode = false;
  authPinFromEmail = false;
  openAuthShell();
  setAuthCloseable(true);
  const lastId = rememberedLoginId();
  if (mode !== 'signup' && method !== 'otp' && hasRememberedPinAccount()) {
    return showPinLogin(lastId);
  }
  if (lastId.includes('@') && $('authUsernameInput') && !$('authUsernameInput').value) $('authUsernameInput').value = lastId;
  switchAuthTab(mode);
}

function switchAuthTab(mode) {
  authMode = mode === 'signup' ? 'signup' : 'login';
  authResetPinFlow = false;
  authKycFlow = false;
  const loginTab = $('authTabLogin');
  const signupTab = $('authTabSignup');
  if (loginTab) { loginTab.classList.toggle('is-active', authMode === 'login'); loginTab.setAttribute('aria-selected', String(authMode === 'login')); }
  if (signupTab) { signupTab.classList.toggle('is-active', authMode === 'signup'); signupTab.setAttribute('aria-selected', String(authMode === 'signup')); }
  if ($('authTabsWrap')) $('authTabsWrap').classList.remove('hidden');
  if ($('authResetNotice')) $('authResetNotice').classList.add('hidden');
  if ($('signupExtraFields')) $('signupExtraFields').classList.toggle('hidden', authMode !== 'signup');
  if ($('authUsePinLink')) $('authUsePinLink').classList.toggle('hidden', authMode !== 'login');
  if ($('authChangeEmailBtn')) $('authChangeEmailBtn').classList.remove('hidden');
  setAuthAvatar('');
  if (authMode === 'signup') {
    setAuthTitle('Create your store', 'Free digital catalogue in 1 minute');
  } else {
    setAuthTitle('Owner Login', 'Enter your email. You will create a PIN once, then login with PIN.');
  }
  showAuthStep('email');
}

// Login tab: "Already have a PIN?" uses the typed email with the PIN pad
function useEmailWithPin() {
  const email = ($('authUsernameInput')?.value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    $('authUsernameInput')?.focus();
    return alertBox('Please enter your registered email first.');
  }
  authPinFromEmail = true;
  showPinLogin(email);
}

function useAnotherAccount() {
  try {
    localStorage.removeItem('ubc_last_login_id');
    localStorage.removeItem('ubc_has_pin');
    sessionStorage.removeItem('ubc_unlocked');
  } catch (e) {}
  if (authLockMode || isOwner) {
    localStorage.removeItem('ubc_owner_session');
    try { supabaseClient.auth.signOut(); } catch (e) {}
    loggedInStoreId = null;
    isOwner = false;
    updateAuthUIVisibility();
    switchScreen('viewCatalogueScreen');
  }
  authLockMode = false;
  authPinFromEmail = false;
  if ($('modalOverlay')) $('modalOverlay').classList.remove('auth-locked');
  setAuthCloseable(true);
  if ($('authUsernameInput')) $('authUsernameInput').value = '';
  switchAuthTab('login');
}

/* ---------- App lock: owner must enter PIN when the app is opened ---------- */
function maybeLockApp() {
  let unlocked = false;
  try { unlocked = sessionStorage.getItem('ubc_unlocked') === '1'; } catch (e) {}
  if (unlocked) return false;
  if (isOwner && hasRememberedPinAccount()) {
    authLockMode = true;
    authResetPinFlow = false;
    authKycFlow = false;
    authPinFromEmail = false;
    openAuthShell();
    if ($('modalOverlay')) $('modalOverlay').classList.add('auth-locked');
    setAuthCloseable(false);
    showPinLogin(rememberedLoginId());
    return true;
  }
  // Opening the app (no store link) on a device that has a saved account: ask PIN directly
  const params = new URLSearchParams(window.location.search);
  let lastStore = '';
  try { lastStore = localStorage.getItem('ubc_last_store') || ''; } catch (e) {}
  const store = params.get('store');
  let prompted = false;
  try { prompted = sessionStorage.getItem('ubc_pin_prompted') === '1'; } catch (e) {}
  if (!prompted && !isOwner && hasRememberedPinAccount() && !params.get('product') && (!store || store === lastStore)) {
    try { sessionStorage.setItem('ubc_pin_prompted', '1'); } catch (e) {}
    openAuthModal('login');
    return true;
  }
  return false;
}

/* ---------- PIN pad ---------- */
function showPinLogin(identifier) {
  pinPadMode = 'login';
  if ($('authPinIdentifierInput')) $('authPinIdentifierInput').value = identifier || '';
  setAuthAvatar((identifier || '?').trim().charAt(0));
  setAuthTitle('Welcome back', `Enter your 6-digit PIN • ${maskLoginId(identifier)}`);
  if ($('pinLoginLinks')) $('pinLoginLinks').classList.remove('hidden');
  resetPinPad();
  showAuthStep('pin');
  focusPinInput();
}

function startPinCreate() {
  pinPadMode = 'create';
  pinFirstEntry = '';
  const t = pinPadPurpose === 'change' ? 'Set a new PIN'
    : pinPadPurpose === 'reset' ? 'Set a new PIN' : 'Create your PIN';
  setAuthTitle(t, 'Choose 6 digits. You will use this PIN to login (no OTP every time).');
  setAuthAvatar('');
  if ($('pinLoginLinks')) $('pinLoginLinks').classList.add('hidden');
  resetPinPad();
  showAuthStep('pin');
  focusPinInput();
}

function focusPinInput() {
  // On phones the on-screen keypad is used; avoid opening the system keyboard.
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (!touch) setTimeout(() => $('authPinInput')?.focus(), 60);
}

function resetPinPad(errorText) {
  if ($('authPinInput')) $('authPinInput').value = '';
  updatePinDots();
  const err = $('authPinError');
  if (err) err.textContent = errorText || '';
  if (errorText) {
    const dots = $('pinDots');
    if (dots) { dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake'); }
  }
}

function updatePinDots() {
  const n = ($('authPinInput')?.value || '').length;
  document.querySelectorAll('#pinDots span').forEach((d, i) => d.classList.toggle('on', i < n));
}

function pinKey(k) {
  if (pinBusy) return;
  const el = $('authPinInput');
  if (!el) return;
  if (k === 'back') el.value = el.value.slice(0, -1);
  else if (/^\d$/.test(k) && el.value.length < 6) el.value += k;
  if ($('authPinError') && el.value.length) $('authPinError').textContent = '';
  updatePinDots();
  if (el.value.length === 6) setTimeout(submitPinPad, 120);
}

function onPinTyped() {
  const el = $('authPinInput');
  if (!el) return;
  el.value = el.value.replace(/\D/g, '').slice(0, 6);
  updatePinDots();
  if (el.value.length === 6) setTimeout(submitPinPad, 120);
}

function submitPinPad() {
  if (pinBusy) return;
  const val = ($('authPinInput')?.value || '').trim();
  if (!/^\d{6}$/.test(val)) return;
  if (pinPadMode === 'login') return loginWithTempPin();
  if (pinPadMode === 'create') {
    if (/^(\d)\1{5}$/.test(val) || WEAK_PINS.includes(val)) {
      return resetPinPad('This PIN is too easy. Please choose another.');
    }
    pinFirstEntry = val;
    pinPadMode = 'confirm';
    setAuthTitle('Confirm your PIN', 'Enter the same 6 digits again.');
    resetPinPad();
    showAuthStep('pin');
    return;
  }
  if (pinPadMode === 'confirm') {
    if (val !== pinFirstEntry) {
      startPinCreate();
      return resetPinPad('PINs did not match. Please try again.');
    }
    return savePinFromPad(val);
  }
}

function togglePinVisibility(inputId, btn) {
  const el = $(inputId);
  if (!el) return;
  const show = el.type === 'password';
  el.type = show ? 'text' : 'password';
  if (btn) {
    btn.setAttribute('aria-label', show ? 'Hide PIN' : 'Show PIN');
    btn.innerHTML = show ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
  }
}

/* ---------- Forgot PIN / 2-day email check ---------- */
function startForgotPin() {
  const wasLocked = authLockMode;
  openAuthShell();
  if (wasLocked && $('modalOverlay')) $('modalOverlay').classList.add('auth-locked');
  setAuthCloseable(!wasLocked);
  authMode = 'login';
  authResetPinFlow = true;
  authKycFlow = false;
  authPinFromEmail = false;
  setAuthAvatar('');
  setAuthTitle('Reset your PIN', 'We will send a code to your email, then you set a new PIN.');
  if ($('authTabsWrap')) $('authTabsWrap').classList.add('hidden');
  if ($('signupExtraFields')) $('signupExtraFields').classList.add('hidden');
  if ($('authUsePinLink')) $('authUsePinLink').classList.add('hidden');
  if ($('authResetNoticeText')) $('authResetNoticeText').textContent = 'Enter your registered email. We will send a 6-digit OTP.';
  if ($('authResetNotice')) $('authResetNotice').classList.remove('hidden');
  if ($('authChangeEmailBtn')) $('authChangeEmailBtn').classList.remove('hidden');
  const idVal = ($('authPinIdentifierInput')?.value || rememberedLoginId() || '').trim();
  if (idVal.includes('@') && $('authUsernameInput')) $('authUsernameInput').value = idVal;
  showAuthStep('email');
  setTimeout(() => $('authUsernameInput')?.focus(), 50);
}

function startKycVerification(email) {
  authKycFlow = true;
  authResetPinFlow = false;
  authMode = 'login';
  if ($('authUsernameInput')) $('authUsernameInput').value = email;
  if ($('authTabsWrap')) $('authTabsWrap').classList.add('hidden');
  if ($('signupExtraFields')) $('signupExtraFields').classList.add('hidden');
  if ($('authUsePinLink')) $('authUsePinLink').classList.add('hidden');
  if ($('authChangeEmailBtn')) $('authChangeEmailBtn').classList.add('hidden');
  setAuthAvatar('');
  setAuthTitle('Verify your email', 'For your safety we confirm your email every 2 days.');
  showAuthBusy('Sending code to your email...');
  sendOtpCode();
}

function startOtpCountdown() {
  const btn = $('authResendBtn');
  if (!btn) return;
  if (otpCountdownTimer) clearInterval(otpCountdownTimer);
  const tick = () => {
    const left = OTP_RESEND_SECONDS - Math.floor((Date.now() - otpLastSentAt) / 1000);
    if (left <= 0) {
      clearInterval(otpCountdownTimer);
      otpCountdownTimer = null;
      btn.disabled = false;
      btn.textContent = 'Resend OTP';
    } else {
      btn.disabled = true;
      btn.textContent = `Resend OTP in ${left}s`;
    }
  };
  tick();
  otpCountdownTimer = setInterval(tick, 1000);
}

function setBtnBusy(id, busy, busyText) {
  const b = $(id);
  if (!b) return;
  const label = b.querySelector('span');
  if (busy) {
    if (label && b.dataset.label === undefined) b.dataset.label = label.textContent;
    b.disabled = true;
    if (label) label.textContent = busyText || 'Please wait...';
  } else {
    b.disabled = false;
    if (label && b.dataset.label !== undefined) label.textContent = b.dataset.label;
  }
}

async function sendOtpCode() {
  if (otpSending) return;

  const email = ($('authUsernameInput')?.value || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    if (authCurrentStep !== 'email') showAuthStep('email');
    $('authUsernameInput')?.focus();
    return alertBox('Please enter a valid email address.');
  }

  if (authMode === 'signup') {
    const mobileVal = ($('authMobileInput')?.value || '').trim();
    if (mobileVal.replace(/\D/g, '').length < 10) {
      if ($('authMobileInput')) $('authMobileInput').focus();
      return alertBox('Please enter a valid 10-digit mobile number.');
    }
    const derivedName = deriveStoreNameFromVerifiedEmail(email);
    if ($('authStoreNameInput') && !$('authStoreNameInput').value.trim()) {
      $('authStoreNameInput').value = derivedName;
    }
    if ($('authOwnerNameInput') && !$('authOwnerNameInput').value.trim()) {
      $('authOwnerNameInput').value = derivedName.replace(/\s+Store$/i, '') || 'Owner';
    }
  }

  const showOtp = () => {
    showAuthStep('otp');
    if ($('authOtpHint')) $('authOtpHint').textContent = `Code sent to ${email}`;
    if ($('authOtpInput')) { $('authOtpInput').value = ''; setTimeout(() => $('authOtpInput')?.focus(), 60); }
    startOtpCountdown();
  };

  const secondsPassed = Math.floor((Date.now() - otpLastSentAt) / 1000);
  if (email === otpLastEmail && secondsPassed < OTP_RESEND_SECONDS) {
    showOtp();
    return alertBox('Code already sent. Please check your email (also Spam).');
  }

  otpSending = true;
  setBtnBusy('authSendOtpBtn', true, 'Sending code...');
  try {
    const { error } = await supabaseClient.auth.signInWithOtp({
      email: email,
      options: { shouldCreateUser: authMode === 'signup' && !authResetPinFlow && !authKycFlow }
    });

    if (error) {
      if (authCurrentStep === 'busy') showAuthStep('email');
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('signups not allowed') || msg.includes('not found')) {
        return alertBox('No store is registered with this email. Please use "New Store".');
      }
      if (msg.includes('rate limit') || msg.includes('security purposes') || error.status === 429) {
        return alertBox('Too many OTP requests. Please wait a minute and try again.');
      }
      return alertBox('Could not send OTP: ' + error.message);
    }

    otpLastSentAt = Date.now();
    otpLastEmail = email;
    showOtp();
  } catch (err) {
    console.error('sendOtpCode error:', err);
    if (authCurrentStep === 'busy') showAuthStep('email');
    alertBox('Network error. Please check your internet and try again.');
  } finally {
    otpSending = false;
    setBtnBusy('authSendOtpBtn', false);
  }
}

function backToEmailStep() {
  showAuthStep('email');
  setTimeout(() => $('authUsernameInput')?.focus(), 50);
}

// Owner PIN login: checked on the server (hashed PIN + lockout + 2-day email check)
async function ownerPinLogin(identifier, pin) {
  const { data, error } = await supabaseClient.functions.invoke('pin-login', {
    body: { identifier, pin }
  });
  if (error) {
    let msg = 'Login failed. Please try again.';
    let code = '';
    let email = '';
    try {
      const ctx = error.context && typeof error.context.json === 'function' ? await error.context.json() : null;
      if (ctx && ctx.error) msg = ctx.error;
      if (ctx && ctx.code) code = String(ctx.code);
      if (ctx && ctx.email) email = String(ctx.email);
    } catch (e) {}
    return { ok: false, message: msg, code, email };
  }
  if (!data || !data.access_token || !data.refresh_token) {
    return { ok: false, message: (data && data.error) || 'Login failed. Please try again.' };
  }
  const { error: setErr } = await supabaseClient.auth.setSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token
  });
  if (setErr) return { ok: false, message: 'Login failed. Please try again.' };
  return { ok: true, userId: data.user_id };
}

async function loginWithTempPin() {
  if (pinBusy) return;
  const identifier = ($('authPinIdentifierInput')?.value || $('authUsernameInput')?.value || '').trim().toLowerCase();
  const pin = ($('authPinInput')?.value || '').trim();
  if (!identifier) return switchAuthTab('login');
  if (!/^\d{6}$/.test(pin)) return resetPinPad('Enter your 6-digit PIN.');

  pinBusy = true;
  document.getElementById('pinPad')?.classList.add('is-busy');
  try {
    const res = await ownerPinLogin(identifier, pin);
    if (!res.ok && res.code === 'reverify' && res.email) {
      try { localStorage.setItem('ubc_last_login_id', identifier); } catch (e) {}
      return startKycVerification(res.email);
    }
    if (!res.ok) return resetPinPad(res.message);
    try { localStorage.setItem('ubc_has_pin', '1'); } catch (e) {}
    await finishOwnerLogin(res.userId, identifier, 'dashboardScreen');
  } catch (err) {
    console.error('PIN login error:', err);
    resetPinPad('Network error. Please try again.');
  } finally {
    pinBusy = false;
    document.getElementById('pinPad')?.classList.remove('is-busy');
  }
}

// Shared: after a PIN or OTP login, open the owner's own store
async function finishOwnerLogin(userId, identifier, target) {
  showAuthBusy('Opening your catalogue...');
  const { data: storeData } = await supabaseClient
    .from('store_settings')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();
  if (!storeData) {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
    switchAuthTab('login');
    return alertBox('No store found for this account. Please create your store first.');
  }
  setOwnerState(String(storeData.id), userId, identifier);
  await enterOwnerApp(target);
}

function setOwnerState(storeId, userId, identifier) {
  loggedInStoreId = storeId;
  currentStoreId = storeId;
  isOwner = true;
  localStorage.setItem('ubc_owner_session', JSON.stringify({ store_id: storeId, user_id: userId, username: identifier }));
  try {
    localStorage.setItem('ubc_last_login_id', identifier);
    localStorage.setItem('ubc_last_store', storeId);
    sessionStorage.setItem('ubc_unlocked', '1');
  } catch (e) {}
}

async function enterOwnerApp(target) {
  const wasLocked = authLockMode;
  authLockMode = false;
  authResetPinFlow = false;
  authKycFlow = false;
  authPinFromEmail = false;
  if ($('authPinInput')) $('authPinInput').value = '';
  otpLastSentAt = 0;
  otpLastEmail = '';
  if (otpCountdownTimer) { clearInterval(otpCountdownTimer); otpCountdownTimer = null; }
  closeModals();
  window.__ubcForwardToAddProduct = false;
  if (!wasLocked) window.history.replaceState({}, '', catLink());
  updateAuthUIVisibility();
  await loadAllDataFromSupabase();
  if (target && !wasLocked) switchScreen(target);
  alertBox(target === 'addProductScreen' ? 'Welcome! Add your first product.' : 'Login successful!');
}

/* ---------- Create / Change / Reset PIN ---------- */
async function openPinSetupModal(mode = 'change') {
  if (!isOwner) return openAuthModal('login');
  pinPadPurpose = mode === 'reset' ? 'reset' : mode === 'change' ? 'change' : 'create';
  authAfterPin = null;
  openAuthShell();
  setAuthCloseable(pinPadPurpose === 'change');
  startPinCreate();
}

async function savePinFromPad(pin) {
  pinBusy = true;
  document.getElementById('pinPad')?.classList.add('is-busy');
  try {
    const { error } = await supabaseClient.rpc('set_my_pin', { p_new_pin: pin });
    if (error) {
      startPinCreate();
      return resetPinPad(error.message || 'Could not save PIN. Please try again.');
    }
    try { localStorage.setItem('ubc_has_pin', '1'); } catch (e) {}
    const next = authAfterPin;
    authAfterPin = null;
    if (next) {
      await next();
    } else {
      closeModals();
    }
    alertBox('PIN saved! Next time just enter your PIN to login.');
  } catch (err) {
    startPinCreate();
    resetPinPad('Network error. Please try again.');
  } finally {
    pinBusy = false;
    document.getElementById('pinPad')?.classList.remove('is-busy');
  }
}

// Every owner must have a PIN: ask once after login if missing
async function maybePromptCreatePin() {
  if (!isOwner) return;
  try {
    const { data, error } = await supabaseClient.rpc('has_my_pin');
    if (error) return;
    if (data === true) {
      localStorage.setItem('ubc_has_pin', '1');
      return;
    }
    const authOpen = $('authModal') && !$('authModal').classList.contains('hidden');
    if (!authOpen) openPinSetupModal('create');
  } catch (e) {}
}

/* ---------- Email OTP verify (signup, login, forgot PIN, 2-day check) ---------- */
async function verifyOtpAndRegister() {
  if (otpVerifying) return;

  const email = ($('authUsernameInput')?.value || '').trim().toLowerCase();
  const token = ($('authOtpInput')?.value || '').replace(/\D/g, '');

  if (!token || token.length < 6) {
    return alertBox('Please enter the full 6-digit code.');
  }

  otpVerifying = true;
  setBtnBusy('authSubmitBtn', true, 'Verifying...');
  try {
    const { data, error } = await supabaseClient.auth.verifyOtp({
      email: email,
      token: token,
      type: 'email'
    });

    if (error || !data || !data.user) {
      if ($('authOtpInput')) $('authOtpInput').value = '';
      return alertBox('Wrong or expired code. Please try again.');
    }

    // Fresh email check: valid for the next 2 days of PIN login
    try { await supabaseClient.rpc('mark_email_verified'); } catch (e) {}

    const userUUID = data.user.id;
    const storeName = $('authStoreNameInput') ? ($('authStoreNameInput').value.trim() || "My Store") : "My Store";
    const ownerName = $('authOwnerNameInput') ? ($('authOwnerNameInput').value.trim() || "Owner") : "Owner";
    const mobile = $('authMobileInput') ? ($('authMobileInput').value.trim() || "Not Provided") : "Not Provided";

    let { data: storeData } = await supabaseClient
      .from('store_settings')
      .select('id')
      .eq('user_id', userUUID)
      .maybeSingle();

    let isNewStore = false;
    if (!storeData && authMode === 'signup') {
      const newStorePayload = {
        user_id: userUUID,
        store_name: storeName,
        owner_name: ownerName,
        mobile: mobile,
        whatsapp: mobile,
        email: email,
        username: email,
        address: 'Not Provided',
        gold_rate_24k: 75000,
        silver_rate_kg: 90000,
        updated_at: new Date().toISOString()
      };

      const { error: storeErr } = await supabaseClient
        .from('store_settings')
        .insert([newStorePayload]);

      if (storeErr && !String(storeErr.message).includes('duplicate')) {
        console.error("Store Insert Error:", storeErr);
        return alertBox('Could not create store: ' + storeErr.message);
      }

      const res = await supabaseClient
        .from('store_settings')
        .select('id')
        .eq('user_id', userUUID)
        .maybeSingle();
      storeData = res.data;
      isNewStore = true;
    }

    if (!storeData) {
      try { await supabaseClient.auth.signOut(); } catch (e) {}
      return alertBox('No store is registered with this email. Please use "New Store".');
    }

    const wasResetFlow = authResetPinFlow;
    const wasKyc = authKycFlow;
    setOwnerState(String(storeData.id), userUUID, email);
    localStorage.removeItem('ubc_landing_draft');

    const target = isNewStore ? 'addProductScreen' : 'dashboardScreen';
    let hasPin = false;
    if (!wasResetFlow) {
      try {
        const { data: hp } = await supabaseClient.rpc('has_my_pin');
        hasPin = hp === true;
      } catch (e) {}
    }

    if (wasKyc || (hasPin && !wasResetFlow)) {
      if (hasPin) { try { localStorage.setItem('ubc_has_pin', '1'); } catch (e) {} }
      return await enterOwnerApp(target);
    }

    // New owner, or Forgot PIN: create the PIN now (required), then open the app
    pinPadPurpose = wasResetFlow ? 'reset' : 'create';
    authAfterPin = () => enterOwnerApp(target);
    setAuthCloseable(false);
    startPinCreate();
  } catch (err) {
    console.error('verifyOtpAndRegister error:', err);
    alertBox('Something went wrong. Please try again.');
  } finally {
    otpVerifying = false;
    setBtnBusy('authSubmitBtn', false);
  }
}

/* ==========================================
   7. SHARE & COPY LINK MODAL
========================================== */
function openShareModal() {
  closeModals();
  const urlInput = $('shareCatalogueUrlInput');
  if (urlInput) { urlInput.value = catLink(); }
  if ($('modalOverlay')) $('modalOverlay').classList.remove('hidden');
  if ($('shareModal')) $('shareModal').classList.remove('hidden');
}

function copyStoreCatalogueLink() {
  const link = catLink();
  navigator.clipboard.writeText(link).then(() => {
    alertBox('Store Link Copied to Clipboard!');
  }).catch(() => {
    const input = $('shareCatalogueUrlInput');
    if (input) {
      input.select();
      document.execCommand('copy');
      alertBox('Store Link Copied!');
    }
  });
}

function shareOnWhatsApp() {
  const msg = `*Visit our online store catalogue to see the latest collection:*\n${catLink()}\n\n*${S.name}*\n${S.mobile ? 'Contact: ' + S.mobile : ''}`;
  wa('', msg);
}

function callStoreNow() {
  if (ownerNo()) { window.location.href = 'tel:+91' + ownerNo(); }
  else { alertBox('Store mobile number not provided'); }
}

function whatsappStoreNow() {
  if (ownerNo()) { wa(ownerNo(), `Hello ${S.name}, I am viewing your online catalogue.`); }
  else { alertBox('Store WhatsApp number not provided'); }
}

/* ==========================================
   8. HERO SLIDESHOW (MOBILE & DESKTOP)
========================================== */
function startHeroSlideshow() {
  if (heroSlideTimer) clearInterval(heroSlideTimer);
  heroSlideTimer = setInterval(() => { changeSlide(1); }, (S.extra?.slider?.sec || 3) * 1000);
}

function changeSlide(direction) {
  const slides = document.querySelectorAll('#slideshowTrack .slide-item');
  if (!slides || slides.length === 0) return;

  slides[currentSlideIndex].classList.remove('opacity-100');
  slides[currentSlideIndex].classList.add('opacity-0', 'pointer-events-none');

  currentSlideIndex = (currentSlideIndex + direction + slides.length) % slides.length;

  slides[currentSlideIndex].classList.remove('opacity-0', 'pointer-events-none');
  slides[currentSlideIndex].classList.add('opacity-100');
}

function updateSlideshowWithProducts() {
  const wrapper = $('catalogueSlideshowWrapper');
  if (!wrapper) return;
  if (S.extra && S.extra.slider && S.extra.slider.on === false) {
    wrapper.classList.add('hidden');
    return;
  }
  wrapper.classList.remove('hidden');

  if ($('slideTitle1')) $('slideTitle1').innerText = S.name || 'Exclusive Collection';
  const firstImg = productsList.length > 0 && productsList[0].images ? safeUrl(productsList[0].images[0]) : '';
  if (firstImg && $('slideImg2')) $('slideImg2').src = firstImg;
}

/* ==========================================
   9. PROFILE MANAGEMENT (STORE ISOLATED)
========================================== */
async function saveProfileChanges() {
  if (!isOwner) return alertBox('Unauthorized!');

  const storeName = ($('inputStoreName')?.value || '').trim() || "Your Store Name";
  const ownerName = ($('inputOwnerName')?.value || '').trim() || "Not Provided";
  const mobile = ($('inputMobile')?.value || '').trim() || "Not Provided";
  const email = ($('inputEmail')?.value || '').trim() || "Not Provided";
  const address = ($('inputAddress')?.value || '').trim() || "Not Provided";

  const updatePayload = {
    store_name: storeName,
    owner_name: ownerName,
    mobile: mobile,
    whatsapp: mobile,
    email: email,
    address: address,
    updated_at: new Date().toISOString()
  };
  if (storeLogoData) updatePayload.logo_url = storeLogoData;
  if (ownerPhotoData) updatePayload.owner_photo_url = ownerPhotoData;
  if (storeBannerData) updatePayload.banner_url = storeBannerData;

  const { error } = await supabaseClient
    .from('store_settings')
    .update(updatePayload)
    .eq('id', String(currentStoreId));

  if (error) {
    console.error(error);
    alertBox('Error saving profile!');
    return;
  }

  S.name = storeName;
  S.owner = ownerName !== 'Not Provided' ? ownerName : '';
  S.mobile = mobile !== 'Not Provided' ? mobile : '';
  S.email = email !== 'Not Provided' ? email : '';
  S.address = address !== 'Not Provided' ? address : '';

  if ($('headerStoreName')) $('headerStoreName').innerText = storeName;
  if ($('profileStoreName')) $('profileStoreName').innerText = storeName;
  if ($('catStoreName')) $('catStoreName').innerText = storeName;
  document.title = storeName;

  if ($('profileOwnerName')) $('profileOwnerName').innerText = ownerName;
  if ($('profileMobile')) $('profileMobile').innerText = mobile;
  if ($('profileWhatsapp')) $('profileWhatsapp').innerText = mobile;
  if ($('profileEmail')) $('profileEmail').innerText = email;
  if ($('profileStoreAddress')) $('profileStoreAddress').innerText = address;

  if ($('sidebarMobileDisplay')) $('sidebarMobileDisplay').innerText = mobile !== "Not Provided" ? mobile : "Add Mobile No.";
  if ($('sidebarEmailDisplay')) $('sidebarEmailDisplay').innerText = email !== "Not Provided" ? email : "Add Email in Profile";

  switchScreen('storeProfileScreen');
  alertBox('Store Profile Updated Successfully!');
}

function previewProfileImage(event, previewId) {
  const file = event.target.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = function (e) {
      const imgUrl = e.target.result;
      if ($(previewId)) $(previewId).src = imgUrl;

      if (previewId === 'storeLogoPreview') {
        storeLogoData = imgUrl;
        if ($('storeProfileAvatar')) $('storeProfileAvatar').src = imgUrl;
        if ($('catStoreLogo')) $('catStoreLogo').src = imgUrl;
      }
      if (previewId === 'ownerPhotoPreview') {
        ownerPhotoData = imgUrl;
      }
      if (previewId === 'storePhotoPreview') {
        storeBannerData = imgUrl;
        if ($('profileBannerImg')) $('profileBannerImg').src = imgUrl;
      }
    };
    reader.readAsDataURL(file);
  }
}

/* ==========================================
   10. PRODUCT UPLOAD & CATALOGUE CRUD
========================================== */
function toggleCatalogueOptionsMenu() {
  const menu = $('catalogueOptionsMenu');
  if (menu) menu.classList.toggle('hidden');
}

function toggleClientSearchBar() {
  const bar = $('clientSearchBarContainer');
  if (!bar) return;
  bar.classList.toggle('hidden');
  if (!bar.classList.contains('hidden') && $('clientProductSearchInput')) {
    $('clientProductSearchInput').focus();
  }
}

function filterCatalogueProductsBySearch(query) {
  renderCatalogueProducts(_cat, (query || '').toLowerCase().trim());
}

window.addEventListener('click', function (e) {
  const menu = $('catalogueOptionsMenu');
  if (menu && !menu.classList.contains('hidden') && !e.target.closest('.fa-ellipsis-vertical') && !e.target.closest('#catalogueOptionsMenu')) {
    menu.classList.add('hidden');
  }
});

function handleImageUpload(event) {
  const files = event.target.files;
  const container = $('imagePreviewContainer');
  const countText = $('imgCountText');

  if (files && files.length > 0 && container) {
    container.classList.remove('hidden');
    for (let i = 0; i < files.length; i++) {
      if (uploadedImagesList.length >= 7) break;
      const reader = new FileReader();
      reader.onload = function (e) {
        uploadedImagesList.push(e.target.result);
        const div = document.createElement('div');
        div.className = 'relative w-full h-16 bg-slate-200 rounded-xl overflow-hidden border border-amber-300 shadow-sm';
        div.innerHTML = `<img src="${q(safeUrl(e.target.result))}" class="w-full h-full object-cover">`;
        container.appendChild(div);
        if (countText) countText.innerText = `${uploadedImagesList.length}/7`;
      };
      reader.readAsDataURL(files[i]);
    }
  }
}

async function saveAndUploadProduct() {
  if (!isOwner) return openUploadVerifyModal();

  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  const numStoreId = numericStoreId(currentStoreId);
  const fileInput = $('productImageInput');
  const hasPhoto = Boolean((fileInput?.files && fileInput.files.length > 0) || uploadedImagesList.length > 0);
  if (!hasPhoto) return alertBox(isHi ? 'फ़ोटो ज़रूरी है! कम से कम 1 प्रोडक्ट फ़ोटो चुनें।' : 'Photo required! Please select at least 1 product image.');

  const category = ($('productCategorySelect')?.value || '').trim();
  if (!category || category === '__ADD_NEW__') return alertBox(isHi ? 'श्रेणी ज़रूरी है! कृपया श्रेणी चुनें या जोड़ें।' : 'Category required! Please select or add a category.');

  const name = ($('prodNameInput')?.value || '').trim();
  if (!name) return alertBox(isHi ? 'प्रोडक्ट का नाम ज़रूरी है!' : 'Product Name required! Please enter product name.');

  const rawPrice = ($('prodAutoPrice')?.value || '').trim();
  const numericPrice = parseFloat(rawPrice.replace(/[^\d.]/g, '')) || 0;
  if (!rawPrice || numericPrice <= 0) return alertBox(isHi ? 'कीमत ज़रूरी है! कृपया सही कीमत डालें।' : 'Price required! Please enter a valid product price.');

  const price = rawPrice.startsWith('₹') ? rawPrice : ('₹' + numericPrice.toLocaleString('en-IN'));
  const group_name = ($('productGroupSelect')?.value || '').trim() || null;
  const metal_type = $('prodMetalType')?.value || "general";
  const purity = metal_type === 'gold' ? ($('prodPurity')?.value || "22K") : "";
  const sizeVal = ($('prodSize')?.value || '').trim();
  const unitVal = ($('prodUnitSelect')?.value || '').trim();
  const size = sizeVal && unitVal ? `${sizeVal} (${unitVal})` : (sizeVal || unitVal || "");
  const weight = metal_type === 'gold' ? (parseFloat($('prodWeight')?.value) || 0) : 0;
  const description = $('prodDescInput') ? $('prodDescInput').value.trim() : "";
  const location = $('prodLocInput') ? $('prodLocInput').value.trim() : "";

  let imageUrls = [];
  if (fileInput?.files && fileInput.files.length > 0) {
    for (let i = 0; i < Math.min(fileInput.files.length, 7); i++) {
      const file = fileInput.files[i];
      const fileExt = file.name.split('.').pop();
      const fileName = `store_${numStoreId}_${Date.now()}_${i}.${fileExt}`;

      const { error: uploadError } = await supabaseClient.storage
        .from('IMAGE')
        .upload(fileName, file);

      if (!uploadError) {
        const { data: publicURLData } = supabaseClient.storage
          .from('IMAGE')
          .getPublicUrl(fileName);
        if (publicURLData?.publicUrl) imageUrls.push(publicURLData.publicUrl);
      }
    }
  }

  if (!imageUrls.length && uploadedImagesList.length) imageUrls = [...uploadedImagesList];
  if (!imageUrls.length) return alertBox('Photo upload failed! Please try again.');

  const basePayload = {
    store_id: numStoreId,
    store_ref_id: currentStoreRefId(),
    name,
    category,
    metal_type,
    purity,
    size,
    weight,
    price,
    images: imageUrls
  };
  const fullPayload = Object.assign({}, basePayload);
  if (group_name) fullPayload.group_name = group_name;
  if (description) fullPayload.description = description;
  if (location) fullPayload.location = location;

  let res = await supabaseClient
    .from('products')
    .insert([fullPayload])
    .select()
    .single();

  if (res.error) {
    console.warn('Full product insert failed, retrying base fields:', res.error);
    res = await supabaseClient
      .from('products')
      .insert([basePayload])
      .select()
      .single();
  }

  if (res.error || !res.data) {
    console.error('Product upload failed:', res.error);
    return alertBox('Upload error: ' + (res.error?.message || 'Check products table & store_id'));
  }

  productsList.unshift(res.data);
  if ($('dashProdCountBadge')) $('dashProdCountBadge').innerText = productsList.length;
  if ($('profileTotalProdCount')) $('profileTotalProdCount').innerText = productsList.length;

  uploadedImagesList = [];
  if (fileInput) fileInput.value = '';
  if ($('imagePreviewContainer')) {
    $('imagePreviewContainer').innerHTML = '';
    $('imagePreviewContainer').classList.add('hidden');
  }
  if ($('prodNameInput')) $('prodNameInput').value = '';
  if ($('prodWeight')) $('prodWeight').value = '';
  if ($('prodSize')) $('prodSize').value = '';
  if ($('prodAutoPrice')) $('prodAutoPrice').value = '₹0';
  if ($('imgCountText')) $('imgCountText').innerText = '0/7';
  if ($('prodDescInput')) $('prodDescInput').value = '';
  if ($('prodLocInput')) $('prodLocInput').value = '';

  renderGroupsAndCategories();
  renderCatalogueCategories();
  renderCatalogueProducts();
  updateSlideshowWithProducts();
  switchScreen('dashboardScreen');
  alertBox('Product Uploaded Successfully!');
}

function deriveStoreNameFromVerifiedEmail(email) {
  const localPart = String(email || '').split('@')[0] || 'My Store';
  const cleaned = localPart.replace(/[._-]+/g, ' ').replace(/\d+/g, ' ').trim();
  const titled = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
  return (titled || 'My Store') + ' Store';
}

function openUploadVerifyModal() {
  let prefillEmail = '';
  try {
    const draft = JSON.parse(localStorage.getItem('ubc_landing_draft') || 'null');
    if (draft?.email) prefillEmail = draft.email;
  } catch (e) {}
  if (!prefillEmail && $('authUsernameInput')?.value) {
    prefillEmail = $('authUsernameInput').value.trim();
  }

  modal(`
    <h3 class="font-bold text-base text-slate-800">Verify Email & Phone to Upload</h3>
    <p class="text-xs text-slate-500">Product upload karne ke liye apna email OTP aur phone number verify karein. Aap yahan email badal bhi sakte hain.</p>
    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <label class="text-[11px] font-bold text-slate-600">Email Address</label>
        <button type="button" id="uploadChangeEmailBtn" onclick="editUploadVerifyEmail()" class="hidden text-[11px] font-bold text-amber-700 underline">Change Email</button>
      </div>
      <input id="uploadVerifyEmail" type="email" value="${q(prefillEmail)}" placeholder="you@example.com" class="${INP}">
      <label class="block text-[11px] font-bold text-slate-600">Phone Number</label>
      <input id="uploadVerifyPhone" type="tel" placeholder="e.g. 9876543210" class="${INP}">
    </div>
    <div id="uploadVerifyOtpSection" class="hidden space-y-2 pt-1">
      <p id="uploadVerifyOtpHint" class="text-xs font-semibold text-emerald-700"></p>
      <input id="uploadVerifyOtpCode" type="text" maxlength="6" placeholder="Enter 6-digit OTP" class="${INP} text-center font-bold tracking-widest">
      <button type="button" onclick="verifyUploadOtpAndProceed()" class="${BTN}">Verify OTP & Upload Product</button>
    </div>
    <button type="button" id="uploadSendOtpBtn" onclick="sendUploadVerifyOtp()" class="${BTN}">Send Email OTP</button>
    <p id="uploadVerifyStatus" class="text-xs font-semibold text-center text-rose-600 hidden"></p>
  `);
}

function setUploadVerifyStatus(msg, isOk = false) {
  const el = $('uploadVerifyStatus');
  if (!el) return;
  el.textContent = msg;
  el.className = `text-xs font-semibold text-center ${isOk ? 'text-emerald-700' : 'text-rose-600'}`;
  el.classList.remove('hidden');
}

function editUploadVerifyEmail() {
  const emailEl = $('uploadVerifyEmail');
  if (emailEl) {
    emailEl.readOnly = false;
    emailEl.classList.remove('bg-slate-100');
    emailEl.focus();
  }
  if ($('uploadVerifyOtpSection')) $('uploadVerifyOtpSection').classList.add('hidden');
  if ($('uploadSendOtpBtn')) $('uploadSendOtpBtn').classList.remove('hidden');
  if ($('uploadChangeEmailBtn')) $('uploadChangeEmailBtn').classList.add('hidden');
  setUploadVerifyStatus('Naya email daal kar dobara Send Email OTP par click karein.', true);
}

async function sendUploadVerifyOtp() {
  const email = ($('uploadVerifyEmail')?.value || '').trim().toLowerCase();
  const phone = ($('uploadVerifyPhone')?.value || '').trim();
  if (!email || !email.includes('@')) return setUploadVerifyStatus('Please enter a valid email address.');
  if (!phone || phone.replace(/\D/g, '').length < 10) return setUploadVerifyStatus('Please enter a valid 10-digit phone number.');

  const btn = $('uploadSendOtpBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Sending OTP...'; }
  try {
    const { error } = await supabaseClient.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true }
    });
    if (error) return setUploadVerifyStatus('OTP error: ' + error.message);

    if ($('uploadVerifyEmail')) {
      $('uploadVerifyEmail').readOnly = true;
      $('uploadVerifyEmail').classList.add('bg-slate-100');
    }
    if ($('uploadVerifyOtpHint')) $('uploadVerifyOtpHint').textContent = `OTP sent to ${email}`;
    if ($('uploadVerifyOtpSection')) $('uploadVerifyOtpSection').classList.remove('hidden');
    if ($('uploadChangeEmailBtn')) $('uploadChangeEmailBtn').classList.remove('hidden');
    if (btn) btn.classList.add('hidden');
    setUploadVerifyStatus('6-digit OTP aapke email par bhej diya gaya hai.', true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Send Email OTP'; }
  }
}

async function verifyUploadOtpAndProceed() {
  const email = ($('uploadVerifyEmail')?.value || '').trim().toLowerCase();
  const phone = ($('uploadVerifyPhone')?.value || '').trim();
  const token = ($('uploadVerifyOtpCode')?.value || '').replace(/\D/g, '');
  if (!email || !email.includes('@')) return setUploadVerifyStatus('Valid email required.');
  if (!phone || phone.replace(/\D/g, '').length < 10) return setUploadVerifyStatus('Valid phone number required.');
  if (token.length < 6) return setUploadVerifyStatus('Please enter the 6-digit OTP.');

  setUploadVerifyStatus('Verifying OTP...', true);
  const { data, error } = await supabaseClient.auth.verifyOtp({ email, token, type: 'email' });
  if (error || !data?.user) return setUploadVerifyStatus(error?.message || 'Invalid or expired OTP.');

  const userUUID = data.user.id;
  let { data: storeData } = await supabaseClient
    .from('store_settings')
    .select('id, store_name')
    .eq('user_id', userUUID)
    .maybeSingle();

  if (storeData) {
    await supabaseClient
      .from('store_settings')
      .update({
        email,
        username: email,
        mobile: phone,
        whatsapp: phone,
        updated_at: new Date().toISOString()
      })
      .eq('id', storeData.id)
      .eq('user_id', userUUID);
  } else {
    const storeName = deriveStoreNameFromVerifiedEmail(email);
    const { data: createdStore, error: storeErr } = await supabaseClient
      .from('store_settings')
      .insert([{
        user_id: userUUID,
        store_name: storeName,
        owner_name: storeName.replace(/\s+Store$/i, ''),
        mobile: phone,
        whatsapp: phone,
        email,
        username: email,
        address: 'Not Provided',
        gold_rate_24k: 75000,
        silver_rate_kg: 90000,
        updated_at: new Date().toISOString()
      }])
      .select('id, store_name')
      .single();

    if (storeErr || !createdStore) {
      return setUploadVerifyStatus('Store save error: ' + (storeErr?.message || 'Unknown error'));
    }
    storeData = createdStore;
  }

  const storeIdToUse = String(storeData.id);
  loggedInStoreId = storeIdToUse;
  currentStoreId = storeIdToUse;
  isOwner = true;
  S.email = email;
  S.mobile = phone;

  localStorage.setItem('ubc_owner_session', JSON.stringify({
    store_id: storeIdToUse,
    user_id: userUUID,
    username: email
  }));
  localStorage.removeItem('ubc_landing_draft');

  updateAuthUIVisibility();
  closeUI();
  await saveAndUploadProduct();
}

async function deleteProductFromSupabase(id) {
  if (!isOwner) return;
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  const nowIso = new Date().toISOString();
  const { data, error } = await supabaseClient
    .from('products')
    .update({ deleted_at: nowIso })
    .eq('id', id)
    .select();

  if (error || !data || !data.length) {
    console.error('Delete product failed:', error);
    alertBox(isHi ? 'प्रोडक्ट हटाने में त्रुटि हुई!' : 'Error deleting product!');
    return;
  }

  const removed = productsList.find(p => p.id == id) || data[0];
  productsList = productsList.filter(p => p.id != id);
  if (removed && !deletedProductsList.some(d => d.id == id)) {
    deletedProductsList.unshift(Object.assign({}, removed, { deleted_at: nowIso }));
  }

  if ($('dashProdCountBadge')) $('dashProdCountBadge').innerText = productsList.length;
  if ($('profileTotalProdCount')) $('profileTotalProdCount').innerText = productsList.length;
  if ($('dashDeletedCountBadge')) $('dashDeletedCountBadge').innerText = deletedProductsList.length;
  renderCatalogueProducts(_cat);
  renderGroupsAndCategories();
  updateSlideshowWithProducts();
  showUndoDeleteToast(id, removed?.name || 'Product');
}

function showUndoDeleteToast(id, name) {
  const existing = $('undoDeleteToast');
  if (existing) existing.remove();
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  const toast = document.createElement('div');
  toast.id = 'undoDeleteToast';
  toast.className = 'fixed bottom-20 left-1/2 -translate-x-1/2 bg-[#2c221e] text-white text-xs px-4 py-2.5 rounded-full shadow-2xl z-[120] flex items-center gap-3 border border-[#b89342]';
  toast.innerHTML = `
    <span class="truncate max-w-[180px]">${isHi ? 'हटाया गया:' : 'Deleted:'} <b>${q(name)}</b></span>
    <button type="button" onclick="restoreDeletedProduct(${id}); this.parentElement.remove();" class="bg-[#b89342] hover:bg-[#9f7c30] text-white font-bold px-3 py-1 rounded-full">${isHi ? 'Undo (वापस लाएं)' : 'Undo'}</button>
  `;
  document.body.appendChild(toast);
  setTimeout(() => { if (toast.parentElement) toast.remove(); }, 6000);
}

async function restoreDeletedProduct(id) {
  if (!isOwner) return;
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  const { data, error } = await supabaseClient
    .from('products')
    .update({ deleted_at: null })
    .eq('id', id)
    .select()
    .single();

  if (error || !data) {
    alertBox(isHi ? 'प्रोडक्ट वापस लाने में त्रुटि!' : 'Error restoring product!');
    return;
  }

  deletedProductsList = deletedProductsList.filter(p => p.id != id);
  if (!productsList.some(p => p.id == id)) {
    productsList.unshift(data);
  }
  if ($('dashProdCountBadge')) $('dashProdCountBadge').innerText = productsList.length;
  if ($('profileTotalProdCount')) $('profileTotalProdCount').innerText = productsList.length;
  if ($('dashDeletedCountBadge')) $('dashDeletedCountBadge').innerText = deletedProductsList.length;
  renderCatalogueProducts(_cat);
  renderGroupsAndCategories();
  updateSlideshowWithProducts();
  alertBox(isHi ? 'प्रोडक्ट पुनः लाइव हो गया!' : 'Product restored to catalogue!');
  if ($('uiModal') && !$('uiModal').classList.contains('hidden')) {
    openDeletedProductsModal();
  }
}

async function permanentlyDeleteProduct(id) {
  if (!isOwner) return;
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  if (!confirm(isHi ? 'क्या आप इसे हमेशा के लिए हटाना चाहते हैं?' : 'Delete permanently? This cannot be undone.')) return;

  const { error } = await supabaseClient.from('products').delete().eq('id', id);
  if (error) {
    alertBox(isHi ? 'स्थायी रूप से हटाने में त्रुटि!' : 'Error deleting permanently!');
    return;
  }
  deletedProductsList = deletedProductsList.filter(p => p.id != id);
  if ($('dashDeletedCountBadge')) $('dashDeletedCountBadge').innerText = deletedProductsList.length;
  alertBox(isHi ? 'हमेशा के लिए हटाया गया!' : 'Deleted permanently!');
  openDeletedProductsModal();
}

async function openDeletedProductsModal() {
  if (!isOwner) return alertBox('Only store owner can view deleted products.');
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  deletedProductsList = await fetchDeletedProductsSafe(currentStoreId);
  if ($('dashDeletedCountBadge')) $('dashDeletedCountBadge').innerText = deletedProductsList.length;

  modal(`
    <h3 class="font-bold text-base text-slate-800">${isHi ? 'हटाए गए प्रोडक्ट्स (Recycle Bin)' : 'Deleted Products'}</h3>
    <div class="max-h-80 overflow-y-auto space-y-2.5 pt-1">
      ${deletedProductsList.length ? deletedProductsList.map(p => `
        <div class="flex items-center gap-3 bg-slate-50 border border-slate-200 p-2.5 rounded-xl">
          <img src="${q(pimg(p))}" class="w-12 h-12 rounded-lg object-cover flex-shrink-0 border border-slate-200">
          <div class="flex-1 min-w-0">
            <p class="text-xs font-bold text-slate-800 truncate">${q(p.name)}</p>
            <p class="text-[11px] font-bold text-amber-700">${q(p.price)} ${p.category ? '• ' + q(p.category) : ''}</p>
          </div>
          <div class="flex flex-col gap-1 flex-shrink-0">
            <button type="button" onclick="restoreDeletedProduct(${p.id})" class="bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg">${isHi ? 'पुनः लाइव करें' : 'Redeploy'}</button>
            <button type="button" onclick="permanentlyDeleteProduct(${p.id})" class="bg-rose-500 hover:bg-rose-600 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg">${isHi ? 'स्थायी हटाएं' : 'Delete Forever'}</button>
          </div>
        </div>
      `).join('') : `<p class="text-xs text-slate-400 text-center py-6">${isHi ? 'कोई हटाया गया प्रोडक्ट नहीं है।' : 'No deleted products.'}</p>`}
    </div>
  `);
}

/* ==========================================
   11. DYNAMIC CATEGORIES & PRODUCT RENDERING
========================================== */
function renderCatalogueCategories() {
  const bar = $('catalogueCategoriesBar');
  if (!bar) return;

  const totalCount = productsList.length;
  if ($('catTotalBadge')) {
    $('catTotalBadge').innerText = _cat ? `Category: ${_cat}` : `All (${totalCount})`;
  }

  const isAllActive = !_cat;
  const allChip = `<button onclick="renderCatalogueProducts(null)" class="px-3.5 py-1.5 rounded-full text-xs font-bold transition flex items-center space-x-1.5 shadow-sm ${isAllActive ? 'bg-[#d4af37] text-white' : 'bg-slate-100 text-slate-700 hover:bg-amber-50 border border-slate-200'}">
    <span>All</span>
    <span class="text-[10px] opacity-80">${totalCount}</span>
  </button>`;

  const uniqueCatNames = [...new Set(categoriesList.map(c => c.name).filter(Boolean))];

  const catChips = uniqueCatNames.map(catName => {
    const count = productsList.filter(p => p.category === catName).length;
    const active = _cat === catName;
    return `<button onclick="renderCatalogueProducts(${jsq(catName)})" class="px-3.5 py-1.5 rounded-full text-xs font-bold transition flex items-center space-x-1.5 shadow-sm ${active ? 'bg-[#d4af37] text-white' : 'bg-slate-100 text-slate-700 hover:bg-amber-50 border border-slate-200'}">
      <span>${q(catName)}</span>
      <span class="text-[10px] opacity-80">${count}</span>
    </button>`;
  }).join('');

  bar.innerHTML = allChip + catChips;
}

  
function cardStepQty(id, delta) {
  const item = cart.find(x => x.id == id);
  const current = item ? item.q : 0;
  const next = Math.max(0, current + delta);

  if (next === 0) {
    cart = cart.filter(x => x.id != id);
    saveCart();
    renderCatalogueProducts(_cat, ($('clientProductSearchInput')?.value || '').trim());
    alertBox('Removed from Cart');
    return;
  }

  if (item) item.q = next;
  else cart.push({ id, q: next });

  saveCart();
  renderCatalogueProducts(_cat, ($('clientProductSearchInput')?.value || '').trim());
  alertBox(`Cart updated: Qty ${next}`);
}

function renderCatalogueProducts(cat = null, qs = '') {
  _cat = cat;
  renderCatalogueCategories();

  const area = $('catalogueProductsArea');
  if (!area) return;
  const v = S.extra.view;

  const list = productsList.filter(p => {
    const matchCat = (!cat || p.category === cat);
    const matchSearch = (!qs || (p.name + ' ' + (p.category || '') + ' ' + pcode(p)).toLowerCase().includes(qs));
    return matchCat && matchSearch;
  });

  area.className = 'w-full grid grid-cols-2 gap-3 pb-6';

  if (!list.length) {
    area.innerHTML = `<div class="col-span-full flex flex-col items-center justify-center py-12 text-center space-y-2">
      <div class="w-14 h-14 bg-slate-200 text-slate-400 rounded-full flex items-center justify-center text-lg shadow-inner">
        <i class="fa-solid fa-box-open"></i>
      </div>
      <p class="text-xs font-bold text-slate-500 uppercase tracking-wider">No products found</p>
    </div>`;
    return;
  }

  area.innerHTML = list.map(p => {
    const inCartQty = cart.find(x => x.id == p.id)?.q || 0;
    return `
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
      <div class="relative">
        <img src="${q(pimg(p))}" onclick="openImg(this.src)" class="w-full aspect-square object-cover cursor-zoom-in">
        ${v.code ? `<span class="absolute top-2 left-2 bg-white/90 text-[10px] font-bold px-2 py-0.5 rounded shadow-sm">${q(pcode(p))}</span>` : ''}
      </div>
      <div class="p-2.5 flex flex-col gap-1.5 flex-1">
        <h4 onclick="openProduct(${p.id})" class="text-xs sm:text-sm font-bold text-slate-800 cursor-pointer line-clamp-1 hover:text-amber-700">${q(p.name)}</h4>
        <div class="flex flex-wrap gap-1">
          ${v.category && p.category ? `<span class="text-[10px] w-max bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-full">${q(p.category)}</span>` : ''}
          ${p.group_name ? `<span class="text-[10px] w-max bg-[#5c1d24]/10 text-[#5c1d24] font-bold px-2 py-0.5 rounded-full">${q(p.group_name)}</span>` : ''}
        </div>
        ${v.price ? `<p class="text-sm font-extrabold text-amber-700">${q(p.price)}</p>` : ''}
        ${(v.weight && (p.weight || p.size)) ? `<p class="text-[11px] text-slate-500">${p.weight ? q(p.weight) + 'g' : ''}${p.purity ? ' • ' + q(p.purity) : ''}${p.size ? (p.weight ? ' • ' : '') + q(p.size) : ''}</p>` : ''}
        <div class="flex flex-wrap items-center gap-1 mt-auto pt-1">
          <button onclick="cardStepQty(${p.id}, -1)" class="w-7 h-7 border border-slate-300 hover:bg-slate-100 rounded-lg text-xs font-bold flex-shrink-0" title="Decrease Qty">−</button>
          <button onclick="cardStepQty(${p.id}, 1)" class="flex-1 border border-slate-300 hover:bg-slate-100 rounded-lg py-1.5 text-[11px] font-bold flex items-center justify-center space-x-1">
            <i class="fa-solid fa-cart-plus"></i><span>${inCartQty > 0 ? 'Add (' + inCartQty + ')' : 'Add'}</span>
          </button>
          <button onclick="cardStepQty(${p.id}, 1)" class="w-7 h-7 border border-slate-300 hover:bg-slate-100 rounded-lg text-xs font-bold flex-shrink-0" title="Increase Qty">+</button>
          <button onclick="shareSheet('p',${p.id})" class="border border-slate-300 hover:bg-slate-100 rounded-lg px-2 py-1.5 text-xs flex-shrink-0" title="Share / Copy">
            <i class="fa-solid fa-share-nodes"></i>
          </button>
          ${isOwner ? `<button onclick="if(confirm('Delete product?'))deleteProductFromSupabase(${p.id})" class="border border-rose-200 text-rose-500 rounded-lg px-2 py-1.5 text-xs flex-shrink-0"><i class="fa-solid fa-trash-can"></i></button>` : ''}
        </div>
      </div>
    </div>`;
  }).join('');
}


/* ==========================================
   12. GROUPS & CATEGORIES CRUD
========================================== */
function openNewGroupModal() {
  closeModals();
  if ($('modalOverlay')) $('modalOverlay').classList.remove('hidden');
  if ($('groupModal')) $('groupModal').classList.remove('hidden');
}

function openNewCategoryModal() {
  closeModals();
  if ($('modalOverlay')) $('modalOverlay').classList.remove('hidden');
  if ($('categoryModal')) $('categoryModal').classList.remove('hidden');
}

function closeModals() {
  if ($('modalOverlay')) $('modalOverlay').classList.add('hidden');
  if ($('modalOverlay')) $('modalOverlay').classList.remove('auth-open', 'auth-locked');
  ['groupModal', 'categoryModal', 'authModal', 'shareModal', 'logoutConfirmModal'].forEach(id => {
    const el = $(id);
    if (el) el.classList.add('hidden');
  });
}

function usesLocalCatalogLists() {
  return !/^\d+$/.test(String(currentStoreId ?? ''));
}

function nameTaken(list, name) {
  const key = name.trim().toLowerCase();
  return list.some(item => String(item.name || '').trim().toLowerCase() === key);
}

async function persistLocalList(key, list) {
  S.extra[key] = list.map(item => ({ id: item.id, name: item.name }));
  const { error } = await supabaseClient
    .from('store_settings')
    .update({ extra: JSON.stringify(S.extra) })
    .eq('id', String(currentStoreId));
  return error;
}

let catalogSaveBusy = false;

async function saveNewGroup() {
  if (catalogSaveBusy) return;
  const input = $('newGroupNameInput');
  const name = (input?.value || '').trim();
  if (!name) return alertBox('Please enter a group name');
  if (!isOwner) return alertBox('Only the store owner can add groups.');
  if (nameTaken(groupsList, name)) return alertBox('Group already exists!');

  const numStoreId = numericStoreId(currentStoreId);
  catalogSaveBusy = true;
  try {
    if (usesLocalCatalogLists()) {
      const next = groupsList.concat([{ id: 'g_' + Date.now(), name, store_id: numStoreId }]);
      const error = await persistLocalList('groups', next);
      if (error) {
        console.error('Group persist error:', error);
        return alertBox('Group save error: ' + (error.message || 'Check Supabase extra column'));
      }
      groupsList = next;
    } else {
      const { data, error } = await supabaseClient
        .from('groups')
        .insert([{ name, store_id: numStoreId, store_ref_id: currentStoreRefId() }])
        .select()
        .single();
      if (error) {
        console.error('Group insert error:', error);
        return alertBox(error.code === '23505' ? 'Group already exists!' : ('Group error: ' + error.message));
      }
      groupsList.push(data);
    }

    input.value = '';
    renderGroupsAndCategories();
    closeModals();
    alertBox('Group Added!');
  } finally {
    catalogSaveBusy = false;
  }
}

async function saveNewCategory() {
  if (catalogSaveBusy) return;
  const input = $('newCategoryNameInput');
  const name = (input?.value || '').trim();
  if (!name) return alertBox('Please enter a category name');
  if (!isOwner) return alertBox('Only the store owner can add categories.');
  if (nameTaken(categoriesList, name)) return alertBox('A category with this name already exists.');

  const numStoreId = numericStoreId(currentStoreId);
  catalogSaveBusy = true;
  try {
    if (usesLocalCatalogLists()) {
      const next = categoriesList.concat([{ id: 'c_' + Date.now(), name, store_id: numStoreId }]);
      const error = await persistLocalList('categories', next);
      if (error) {
        console.error(error);
        return alertBox('Could not add category: ' + (error.message || 'unknown error'));
      }
      categoriesList = next;
    } else {
      const { data, error } = await supabaseClient
        .from('categories')
        .insert([{ name, store_id: numStoreId, store_ref_id: currentStoreRefId() }])
        .select()
        .single();
      if (error) {
        console.error(error);
        const duplicate = error.code === '23505';
        return alertBox(duplicate ? 'A category with this name already exists.' : ('Could not add category: ' + error.message));
      }
      categoriesList.push(data);
    }

    input.value = '';
    renderGroupsAndCategories();
    renderSizeAndUnitDropdowns();
    renderProductTypeDropdown();
    onProductTypeChange();
    renderCatalogueCategories();
    closeModals();
    alertBox('Category Added!');
  } finally {
    catalogSaveBusy = false;
  }
}

function renderGroupsAndCategories() {
  const groupContainer = $('groupsListContainer');
  if (groupContainer) {
    if ($('groupCountBadge')) $('groupCountBadge').innerText = `${groupsList.length} groups`;
    if (groupsList.length === 0) {
      groupContainer.innerHTML = `<div class="bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm"><p class="text-xs text-slate-400">No groups created yet. Click <b>+ Group</b> to add your first group.</p></div>`;
    } else {
      groupContainer.innerHTML = groupsList.map(g => `
        <div class="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-sm">
          <div class="flex items-center space-x-3">
            <div class="w-10 h-10 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-600 font-bold text-xs"><i class="fa-solid fa-folder"></i></div>
            <h4 class="text-xs font-bold text-slate-800">${q(g.name)}</h4>
          </div>
          <button onclick="deleteGroup(${jsq(g.id)})" class="text-rose-400 hover:text-rose-600 p-2"><i class="fa-solid fa-trash-can"></i></button>
        </div>`).join('');
    }
  }

  const catContainer = $('categoriesListContainer');
  if (catContainer) {
    if ($('categoryCountBadge')) $('categoryCountBadge').innerText = `${categoriesList.length} categories`;
    if (categoriesList.length === 0) {
      catContainer.innerHTML = `<div class="bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm"><p class="text-xs text-slate-400">No categories created yet. Click <b>+ Category</b> to add your first category.</p></div>`;
    } else {
      catContainer.innerHTML = categoriesList.map(c => {
        const count = productsList.filter(p => p.category === c.name).length;
        return `
        <div class="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between shadow-sm">
          <div class="flex items-center space-x-3">
            <div class="w-10 h-10 bg-sky-50 rounded-lg flex items-center justify-center text-sky-500 font-bold text-xs"><i class="fa-solid fa-tags"></i></div>
            <div>
              <h4 class="text-xs font-bold text-slate-800">${q(c.name)}</h4>
              <span class="text-[10px] text-slate-400">${count} products</span>
            </div>
          </div>
          <button onclick="deleteCategory(${jsq(c.id)})" class="text-rose-400 hover:text-rose-600 p-2"><i class="fa-solid fa-trash-can"></i></button>
        </div>`;
      }).join('');
    }
  }

  const select = $('productCategorySelect');
  if (select) {
    const prev = select.value;
    const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
    select.innerHTML = `<option value="" disabled ${!prev ? 'selected' : ''}>${isHi ? 'श्रेणी चुनें' : 'Select category'}</option>` +
      categoriesList.map(c => `<option value="${q(c.name)}" ${prev === c.name ? 'selected' : ''}>${q(c.name)}</option>`).join('') +
      (isOwner ? `<option value="__ADD_NEW__">${isHi ? '+ नई श्रेणी जोड़ें' : '+ Add New Category'}</option>` : '');
  }

  const groupSelect = $('productGroupSelect');
  if (groupSelect) {
    const prevG = groupSelect.value;
    const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
    groupSelect.innerHTML = `<option value="">${isHi ? 'ग्रुप चुनें (वैकल्पिक)' : 'Select group (optional)'}</option>` +
      groupsList.map(g => `<option value="${q(g.name)}" ${prevG === g.name ? 'selected' : ''}>${q(g.name)}</option>`).join('') +
      (isOwner ? `<option value="__ADD_NEW__">${isHi ? '+ नया ग्रुप जोड़ें' : '+ Add New Group'}</option>` : '');
  }
}

function renderSizeAndUnitDropdowns() {
  const sizes = Array.isArray(S.extra?.sizes) && S.extra.sizes.length ? S.extra.sizes : DEF.sizes;
  const units = Array.isArray(S.extra?.units) && S.extra.units.length ? S.extra.units : DEF.units;
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';

  const sizeEl = $('prodSize');
  if (sizeEl) {
    const prev = sizeEl.value;
    sizeEl.innerHTML = `<option value="">${isHi ? 'साइज़ चुनें' : 'Select Size'}</option>` +
      sizes.map(s => `<option value="${q(s)}" ${prev === s ? 'selected' : ''}>${q(s)}</option>`).join('') +
      (isOwner ? `<option value="__ADD_NEW__">${isHi ? '+ नया साइज़ जोड़ें' : '+ Add New Size'}</option>` : '');
  }

  const unitEl = $('prodUnitSelect');
  if (unitEl) {
    const prevU = unitEl.value;
    unitEl.innerHTML = `<option value="">${isHi ? 'इकाई' : 'Unit'}</option>` +
      units.map(u => `<option value="${q(u)}" ${prevU === u ? 'selected' : ''}>${q(u)}</option>`).join('') +
      (isOwner ? `<option value="__ADD_NEW__">${isHi ? '+ नई इकाई जोड़ें' : '+ Add New Unit'}</option>` : '');
  }

  if ($('ownerAddSizeBtn')) $('ownerAddSizeBtn').classList.toggle('hidden', !isOwner);
  if ($('ownerAddUnitBtn')) $('ownerAddUnitBtn').classList.toggle('hidden', !isOwner);
  if ($('ownerAddTypeBtn')) $('ownerAddTypeBtn').classList.toggle('hidden', !isOwner);
}

function renderProductTypeDropdown() {
  const types = Array.isArray(S.extra?.productTypes) && S.extra.productTypes.length ? S.extra.productTypes : DEF.productTypes;
  const el = $('prodMetalType');
  if (!el) return;
  const prev = el.value || 'general';
  const isHi = (localStorage.getItem('ubc_lang') || 'en') === 'hi';
  el.innerHTML = types.map(t => {
    const lower = String(t).toLowerCase();
    const val = lower.includes('general') ? 'general' : lower;
    return `<option value="${q(val)}" ${prev === val ? 'selected' : ''}>${q(t)}</option>`;
  }).join('') + (isOwner ? `<option value="__ADD_NEW__">${isHi ? '+ नया प्रकार जोड़ें' : '+ Add New Type'}</option>` : '');
}

function openAddProductTypeModal() {
  if (!isOwner) return alertBox('Only owner can add product types.');
  const types = Array.isArray(S.extra?.productTypes) && S.extra.productTypes.length ? S.extra.productTypes : [...DEF.productTypes];
  modal(`
    <h3 class="font-bold text-base">Manage Product Types</h3>
    <div class="flex gap-2">
      <input id="newCustomTypeInput" placeholder="e.g. Diamond, Watch, Saree" class="${INP}">
      <button type="button" onclick="saveCustomProductType()" class="bg-[#b89342] text-white font-bold px-4 rounded-xl text-xs">Add</button>
    </div>
    <div class="max-h-48 overflow-y-auto space-y-1.5 pt-2">
      ${types.map((t, idx) => `
        <div class="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded-lg text-xs">
          <span class="font-semibold">${q(t)}</span>
          ${idx > 2 ? `<button type="button" onclick="deleteCustomProductType(${idx})" class="text-rose-600 font-bold"><i class="fa-solid fa-trash"></i></button>` : '<span class="text-[10px] text-slate-400">Default</span>'}
        </div>
      `).join('')}
    </div>
  `);
}

async function saveCustomProductType() {
  const val = ($('newCustomTypeInput')?.value || '').trim();
  if (!val) return alertBox('Enter a product type.');
  const list = Array.isArray(S.extra?.productTypes) && S.extra.productTypes.length ? [...S.extra.productTypes] : [...DEF.productTypes];
  if (!list.some(x => x.toLowerCase() === val.toLowerCase())) list.push(val);
  S.extra.productTypes = list;
  await saveExtra();
  renderProductTypeDropdown();
  if ($('prodMetalType')) {
    $('prodMetalType').value = val.toLowerCase();
    onProductTypeChange();
  }
  closeUI();
  alertBox('Product Type added!');
}

async function deleteCustomProductType(idx) {
  const list = Array.isArray(S.extra?.productTypes) && S.extra.productTypes.length ? [...S.extra.productTypes] : [...DEF.productTypes];
  if (idx <= 2) return;
  list.splice(idx, 1);
  S.extra.productTypes = list;
  await saveExtra();
  renderProductTypeDropdown();
  openAddProductTypeModal();
}

function onProductTypeChange() {
  const el = $('prodMetalType');
  if (el && el.value === '__ADD_NEW__') {
    el.value = 'general';
    openAddProductTypeModal();
  }
  const type = el?.value || 'general';
  const isGold = type === 'gold';
  if ($('prodPurityWrap')) $('prodPurityWrap').classList.toggle('hidden', !isGold);
  if ($('prodWeightWrap')) $('prodWeightWrap').classList.toggle('hidden', !isGold);

  const priceEl = $('prodAutoPrice');
  const priceWrap = $('prodPriceWrap');
  if (priceWrap) {
    priceWrap.classList.toggle('col-span-2', !isGold);
  }
  if (priceEl) {
    priceEl.readOnly = isGold;
    if (isGold) {
      if ($('prodPriceLabel')) $('prodPriceLabel').textContent = 'G. PRICE(₹) *';
      autoCalculateProductPrice();
    } else {
      if ($('prodPriceLabel')) $('prodPriceLabel').textContent = 'PRICE(₹) *';
      if (priceEl.value === '₹0') priceEl.value = '';
    }
  }
}

function openAddSizeModal() {
  if (!isOwner) return alertBox('Only owner can add sizes.');
  const sizes = Array.isArray(S.extra?.sizes) ? S.extra.sizes : [...DEF.sizes];
  modal(`
    <h3 class="font-bold text-base">Manage Sizes</h3>
    <div class="flex gap-2">
      <input id="newCustomSizeInput" placeholder="e.g. 2.4, 18 inch, 20 cm" class="${INP}">
      <button type="button" onclick="saveCustomSize()" class="bg-[#b89342] text-white font-bold px-4 rounded-xl text-xs">Add</button>
    </div>
    <div class="max-h-48 overflow-y-auto space-y-1.5 pt-2">
      ${sizes.map((s, idx) => `
        <div class="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded-lg text-xs">
          <span class="font-semibold">${q(s)}</span>
          <button type="button" onclick="deleteCustomSize(${idx})" class="text-rose-600 font-bold"><i class="fa-solid fa-trash"></i></button>
        </div>
      `).join('')}
    </div>
  `);
}

async function saveCustomSize() {
  const val = ($('newCustomSizeInput')?.value || '').trim();
  if (!val) return alertBox('Enter a size.');
  const list = Array.isArray(S.extra?.sizes) ? [...S.extra.sizes] : [...DEF.sizes];
  if (!list.includes(val)) list.push(val);
  S.extra.sizes = list;
  await saveExtra();
  renderSizeAndUnitDropdowns();
  if ($('prodSize')) $('prodSize').value = val;
  closeUI();
  alertBox('Size added!');
}

async function deleteCustomSize(idx) {
  const list = Array.isArray(S.extra?.sizes) ? [...S.extra.sizes] : [...DEF.sizes];
  list.splice(idx, 1);
  S.extra.sizes = list;
  await saveExtra();
  renderSizeAndUnitDropdowns();
  openAddSizeModal();
}

function openAddUnitModal() {
  if (!isOwner) return alertBox('Only owner can add units.');
  const units = Array.isArray(S.extra?.units) ? S.extra.units : [...DEF.units];
  modal(`
    <h3 class="font-bold text-base">Manage Units (Short Forms)</h3>
    <div class="flex gap-2">
      <input id="newCustomUnitInput" placeholder="e.g. cm, m, kg, ft, pc" class="${INP}">
      <button type="button" onclick="saveCustomUnit()" class="bg-[#b89342] text-white font-bold px-4 rounded-xl text-xs">Add</button>
    </div>
    <div class="max-h-48 overflow-y-auto space-y-1.5 pt-2">
      ${units.map((u, idx) => `
        <div class="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded-lg text-xs">
          <span class="font-semibold">${q(u)}</span>
          <button type="button" onclick="deleteCustomUnit(${idx})" class="text-rose-600 font-bold"><i class="fa-solid fa-trash"></i></button>
        </div>
      `).join('')}
    </div>
  `);
}

async function saveCustomUnit() {
  const val = ($('newCustomUnitInput')?.value || '').trim();
  if (!val) return alertBox('Enter a unit short form.');
  const list = Array.isArray(S.extra?.units) ? [...S.extra.units] : [...DEF.units];
  if (!list.includes(val)) list.push(val);
  S.extra.units = list;
  await saveExtra();
  renderSizeAndUnitDropdowns();
  if ($('prodUnitSelect')) $('prodUnitSelect').value = val;
  closeUI();
  alertBox('Unit added!');
}

async function deleteCustomUnit(idx) {
  const list = Array.isArray(S.extra?.units) ? [...S.extra.units] : [...DEF.units];
  list.splice(idx, 1);
  S.extra.units = list;
  await saveExtra();
  renderSizeAndUnitDropdowns();
  openAddUnitModal();
}

function openQuickAddCategoryModal() {
  if (!isOwner) return alertBox('Only store owner can manage categories.');
  modal(`
    <h3 class="font-bold text-base">Add / Manage Categories</h3>
    <div class="flex gap-2">
      <input id="quickCatNameInput" placeholder="Enter category name" class="${INP}">
      <button type="button" onclick="saveQuickCategory()" class="bg-[#b89342] text-white font-bold px-4 rounded-xl text-xs">Save</button>
    </div>
    <div class="max-h-48 overflow-y-auto space-y-1.5 pt-2">
      ${categoriesList.length ? categoriesList.map(c => `
        <div class="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded-lg text-xs">
          <span class="font-semibold">${q(c.name)}</span>
          <button type="button" onclick="deleteCategory(${jsq(c.id)}).then(() => openQuickAddCategoryModal())" class="text-rose-600 font-bold"><i class="fa-solid fa-trash"></i></button>
        </div>
      `).join('') : '<p class="text-xs text-slate-400">No categories yet.</p>'}
    </div>
  `);
}

async function saveQuickCategory() {
  const name = ($('quickCatNameInput')?.value || '').trim();
  if (!name) return alertBox('Please enter category name.');
  if (nameTaken(categoriesList, name)) return alertBox('Category already exists.');
  const numStoreId = numericStoreId(currentStoreId);

  if (usesLocalCatalogLists()) {
    const next = categoriesList.concat([{ id: 'c_' + Date.now(), name, store_id: numStoreId }]);
    const error = await persistLocalList('categories', next);
    if (error) return alertBox('Error saving category: ' + error.message);
    categoriesList = next;
  } else {
    const { data, error } = await supabaseClient
      .from('categories')
      .insert([{ name, store_id: numStoreId, store_ref_id: currentStoreRefId() }])
      .select()
      .single();
    if (error) return alertBox('Error saving category: ' + error.message);
    categoriesList.push(data);
  }
  renderGroupsAndCategories();
  renderCatalogueCategories();
  if ($('productCategorySelect')) $('productCategorySelect').value = name;
  closeUI();
  alertBox('Category Saved!');
}

function openQuickAddGroupModal() {
  if (!isOwner) return alertBox('Only store owner can manage groups.');
  modal(`
    <h3 class="font-bold text-base">Add / Manage Groups</h3>
    <div class="flex gap-2">
      <input id="quickGroupNameInput" placeholder="Enter group name" class="${INP}">
      <button type="button" onclick="saveQuickGroup()" class="bg-[#b89342] text-white font-bold px-4 rounded-xl text-xs">Save</button>
    </div>
    <div class="max-h-48 overflow-y-auto space-y-1.5 pt-2">
      ${groupsList.length ? groupsList.map(g => `
        <div class="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded-lg text-xs">
          <span class="font-semibold">${q(g.name)}</span>
          <button type="button" onclick="deleteGroup(${jsq(g.id)}).then(() => openQuickAddGroupModal())" class="text-rose-600 font-bold"><i class="fa-solid fa-trash"></i></button>
        </div>
      `).join('') : '<p class="text-xs text-slate-400">No groups yet.</p>'}
    </div>
  `);
}

async function saveQuickGroup() {
  const name = ($('quickGroupNameInput')?.value || '').trim();
  if (!name) return alertBox('Please enter group name.');
  if (nameTaken(groupsList, name)) return alertBox('Group already exists.');
  const numStoreId = numericStoreId(currentStoreId);

  if (usesLocalCatalogLists()) {
    const next = groupsList.concat([{ id: 'g_' + Date.now(), name, store_id: numStoreId }]);
    const error = await persistLocalList('groups', next);
    if (error) return alertBox('Error saving group: ' + error.message);
    groupsList = next;
  } else {
    const { data, error } = await supabaseClient
      .from('groups')
      .insert([{ name, store_id: numStoreId, store_ref_id: currentStoreRefId() }])
      .select()
      .single();
    if (error) return alertBox('Error saving group: ' + error.message);
    groupsList.push(data);
  }
  renderGroupsAndCategories();
  if ($('productGroupSelect')) $('productGroupSelect').value = name;
  closeUI();
  alertBox('Group Saved!');
}

async function deleteGroup(id) {
  if (usesLocalCatalogLists()) {
    const next = groupsList.filter(g => String(g.id) !== String(id));
    const error = await persistLocalList('groups', next);
    if (error) return alertBox('Could not delete group: ' + (error.message || 'unknown error'));
    groupsList = next;
  } else {
    await supabaseClient.from('groups').delete().eq('id', id);
    groupsList = groupsList.filter(g => String(g.id) !== String(id));
  }
  renderGroupsAndCategories();
}

async function deleteCategory(id) {
  if (usesLocalCatalogLists()) {
    const next = categoriesList.filter(c => String(c.id) !== String(id));
    const error = await persistLocalList('categories', next);
    if (error) return alertBox('Could not delete category: ' + (error.message || 'unknown error'));
    categoriesList = next;
  } else {
    await supabaseClient.from('categories').delete().eq('id', id);
    categoriesList = categoriesList.filter(c => String(c.id) !== String(id));
  }
  renderGroupsAndCategories();
  renderCatalogueCategories();
}

/* ==========================================
   13. METAL RATES & AUTO PRICE CALCULATION
========================================== */
function recalculateMetalRates() {
  const goldBase = parseFloat($('baseGoldRateInput')?.value) || 0;
  const silverBase = parseFloat($('baseSilverRateInput')?.value) || 0;

  if ($('dashGoldRate')) $('dashGoldRate').innerHTML = `₹${goldBase.toLocaleString('en-IN')}<span class="text-[10px] text-slate-500">/10g</span>`;
  if ($('dashSilverRate')) $('dashSilverRate').innerHTML = `₹${silverBase.toLocaleString('en-IN')}<span class="text-[10px] text-slate-500">/kg</span>`;
  if ($('catGoldDisplay')) $('catGoldDisplay').innerText = `₹${goldBase.toLocaleString('en-IN')}/10g`;
  if ($('catSilverDisplay')) $('catSilverDisplay').innerText = `₹${silverBase.toLocaleString('en-IN')}/kg`;

  autoCalculateProductPrice();
  if ($('purBox')) buildRates();
}

async function saveMetalRates() {
  if (!isOwner) return;
  const goldBase = parseFloat($('baseGoldRateInput')?.value) || 0;
  const silverBase = parseFloat($('baseSilverRateInput')?.value) || 0;

  const { error } = await supabaseClient
    .from('store_settings')
    .update({ gold_rate_24k: goldBase, silver_rate_kg: silverBase, extra: JSON.stringify(S.extra) })
    .eq('id', String(currentStoreId));

  if (error) {
    alertBox('Error saving rates!');
    return;
  }
  recalculateMetalRates();
  applyExtra();
  switchScreen('dashboardScreen');
  alertBox('Metal Rates Updated!');
}

function autoCalculateProductPrice() {
  if (!$('prodMetalType') || !$('prodAutoPrice')) return;
  const metalType = $('prodMetalType').value;
  const purity = $('prodPurity')?.value || '22K';
  const weight = parseFloat($('prodWeight')?.value) || 0;

  let price = 0;
  if (metalType === 'gold') {
    const goldBase = parseFloat($('baseGoldRateInput')?.value) || 0;
    const purityFactor = (S.extra?.gold?.[purity] || 91.67) / 100;
    price = Math.round((goldBase / 10) * purityFactor * weight);
  } else {
    const silverBase = parseFloat($('baseSilverRateInput')?.value) || 0;
    price = Math.round((silverBase / 1000) * weight);
  }
  $('prodAutoPrice').value = '₹' + price.toLocaleString('en-IN');
}

/* ==========================================
   14. EXCEL LEDGER & FINANCIAL CALCULATOR
========================================== */
function renderLedgerRowUI(entry, rowCount) {
  const tbody = $('ledgerTableBody');
  if (!tbody) return;
  const tr = document.createElement('tr');
  tr.className = 'border-b border-slate-200 hover:bg-amber-50/40';
  tr.innerHTML = `
    <td class="p-2 text-center text-slate-500 border-r border-slate-200 row-index">${rowCount}</td>
    <td class="p-2 border-r border-slate-200"><input type="date" value="${q(entry.entry_date || '')}" onchange="updateLedgerEntry(${entry.id}, this)" class="w-full bg-transparent border-none text-xs focus:outline-none date-input"></td>
    <td class="p-2 border-r border-slate-200"><input type="text" value="${q(entry.particulars)}" onchange="updateLedgerEntry(${entry.id}, this)" class="w-full bg-transparent border-none text-xs focus:outline-none part-input" placeholder="Item/Name"></td>
    <td class="p-2 border-r border-slate-200"><input type="number" value="${q(entry.debit || '')}" oninput="calculateLedgerTotals()" onchange="updateLedgerEntry(${entry.id}, this)" class="w-full bg-transparent border-none text-xs focus:outline-none debit-input text-rose-600 font-semibold"></td>
    <td class="p-2 border-r border-slate-200"><input type="number" value="${q(entry.credit || '')}" oninput="calculateLedgerTotals()" onchange="updateLedgerEntry(${entry.id}, this)" class="w-full bg-transparent border-none text-xs focus:outline-none credit-input font-bold text-emerald-600"></td>
    <td class="p-2 text-center"><button onclick="deleteLedgerRow(${entry.id}, this)" class="text-rose-500 hover:text-rose-700"><i class="fa-solid fa-trash-can"></i></button></td>`;
  tbody.appendChild(tr);
}

async function addNewLedgerRow() {
  const numStoreId = numericStoreId(currentStoreId);
  const today = new Date().toISOString().split('T')[0];
  const { data, error } = await supabaseClient
    .from('ledger_entries')
    .insert([{ store_id: numStoreId, store_ref_id: currentStoreRefId(), entry_date: today, particulars: '', debit: 0, credit: 0 }])
    .select()
    .single();

  if (error) return alertBox('Error adding row!');

  const tbody = $('ledgerTableBody');
  if (tbody) {
    renderLedgerRowUI(data, tbody.rows.length + 1);
    calculateLedgerTotals();
  }
}

async function updateLedgerEntry(id, inputEl) {
  const tr = inputEl.closest('tr');
  if (!tr) return;
  const entry_date = tr.querySelector('.date-input').value;
  const particulars = tr.querySelector('.part-input').value;
  const debit = parseFloat(tr.querySelector('.debit-input').value) || 0;
  const credit = parseFloat(tr.querySelector('.credit-input').value) || 0;

  await supabaseClient
    .from('ledger_entries')
    .update({ entry_date, particulars, debit, credit })
    .eq('id', id);
}

async function deleteLedgerRow(id, btn) {
  await supabaseClient.from('ledger_entries').delete().eq('id', id);
  const tr = btn.closest('tr');
  if (tr) tr.remove();
  const rows = document.querySelectorAll('#ledgerTableBody tr');
  rows.forEach((row, idx) => {
    const indexCell = row.querySelector('.row-index');
    if (indexCell) indexCell.innerText = idx + 1;
  });
  calculateLedgerTotals();
}

function calculateLedgerTotals() {
  const debits = document.querySelectorAll('.debit-input');
  const credits = document.querySelectorAll('.credit-input');

  let totalDebit = 0;
  let totalCredit = 0;

  debits.forEach(input => totalDebit += parseFloat(input.value) || 0);
  credits.forEach(input => totalCredit += parseFloat(input.value) || 0);

  const balance = totalCredit - totalDebit;
  const balanceEl = $('totalLedgerBalance');
  if (balanceEl) {
    balanceEl.innerText = `₹${balance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

function calcAppend(val) {
  calcExpression += val;
  if ($('calcDisplay')) $('calcDisplay').innerText = calcExpression;
}

function calcClear() {
  calcExpression = "";
  if ($('calcDisplay')) $('calcDisplay').innerText = "0";
}

function calcBack() {
  calcExpression = calcExpression.slice(0, -1);
  if ($('calcDisplay')) $('calcDisplay').innerText = calcExpression || "0";
}

function calcCompute() {
  try {
    if (!calcExpression) return;
    const result = Function('"use strict";return (' + calcExpression + ')')();
    if (!Number.isFinite(result)) throw new Error('Invalid math');
    calcExpression = String(result);
    if ($('calcDisplay')) $('calcDisplay').innerText = calcExpression;
  } catch (e) {
    if ($('calcDisplay')) $('calcDisplay').innerText = "Error";
    calcExpression = "";
  }
}

/* ==========================================
   15. LIGHTBOX, CART, PRODUCT DETAILS, QR & SETTINGS
========================================== */
const storeBlock = () => `*${S.name}*\n${S.owner}\n${S.mobile}\n${S.address}`;
const catMsg = () => `*Visit our catalogue to see the latest products.*\n\n${catLink()}\n\n${storeBlock()}`;

const inqMsg = p => `Hello ${S.name},\n\nI'm interested in this product:\n\n*${p.category || 'Product'}*\nCode: ${pcode(p)}\nName: ${p.name}\n${p.size ? 'Size: ' + p.size + '\n' : ''}Weight: ${p.weight}g\nPrice: ${p.price}\n\nLink: ${prodLink(p.id)}\n\nPlease provide more details.`;

function modal(html) {
  let m = $('uiModal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'uiModal';
    m.className = 'fixed inset-0 bg-black/50 z-[90] flex items-end sm:items-center justify-center hidden';
    m.onclick = e => { if (e.target === m) closeUI(); };
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 max-h-[85vh] overflow-y-auto">${html}</div>`;
  m.classList.remove('hidden');
}

const closeUI = () => $('uiModal') && $('uiModal').classList.add('hidden');

const INP = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs';
const BTN = 'bg-[#d4af37] text-white w-full font-bold py-3 rounded-xl shadow text-xs';

function openImg(src) {
  let l = $('lightbox');
  if (!l) {
    l = document.createElement('div');
    l.id = 'lightbox';
    l.className = 'fixed inset-0 bg-black/90 z-[95] flex items-center justify-center p-4 hidden';
    l.onclick = () => l.classList.add('hidden');
    document.body.appendChild(l);
  }
  l.innerHTML = `<img src="${q(safeUrl(src))}" class="max-w-full max-h-full object-contain">`;
  l.classList.remove('hidden');
}

const prodMsg = p => {
  const qty = (cart.find(c => c.id == p.id)?.q) || 1;
  return `Hello ${S.name},\nI am interested in this product.\nCode: ${pcode(p)}, Name: ${p.name}, Qty: ${qty}, Price: ${p.price}\nLink: ${prodLink(p.id)}`;
};

function shareSheet(t, id) {
  const p = t === 'p' ? productsList.find(x => x.id == id) : null;
  window._sh = {
    text: p ? prodMsg(p) : catMsg(),
    link: p ? prodLink(p.id) : catLink(),
    title: p ? p.name : S.name,
    toOwner: Boolean(p)
  };
  const o = [
    ['fa-brands fa-whatsapp', '#25D366', 'WhatsApp'],
    ['fa-solid fa-link', '#d4af37', 'Copy Link'],
    ['fa-brands fa-telegram', '#229ED9', 'Telegram'],
    ['fa-brands fa-facebook-f', '#1877F2', 'Facebook'],
    ['fa-solid fa-envelope', '#ea4335', 'Email'],
    ['fa-solid fa-ellipsis', '#0f172a', 'More']
  ];
  modal(`
    <div class="flex justify-between items-center">
      <h3 class="font-bold text-sm">Share ${q(window._sh.title)}</h3>
      <button onclick="closeUI()" class="text-slate-400 text-lg">✕</button>
    </div>
    <div class="flex items-center gap-2 bg-slate-100 rounded-xl p-2">
      <input readonly value="${q(window._sh.link)}" class="w-full bg-transparent text-[11px] text-slate-700 focus:outline-none truncate">
      <button onclick="navigator.clipboard.writeText(${jsq(window._sh.link)}).then(()=>alertBox('Link Copied!'))" class="bg-[#d4af37] text-white text-[11px] font-bold px-3 py-1.5 rounded-lg flex-shrink-0">Copy Link</button>
    </div>
    <div class="grid grid-cols-3 gap-4 text-center text-xs pt-2">
      ${o.map((x, i) => `<button onclick="shareTo(${i})"><span class="w-11 h-11 mx-auto rounded-full flex items-center justify-center text-white text-lg" style="background:${x[1]}"><i class="${x[0]}"></i></span><span class="block mt-1 font-medium">${x[2]}</span></button>`).join('')}
    </div>`);
}

function shareTo(i) {
  const { text, link, title, toOwner } = window._sh || {}, e = encodeURIComponent;
  if (i == 0) wa(toOwner ? ownerNo() : '', text);
  else if (i == 1) navigator.clipboard.writeText(link).then(() => alertBox('Link copied!'));
  else if (i == 2) window.open('https://t.me/share/url?url=' + e(link) + '&text=' + e(text), '_blank');
  else if (i == 3) window.open('https://www.facebook.com/sharer/sharer.php?u=' + e(link), '_blank');
  else if (i == 4) location.href = 'mailto:?subject=' + e(title) + '&body=' + e(text);
  else if (navigator.share) navigator.share({ title, text, url: link });
  else alertBox('Share not supported');
  closeUI();
}

const enquire = id => {
  const p = productsList.find(x => x.id == id);
  if (!p) return;
  const num = ownerNo();
  if (!num) return alertBox('Store WhatsApp/Mobile number set nahi hai.');
  wa(num, inqMsg(p));
};
function wireExtraControls() {
  const hdr = $('viewCatalogueScreen')?.firstElementChild;
  const rightGroup = hdr?.lastElementChild;
  if (rightGroup && !$('cartBadge')) {
    rightGroup.insertAdjacentHTML('afterbegin', `<button onclick="openCart()" class="relative bg-white/20 p-2 rounded-full text-white text-xs hover:bg-white/30 transition" title="Cart"><i class="fa-solid fa-cart-shopping"></i><span id="cartBadge" class="absolute -top-1 -right-1 bg-red-600 text-white text-[9px] rounded-full px-1 hidden">0</span></button>`);
  }

  const o = (s, f) => { const e = document.querySelector(s); if (e) e.onclick = f; };
  o('#contentCatalogue [onclick*="Store QR"]', openQR);

  const custTiles = document.querySelectorAll('#contentCustomers .grid > div');
  if (custTiles[0]) {
    custTiles[0].onclick = () => listCustomers(false);
    if (custTiles[1]) custTiles[1].onclick = addCustomerForm;
    if (custTiles[2]) custTiles[2].onclick = () => listCustomers(true);
  }

  const ub = document.querySelector('#addProductScreen button[onclick*="saveAndUploadProduct"]');
  if (ub && !$('prodDescInput')) {
    ub.insertAdjacentHTML('beforebegin', `<div class="space-y-3 bg-white p-4 rounded-2xl shadow-sm border border-slate-200"><h2 class="text-xs font-bold text-amber-700 tracking-wider">EXTRA DETAILS</h2><textarea id="prodDescInput" rows="2" placeholder="Product Description (optional)" class="${INP}"></textarea></div>`);
  }
}

function openProduct(id) {
  const p = productsList.find(x => x.id == id);
  if (!p) return;

  let s = $('productDetailScreen');
  if (!s) {
    s = document.createElement('div');
    s.id = 'productDetailScreen';
    s.className = 'hidden flex flex-col bg-slate-50 overflow-y-auto pb-24 absolute inset-0 z-[45]';
    if ($('appMainContainer')) $('appMainContainer').appendChild(s);
  }

  s.dataset.pid = String(p.id);
  const imgs = (p.images || []).map(safeUrl).filter(Boolean);
  const im = imgs.length ? imgs : [IMG], v = S.extra.view;
  const chip = t => `<span class="bg-slate-100 text-slate-700 text-xs font-semibold px-3 py-1 rounded-full">${t}</span>`;

  const body = isOwner ? `
    <label class="text-xs font-bold block">Product Name</label><input id="pd_name" value="${q(p.name)}" class="${INP}">
    <label class="text-xs font-bold block">Category</label><select id="pd_cat" class="${INP}">${categoriesList.map(c => `<option value="${q(c.name)}" ${c.name === p.category ? 'selected' : ''}>${q(c.name)}</option>`).join('')}</select>
    <label class="text-xs font-bold block">Price</label><input id="pd_price" value="${q(p.price)}" class="${INP}">
    <label class="text-xs font-bold block">Address / Location</label><input id="pd_loc" value="${q(p.location)}" class="${INP}">
    <label class="text-xs font-bold block">Description</label><textarea id="pd_desc" rows="3" class="${INP}">${q(p.description)}</textarea>
    <div class="flex gap-2"><button onclick="saveProd(${p.id})" class="${BTN}"><i class="fa-solid fa-floppy-disk"></i> Save Changes</button><button onclick="delProd(${p.id})" class="bg-rose-500 text-white w-full font-bold py-3 rounded-xl shadow text-xs"><i class="fa-solid fa-trash-can"></i> Delete</button></div>`
    : `
    <h2 class="font-bold text-base">${q(p.name)}</h2>
    ${v.price ? `<p class="text-lg font-extrabold text-amber-700">${q(p.price)}</p>` : ''}
    <div class="flex flex-wrap gap-2">${v.category && p.category ? chip(q(p.category)) : ''}${p.group_name ? chip('Group: ' + q(p.group_name)) : ''}${v.code ? chip(q(pcode(p))) : ''}${v.weight && p.weight ? chip(q(p.weight) + 'g') : ''}${p.size ? chip(q(p.size)) : ''}${p.purity ? chip(q((p.metal_type || '') + ' ' + p.purity)) : ''}</div>
    ${p.description ? `<p class="text-xs text-slate-600">${q(p.description)}</p>` : ''}
    ${p.location ? `<p class="text-xs text-rose-600"><i class="fa-solid fa-location-dot"></i> ${q(p.location)}</p>` : ''}`;

  s.innerHTML = `
    <div class="bg-[#d4af37] text-white px-4 py-3.5 flex items-center justify-between shadow-md sticky top-0 z-20 flex-shrink-0">
      <div class="flex items-center gap-3 min-w-0"><button onclick="switchScreen('viewCatalogueScreen')" class="text-xl"><i class="fa-solid fa-arrow-left"></i></button><h1 class="font-bold truncate text-sm">${q(S.name)}</h1></div>
      <div class="flex items-center gap-2 text-base">
        <select onchange="changeAppLanguage(this.value)" aria-label="Translate" class="app-lang-select bg-white/20 text-white text-[11px] font-bold rounded-full px-2 py-1 focus:outline-none border border-white/30">
          <option value="hi" class="text-slate-900">हिन्दी</option>
          <option value="en" class="text-slate-900">EN</option>
          <option value="bn" class="text-slate-900">বাংলা</option>
          <option value="ta" class="text-slate-900">தமிழ்</option>
        </select>
        <button onclick="openCart()"><i class="fa-solid fa-cart-shopping"></i></button>
        <button onclick="shareSheet('p',${p.id})"><i class="fa-solid fa-share-nodes"></i></button>
      </div>
    </div>
    <div class="p-4 space-y-3">
      <div><img id="pdMain" src="${q(im[0])}" onclick="openImg(this.src)" class="w-full max-h-72 object-contain bg-white rounded-2xl border cursor-zoom-in">
      <div class="flex gap-2 mt-2 overflow-x-auto">${im.map(u => `<img src="${q(u)}" onclick="document.getElementById('pdMain').src=${jsq(u)}" class="w-14 h-14 rounded-xl object-cover border cursor-pointer">`).join('')}</div></div>
      <div class="space-y-3">${body}
        <div class="flex gap-2 pt-2"><button onclick="enquire(${p.id})" class="${BTN} flex-1"><i class="fa-brands fa-whatsapp"></i> Enquiry</button><button onclick="addCart(${p.id})" class="${BTN} flex-1"><i class="fa-solid fa-cart-plus"></i> Add to Cart</button></div>
      </div>
    </div>`;
  switchScreen('productDetailScreen');
  applyClientTranslation(localStorage.getItem('ubc_lang') || 'en');
}

async function saveProd(id) {
  const g = k => ($('pd_' + k)?.value || '').trim(), pr = g('price');
  const u = {
    name: g('name'),
    category: $('pd_cat')?.value || '',
    price: pr.startsWith('₹') ? pr : '₹' + pr,
    description: g('desc'),
    location: g('loc')
  };
  const { error } = await supabaseClient.from('products').update(u).eq('id', id);
  if (error) return alertBox('Error saving product!');
  const target = productsList.find(x => x.id == id);
  if (target) Object.assign(target, u);
  renderCatalogueProducts(_cat);
  renderGroupsAndCategories();
  alertBox('Product Updated!');
}

async function delProd(id) {
  if (!confirm('Delete this product?')) return;
  await deleteProductFromSupabase(id);
  switchScreen('viewCatalogueScreen');
}

/* ---------- Cart ---------- */
function saveCart() {
  localStorage.setItem('cart', JSON.stringify(cart));
  updateCartBadge();
}

function addCart(id) {
  const c = cart.find(x => x.id == id);
  c ? c.q++ : cart.push({ id, q: 1 });
  saveCart();
  alertBox('Added to Cart');
}

function cartRows() {
  const validRows = cart
    .map(c => ({ p: productsList.find(x => x.id == c.id), q: c.q }))
    .filter(r => r.p);

  if (validRows.length !== cart.length) {
    cart = validRows.map(r => ({ id: r.p.id, q: r.q }));
    localStorage.setItem('cart', JSON.stringify(cart));
  }
  return validRows;
}

function updateCartBadge() {
  const validRows = cartRows();
  const n = validRows.reduce((a, r) => a + r.q, 0);
  const b = $('cartBadge');
  if (b) {
    b.textContent = n;
    b.classList.toggle('hidden', n === 0);
  }
}

function chQ(id, d) {
  const c = cart.find(x => x.id == id);
  if (c) {
    c.q += d;
    if (c.q < 1) cart = cart.filter(x => x.id != id);
  }
  saveCart();
  openCart();
}

function openCart() {
  const rows = cartRows();
  const total = rows.reduce((a, r) => a + pnum(r.p) * r.q, 0);

  modal(`<h3 class="font-bold text-base">Your Cart</h3>` + (rows.length
    ? rows.map(r => `
      <div class="flex items-center gap-3">
        <img src="${q(pimg(r.p))}" class="w-12 h-12 rounded-lg object-cover">
        <div class="flex-1 text-xs"><b>${q(r.p.name)}</b><br>${q(r.p.price)}</div>
        <button onclick="chQ(${r.p.id},-1)" class="w-7 h-7 border rounded-full">−</button>
        <b>${r.q}</b>
        <button onclick="chQ(${r.p.id},1)" class="w-7 h-7 border rounded-full">+</button>
      </div>`).join('') +
      `<div class="font-bold text-right text-sm">Total: ₹${total.toLocaleString('en-IN')}</div>
       <button onclick="sendOrder()" class="${BTN}"><i class="fa-brands fa-whatsapp"></i> Send Inquiry / Order</button>`
    : '<p class="text-xs text-slate-500">Cart is empty.</p>'));
}

function sendOrder() {
  const rows = cartRows();
  if (!rows.length) return alertBox('Cart is empty.');

  let t = `Hello ${S.name},\n\nI want to inquire/order these products:\n\n`;
  let total = 0;

  rows.forEach((r, i) => {
    const lineTotal = pnum(r.p) * r.q;
    total += lineTotal;
    const itemUrl = prodLink(r.p.id);
    t += `${i + 1}. *${r.p.name}*\nCode: ${pcode(r.p)} | Qty: ${r.q} | Price: ${r.p.price}\nLink: ${itemUrl}\n\n`;
  });

  t += `Total: ₹${total.toLocaleString('en-IN')}\n\nPlease provide more details.`;
  wa(ownerNo(), t);
}


/* ---------- QR Code ---------- */
function openQR() {
  modal(`<h3 class="font-bold text-base">Store QR Code</h3>
    <input id="qrOwner" value="${q(S.owner)}" placeholder="Owner name" class="${INP}" oninput="makeQR()">
    <input id="qrLink" value="${q(catLink())}" class="${INP}" oninput="makeQR()">
    <p id="qrCap" class="text-center font-bold text-xs"></p><div id="qrBox" class="flex justify-center p-2"></div>
    <button onclick="dlQR()" class="${BTN}"><i class="fa-solid fa-download"></i> Download QR</button>`);
  makeQR();
}

function makeQR() {
  const b = $('qrBox');
  if (!b) return;
  b.innerHTML = '';
  if ($('qrCap')) $('qrCap').textContent = S.name + ($('qrOwner')?.value ? ' • ' + $('qrOwner').value : '');
  loadQRLib().then(() => {
    b.innerHTML = '';
    new QRCode(b, { text: $('qrLink')?.value || catLink(), width: 200, height: 200 });
  }).catch(() => { b.textContent = 'QR could not load. Check internet and try again.'; });
}

// Load the QR library only when the QR screen is opened (faster first load).
let qrLibPromise = null;
function loadQRLib() {
  if (typeof QRCode === 'function') return Promise.resolve();
  if (!qrLibPromise) {
    qrLibPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'assets/vendor/qrcode-1.0.0.min.js';
      s.onload = () => resolve();
      s.onerror = () => { qrLibPromise = null; reject(new Error('QR load failed')); };
      document.head.appendChild(s);
    });
  }
  return qrLibPromise;
}

function dlQR() {
  const c = $('qrBox')?.querySelector('canvas');
  if (!c) return;
  const o = document.createElement('canvas');
  o.width = 300; o.height = 360;
  const x = o.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 360);
  x.fillStyle = '#000'; x.textAlign = 'center';
  x.font = 'bold 18px sans-serif'; x.fillText(S.name, 150, 28);
  x.font = '14px sans-serif'; x.fillText($('qrOwner')?.value || '', 150, 50);
  x.drawImage(c, 40, 70, 220, 220);
  x.fillText('Scan to view our catalogue', 150, 325);
  const a = document.createElement('a');
  a.download = 'store-qr.png';
  a.href = o.toDataURL();
  a.click();
}

/* ---------- Customers ---------- */
async function loadCustomers() {
  const { data } = await scopeToStore(supabaseClient
    .from('customers')
    .select('*'))
    .order('id', { ascending: false });

  customers = data || [];
  const b = document.querySelector('#contentCustomers .grid > div span');
  if (b) b.textContent = customers.length;
  const rc = document.querySelector('#contentCustomers .bg-white.p-4 p');
  if (rc) rc.innerHTML = customers.length
    ? customers.slice(0, 5).map(c => `${q(c.name)} - ${q(c.mobile)}`).join(' ')
    : 'No recent customer interactions found. Start by adding a customer above.';
}

function addCustomerForm() {
  modal(`<h3 class="font-bold text-base">Add Customer</h3>
    <input id="cuName" placeholder="Customer Name" class="${INP}">
    <input id="cuMob" placeholder="Mobile Number" type="tel" class="${INP}">
    <input id="cuAddr" placeholder="Address" class="${INP}">
    <button onclick="saveCustomer()" class="${BTN}">Save Customer</button>`);
}

async function saveCustomer() {
  const numStoreId = numericStoreId(currentStoreId);
  const c = {
    store_id: numStoreId,
    store_ref_id: currentStoreRefId(),
    name: ($('cuName')?.value || '').trim(),
    mobile: ($('cuMob')?.value || '').trim(),
    address: ($('cuAddr')?.value || '').trim()
  };
  if (!c.name || !c.mobile) return alertBox('Name & mobile required');
  const { error } = await supabaseClient.from('customers').insert([c]);
  if (error) return alertBox('Error saving customer!');
  closeUI();
  await loadCustomers();
  alertBox('Customer Saved!');
}

function listCustomers(msg) {
  modal(`<h3 class="font-bold text-base">${msg === true ? 'Send Message' : 'All Customers'}</h3>` + (customers.length
    ? customers.map(c => `
      <div class="flex items-center gap-2 border-b pb-2 text-xs">
        <div class="flex-1"><b>${q(c.name)}</b><br><span class="text-slate-400">${q(c.mobile)}</span></div>
        <a href="tel:${q(c.mobile)}" class="p-2 text-blue-600"><i class="fa-solid fa-phone"></i></a>
        <button onclick="wa(${jsq(c.mobile)}, ${msg === true ? 'catMsg()' : "''"})" class="p-2 text-green-600"><i class="fa-brands fa-whatsapp"></i></button>
        <button onclick="delCustomer(${c.id})" class="p-2 text-rose-500"><i class="fa-solid fa-trash-can"></i></button>
      </div>`).join('')
    : '<p class="text-xs text-slate-500">No customers yet.</p>'));
}

async function delCustomer(id) {
  if (!confirm('Delete customer?')) return;
  await supabaseClient.from('customers').delete().eq('id', id);
  await loadCustomers();
  listCustomers(false);
}

/* ---------- Settings Screen & Extra Config ---------- */
async function saveExtra() {
  if (!isOwner) return;
  try {
    const { error } = await supabaseClient
      .from('store_settings')
      .update({ extra: JSON.stringify(S.extra) })
      .eq('id', String(currentStoreId));
    if (error) alertBox('Error saving settings!');
    else alertBox('Settings Saved!');
  } catch (err) {
    console.warn('Network error saving settings:', err);
    alertBox('Network error! Please check your internet connection.');
  }
  applyExtra();
}

function applyExtra() {
  document.documentElement.style.setProperty('--theme', S.extra.theme);
  renderCatalogueProducts(_cat);
  updateSlideshowWithProducts();
}

function settingsScreen() {
  let s = $('settingsScreen');
  if (!s) return;

  const grp = (t, a) => `<p class="text-xs font-bold text-slate-500 px-1 pt-3">${t}</p>
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 divide-y divide-slate-100 overflow-hidden">${a.map(x => `<div onclick="${x[3]}" class="flex items-center gap-3 p-4 cursor-pointer hover:bg-amber-50"><span class="text-xl">${x[0]}</span><div class="flex-1"><b class="text-xs">${x[1]}</b><p class="text-[11px] text-slate-500">${x[2]}</p></div><i class="fa-solid fa-chevron-right text-slate-400 text-xs"></i></div>`).join('')}</div>`;

  s.innerHTML = `<div class="bg-[#d4af37] text-white px-4 py-3.5 flex items-center justify-between shadow-md sticky top-0 z-20 flex-shrink-0"><div class="flex items-center gap-3"><button onclick="switchScreen('dashboardScreen')" class="text-xl"><i class="fa-solid fa-arrow-left"></i></button><h1 class="text-base font-bold">Settings</h1></div><select onchange="changeAppLanguage(this.value)" aria-label="Translate" class="app-lang-select bg-white/20 text-white text-[11px] font-bold rounded-full px-2 py-1 focus:outline-none border border-white/30"><option value="hi" class="text-slate-900">हिन्दी</option><option value="en" class="text-slate-900">EN</option><option value="bn" class="text-slate-900">বাংলা</option><option value="ta" class="text-slate-900">தமிழ்</option></select></div>
    <div class="p-4 space-y-2 pb-16">` +
    grp('ACCOUNT', [
      ['👤', 'Store Profile & Edit', 'View store profile & edit details', "openMyProfileFromMenu()"],
      ['🔗', 'Share & Copy Store Link', 'Share your store link with customers', 'openShareModal()'],
      ['🔑', 'Login PIN', 'Create or change your 6-digit login PIN', "openPinSetupModal('change')"],
      ['🚪', 'Logout', 'Sign out from this device', 'openLogoutConfirmModal()']
    ]) +
    grp('CATALOGUE', [
      ['📋', 'Product View Settings', 'Control what shows on product cards', 'viewSheet()'],
      ['📂', 'Manage Categories', 'Add, edit and delete categories', "switchScreen('categoriesScreen')"],
      ['🎨', 'Theme Colors', 'Customize your catalogue appearance', 'themeSheet()'],
      ['📺', 'Slideshow Settings', 'Banner slideshow configuration', 'sliderSheet()'],
      ['💰', 'Metal Rates', 'Live rates & purities', "switchScreen('metalRatesScreen')"]
    ]) + '</div>';
  switchScreen('settingsScreen');
  applyClientTranslation(localStorage.getItem('ubc_lang') || 'en');
}

function viewSheet() {
  modal('<h3 class="font-bold text-base">Product View Settings</h3>' + ['price', 'weight', 'category', 'code'].map(k =>
    `<label class="flex justify-between py-2 capitalize text-xs">Show ${k}<input type="checkbox" ${S.extra.view[k] ? 'checked' : ''} onchange="S.extra.view.${k}=this.checked;saveExtra()"></label>`
  ).join(''));
}

function themeSheet() {
  const cols = ['#d4af37', '#b91c1c', '#047857', '#1d4ed8', '#7c3aed', '#be185d', '#0f172a', '#ea580c'];
  modal(`<h3 class="font-bold text-base">Theme Colors</h3><div class="flex flex-wrap gap-3">${cols.map(c => `<button onclick="setTheme('${c}')" style="background:${c}" class="w-10 h-10 rounded-full border-2 border-white shadow"></button>`).join('')}</div><label class="flex items-center justify-between text-xs pt-2">Custom colour <input type="color" value="${S.extra.theme}" onchange="setTheme(this.value)"></label>`);
}

function setTheme(c) {
  S.extra.theme = c;
  saveExtra();
}

function sliderSheet() {
  modal(`<h3 class="font-bold text-base">Slideshow Settings</h3>
    <label class="flex justify-between text-xs">Show banner slideshow<input type="checkbox" ${S.extra.slider.on ? 'checked' : ''} onchange="S.extra.slider.on=this.checked;saveExtra()"></label>
    <label class="flex justify-between items-center text-xs">Seconds per slide<input type="number" min="1" value="${S.extra.slider.sec}" class="w-20 border rounded-lg p-1 text-center" onchange="S.extra.slider.sec=Math.max(1,+this.value||3);saveExtra();startHeroSlideshow()"></label>`);
}

function buildRates() {
  const sc = $('metalRatesScreen')?.lastElementChild;
  if (!sc) return;

  let b = $('purBox');
  if (!b) {
    b = document.createElement('div');
    b.id = 'purBox';
    b.className = 'space-y-3 mt-3';
    sc.appendChild(b);
  }

  const g = parseFloat($('baseGoldRateInput')?.value) || 0;
  const s = parseFloat($('baseSilverRateInput')?.value) || 0;
  const e = S.extra;

  const tbl = (t, obj, base, k) => `<div class="bg-white p-4 rounded-2xl shadow-sm border border-slate-200"><h2 class="text-xs font-bold text-amber-700 mb-1">${t}</h2>` +
    Object.entries(obj).map(([n, pc]) =>
      `<div class="flex items-center justify-between gap-2 py-1.5 border-b text-xs"><b>${q(n)}</b><span><input type="number" step="0.01" value="${q(pc)}" class="w-20 border rounded-lg p-1 text-center" onchange="setPur(${jsq(k)},${jsq(n)},this.value)"> %</span><b>₹${Math.round(base * pc / 100).toLocaleString('en-IN')}</b></div>`
    ).join('') + '</div>';

  b.innerHTML = tbl('GOLD PURITIES (per 10g)', e.gold, g, 'gold') + tbl('SILVER PURITIES (per kg)', e.silver, s, 'silver');
}

function setPur(k, n, v) {
  S.extra[k][n] = parseFloat(v) || 0;
  buildRates();
}