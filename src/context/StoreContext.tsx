import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getTranslation } from '../i18n/dictionary';
import { api, type ApiError } from '../services/api';
import {
  clearRxSession,
  loadRxSession,
  maskEmail,
  maskPhone,
  saveRxSession,
  updateRxSessionMeta,
} from '../utils/rxSessionStorage';
import type {
  AdminUser,
  Brand,
  CartItem,
  Category,
  Locale,
  OrderSummary,
  Product,
  SiteSettings,
} from '../types/store';
import type { DynamicPageSummary } from '../types/cms';
import type { OtpChannel, PrescriptionRecord, TrustStatus } from '../types/prescriptions';

export interface RxSessionState {
  token: string;
  channel: OtpChannel;
  phone?: string;
  email?: string;
  customerName?: string;
  phoneMasked?: string;
  emailMasked?: string;
  trustStatus: TrustStatus;
  expiresAt?: number;
}

interface Toast {
  id: number;
  message: string;
  tone: 'neutral' | 'error' | 'success';
}

interface StoreContextValue {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  t: ReturnType<typeof getTranslation>;
  toggleLocale: () => void;
  setLocale: (l: Locale) => void;
  path: string;
  search: string;
  navigate: (to: string, replace?: boolean) => void;
  brands: Brand[];
  categories: Category[];
  settings: SiteSettings;
  navPages: DynamicPageSummary[];
  refreshCatalogMeta: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshNavPages: () => Promise<void>;
  cart: CartItem[];
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  addToCart: (item: CartItem) => void;
  removeFromCart: (key: string) => void;
  updateCartQty: (key: string, qty: number) => void;
  clearCart: () => void;
  cartCount: number;
  cartSubtotalPiastres: number;
  wishlist: Product[];
  toggleWishlist: (product: Product) => void;
  isWishlisted: (productId: number) => boolean;
  recentlyViewed: Product[];
  recordRecentlyViewed: (product: Product) => void;
  toast: (message: string, tone?: Toast['tone']) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  // Admin auth held strictly in React memory (HttpOnly cookie carries the session)
  adminUser: AdminUser | null;
  csrfToken: string | null;
  setAdminSession: (user: AdminUser | null, csrf: string | null) => void;
  hasPermission: (perm: string) => boolean;
  lastOrder: OrderSummary | null;
  setLastOrder: (order: OrderSummary | null) => void;
  // Customer prescription OTP session (signed X-Rx-Token persisted 30d; medical data never stored)
  rxSession: RxSessionState | null;
  rxSessionValidating: boolean;
  setRxSession: (session: RxSessionState | null) => void;
  selectedPrescription: PrescriptionRecord | null;
  setSelectedPrescription: (rx: PrescriptionRecord | null) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const LS_LOCALE = 'eissa_aly_locale';
const LS_CART = 'eissa_aly_cart_v2';
const LS_WISHLIST = 'eissa_aly_wishlist_v2';
const LS_RECENT = 'eissa_aly_recent_v2';

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const stored = typeof window !== 'undefined' ? localStorage.getItem(LS_LOCALE) : null;
    return stored === 'ar' ? 'ar' : 'en';
  });

  const [locationState, setLocationState] = useState<{ path: string; search: string }>(() => ({
    path: typeof window !== 'undefined' ? window.location.pathname : '/',
    search: typeof window !== 'undefined' ? window.location.search : '',
  }));

  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [settings, setSettings] = useState<SiteSettings>({});
  const [navPages, setNavPages] = useState<DynamicPageSummary[]>([]);
  const [cart, setCart] = useState<CartItem[]>(() => readStorage<CartItem[]>(LS_CART, []));
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlist, setWishlist] = useState<Product[]>(() => readStorage<Product[]>(LS_WISHLIST, []));
  const [recentlyViewed, setRecentlyViewed] = useState<Product[]>(() => readStorage<Product[]>(LS_RECENT, []));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<OrderSummary | null>(null);
  const [rxSession, setRxSessionState] = useState<RxSessionState | null>(() => {
    const stored = loadRxSession();
    if (!stored) return null;
    return {
      token: stored.token,
      channel: stored.channel,
      customerName: stored.customerName,
      phoneMasked: stored.phoneMasked,
      emailMasked: stored.emailMasked,
      trustStatus: stored.trustStatus,
      expiresAt: stored.expiresAt,
    };
  });
  const [rxSessionValidating, setRxSessionValidating] = useState<boolean>(() => Boolean(loadRxSession()));
  const [selectedPrescription, setSelectedPrescription] = useState<PrescriptionRecord | null>(null);

  const dir: 'ltr' | 'rtl' = locale === 'ar' ? 'rtl' : 'ltr';
  const t = useMemo(() => getTranslation(locale), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    localStorage.setItem(LS_LOCALE, locale);
  }, [locale, dir]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_CART, JSON.stringify(cart));
    } catch {
      // Ignore quota errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_WISHLIST, JSON.stringify(wishlist));
    } catch {
      // Ignore
    }
  }, [wishlist]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_RECENT, JSON.stringify(recentlyViewed));
    } catch {
      // Ignore
    }
  }, [recentlyViewed]);

  const refreshCatalogMeta = useCallback(async () => {
    try {
      const [bRes, cRes] = await Promise.all([api.getBrands(false), api.getCategories()]);
      setBrands(bRes.brands);
      setCategories(cRes.categories);
    } catch {
      // Gracefully keep previous metadata
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const sRes = await api.getSettings();
      setSettings(sRes.settings || {});
    } catch {
      // Ignore
    }
  }, []);

  const refreshNavPages = useCallback(async () => {
    try {
      const pRes = await api.getPages();
      setNavPages(Array.isArray(pRes.pages) ? pRes.pages : []);
    } catch {
      // Gracefully keep previous dynamic navigation pages
    }
  }, []);

  useEffect(() => {
    refreshCatalogMeta();
    refreshSettings();
    refreshNavPages();
  }, [refreshCatalogMeta, refreshSettings, refreshNavPages]);

  // Validate persisted customer Rx session once on app mount; clear localStorage if rejected (401/403)
  useEffect(() => {
    const stored = loadRxSession();
    if (!stored) {
      setRxSessionValidating(false);
      return;
    }
    let active = true;
    setRxSessionValidating(true);
    api
      .listMyPrescriptions(stored.token)
      .then((res) => {
        if (!active) return;
        const firstNamed = (res.prescriptions || []).find((p) => p.customer_name && p.customer_name.trim());
        const apiTrusted =
          res.trustStatus === 'trusted' ||
          (res.prescriptions || []).some((p) => p.customer_trust_status === 'trusted' || p.is_verified === 2);
        const nextTrust: TrustStatus = apiTrusted
          ? 'trusted'
          : res.trustStatus || stored.trustStatus || 'new';
        const nextName = firstNamed?.customer_name?.trim() || stored.customerName;
        updateRxSessionMeta({ customerName: nextName, trustStatus: nextTrust });
        setRxSessionState((prev) =>
          prev && prev.token === stored.token
            ? {
                ...prev,
                customerName: nextName,
                trustStatus: nextTrust,
              }
            : prev
        );
      })
      .catch((err) => {
        if (!active) return;
        const status = (err as ApiError)?.status;
        if (status === 401 || status === 403) {
          clearRxSession();
          setRxSessionState(null);
          setSelectedPrescription(null);
        }
      })
      .finally(() => {
        if (active) setRxSessionValidating(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const rawFavicon = settings.store_info?.faviconUrl?.trim();
    if (!rawFavicon) return;
    const isSafe =
      (rawFavicon.startsWith('/') && !rawFavicon.startsWith('//')) ||
      rawFavicon.startsWith('https://') ||
      rawFavicon.startsWith('http://');
    if (!isSafe) return;
    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = rawFavicon;
  }, [settings.store_info?.faviconUrl]);

  useEffect(() => {
    const onPop = () => {
      setLocationState({ path: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string, replace = false) => {
    const url = new URL(to, window.location.origin);
    if (replace) {
      window.history.replaceState({}, '', url.pathname + url.search);
    } else {
      window.history.pushState({}, '', url.pathname + url.search);
    }
    setLocationState({ path: url.pathname, search: url.search });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const setLocale = useCallback((l: Locale) => setLocaleState(l), []);
  const toggleLocale = useCallback(() => setLocaleState((prev) => (prev === 'en' ? 'ar' : 'en')), []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((message: string, tone: Toast['tone'] = 'neutral') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const addToCart = useCallback(
    (incoming: CartItem) => {
      setCart((prev) => {
        const idx = prev.findIndex((i) => i.key === incoming.key);
        if (idx >= 0) {
          const next = [...prev];
          const updatedQty = Math.min(next[idx].maxStock || 20, next[idx].quantity + incoming.quantity);
          next[idx] = { ...next[idx], quantity: updatedQty };
          return next;
        }
        return [...prev, incoming];
      });
      toast(t.product.addedToBag, 'success');
      setCartOpen(true);
    },
    [toast, t.product.addedToBag]
  );

  const removeFromCart = useCallback((key: string) => {
    setCart((prev) => prev.filter((i) => i.key !== key));
  }, []);

  const updateCartQty = useCallback((key: string, qty: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.key === key ? { ...i, quantity: Math.max(0, Math.min(i.maxStock || 20, qty)) } : i))
        .filter((i) => i.quantity > 0)
    );
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const toggleWishlist = useCallback((product: Product) => {
    setWishlist((prev) => {
      const exists = prev.some((p) => p.id === product.id);
      if (exists) return prev.filter((p) => p.id !== product.id);
      return [product, ...prev].slice(0, 40);
    });
  }, []);

  const isWishlisted = useCallback((productId: number) => wishlist.some((p) => p.id === productId), [wishlist]);

  const recordRecentlyViewed = useCallback((product: Product) => {
    setRecentlyViewed((prev) => {
      const filtered = prev.filter((p) => p.id !== product.id);
      return [product, ...filtered].slice(0, 6);
    });
  }, []);

  const setAdminSession = useCallback((user: AdminUser | null, csrf: string | null) => {
    setAdminUser(user);
    setCsrfToken(csrf);
  }, []);

  const setRxSession = useCallback((session: RxSessionState | null) => {
    if (!session) {
      clearRxSession();
      setRxSessionState(null);
      setRxSessionValidating(false);
      return;
    }
    const saved = saveRxSession({
      token: session.token,
      channel: session.channel,
      customerName: session.customerName,
      phone: session.phone,
      phoneMasked: session.phoneMasked,
      email: session.email,
      emailMasked: session.emailMasked,
      trustStatus: session.trustStatus,
      expiresAt: session.expiresAt,
    });
    setRxSessionState({
      token: session.token,
      channel: session.channel,
      phone: session.phone,
      email: session.email,
      customerName: session.customerName || saved?.customerName,
      phoneMasked: session.phoneMasked || maskPhone(session.phone) || saved?.phoneMasked,
      emailMasked: session.emailMasked || maskEmail(session.email) || saved?.emailMasked,
      trustStatus: session.trustStatus,
      expiresAt: saved?.expiresAt ?? session.expiresAt,
    });
    setRxSessionValidating(false);
  }, []);

  const hasPermission = useCallback(
    (perm: string) => {
      if (!adminUser) return false;
      return adminUser.roles.includes('owner') || adminUser.permissions.includes(perm);
    },
    [adminUser]
  );

  const cartCount = useMemo(() => cart.reduce((sum, i) => sum + i.quantity, 0), [cart]);
  const cartSubtotalPiastres = useMemo(
    () => cart.reduce((sum, i) => sum + Math.round(i.unitPricePiastres) * i.quantity, 0),
    [cart]
  );

  const value: StoreContextValue = {
    locale,
    dir,
    t,
    toggleLocale,
    setLocale,
    path: locationState.path,
    search: locationState.search,
    navigate,
    brands,
    categories,
    settings,
    navPages,
    refreshCatalogMeta,
    refreshSettings,
    refreshNavPages,
    cart,
    cartOpen,
    setCartOpen,
    addToCart,
    removeFromCart,
    updateCartQty,
    clearCart,
    cartCount,
    cartSubtotalPiastres,
    wishlist,
    toggleWishlist,
    isWishlisted,
    recentlyViewed,
    recordRecentlyViewed,
    toast,
    toasts,
    dismissToast,
    adminUser,
    csrfToken,
    setAdminSession,
    hasPermission,
    lastOrder,
    setLastOrder,
    rxSession,
    rxSessionValidating,
    setRxSession,
    selectedPrescription,
    setSelectedPrescription,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
