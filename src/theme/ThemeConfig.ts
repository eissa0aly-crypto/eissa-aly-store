export type GlowIntensity = 'off' | 'soft' | 'strong';
export type ThemeMode = 'dark' | 'light';

export interface ThemeConfig {
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  glowIntensity: GlowIntensity;
  mode: ThemeMode;
}

export interface ThemeApiResponse {
  theme: ThemeConfig;
  updatedAt: string | null;
  updatedBy: number | null;
  updatedByName?: string | null;
}

export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export const GLOW_INTENSITIES: readonly GlowIntensity[] = ['off', 'soft', 'strong'] as const;
export const THEME_MODES: readonly ThemeMode[] = ['dark', 'light'] as const;

export const ALLOWED_THEME_KEYS: ReadonlySet<string> = new Set([
  'name',
  'primary',
  'secondary',
  'accent',
  'background',
  'surface',
  'text',
  'glowIntensity',
  'mode',
]);

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  name: 'luxury-gold',
  primary: '#C9A227',
  secondary: '#1F2937',
  accent: '#C9A227',
  background: '#F7F7F5',
  surface: '#FFFFFF',
  text: '#1F2937',
  glowIntensity: 'off',
  mode: 'light',
};

const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;

export function pickThemeFields(input: ThemeConfig): ThemeConfig {
  return {
    name: input.name,
    primary: input.primary.toUpperCase(),
    secondary: input.secondary.toUpperCase(),
    accent: input.accent.toUpperCase(),
    background: input.background.toUpperCase(),
    surface: input.surface.toUpperCase(),
    text: input.text.toUpperCase(),
    glowIntensity: input.glowIntensity,
    mode: input.mode,
  };
}

export function validateThemePayload(
  input: unknown
): { ok: true; config: ThemeConfig } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Theme payload must be a JSON object.' };
  }

  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 0) {
    return { ok: false, error: 'Theme payload cannot be empty.' };
  }

  for (const key of keys) {
    if (!ALLOWED_THEME_KEYS.has(key)) {
      return { ok: false, error: `Unknown theme field: ${key}` };
    }
  }

  const { name, primary, secondary, accent, background, surface, text, glowIntensity, mode } = record;

  if (typeof name !== 'string' || !NAME_RE.test(name.trim())) {
    return { ok: false, error: 'Invalid theme name (alphanumeric, hyphen, underscore, max 48 chars).' };
  }

  const colorFields: Array<[string, unknown]> = [
    ['primary', primary],
    ['secondary', secondary],
    ['accent', accent],
    ['background', background],
    ['surface', surface],
    ['text', text],
  ];

  for (const [fieldName, value] of colorFields) {
    if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
      return { ok: false, error: `Invalid hex color for "${fieldName}". Expected #RRGGBB.` };
    }
  }

  if (typeof glowIntensity !== 'string' || !GLOW_INTENSITIES.includes(glowIntensity as GlowIntensity)) {
    return { ok: false, error: 'Invalid glowIntensity. Expected "off", "soft", or "strong".' };
  }

  if (typeof mode !== 'string' || !THEME_MODES.includes(mode as ThemeMode)) {
    return { ok: false, error: 'Invalid mode. Expected "dark" or "light".' };
  }

  return {
    ok: true,
    config: pickThemeFields({
      name: name.trim(),
      primary: primary as string,
      secondary: secondary as string,
      accent: accent as string,
      background: background as string,
      surface: surface as string,
      text: text as string,
      glowIntensity: glowIntensity as GlowIntensity,
      mode: mode as ThemeMode,
    }),
  };
}
