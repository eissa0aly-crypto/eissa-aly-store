import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ShieldCheck, Glasses, Truck, CheckCircle2 } from 'lucide-react';
import { BrandMarquee } from '../components/BrandMarquee';
import { HomeCarousel } from '../components/HomeCarousel';
import { ProductCard } from '../components/ProductCard';
import { SafeImage } from '../components/SafeImage';
import { useStore } from '../context/StoreContext';
import { STUDIO_IMAGES } from '../i18n/dictionary';
import { api } from '../services/api';
import { sanitizeHref } from '../types/cms';
import {
  cloneDefaultHomepageConfig,
  extractCustomBannerConfig,
  type HomepageConfig,
  type HomepageSectionItem,
} from '../types/homepage';
import type { Product } from '../types/store';

type FeaturedTab = 'new' | 'best' | 'trending' | 'optical' | 'contacts';

const CAT_IMAGE_MAP: Record<string, string> = {
  'men-sun': STUDIO_IMAGES.hero,
  'women-sun': STUDIO_IMAGES.sunglasses,
  'unisex-sun': STUDIO_IMAGES.craftsmanship,
  optical: STUDIO_IMAGES.optical,
  contacts: STUDIO_IMAGES.contacts,
  rx: STUDIO_IMAGES.rxLenses,
};

export function HomePage() {
  const { locale, dir, t, navigate, brands, toast } = useStore();
  const Arrow = dir === 'rtl' ? ArrowLeft : ArrowRight;
  const isAr = locale === 'ar';

  const [hpConfig, setHpConfig] = useState<HomepageConfig>(() => cloneDefaultHomepageConfig());
  const [houseProducts, setHouseProducts] = useState<Product[]>([]);
  const [featuredProducts, setFeaturedProducts] = useState<Product[]>([]);
  const [activeTab, setActiveTab] = useState<FeaturedTab>('new');
  const [loadingHouse, setLoadingHouse] = useState(true);
  const [loadingTab, setLoadingTab] = useState(true);
  const [email, setEmail] = useState('');
  const [subscribing, setSubscribing] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getHomepage()
      .then((res) => {
        if (alive && res && res.config) {
          setHpConfig(res.config);
        }
      })
      .catch(() => {
        // Fallback to default config silently
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoadingHouse(true);
    api
      .getProducts({ brand: 'eissa-aly', limit: 6 })
      .then((res) => {
        if (alive) setHouseProducts(res.products);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingHouse(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoadingTab(true);
    const params =
      activeTab === 'new'
        ? { new: true, limit: 6 }
        : activeTab === 'best'
        ? { bestseller: true, limit: 6 }
        : activeTab === 'trending'
        ? { type: 'sunglasses', sort: 'popular', limit: 6 }
        : activeTab === 'optical'
        ? { type: 'optical_frame', sort: 'popular', limit: 6 }
        : { type: 'contact_lens', sort: 'popular', limit: 6 };

    api
      .getProducts(params)
      .then((res) => {
        if (alive) setFeaturedProducts(res.products);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingTab(false);
      });
    return () => {
      alive = false;
    };
  }, [activeTab]);

  const intlBrands = brands.filter((b) => b.brand_type === 'international' && b.is_active).slice(0, 8);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubscribing(true);
    try {
      await api.subscribeNewsletter(email.trim(), locale);
      setEmail('');
      toast(t.home.newsletterSuccess, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Subscription failed', 'error');
    } finally {
      setSubscribing(false);
    }
  };

  const handleCtaNavigate = (rawHref: string, fallback: string) => {
    const safe = sanitizeHref(rawHref) || fallback;
    if (/^https?:\/\//i.test(safe)) {
      window.location.assign(safe);
    } else {
      navigate(safe);
    }
  };

  const tabs: Array<{ id: FeaturedTab; label: string }> = [
    { id: 'new', label: t.home.tabNew },
    { id: 'best', label: t.home.tabBest },
    { id: 'trending', label: t.home.tabTrending },
    { id: 'optical', label: t.home.tabOptical },
    { id: 'contacts', label: t.home.tabContacts },
  ];

  const trustIcons = [ShieldCheck, Glasses, CheckCircle2, Truck];

  const hero = hpConfig.hero;
  const heroBg = hero.background_image_url || STUDIO_IMAGES.hero;
  const heroTitle = (isAr ? hero.title_ar : hero.title_en) || t.hero.headline;
  const heroSubtitle = (isAr ? hero.subtitle_ar : hero.subtitle_en) || t.hero.subhead;
  const heroCtaPrimary = (isAr ? hero.cta_primary_text_ar : hero.cta_primary_text_en) || t.hero.ctaPrimary;
  const heroCtaSecondary = (isAr ? hero.cta_secondary_text_ar : hero.cta_secondary_text_en) || t.hero.ctaSecondary;
  const overlayPeak = Math.min(1, Math.max(0, hero.overlay_opacity) + (hero.overlay_opacity > 0 ? 0.24 : 0));
  const overlayMid = Math.min(1, Math.max(0, hero.overlay_opacity) * 0.78);
  const overlayEnd = Math.min(1, Math.max(0, hero.overlay_opacity) * 0.32);

  const enabledSections = useMemo(
    () =>
      [...(hpConfig.sections || [])]
        .filter((s) => s.enabled)
        .sort((a, b) => a.order - b.order),
    [hpConfig.sections]
  );

  const renderStaticEditorialBlocks = () => (
    <>
      {/* Promotional Banner — Prescription Lens Configuration */}
      <section className="mx-auto max-w-[1380px] px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
        <div className="glow-card grid grid-cols-1 items-stretch overflow-hidden rounded-xl border border-[var(--color-inverse-border)] bg-[var(--color-inverse-bg)] text-[var(--color-inverse-text)] lg:grid-cols-2">
          <div className="flex flex-col justify-center p-8 sm:p-12 lg:p-16">
            <p className="text-xs font-semibold tracking-[0.2em] text-[var(--color-primary)] uppercase">
              {t.home.promoEyebrow}
            </p>
            <h2
              className="font-display mt-3 text-3xl sm:text-4xl font-medium leading-tight text-[var(--color-inverse-text)]"
              style={{ textWrap: 'balance' }}
            >
              {t.home.promoTitle}
            </h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-[var(--color-inverse-muted)]">
              {t.home.promoDesc}
            </p>
            <div className="mt-8">
              <button
                type="button"
                onClick={() => navigate('/optical-frames')}
                className="neon-gradient inline-flex items-center gap-2 rounded-md px-6 py-3 text-sm font-semibold transition-transform hover:-translate-y-0.5"
              >
                <span>{t.home.promoCta}</span>
                <Arrow className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="min-h-[300px] lg:min-h-full">
            <SafeImage
              src={STUDIO_IMAGES.rxLenses}
              alt={t.home.promoTitle}
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Brand Story */}
      <section className="border-y border-[var(--color-border)] bg-[var(--color-surface-soft)]">
        <div className="mx-auto grid max-w-[1380px] grid-cols-1 items-stretch gap-0 lg:grid-cols-2">
          <div className="min-h-[340px] lg:min-h-[500px]">
            <SafeImage
              src={STUDIO_IMAGES.craftsmanship}
              alt="Eissa Aly eyewear design atelier"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col justify-center px-6 py-14 sm:px-12 lg:px-16">
            <p className="text-xs font-semibold tracking-[0.18em] text-[var(--color-primary)] uppercase">
              {t.home.storyEyebrow}
            </p>
            <h2
              className="font-display mt-3 text-3xl sm:text-4xl font-medium leading-tight text-[var(--color-text)]"
              style={{ textWrap: 'balance' }}
            >
              {t.home.storyTitle}
            </h2>
            <p className="mt-5 text-sm sm:text-[15px] leading-relaxed text-[var(--color-text-muted)]">
              {t.home.storyBody1}
            </p>
            <p className="mt-4 text-sm sm:text-[15px] leading-relaxed text-[var(--color-text-muted)]">
              {t.home.storyBody2}
            </p>
            <div className="mt-8">
              <button
                type="button"
                onClick={() => navigate('/about')}
                className="inline-flex items-center gap-2 border-b border-[var(--color-primary)] pb-0.5 text-sm font-medium text-[var(--color-text)] hover:text-[var(--color-primary)]"
              >
                <span>{t.home.storyCta}</span>
                <Arrow className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Trust Section */}
      <section className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {t.home.trustItems.map((item, idx) => {
            const Icon = trustIcons[idx] || ShieldCheck;
            return (
              <div key={item.title} className="border-t border-[var(--color-border)] pt-5">
                <Icon className="h-5 w-5 text-[var(--color-primary)] stroke-[1.5]" />
                <h3 className="mt-3 text-sm font-semibold text-[var(--color-text)]">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-muted)]">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );

  const renderSection = (section: HomepageSectionItem) => {
    switch (section.type) {
      case 'brand_marquee':
        return <BrandMarquee key="brand_marquee" />;

      case 'featured_products':
        return (
          <div key="featured_products">
            {/* Shop EISSA ALY Private-Label Collection */}
            <section className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
              <div className="flex flex-col items-start justify-between gap-4 border-b border-[var(--color-border)] pb-6 sm:flex-row sm:items-end">
                <div className="max-w-xl">
                  <p className="text-xs font-semibold tracking-[0.18em] text-[var(--color-primary)] uppercase">
                    {t.home.houseEyebrow}
                  </p>
                  <h2 className="font-display mt-2 text-3xl sm:text-4xl font-medium text-[var(--color-text)]">
                    {t.home.houseTitle}
                  </h2>
                  <p className="mt-2 text-sm text-[var(--color-text-muted)] leading-relaxed">{t.home.houseDesc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/brands/eissa-aly')}
                  className="inline-flex items-center gap-2 text-sm font-medium text-[var(--color-text)] border-b border-[var(--color-primary)] pb-0.5 transition-colors hover:text-[var(--color-primary)] whitespace-nowrap shrink-0"
                >
                  <span>{t.home.viewAllHouse}</span>
                  <Arrow className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {loadingHouse
                  ? Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className="animate-pulse">
                        <div className="aspect-[4/3] rounded-lg bg-[var(--color-surface-alt)]" />
                        <div className="mt-3 h-3 w-20 rounded bg-[var(--color-surface-alt)]" />
                        <div className="mt-2 h-4 w-48 rounded bg-[var(--color-surface-alt)]" />
                      </div>
                    ))
                  : houseProducts.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            </section>

            {/* Curated International Brands Directory */}
            <section className="border-y border-[var(--color-border)] bg-[var(--color-surface)]">
              <div className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
                <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
                  <div className="max-w-xl">
                    <p className="text-xs font-semibold tracking-[0.18em] text-[var(--color-text-muted)] uppercase">
                      {t.home.intlEyebrow}
                    </p>
                    <h2 className="font-display mt-2 text-3xl sm:text-4xl font-medium text-[var(--color-text)]">
                      {t.home.intlTitle}
                    </h2>
                    <p className="mt-2 text-sm text-[var(--color-text-muted)] leading-relaxed">{t.home.intlDesc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/brands')}
                    className="inline-flex items-center gap-2 text-sm font-medium text-[var(--color-text)] border-b border-[var(--color-primary)] pb-0.5 hover:text-[var(--color-primary)] whitespace-nowrap shrink-0"
                  >
                    <span>{t.home.viewAllBrands}</span>
                    <Arrow className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {intlBrands.map((brand) => (
                    <button
                      key={brand.id}
                      type="button"
                      onClick={() => navigate(`/brands/${brand.slug}`)}
                      className="group glow-card-hover flex flex-col items-start justify-between rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-6 text-start transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-surface)]"
                    >
                      <span className="text-sm sm:text-base font-medium tracking-[0.18em] text-[var(--color-text)]">
                        {brand.name_en}
                      </span>
                      <div className="mt-4 flex w-full items-center justify-between text-xs text-[var(--color-text-muted)]">
                        <span>{isAr ? brand.name_ar : t.brand.internationalLabel}</span>
                        <Arrow className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </button>
                  ))}
                </div>
                <p className="mt-6 text-xs text-[var(--color-text-subtle)]">{t.home.intlNote}</p>
              </div>
            </section>

            {/* Featured Collections Tabs */}
            <section className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
              <div className="flex flex-col items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5 lg:flex-row lg:items-center">
                <h2 className="font-display text-3xl sm:text-4xl font-medium text-[var(--color-text)]">
                  {t.home.featuredCollections}
                </h2>
                <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[var(--color-surface-soft)] p-1 border border-[var(--color-border)]">
                  {tabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`whitespace-nowrap shrink-0 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                        activeTab === tab.id
                          ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-sm'
                          : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {loadingTab
                  ? Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className="animate-pulse">
                        <div className="aspect-[4/3] rounded-lg bg-[var(--color-surface-alt)]" />
                        <div className="mt-3 h-3 w-20 rounded bg-[var(--color-surface-alt)]" />
                        <div className="mt-2 h-4 w-48 rounded bg-[var(--color-surface-alt)]" />
                      </div>
                    ))
                  : featuredProducts.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            </section>
          </div>
        );

      case 'categories':
        return (
          <section key="categories" className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <h2 className="font-display text-3xl sm:text-4xl font-medium text-[var(--color-text)]">
              {t.home.shopByCategory}
            </h2>
            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {t.home.catCards.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => navigate(cat.href)}
                  className="group glow-card-hover flex flex-col overflow-hidden rounded-lg bg-[var(--color-surface)] text-start border border-[var(--color-border)] transition-colors hover:border-[var(--color-primary)]"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[var(--color-surface-soft)]">
                    <SafeImage
                      src={CAT_IMAGE_MAP[cat.key]}
                      alt={cat.title}
                      className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <h3 className="font-display text-2xl font-medium text-[var(--color-text)]">{cat.title}</h3>
                    <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">{cat.desc}</p>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[var(--color-primary)] uppercase">
                      <span>{isAr ? 'استكشف' : 'Explore'}</span>
                      <Arrow className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );

      case 'carousel':
        if (!hpConfig.carousel.enabled) return null;
        return (
          <HomeCarousel
            key="carousel"
            carousel={hpConfig.carousel}
            locale={locale}
            onNavigate={(href) => handleCtaNavigate(href, '/')}
          />
        );

      case 'custom_banner': {
        const banner = extractCustomBannerConfig(section.config);
        const title = isAr ? banner.title_ar : banner.title_en;
        const text = isAr ? banner.text_ar : banner.text_en;
        const cta = (isAr ? banner.cta_text_ar : banner.cta_text_en) || (isAr ? 'اكتشف المزيد' : 'Explore');
        if (!banner.image_url && !title && !text) return null;
        return (
          <section key="custom_banner" className="mx-auto max-w-[1380px] px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
            <div className="glow-card grid grid-cols-1 items-stretch overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] lg:grid-cols-2">
              <div className="flex flex-col justify-center p-8 sm:p-12 lg:p-16">
                {title && (
                  <h2
                    className="font-display text-3xl sm:text-4xl font-medium leading-tight text-[var(--color-text)]"
                    style={{ textWrap: 'balance' }}
                  >
                    {title}
                  </h2>
                )}
                {text && (
                  <p className="mt-4 max-w-md text-sm leading-relaxed text-[var(--color-text-muted)]">
                    {text}
                  </p>
                )}
                {banner.link_href && (
                  <div className="mt-8">
                    <button
                      type="button"
                      onClick={() => handleCtaNavigate(banner.link_href, '/offers')}
                      className="neon-gradient inline-flex items-center gap-2 rounded-md px-6 py-3 text-sm font-semibold transition-transform hover:-translate-y-0.5"
                    >
                      <span>{cta}</span>
                      <Arrow className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
              {banner.image_url && (
                <div className="min-h-[260px] lg:min-h-[340px] bg-[var(--color-surface-soft)]">
                  <SafeImage src={banner.image_url} alt={title || 'Campaign banner'} className="h-full w-full object-cover" />
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'newsletter':
        return (
          <section key="newsletter" className="border-t border-[var(--color-border)] bg-[var(--color-surface)]">
            <div className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[var(--color-text)]">
                {t.home.newsletterTitle}
              </h2>
              <p className="mt-2.5 text-sm text-[var(--color-text-muted)]">{t.home.newsletterDesc}</p>
              <form onSubmit={handleSubscribe} className="mt-7 flex flex-col gap-3 sm:flex-row">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.home.newsletterPlaceholder}
                  className="flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3 text-sm text-[var(--color-text)] placeholder-[var(--color-text-subtle)] focus:border-[var(--color-primary)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={subscribing}
                  className="neon-gradient rounded-md px-7 py-3 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  {t.home.newsletterBtn}
                </button>
              </form>
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  const newsletterAtEnd = enabledSections.length > 0 && enabledSections[enabledSections.length - 1].type === 'newsletter';

  return (
    <div className="w-full">
      {/* 1. Dynamic Editorial Hero Campaign */}
      <section className="relative overflow-hidden bg-[var(--color-inverse-bg)] text-[var(--color-inverse-text)]">
        <div className="relative min-h-[540px] lg:min-h-[650px] w-full">
          <SafeImage
            src={heroBg}
            alt={heroTitle}
            loading="eager"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                dir === 'rtl'
                  ? `linear-gradient(270deg, rgba(8,10,16,${overlayPeak.toFixed(2)}) 0%, rgba(8,10,16,${overlayMid.toFixed(2)}) 55%, rgba(8,10,16,${overlayEnd.toFixed(2)}) 100%)`
                  : `linear-gradient(90deg, rgba(8,10,16,${overlayPeak.toFixed(2)}) 0%, rgba(8,10,16,${overlayMid.toFixed(2)}) 55%, rgba(8,10,16,${overlayEnd.toFixed(2)}) 100%)`,
            }}
          />

          <div className="relative z-10 mx-auto flex min-h-[540px] lg:min-h-[650px] max-w-[1380px] flex-col justify-end px-4 pb-16 pt-28 sm:px-6 lg:justify-center lg:px-8 lg:pb-20">
            <div className="max-w-xl">
              <p className="text-xs font-semibold tracking-[0.22em] text-[var(--color-primary)] uppercase glow-text">
                {t.hero.kicker}
              </p>
              <h1
                className="font-display mt-4 font-medium leading-[1.06] text-white"
                style={{ fontSize: 'clamp(2.5rem, 5vw, 4.25rem)', textWrap: 'balance' }}
              >
                {heroTitle}
              </h1>
              <p className="mt-5 max-w-md text-sm sm:text-base leading-relaxed text-[#E7E1D8]">
                {heroSubtitle}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleCtaNavigate(hero.cta_primary_href, '/sunglasses')}
                  className="neon-gradient glow-border inline-flex items-center gap-2 rounded-md border border-transparent px-6 py-3 text-sm font-semibold transition-transform hover:-translate-y-0.5 whitespace-nowrap"
                >
                  <span>{heroCtaPrimary}</span>
                  <Arrow className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleCtaNavigate(hero.cta_secondary_href, '/optical-frames')}
                  className="glow-card-hover inline-flex items-center gap-2 rounded-md border border-white/50 bg-black/30 px-6 py-3 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:border-[var(--color-primary)] hover:bg-black/60 whitespace-nowrap"
                >
                  <span>{heroCtaSecondary}</span>
                </button>
              </div>
              <p className="mt-6 text-[11px] tracking-[0.22em] text-[#C7BFAE]">
                {t.brand.descriptor}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Dynamic Ordered Sections */}
      {newsletterAtEnd ? (
        <>
          {enabledSections.slice(0, -1).map(renderSection)}
          {renderStaticEditorialBlocks()}
          {renderSection(enabledSections[enabledSections.length - 1])}
        </>
      ) : (
        <>
          {enabledSections.map(renderSection)}
          {renderStaticEditorialBlocks()}
        </>
      )}
    </div>
  );
}
