import { useEffect, useRef, useState } from 'react';
import { Heart, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { Product } from '../types/store';
import { formatEGP } from '../utils/money';
import { SafeImage } from './SafeImage';

export function Header() {
  const { locale, toggleLocale, t, navigate, path, cartCount, setCartOpen, wishlist, settings } = useStore();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const bannerCfg = settings.homepage_banner;
  const showBanner = !bannerDismissed && bannerCfg?.enabled !== false;
  const bannerText =
    locale === 'ar'
      ? bannerCfg?.textAr || t.announcement.text
      : bannerCfg?.textEn || t.announcement.text;

  const navItems = [
    { label: t.nav.sunglasses, href: '/sunglasses' },
    { label: t.nav.optical, href: '/optical-frames' },
    { label: t.nav.contacts, href: '/contact-lenses' },
    { label: t.nav.rxLenses, href: '/prescription-lenses' },
    { label: t.nav.accessories, href: '/accessories' },
    { label: t.nav.brands, href: '/brands' },
  ];

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [searchOpen]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!searchOpen || trimmed.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchProducts({ q: trimmed, limit: 6 });
        setSuggestions(res.products);
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [query, searchOpen]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearchOpen(false);
    navigate(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <>
      <div className="no-print sticky top-0 z-40 w-full">
        {showBanner && (
          <div className="relative flex h-9 items-center justify-center bg-[#141412] px-10 text-center text-[11px] sm:text-xs tracking-wide text-[#F7F5F2]">
            <p className="truncate">{bannerText}</p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label={t.announcement.dismiss}
              className="absolute end-3 flex h-7 w-7 items-center justify-center text-[#C7BFAE] hover:text-[#FFFFFF]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <header className="border-b border-[#E2DDD5] bg-[#F7F5F2]/95 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1380px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex shrink-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label={t.nav.menu}
                className="flex h-10 w-10 items-center justify-center text-[#141412] lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
                }}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[#141412]"
              >
                <span className="font-display text-2xl sm:text-[26px] font-semibold tracking-[0.14em] leading-none">
                  {t.brand.name}
                </span>
              </a>
            </div>

            <nav className="hidden items-center gap-7 text-[13px] font-medium text-[#4A4640] lg:flex">
              {navItems.map((item) => {
                const active = path === item.href || (item.href === '/brands' && path.startsWith('/brands'));
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(item.href);
                    }}
                    className={`shrink-0 whitespace-nowrap pb-0.5 transition-colors hover:text-[#141412] ${
                      active ? 'border-b border-[#8D7242] text-[#141412]' : ''
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label={t.nav.search}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#141412] transition-colors hover:bg-[#EFECE6]"
              >
                <Search className="h-[18px] w-[18px] stroke-[1.75]" />
              </button>

              <button
                type="button"
                onClick={toggleLocale}
                className="flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold tracking-wider text-[#141412] transition-colors hover:bg-[#EFECE6]"
              >
                {locale === 'en' ? 'AR' : 'EN'}
              </button>

              <button
                type="button"
                onClick={() => navigate('/wishlist')}
                aria-label={t.nav.wishlist}
                className="relative hidden h-10 w-10 items-center justify-center rounded-full text-[#141412] transition-colors hover:bg-[#EFECE6] sm:flex"
              >
                <Heart className="h-[18px] w-[18px] stroke-[1.75]" />
                {wishlist.length > 0 && (
                  <span className="absolute top-1.5 end-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#8D7242] px-1 text-[10px] font-semibold text-[#FFFFFF] tabular-nums">
                    {wishlist.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('/admin')}
                aria-label={t.nav.admin}
                className="hidden h-10 w-10 items-center justify-center rounded-full text-[#141412] transition-colors hover:bg-[#EFECE6] sm:flex"
              >
                <User className="h-[18px] w-[18px] stroke-[1.75]" />
              </button>

              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={t.nav.cart}
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-[#141412] transition-colors hover:bg-[#EFECE6]"
              >
                <ShoppingBag className="h-[18px] w-[18px] stroke-[1.75]" />
                {cartCount > 0 && (
                  <span className="absolute top-1.5 end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#141412] px-1 text-[10px] font-semibold text-[#FFFFFF] tabular-nums">
                    {cartCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex ea-fade-in lg:hidden">
          <div className="fixed inset-0 bg-[#141412]/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col bg-[#F7F5F2] p-6">
            <div className="flex items-center justify-between border-b border-[#E2DDD5] pb-4">
              <span className="font-display text-2xl font-semibold tracking-[0.14em]">{t.brand.name}</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label={t.catalog.close}
                className="flex h-10 w-10 items-center justify-center text-[#141412]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-6 flex flex-col gap-1">
              {[
                { label: t.nav.home, href: '/' },
                { label: locale === 'ar' ? 'تشكيلة عيسي علي' : 'Eissa Aly Collection', href: '/brands/eissa-aly' },
                ...navItems,
                { label: t.nav.wishlist, href: '/wishlist' },
                { label: t.nav.admin, href: '/admin' },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    setMobileOpen(false);
                    navigate(item.href);
                  }}
                  className="rounded-md px-2 py-3 text-base font-medium text-[#141412] transition-colors hover:bg-[#EFECE6]"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="mt-auto border-t border-[#E2DDD5] pt-4 text-xs text-[#5E5952]">
              <p className="font-medium text-[#141412]">{t.brand.descriptor}</p>
              <p className="mt-1">{t.brand.slogan}</p>
            </div>
          </div>
        </div>
      )}

      {searchOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#141412]/40 ea-fade-in">
          <div className="w-full border-b border-[#E2DDD5] bg-[#F7F5F2] px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-3xl">
              <form onSubmit={submitSearch} className="flex items-center gap-3 border-b border-[#141412] pb-2">
                <Search className="h-5 w-5 shrink-0 text-[#5E5952]" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.catalog.searchPlaceholder}
                  className="w-full bg-transparent text-base text-[#141412] placeholder-[#7D766D] focus:outline-none sm:text-lg"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="whitespace-nowrap text-xs font-medium text-[#5E5952] hover:text-[#141412]"
                  >
                    {t.catalog.clearFilters}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  aria-label={t.catalog.close}
                  className="flex h-9 w-9 items-center justify-center text-[#141412]"
                >
                  <X className="h-5 w-5" />
                </button>
              </form>

              {query.trim().length >= 2 && (
                <div className="mt-5">
                  {searching ? (
                    <p className="text-sm text-[#5E5952]">...</p>
                  ) : suggestions.length === 0 ? (
                    <p className="text-sm text-[#5E5952]">{t.catalog.noResults}</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {suggestions.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(`/product/${p.id}`);
                          }}
                          className="flex items-center gap-3 rounded-lg bg-[#FFFFFF] p-2.5 text-start transition-colors hover:bg-[#EFECE6]"
                        >
                          <SafeImage
                            src={p.image_url}
                            alt={locale === 'ar' ? p.name_ar : p.name_en}
                            className="h-14 w-16 shrink-0 rounded object-cover"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs text-[#8D7242]">
                              {locale === 'ar' ? p.brand_name_ar : p.brand_name_en}
                            </p>
                            <p className="truncate text-sm font-medium text-[#141412]">
                              {locale === 'ar' ? p.name_ar : p.name_en}
                            </p>
                            <p className="text-xs font-semibold tabular-nums text-[#5E5952]">
                              {formatEGP(p.price_piastres, locale)}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            className="w-full flex-1"
            aria-label={t.catalog.close}
            onClick={() => setSearchOpen(false)}
          />
        </div>
      )}
    </>
  );
}
