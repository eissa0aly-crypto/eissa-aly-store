export interface FontConfig {
  heading_font: string;
  body_font: string;
  arabic_font: string;
  google_fonts_url: string;
}

export interface FontApiResponse {
  fonts: FontConfig;
  updatedAt: string | null;
  updatedBy: number | null;
  updatedByName?: string | null;
}

export interface FontPreset {
  id: string;
  labelEn: string;
  labelAr: string;
  config: FontConfig;
}

export const FONTS_STORAGE_KEY = 'eissa-fonts-v1';
const FONT_LINK_ELEMENT_ID = 'eissa-dynamic-google-fonts';

export const FONT_NAME_RE = /^[A-Za-z0-9 \-]+$/;
export const GOOGLE_FONTS_URL_PREFIX = 'https://fonts.googleapis.com/';

export const ARABIC_FONTS: readonly string[] = [
  'Cairo',
  'Tajawal',
  'Almarai',
  'Changa',
  'El Messiri',
  'Lateef',
  'Amiri',
  'Reem Kufi',
  'Noto Kufi Arabic',
  'IBM Plex Sans Arabic',
] as const;

export const LATIN_FONTS: readonly string[] = [
  'Inter',
  'Poppins',
  'Montserrat',
  'Roboto',
  'Open Sans',
  'Lato',
  'Raleway',
  'Nunito',
  'Work Sans',
  'DM Sans',
  'Playfair Display',
  'Space Grotesk',
] as const;

export const ALL_FONTS: readonly string[] = [...ARABIC_FONTS, ...LATIN_FONTS] as const;

export const DEFAULT_FONT_CONFIG: FontConfig = {
  heading_font: 'Cairo',
  body_font: 'Cairo',
  arabic_font: 'Cairo',
  google_fonts_url: '',
};

export const FONT_PRESETS: readonly FontPreset[] = [
  {
    id: 'modern-arabic',
    labelEn: 'Modern Cairo',
    labelAr: 'كايرو العصري',
    config: { heading_font: 'Cairo', body_font: 'Cairo', arabic_font: 'Cairo', google_fonts_url: '' },
  },
  {
    id: 'editorial-luxury',
    labelEn: 'Editorial Luxury',
    labelAr: 'فخامة تحريرية',
    config: {
      heading_font: 'Playfair Display',
      body_font: 'DM Sans',
      arabic_font: 'Amiri',
      google_fonts_url: '',
    },
  },
  {
    id: 'clean-minimal',
    labelEn: 'Clean Minimal',
    labelAr: 'بسيط ونظيف',
    config: {
      heading_font: 'Space Grotesk',
      body_font: 'Inter',
      arabic_font: 'IBM Plex Sans Arabic',
      google_fonts_url: '',
    },
  },
  {
    id: 'soft-tajawal',
    labelEn: 'Soft Tajawal',
    labelAr: 'تجوال الناعم',
    config: {
      heading_font: 'Poppins',
      body_font: 'Open Sans',
      arabic_font: 'Tajawal',
      google_fonts_url: '',
    },
  },
  {
    id: 'kufi-bold',
    labelEn: 'Kufi Architectural',
    labelAr: 'كوفي معماري',
    config: {
      heading_font: 'Montserrat',
      body_font: 'Lato',
      arabic_font: 'Noto Kufi Arabic',
      google_fonts_url: '',
    },
  },
] as const;

export function isValidGoogleFontsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (!trimmed.startsWith(GOOGLE_FONTS_URL_PREFIX)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname === 'fonts.googleapis.com';
  } catch {
    return false;
  }
}

export function validateFontPayload(
  input: unknown
): { ok: true; config: FontConfig } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Font payload must be a JSON object.' };
  }
  const rec = input as Record<string, unknown>;
  const allowed = new Set(['heading_font', 'body_font', 'arabic_font', 'google_fonts_url']);
  for (const key of Object.keys(rec)) {
    if (!allowed.has(key)) {
      return { ok: false, error: `Unknown font field: ${key}` };
    }
  }

  const heading = typeof rec.heading_font === 'string' ? rec.heading_font.trim() : '';
  const body = typeof rec.body_font === 'string' ? rec.body_font.trim() : '';
  const arabic = typeof rec.arabic_font === 'string' ? rec.arabic_font.trim() : '';
  const url = typeof rec.google_fonts_url === 'string' ? rec.google_fonts_url.trim() : '';

  for (const [label, val] of [
    ['heading_font', heading],
    ['body_font', body],
    ['arabic_font', arabic],
  ] as const) {
    if (!val || val.length > 64 || !FONT_NAME_RE.test(val)) {
      return { ok: false, error: `Invalid ${label}. Allowed: letters, digits, spaces, hyphens.` };
    }
  }

  if (url.length > 600 || !isValidGoogleFontsUrl(url)) {
    return { ok: false, error: 'google_fonts_url must be empty or start with https://fonts.googleapis.com/.' };
  }

  return {
    ok: true,
    config: {
      heading_font: heading,
      body_font: body,
      arabic_font: arabic,
      google_fonts_url: url,
    },
  };
}

export function buildGoogleFontsUrl(config: FontConfig): string {
  if (config.google_fonts_url && isValidGoogleFontsUrl(config.google_fonts_url)) {
    return config.google_fonts_url;
  }
  const families = Array.from(new Set([config.heading_font, config.body_font, config.arabic_font]))
    .map((f) => f.trim())
    .filter((f) => f && FONT_NAME_RE.test(f));

  if (families.length === 0) return '';
  const params = families
    .map((name) => `family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;500;600;700`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${params}&display=swap`;
}

export function applyFonts(config: FontConfig): void {
  if (typeof document === 'undefined') return;
  const checked = validateFontPayload(config);
  const safe = checked.ok ? checked.config : DEFAULT_FONT_CONFIG;
  const root = document.documentElement;

  const quote = (f: string) => `"${f.replace(/"/g, '')}"`;
  root.style.setProperty('--font-heading', quote(safe.heading_font));
  root.style.setProperty('--font-body', quote(safe.body_font));
  root.style.setProperty('--font-arabic', quote(safe.arabic_font));

  const href = buildGoogleFontsUrl(safe);
  if (href) {
    let link = document.getElementById(FONT_LINK_ELEMENT_ID) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = FONT_LINK_ELEMENT_ID;
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.href !== href) {
      link.href = href;
    }
  }
}

export function getStoredFonts(): FontConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_FONT_CONFIG };
  try {
    const raw = window.localStorage.getItem(FONTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FONT_CONFIG };
    const parsed = JSON.parse(raw) as unknown;
    const checked = validateFontPayload(parsed);
    return checked.ok ? checked.config : { ...DEFAULT_FONT_CONFIG };
  } catch {
    return { ...DEFAULT_FONT_CONFIG };
  }
}

export function saveFontsLocal(config: FontConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const checked = validateFontPayload(config);
    const safe = checked.ok ? checked.config : DEFAULT_FONT_CONFIG;
    window.localStorage.setItem(FONTS_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore quota errors
  }
}

export function resetFonts(): FontConfig {
  const def = { ...DEFAULT_FONT_CONFIG };
  saveFontsLocal(def);
  applyFonts(def);
  return def;
}
