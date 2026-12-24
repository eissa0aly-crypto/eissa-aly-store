import { useEffect, useRef, useState } from 'react';
import { Glasses, Heart, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { Product } from '../types/store';
import { formatEGP } from '../utils/money';
import { AutoCarousel, getProductImages } from './AutoCarousel';

export function Header() {
  const { locale, toggleLocale, t, navigate, path, cartCount, setCartOpen, wishlist, settings, navPages } = useStore();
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

  const storeInfo = settings.store_info;
  const brandTitle =
    (locale === 'ar' ? storeInfo?.storeNameAr : storeInfo?.storeNameEn) || t.brand.name;
  const rawLogo = storeInfo?.logoUrl?.trim() || '';
  const logoUrl =
    rawLogo &&
    ((rawLogo.startsWith('/') && !rawLogo.startsWith('//')) ||
      rawLogo.startsWith('https://') ||
      rawLogo.startsWith('http://'))
      ? rawLogo
      : '';

  const dynamicHeaderItems = (navPages || [])
    .filter((p) => p.show_in_header)
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .map((p) => ({
      label: locale === 'ar' ? p.title_ar || p.title_en : p.title_en || p.title_ar,
      href: `/p/${p.slug}`,
    }));

  const navItems = [
    { label: t.nav.sunglasses, href: '/sunglasses' },
    { label: t.nav.optical, href: '/optical-frames' },
    { label: t.nav.contacts, href: '/contact-lenses' },
    { label: t.nav.rxLenses, href: '/prescription-lenses' },
    { label: t.nav.accessories, href: '/accessories' },
    { label: t.nav.brands, href: '/brands' },
    ...dynamicHeaderItems,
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
          <div className="relative flex h-9 items-center justify-center bg-[var(--color-inverse-bg)] px-10 text-center text-[11px] sm:text-xs tracking-wide text-[var(--color-inverse-text)] border-b border-[var(--color-inverse-border)]">
            <p className="truncate">{bannerText}</p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label={t.announcement.dismiss}
              className="absolute end-3 flex h-7 w-7 items-center justify-center text-[var(--color-inverse-muted)] hover:text-[var(--color-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <header className="border-b border-[var(--color-border)] bg-[var(--color-header-bg)] backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1380px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex shrink-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label={t.nav.menu}
                className="flex h-10 w-10 items-center justify-center text-[var(--color-text)] lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
                }}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[var(--color-text)]"
              >
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt={brandTitle}
                    className="h-8 w-auto max-w-[140px] object-contain"
                  />
                )}
                <span className="font-display text-2xl sm:text-[26px] font-semibold tracking-[0.14em] leading-none glow-text">
                  {brandTitle}
                </span>
              </a>
            </div>

            <nav className="hidden items-center gap-7 text-[13px] font-medium text-[var(--color-text-muted)] lg:flex">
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
                    className={`shrink-0 whitespace-nowrap pb-0.5 transition-colors hover:text-[var(--color-primary)] ${
                      active ? 'border-b border-[var(--color-primary)] text-[var(--color-primary)]' : ''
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
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)]"
              >
                <Search className="h-[18px] w-[18px] stroke-[1.75]" />
              </button>

              <button
                type="button"
                onClick={toggleLocale}
                className="flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold tracking-wider text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)]"
              >
                {locale === 'en' ? 'AR' : 'EN'}
              </button>

              <button
                type="button"
                onClick={() => navigate('/wishlist')}
                aria-label={t.nav.wishlist}
                className="relative hidden h-10 w-10 items-center justify-center rounded-full text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)] sm:flex"
              >
                <Heart className="h-[18px] w-[18px] stroke-[1.75]" />
                {wishlist.length > 0 && (
                  <span className="absolute top-1.5 end-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-accent)] px-1 text-[10px] font-semibold text-[var(--color-on-accent)] tabular-nums">
                    {wishlist.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('/account/prescriptions')}
                aria-label={locale === 'ar' ? 'وصفاتي الطبية' : 'My Prescriptions'}
                title={locale === 'ar' ? 'وصفاتي الطبية' : 'My Prescriptions'}
                className="relative hidden h-10 w-10 items-center justify-center rounded-full text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)] sm:flex"
              >
                <Glasses className="h-[18px] w-[18px] stroke-[1.75]" />
              </button>

              <button
                type="button"
                onClick={() => navigate('/admin')}
                aria-label={t.nav.admin}
                className="hidden h-10 w-10 items-center justify-center rounded-full text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)] sm:flex"
              >
                <User className="h-[18px] w-[18px] stroke-[1.75]" />
              </button>

              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={t.nav.cart}
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)]"
              >
                <ShoppingBag className="h-[18px] w-[18px] stroke-[1.75]" />
                {cartCount > 0 && (
                  <span className="absolute top-1.5 end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[10px] font-semibold text-[var(--color-on-primary)] tabular-nums">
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
          <div className="fixed inset-0 bg-[var(--color-overlay)]" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col border-e border-[var(--color-border)] bg-[var(--color-bg)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-4">
              <span className="font-display text-2xl font-semibold tracking-[0.14em] text-[var(--color-text)] glow-text">{brandTitle}</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label={t.catalog.close}
                className="flex h-10 w-10 items-center justify-center text-[var(--color-text)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-6 flex flex-col gap-1">
              {[
                { label: t.nav.home, href: '/' },
                { label: locale === 'ar' ? 'تشكيلة عيسي علي' : 'Eissa Aly Collection', href: '/brands/eissa-aly' },
                ...navItems,
                { label: locale === 'ar' ? 'وصفاتي الطبية' : 'My Prescriptions', href: '/account/prescriptions' },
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
                  className="rounded-md px-2 py-3 text-base font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-primary)]"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="mt-auto border-t border-[var(--color-border)] pt-4 text-xs text-[var(--color-text-muted)]">
              <p className="font-medium text-[var(--color-text)]">{t.brand.descriptor}</p>
              <p className="mt-1">{t.brand.slogan}</p>
            </div>
          </div>
        </div>
      )}

      {searchOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[var(--color-overlay)] ea-fade-in">
          <div className="w-full border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-3xl">
              <form onSubmit={submitSearch} className="flex items-center gap-3 border-b border-[var(--color-primary)] pb-2">
                <Search className="h-5 w-5 shrink-0 text-[var(--color-primary)]" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.catalog.searchPlaceholder}
                  className="w-full bg-transparent text-base text-[var(--color-text)] placeholder-[var(--color-text-subtle)] focus:outline-none sm:text-lg"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="whitespace-nowrap text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-primary)]"
                  >
                    {t.catalog.clearFilters}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  aria-label={t.catalog.close}
                  className="flex h-9 w-9 items-center justify-center text-[var(--color-text)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </form>

              {query.trim().length >= 2 && (
                <div className="mt-5">
                  {searching ? (
                    <p className="text-sm text-[var(--color-text-muted)]">...</p>
                  ) : suggestions.length === 0 ? (
                    <p className="text-sm text-[var(--color-text-muted)]">{t.catalog.noResults}</p>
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
                          className="glow-card-hover flex items-center gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 text-start transition-colors hover:bg-[var(--color-surface-soft)]"
                        >
                          <AutoCarousel
                            images={getProductImages(p)}
                            interval={3000}
                            alt={locale === 'ar' ? p.name_ar : p.name_en}
                            className="h-14 w-16 shrink-0 rounded"
                            imgClassName="object-cover"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs text-[var(--color-primary)]">
                              {locale === 'ar' ? p.brand_name_ar : p.brand_name_en}
                            </p>
                            <p className="truncate text-sm font-medium text-[var(--color-text)]">
                              {locale === 'ar' ? p.name_ar : p.name_en}
                            </p>
                            <p className="text-xs font-semibold tabular-nums text-[var(--color-accent)]">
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
