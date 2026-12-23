import { sanitizeHref } from './cms';

export type HomepageSectionType =
  | 'featured_products'
  | 'brand_marquee'
  | 'categories'
  | 'custom_banner'
  | 'newsletter'
  | 'carousel';

export interface HomepageHeroConfig {
  title_ar: string;
  title_en: string;
  subtitle_ar: string;
  subtitle_en: string;
  cta_primary_text_ar: string;
  cta_primary_text_en: string;
  cta_primary_href: string;
  cta_secondary_text_ar: string;
  cta_secondary_text_en: string;
  cta_secondary_href: string;
  background_image_url: string;
  overlay_opacity: number;
}

export interface HomepageCustomBannerConfig {
  image_url: string;
  title_ar: string;
  title_en: string;
  text_ar: string;
  text_en: string;
  cta_text_ar: string;
  cta_text_en: string;
  link_href: string;
}

export interface HomepageSectionItem {
  type: HomepageSectionType;
  enabled: boolean;
  order: number;
  config: Record<string, unknown>;
}

export interface HomepageCarouselSlide {
  image_url: string;
  title_ar: string;
  title_en: string;
  link_href: string;
}

export interface HomepageCarouselConfig {
  enabled: boolean;
  autoplay: boolean;
  interval_ms: number;
  slides: HomepageCarouselSlide[];
}

export interface HomepageConfig {
  hero: HomepageHeroConfig;
  sections: HomepageSectionItem[];
  carousel: HomepageCarouselConfig;
}

export interface HomepageApiResponse {
  config: HomepageConfig;
  updatedAt: string | null;
  updatedBy: number | null;
  updatedByName?: string | null;
}

export const ALLOWED_HOMEPAGE_SECTIONS: ReadonlySet<HomepageSectionType> = new Set([
  'featured_products',
  'brand_marquee',
  'categories',
  'custom_banner',
  'newsletter',
  'carousel',
]);

export const MIN_CAROUSEL_INTERVAL_MS = 1000;
export const MAX_CAROUSEL_INTERVAL_MS = 15000;
export const MAX_CAROUSEL_SLIDES = 12;

export const DEFAULT_CUSTOM_BANNER_CONFIG: HomepageCustomBannerConfig = {
  image_url: '',
  title_ar: '',
  title_en: '',
  text_ar: '',
  text_en: '',
  cta_text_ar: '',
  cta_text_en: '',
  link_href: '/offers',
};

export const DEFAULT_HOMEPAGE_CONFIG: HomepageConfig = {
  hero: {
    title_ar: 'شوف ستايلك.. وحدد رؤيتك.',
    title_en: 'See Your Style. Define Your Vision.',
    subtitle_ar: 'دار نظارات خاصة ووجهة منتقاة للعلامات البصرية العالمية.',
    subtitle_en: 'A private-label eyewear house and curated destination for international optical icons.',
    cta_primary_text_ar: 'تسوق الشمسية',
    cta_primary_text_en: 'Shop Sunglasses',
    cta_primary_href: '/sunglasses',
    cta_secondary_text_ar: 'استكشف الطبية',
    cta_secondary_text_en: 'Explore Optical',
    cta_secondary_href: '/optical-frames',
    background_image_url: '/src/assets/images/hero_eissa_aly_1797626936173.jpg',
    overlay_opacity: 0.62,
  },
  sections: [
    { type: 'brand_marquee', enabled: true, order: 1, config: {} },
    { type: 'featured_products', enabled: true, order: 2, config: {} },
    { type: 'categories', enabled: true, order: 3, config: {} },
    { type: 'carousel', enabled: false, order: 4, config: {} },
    { type: 'custom_banner', enabled: false, order: 5, config: { ...DEFAULT_CUSTOM_BANNER_CONFIG } },
    { type: 'newsletter', enabled: true, order: 6, config: {} },
  ],
  carousel: {
    enabled: false,
    autoplay: true,
    interval_ms: 5000,
    slides: [],
  },
};

export function cloneDefaultHomepageConfig(): HomepageConfig {
  return {
    hero: { ...DEFAULT_HOMEPAGE_CONFIG.hero },
    sections: DEFAULT_HOMEPAGE_CONFIG.sections.map((s) => ({ ...s, config: { ...s.config } })),
    carousel: {
      ...DEFAULT_HOMEPAGE_CONFIG.carousel,
      slides: DEFAULT_HOMEPAGE_CONFIG.carousel.slides.map((sl) => ({ ...sl })),
    },
  };
}

/**
 * Validates an image URL for hero, banner, or carousel slides.
 * Empty strings are allowed; non-empty values must be https://, http://, or a safe root-relative path.
 */
export function isValidHomepageImageUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 600) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractCustomBannerConfig(raw: Record<string, unknown> | undefined): HomepageCustomBannerConfig {
  const rec = raw && typeof raw === 'object' ? raw : {};
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const imgUrl = str(rec.image_url, 600);
  return {
    image_url: isValidHomepageImageUrl(imgUrl) ? imgUrl : '',
    title_ar: str(rec.title_ar, 160),
    title_en: str(rec.title_en, 160),
    text_ar: str(rec.text_ar, 500),
    text_en: str(rec.text_en, 500),
    cta_text_ar: str(rec.cta_text_ar, 80),
    cta_text_en: str(rec.cta_text_en, 80),
    link_href: sanitizeHref(rec.link_href) || '/offers',
  };
}

export function validateHomepagePayload(
  input: unknown
): { ok: true; config: HomepageConfig } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Homepage payload must be a JSON object.' };
  }
  const rec = input as Record<string, unknown>;
  const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  // 1. Hero validation
  const rawHero = rec.hero;
  if (!rawHero || typeof rawHero !== 'object' || Array.isArray(rawHero)) {
    return { ok: false, error: 'Missing or invalid "hero" configuration.' };
  }
  const h = rawHero as Record<string, unknown>;
  const bgUrl = typeof h.background_image_url === 'string' ? h.background_image_url.trim() : '';
  if (!isValidHomepageImageUrl(bgUrl)) {
    return { ok: false, error: 'Invalid hero background_image_url.' };
  }

  const rawOpacity = Number(h.overlay_opacity);
  if (!Number.isFinite(rawOpacity) || rawOpacity < 0 || rawOpacity > 1) {
    return { ok: false, error: 'hero.overlay_opacity must be a number between 0 and 1.' };
  }

  const hero: HomepageHeroConfig = {
    title_ar: str(h.title_ar, 200),
    title_en: str(h.title_en, 200),
    subtitle_ar: str(h.subtitle_ar, 400),
    subtitle_en: str(h.subtitle_en, 400),
    cta_primary_text_ar: str(h.cta_primary_text_ar, 80),
    cta_primary_text_en: str(h.cta_primary_text_en, 80),
    cta_primary_href: sanitizeHref(h.cta_primary_href) || '/sunglasses',
    cta_secondary_text_ar: str(h.cta_secondary_text_ar, 80),
    cta_secondary_text_en: str(h.cta_secondary_text_en, 80),
    cta_secondary_href: sanitizeHref(h.cta_secondary_href) || '/optical-frames',
    background_image_url: bgUrl,
    overlay_opacity: Math.round(rawOpacity * 100) / 100,
  };

  // 2. Sections validation
  if (!Array.isArray(rec.sections) || rec.sections.length === 0 || rec.sections.length > 12) {
    return { ok: false, error: 'Invalid "sections" array.' };
  }
  const seenTypes = new Set<HomepageSectionType>();
  const sections: HomepageSectionItem[] = [];
  for (let i = 0; i < rec.sections.length; i++) {
    const rawSec = rec.sections[i];
    if (!rawSec || typeof rawSec !== 'object' || Array.isArray(rawSec)) {
      return { ok: false, error: `Invalid section at index ${i}.` };
    }
    const s = rawSec as Record<string, unknown>;
    const type = typeof s.type === 'string' ? (s.type as HomepageSectionType) : ('' as HomepageSectionType);
    if (!ALLOWED_HOMEPAGE_SECTIONS.has(type)) {
      return { ok: false, error: `Unknown section type: ${String(s.type)}` };
    }
    if (seenTypes.has(type)) {
      return { ok: false, error: `Duplicate section type: ${type}` };
    }
    seenTypes.add(type);

    let cfg: Record<string, unknown> = {};
    if (type === 'custom_banner') {
      const rawCfg = (s.config && typeof s.config === 'object' && !Array.isArray(s.config)
        ? s.config
        : {}) as Record<string, unknown>;
      const bannerImg = typeof rawCfg.image_url === 'string' ? rawCfg.image_url.trim() : '';
      if (!isValidHomepageImageUrl(bannerImg)) {
        return { ok: false, error: 'Invalid custom_banner image_url.' };
      }
      cfg = { ...extractCustomBannerConfig(rawCfg) };
    }

    const rawOrder = Number(s.order);
    sections.push({
      type,
      enabled: Boolean(s.enabled),
      order: Number.isFinite(rawOrder) ? Math.max(0, Math.round(rawOrder)) : i + 1,
      config: cfg,
    });
  }

  // Ensure any omitted standard section types are appended disabled so admin always sees all 6
  let maxOrder = sections.reduce((m, s) => Math.max(m, s.order), 0);
  for (const defSec of DEFAULT_HOMEPAGE_CONFIG.sections) {
    if (!seenTypes.has(defSec.type)) {
      sections.push({
        type: defSec.type,
        enabled: false,
        order: ++maxOrder,
        config: { ...defSec.config },
      });
    }
  }
  sections.sort((a, b) => a.order - b.order);

  // 3. Carousel validation
  const rawCar = rec.carousel;
  if (!rawCar || typeof rawCar !== 'object' || Array.isArray(rawCar)) {
    return { ok: false, error: 'Missing or invalid "carousel" configuration.' };
  }
  const c = rawCar as Record<string, unknown>;
  const rawInterval = Number(c.interval_ms);
  if (
    !Number.isFinite(rawInterval) ||
    rawInterval < MIN_CAROUSEL_INTERVAL_MS ||
    rawInterval > MAX_CAROUSEL_INTERVAL_MS
  ) {
    return {
      ok: false,
      error: `carousel.interval_ms must be between ${MIN_CAROUSEL_INTERVAL_MS} and ${MAX_CAROUSEL_INTERVAL_MS}.`,
    };
  }
  if (!Array.isArray(c.slides) || c.slides.length > MAX_CAROUSEL_SLIDES) {
    return { ok: false, error: `carousel.slides must be an array of up to ${MAX_CAROUSEL_SLIDES} slides.` };
  }
  const slides: HomepageCarouselSlide[] = [];
  for (let i = 0; i < c.slides.length; i++) {
    const rawSlide = c.slides[i];
    if (!rawSlide || typeof rawSlide !== 'object' || Array.isArray(rawSlide)) {
      return { ok: false, error: `Invalid slide at index ${i}.` };
    }
    const sl = rawSlide as Record<string, unknown>;
    const imgUrl = typeof sl.image_url === 'string' ? sl.image_url.trim() : '';
    if (!isValidHomepageImageUrl(imgUrl)) {
      return { ok: false, error: `Invalid image_url in carousel slide ${i + 1}.` };
    }
    slides.push({
      image_url: imgUrl,
      title_ar: str(sl.title_ar, 160),
      title_en: str(sl.title_en, 160),
      link_href: sanitizeHref(sl.link_href),
    });
  }

  return {
    ok: true,
    config: {
      hero,
      sections,
      carousel: {
        enabled: Boolean(c.enabled),
        autoplay: Boolean(c.autoplay),
        interval_ms: Math.round(rawInterval),
        slides,
      },
    },
  };
}
