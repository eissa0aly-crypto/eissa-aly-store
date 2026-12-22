import {
  DEFAULT_THEME_CONFIG,
  validateThemePayload,
  type GlowIntensity,
  type ThemeConfig,
} from './ThemeConfig';

export type { GlowIntensity, ThemeConfig, ThemeMode, ThemeApiResponse } from './ThemeConfig';
export { DEFAULT_THEME_CONFIG } from './ThemeConfig';

export interface ThemePreset {
  id: string;
  labelEn: string;
  labelAr: string;
  config: ThemeConfig;
}

export const THEME_STORAGE_KEY = 'eissa_aly_theme_v1';

export const GLOW_BLUR_MAP: Record<GlowIntensity, string> = {
  off: '0px',
  soft: '12px',
  strong: '24px',
};

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'luxury-gold',
    labelEn: 'Luxury Gold',
    labelAr: 'ذهبي فاخر',
    config: { ...DEFAULT_THEME_CONFIG },
  },
  {
    id: 'neon-cyan-pink',
    labelEn: 'Neon Cyan / Pink',
    labelAr: 'نيون سماوي / وردي',
    config: {
      name: 'neon-cyan-pink',
      primary: '#00F0FF',
      secondary: '#FF00AA',
      accent: '#FF00AA',
      background: '#07090F',
      surface: '#0F1422',
      text: '#E8F8FF',
      glowIntensity: 'strong',
      mode: 'dark',
    },
  },
  {
    id: 'neon-green-purple',
    labelEn: 'Neon Green / Purple',
    labelAr: 'نيون أخضر / بنفسجي',
    config: {
      name: 'neon-green-purple',
      primary: '#00FF88',
      secondary: '#B400FF',
      accent: '#00FF88',
      background: '#070B0A',
      surface: '#101715',
      text: '#E9FFF5',
      glowIntensity: 'strong',
      mode: 'dark',
    },
  },
  {
    id: 'neon-yellow-pink',
    labelEn: 'Neon Yellow / Pink',
    labelAr: 'نيون أصفر / وردي',
    config: {
      name: 'neon-yellow-pink',
      primary: '#FFEA00',
      secondary: '#FF00AA',
      accent: '#FFEA00',
      background: '#0B080F',
      surface: '#16101E',
      text: '#FFFBE6',
      glowIntensity: 'strong',
      mode: 'dark',
    },
  },
  {
    id: 'cyberpunk',
    labelEn: 'Cyberpunk',
    labelAr: 'سايبربانك',
    config: {
      name: 'cyberpunk',
      primary: '#00F0FF',
      secondary: '#FF00AA',
      accent: '#FFEA00',
      background: '#05060D',
      surface: '#0E1122',
      text: '#F0F6FF',
      glowIntensity: 'strong',
      mode: 'dark',
    },
  },
  {
    id: 'matrix',
    labelEn: 'Matrix',
    labelAr: 'ماتريكس',
    config: {
      name: 'matrix',
      primary: '#00FF88',
      secondary: '#000000',
      accent: '#00FF88',
      background: '#020604',
      surface: '#07140D',
      text: '#D8FFE9',
      glowIntensity: 'strong',
      mode: 'dark',
    },
  },
  {
    id: 'sunset-glow',
    labelEn: 'Sunset Glow',
    labelAr: 'توهج الغروب',
    config: {
      name: 'sunset-glow',
      primary: '#FF6600',
      secondary: '#FF00AA',
      accent: '#FF6600',
      background: '#0D0609',
      surface: '#1B0D14',
      text: '#FFF2EB',
      glowIntensity: 'soft',
      mode: 'dark',
    },
  },
] as const;

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgbTuple(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastingTextColor(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.45 ? '#0B0D12' : '#FFFFFF';
}

export function buildThemeCssVars(config: ThemeConfig): Record<string, string> {
  const [pr, pg, pb] = hexToRgbTuple(config.primary);
  const [ar, ag, ab] = hexToRgbTuple(config.accent);
  const isDark = config.mode === 'dark';
  const glowBlur = GLOW_BLUR_MAP[config.glowIntensity] || '0px';

  return {
    '--color-primary': config.primary,
    '--color-secondary': config.secondary,
    '--color-accent': config.accent,
    '--color-bg': config.background,
    '--color-surface': config.surface,
    '--color-text': config.text,
    '--glow-intensity': config.glowIntensity,
    '--glow-blur': glowBlur,
    '--glow-rgb': `${pr}, ${pg}, ${pb}`,
    '--accent-rgb': `${ar}, ${ag}, ${ab}`,
    '--color-on-primary': getContrastingTextColor(config.primary),
    '--color-on-secondary': getContrastingTextColor(config.secondary),
    '--color-on-accent': getContrastingTextColor(config.accent),
    '--color-surface-soft': isDark
      ? `color-mix(in srgb, ${config.text} 6%, ${config.surface})`
      : `color-mix(in srgb, ${config.text} 5%, ${config.background})`,
    '--color-surface-alt': isDark
      ? `color-mix(in srgb, ${config.text} 11%, ${config.surface})`
      : `color-mix(in srgb, ${config.text} 9%, ${config.background})`,
    '--color-border': isDark
      ? `color-mix(in srgb, ${config.primary} 28%, ${config.surface})`
      : `color-mix(in srgb, ${config.text} 14%, ${config.background})`,
    '--color-text-muted': isDark
      ? `color-mix(in srgb, ${config.text} 74%, ${config.background})`
      : `color-mix(in srgb, ${config.text} 72%, ${config.background})`,
    '--color-text-subtle': isDark
      ? `color-mix(in srgb, ${config.text} 56%, ${config.background})`
      : `color-mix(in srgb, ${config.text} 55%, ${config.background})`,
    '--color-header-bg': `color-mix(in srgb, ${config.background} 92%, transparent)`,
    '--color-inverse-bg': isDark ? config.surface : config.secondary,
    '--color-inverse-text': isDark ? config.text : '#F7F7F5',
    '--color-inverse-muted': isDark
      ? `color-mix(in srgb, ${config.text} 68%, ${config.surface})`
      : '#C7BFAE',
    '--color-inverse-border': isDark
      ? `color-mix(in srgb, ${config.primary} 30%, ${config.surface})`
      : `color-mix(in srgb, #FFFFFF 12%, ${config.secondary})`,
    '--color-danger': isDark ? '#FF5C72' : '#8B3A2E',
    '--color-danger-bg': isDark ? 'rgba(255, 92, 114, 0.14)' : '#FBF1EF',
    '--color-overlay': isDark ? 'rgba(2, 4, 10, 0.72)' : 'rgba(20, 20, 18, 0.42)',
  };
}

export function applyTheme(config: ThemeConfig): void {
  if (typeof document === 'undefined') return;
  const validated = validateThemePayload(config);
  const safe = validated.ok ? validated.config : DEFAULT_THEME_CONFIG;
  const root = document.documentElement;
  const vars = buildThemeCssVars(safe);

  for (const [prop, value] of Object.entries(vars)) {
    root.style.setProperty(prop, value);
  }
  root.dataset.theme = safe.name;
  root.dataset.themeMode = safe.mode;
  root.dataset.glow = safe.glowIntensity;
  root.style.colorScheme = safe.mode;
}

export function getStoredTheme(): ThemeConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_THEME_CONFIG };
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_THEME_CONFIG };
    const parsed = JSON.parse(raw) as unknown;
    const result = validateThemePayload(parsed);
    return result.ok ? result.config : { ...DEFAULT_THEME_CONFIG };
  } catch {
    return { ...DEFAULT_THEME_CONFIG };
  }
}

export function saveThemeLocal(config: ThemeConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const result = validateThemePayload(config);
    const safe = result.ok ? result.config : DEFAULT_THEME_CONFIG;
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetTheme(): ThemeConfig {
  const def = { ...DEFAULT_THEME_CONFIG };
  saveThemeLocal(def);
  applyTheme(def);
  return def;
}
