import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ExternalLink, Image as ImageIcon, Moon, Palette, RotateCcw, Save, Sparkles, Sun, X } from 'lucide-react';
import { MediaPickerModal } from '../../components/MediaPickerModal';
import { api, type ApiError } from '../../services/api';
import type { MediaFileItem } from '../../types/cms';
import type { SiteSettings } from '../../types/store';
import {
  HEX_COLOR_RE,
  validateThemePayload,
  type GlowIntensity,
  type ThemeConfig,
  type ThemeMode,
} from '../../theme/ThemeConfig';
import {
  applyTheme,
  buildThemeCssVars,
  DEFAULT_THEME_CONFIG,
  getStoredTheme,
  saveThemeLocal,
  THEME_PRESETS,
} from '../../theme/themeEngine';

interface ThemeSettingsProps {
  locale: 'ar' | 'en';
  csrfToken: string | null;
  toast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  storeInfo?: SiteSettings['store_info'];
  onBrandingSaved?: () => Promise<void> | void;
}

const COLOR_FIELDS: Array<{
  key: 'primary' | 'secondary' | 'accent' | 'background' | 'surface' | 'text';
  labelEn: string;
  labelAr: string;
}> = [
  { key: 'primary', labelEn: 'Primary', labelAr: 'اللون الأساسي' },
  { key: 'secondary', labelEn: 'Secondary', labelAr: 'اللون الثانوي' },
  { key: 'accent', labelEn: 'Accent (Prices / Badges)', labelAr: 'لون التمييز (الأسعار والشارات)' },
  { key: 'background', labelEn: 'Background', labelAr: 'الخلفية' },
  { key: 'surface', labelEn: 'Card / Surface', labelAr: 'البطاقات والأسطح' },
  { key: 'text', labelEn: 'Text', labelAr: 'النص' },
];

const GLOW_OPTIONS: Array<{ value: GlowIntensity; labelEn: string; labelAr: string; hintEn: string; hintAr: string }> = [
  { value: 'off', labelEn: 'Off', labelAr: 'بدون', hintEn: '0px', hintAr: '0px' },
  { value: 'soft', labelEn: 'Soft', labelAr: 'ناعم', hintEn: '12px', hintAr: '12px' },
  { value: 'strong', labelEn: 'Strong', labelAr: 'قوي', hintEn: '24px', hintAr: '24px' },
];

export function ThemeSettings({ locale, csrfToken, toast, storeInfo, onBrandingSaved }: ThemeSettingsProps) {
  const isAr = locale === 'ar';
  const [draft, setDraft] = useState<ThemeConfig>({ ...DEFAULT_THEME_CONFIG });
  const [savedConfig, setSavedConfig] = useState<ThemeConfig>({ ...DEFAULT_THEME_CONFIG });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [updatedByName, setUpdatedByName] = useState<string | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [branding, setBranding] = useState<NonNullable<SiteSettings['store_info']>>({
    storeNameEn: storeInfo?.storeNameEn ?? 'EISSA ALY',
    storeNameAr: storeInfo?.storeNameAr ?? 'عيسي علي',
    taglineEn: storeInfo?.taglineEn ?? '',
    taglineAr: storeInfo?.taglineAr ?? '',
    addressEn: storeInfo?.addressEn ?? '',
    addressAr: storeInfo?.addressAr ?? '',
    logoUrl: storeInfo?.logoUrl ?? '',
    faviconUrl: storeInfo?.faviconUrl ?? '',
  });
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingPicker, setBrandingPicker] = useState<'logoUrl' | 'faviconUrl' | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const triggerResetRef = useRef<HTMLButtonElement>(null);
  const savedConfigRef = useRef<ThemeConfig>(getStoredTheme());
  const loadedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .adminGetTheme()
      .then((res) => {
        if (!alive || !res?.theme) return;
        setDraft(res.theme);
        setSavedConfig(res.theme);
        savedConfigRef.current = res.theme;
        loadedRef.current = true;
        applyTheme(res.theme);
        saveThemeLocal(res.theme);
        setUpdatedAt(res.updatedAt || null);
        setUpdatedByName(res.updatedByName || (res.updatedBy ? `#${res.updatedBy}` : null));
      })
      .catch((err) => {
        if (!alive) return;
        const apiErr = err as ApiError;
        toast(apiErr.message || (isAr ? 'تعذر تحميل إعدادات المظهر' : 'Failed to load theme settings'), 'error');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      // Restore the last persisted theme if navigating away with unsaved preview changes
      if (loadedRef.current) {
        applyTheme(savedConfigRef.current);
      }
    };
  }, [isAr, toast]);

  useEffect(() => {
    let alive = true;
    api
      .adminGetSettings()
      .then((res) => {
        if (!alive) return;
        const si = res.settings?.store_info;
        if (si) {
          setBranding((prev) => ({ ...prev, ...si }));
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      alive = false;
    };
  }, []);

  // Immediately preview valid draft changes on the live page (header/footer/root CSS vars)
  useEffect(() => {
    if (loading) return;
    const checked = validateThemePayload(draft);
    if (checked.ok) {
      applyTheme(checked.config);
    }
  }, [draft, loading]);

  // Focus trap + Esc handling for reset confirmation modal
  useEffect(() => {
    if (!resetModalOpen) return;
    confirmBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setResetModalOpen(false);
        triggerResetRef.current?.focus();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resetModalOpen]);

  const previewStyle = useMemo(() => {
    const vars = buildThemeCssVars(draft);
    return vars as React.CSSProperties;
  }, [draft]);

  const hasUnsavedChanges = JSON.stringify(draft) !== JSON.stringify(savedConfig);

  const hasInvalidHex = useMemo(
    () => COLOR_FIELDS.some((f) => !HEX_COLOR_RE.test(draft[f.key])),
    [draft]
  );

  const handleApplyPreset = (presetConfig: ThemeConfig) => {
    setDraft({ ...presetConfig });
  };

  const handleColorChange = (key: (typeof COLOR_FIELDS)[number]['key'], value: string) => {
    setDraft((prev) => ({
      ...prev,
      name: 'custom',
      [key]: value.toUpperCase(),
    }));
  };

  const handleSave = async (configToSave: ThemeConfig = draft) => {
    if (COLOR_FIELDS.some((f) => !HEX_COLOR_RE.test(configToSave[f.key]))) {
      toast(isAr ? 'يرجى إدخال أكواد ألوان Hex صالحة (#RRGGBB)' : 'Please enter valid #RRGGBB hex colors.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await api.adminUpdateTheme(configToSave, csrfToken);
      setSavedConfig(res.theme);
      savedConfigRef.current = res.theme;
      setDraft(res.theme);
      setUpdatedAt(res.updatedAt || new Date().toISOString());
      setUpdatedByName(res.updatedByName || (res.updatedBy ? `#${res.updatedBy}` : null));
      applyTheme(res.theme);
      saveThemeLocal(res.theme);
      toast(isAr ? 'تم حفظ المظهر وتطبيقه على المتجر بنجاح' : 'Theme saved and applied to the storefront.', 'success');
    } catch (err) {
      const apiErr = err as ApiError;
      toast(apiErr.message || (isAr ? 'فشل حفظ المظهر' : 'Failed to save theme.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setResetModalOpen(false);
    const def = { ...DEFAULT_THEME_CONFIG };
    setDraft(def);
    await handleSave(def);
    triggerResetRef.current?.focus();
  };

  const handleSaveBranding = async () => {
    setSavingBranding(true);
    try {
      await api.adminUpdateSetting('store_info', branding as Record<string, unknown>, csrfToken);
      await onBrandingSaved?.();
      toast(isAr ? 'تم حفظ الشعار وأيقونة الموقع بنجاح.' : 'Logo & favicon saved and applied.', 'success');
    } catch (err) {
      const apiErr = err as ApiError;
      toast(apiErr.message || (isAr ? 'فشل حفظ الشعار.' : 'Failed to save branding.'), 'error');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleBrandingMediaSelect = (item: MediaFileItem) => {
    if (!brandingPicker) return;
    setBranding((prev) => ({ ...prev, [brandingPicker]: item.url }));
    setBrandingPicker(null);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-8 text-center text-sm text-[#5E5952]">
        {isAr ? 'جاري تحميل إعدادات المظهر...' : 'Loading theme settings...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Metadata */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <div>
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-[#8D7242]" />
            <h2 className="font-display text-2xl font-medium text-[#141412]">
              {isAr ? 'المظهر والألوان' : 'Theme & Colors'}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#5E5952]">
            {isAr
              ? 'متاح فقط داخل لوحة الإدارة (مالك / مدير). لا يرى العملاء أي أداة لتبديل المظهر.'
              : 'Admin-only control (Owner / Manager). Customers never see a theme switcher.'}
          </p>
          <p className="mt-2 text-[11px] text-[#7D766D]">
            {isAr ? 'آخر تحديث: ' : 'Last updated: '}
            <span className="font-medium text-[#141412]">
              {updatedAt ? new Date(updatedAt).toLocaleString(isAr ? 'ar-EG' : 'en-US') : isAr ? 'الافتراضي' : 'Default'}
            </span>
            {updatedByName ? (
              <>
                {' · '}
                {isAr ? 'بواسطة: ' : 'by '}
                <span className="font-medium text-[#141412]">{updatedByName}</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#141412] hover:bg-[#EFECE6]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{isAr ? 'عرض المتجر' : 'View Storefront'}</span>
          </a>
          {hasUnsavedChanges && (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setDraft(savedConfig);
                applyTheme(savedConfig);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#5E5952] hover:bg-[#EFECE6] disabled:opacity-50"
            >
              <span>{isAr ? 'تراجع' : 'Revert'}</span>
            </button>
          )}
          <button
            ref={triggerResetRef}
            type="button"
            disabled={saving}
            onClick={() => setResetModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#141412] hover:bg-[#EFECE6] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{isAr ? 'إعادة للوضع الافتراضي' : 'Reset to default'}</span>
          </button>
          <button
            type="button"
            disabled={saving || hasInvalidHex}
            onClick={() => handleSave(draft)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              {saving
                ? isAr
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : isAr
                ? 'حفظ وتطبيق'
                : 'Save & Apply'}
            </span>
          </button>
        </div>
      </div>

      {/* Unsaved indicator */}
      {hasUnsavedChanges && (
        <div className="rounded-lg border border-[#D8C9AB] bg-[#FBF8F1] px-4 py-2.5 text-xs text-[#5C4C2E]">
          {isAr
            ? 'لديك تعديلات غير محفوظة في المعاينة. اضغط "حفظ وتطبيق" لنشرها للمتجر.'
            : 'You have unsaved preview changes. Click "Save & Apply" to publish them to the storefront.'}
        </div>
      )}

      {/* Preset Cards */}
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <div className="mb-4 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#8D7242]" />
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? 'القوالب الجاهزة' : 'Theme Presets'}
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {THEME_PRESETS.map((preset) => {
            const isSelected = draft.name === preset.config.name;
            const c = preset.config;
            return (
              <div
                key={preset.id}
                className={`flex flex-col rounded-lg border p-3.5 transition-colors ${
                  isSelected ? 'border-[#141412] bg-[#F7F5F2]' : 'border-[#E2DDD5] bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141412]">
                    {isAr ? preset.labelAr : preset.labelEn}
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 text-[#141412]" />}
                </div>
                <div className="mt-3 flex items-center gap-1.5">
                  {[c.primary, c.secondary, c.accent, c.background, c.surface].map((hex, i) => (
                    <span
                      key={`${preset.id}-${i}`}
                      title={hex}
                      className="h-6 flex-1 rounded border border-black/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[10px] text-[#5E5952]">
                  <span className="uppercase">{c.mode}</span>
                  <span>
                    {isAr ? 'توهج:' : 'Glow:'} {c.glowIntensity}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleApplyPreset(c)}
                  className={`mt-3 w-full rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-[#141412] text-[#FFFFFF]'
                      : 'border border-[#E2DDD5] bg-[#FFFFFF] text-[#141412] hover:bg-[#EFECE6]'
                  }`}
                >
                  {isSelected ? (isAr ? 'مُحدد' : 'Selected') : isAr ? 'تطبيق' : 'Apply'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Controls + Live Storefront Preview */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        {/* Custom Colors, Glow & Mode */}
        <div className="space-y-5 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? 'تخصيص الألوان والتأثيرات' : 'Custom Colors & Effects'}
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {COLOR_FIELDS.map((field) => {
              const val = draft[field.key];
              const valid = HEX_COLOR_RE.test(val);
              return (
                <div key={field.key} className="space-y-1.5">
                  <label
                    htmlFor={`theme-color-${field.key}`}
                    className="block text-xs font-medium text-[#141412]"
                  >
                    {isAr ? field.labelAr : field.labelEn}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label={`${field.labelEn} color picker`}
                      value={valid ? val : '#000000'}
                      onChange={(e) => handleColorChange(field.key, e.target.value)}
                      className="h-9 w-11 shrink-0 cursor-pointer rounded border border-[#E2DDD5] bg-transparent p-0.5"
                    />
                    <input
                      id={`theme-color-${field.key}`}
                      type="text"
                      dir="ltr"
                      maxLength={7}
                      value={val}
                      onChange={(e) => handleColorChange(field.key, e.target.value)}
                      className={`w-full rounded-md border px-3 py-2 font-mono text-xs uppercase text-[#141412] focus:outline-none ${
                        valid
                          ? 'border-[#E2DDD5] bg-[#F7F5F2] focus:border-[#141412]'
                          : 'border-[#8B3A2E] bg-[#FBF1EF]'
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Glow Intensity Radio */}
          <fieldset className="border-t border-[#E2DDD5] pt-4">
            <legend className="text-xs font-semibold text-[#141412]">
              {isAr ? 'شدة التوهج (Glow Intensity)' : 'Glow Intensity'}
            </legend>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {GLOW_OPTIONS.map((opt) => {
                const active = draft.glowIntensity === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-md border px-3 py-2.5 text-center text-xs transition-colors ${
                      active
                        ? 'border-[#141412] bg-[#141412] text-[#FFFFFF]'
                        : 'border-[#E2DDD5] bg-[#FFFFFF] text-[#141412] hover:bg-[#EFECE6]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="glowIntensity"
                      value={opt.value}
                      checked={active}
                      onChange={() => setDraft((prev) => ({ ...prev, glowIntensity: opt.value }))}
                      className="sr-only"
                    />
                    <span className="font-semibold">{isAr ? opt.labelAr : opt.labelEn}</span>
                    <span className={`text-[10px] ${active ? 'text-white/75' : 'text-[#5E5952]'}`}>
                      {isAr ? opt.hintAr : opt.hintEn}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Mode Toggle */}
          <div className="border-t border-[#E2DDD5] pt-4">
            <p className="text-xs font-semibold text-[#141412]">
              {isAr ? 'وضع العرض (Mode)' : 'Display Mode'}
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {(['light', 'dark'] as ThemeMode[]).map((m) => {
                const active = draft.mode === m;
                const Icon = m === 'dark' ? Moon : Sun;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, mode: m }))}
                    className={`inline-flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#141412] bg-[#141412] text-[#FFFFFF]'
                        : 'border-[#E2DDD5] bg-[#FFFFFF] text-[#141412] hover:bg-[#EFECE6]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m === 'dark' ? (isAr ? 'داكن (Dark)' : 'Dark') : isAr ? 'فاتح (Light)' : 'Light'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Storefront Preview Panel */}
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#141412]">
              {isAr ? 'معاينة حية للمتجر' : 'Live Storefront Preview'}
            </h3>
            <span className="rounded bg-[#EFECE6] px-2 py-0.5 text-[10px] font-medium text-[#5E5952]">
              {draft.name}
            </span>
          </div>

          <div
            style={{
              ...previewStyle,
              backgroundColor: 'var(--color-bg)',
              color: 'var(--color-text)',
              borderColor: 'var(--color-border)',
            }}
            className="overflow-hidden rounded-xl border transition-colors"
          >
            {/* Mini Header */}
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-surface)',
              }}
            >
              <span className="font-display text-base font-semibold tracking-[0.14em] glow-text">
                EISSA ALY
              </span>
              <div className="flex items-center gap-3 text-[10px]" style={{ color: 'var(--color-text-muted)' }}>
                <span>{isAr ? 'شمسية' : 'Sun'}</span>
                <span>{isAr ? 'طبية' : 'Optical'}</span>
                <span
                  className="rounded-full px-2 py-0.5 text-[9px] font-semibold"
                  style={{
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-on-primary)',
                  }}
                >
                  {isAr ? 'السلة 2' : 'Bag 2'}
                </span>
              </div>
            </div>

            {/* Mini Hero */}
            <div
              className="border-b p-5"
              style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-inverse-bg)',
                color: 'var(--color-inverse-text)',
              }}
            >
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] glow-text" style={{ color: 'var(--color-primary)' }}>
                {isAr ? 'تشكيلة عيسي علي' : 'EISSA ALY EDITION'}
              </p>
              <p className="font-display mt-1.5 text-xl font-medium">
                {isAr ? 'شوف ستايلك.. وحدد رؤيتك.' : 'See Your Style. Define Your Vision.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="neon-gradient glow-border inline-flex rounded border border-transparent px-3.5 py-1.5 text-[11px] font-semibold">
                  {isAr ? 'تسوق الآن' : 'Shop Now'}
                </span>
                <span
                  className="inline-flex rounded border px-3.5 py-1.5 text-[11px] font-medium"
                  style={{ borderColor: 'var(--color-primary)', color: 'var(--color-inverse-text)' }}
                >
                  {isAr ? 'استكشف الطبية' : 'Explore Optical'}
                </span>
              </div>
            </div>

            {/* Mini Product Grid */}
            <div className="grid grid-cols-2 gap-3 p-4">
              {[
                { name: isAr ? 'نوفا أسيتات' : 'Nova Acetate', price: '2,450 EGP', old: '2,950 EGP' },
                { name: isAr ? 'تيتانيوم أير' : 'Titanium Air', price: '3,200 EGP', old: null },
              ].map((item) => (
                <div
                  key={item.name}
                  className="glow-card rounded-lg border p-2.5"
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border)',
                  }}
                >
                  <div
                    className="h-16 rounded-md"
                    style={{ backgroundColor: 'var(--color-surface-soft)' }}
                  />
                  <p className="mt-2 text-[10px] font-semibold" style={{ color: 'var(--color-primary)' }}>
                    EISSA ALY
                  </p>
                  <p className="truncate text-xs font-medium">{item.name}</p>
                  <div className="mt-1 flex flex-wrap items-baseline gap-1.5 tabular-nums">
                    <span className="text-xs font-bold" style={{ color: 'var(--color-accent)' }}>
                      {item.price}
                    </span>
                    {item.old && (
                      <span className="text-[10px] line-through" style={{ color: 'var(--color-text-subtle)' }}>
                        {item.old}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Logo & Favicon Branding */}
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#141412]">
              {isAr ? 'الشعار وأيقونة الموقع (Logo & Favicon)' : 'Logo & Favicon'}
            </h3>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'ارفع الشعار وأيقونة المتصفح عبر مدير الوسائط أو أدخل الرابط مباشرة.'
                : 'Select your storefront logo and browser favicon from R2 media or enter a URL.'}
            </p>
          </div>
          <button
            type="button"
            disabled={savingBranding}
            onClick={handleSaveBranding}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingBranding ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الشعار والأيقونة' : 'Save Branding'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(['logoUrl', 'faviconUrl'] as const).map((field) => {
            const label =
              field === 'logoUrl'
                ? isAr ? 'رابط الشعار (Logo)' : 'Logo URL'
                : isAr ? 'رابط أيقونة الموقع (Favicon)' : 'Favicon URL';
            const value = branding[field] || '';
            return (
              <div key={field} className="space-y-1.5">
                <label className="block text-xs font-medium text-[#141412]">{label}</label>
                <div className="flex items-center gap-2">
                  {value && (
                    <img
                      src={value}
                      alt={label}
                      className="h-9 w-9 shrink-0 rounded border border-[#E2DDD5] bg-[#F7F5F2] object-contain p-0.5"
                    />
                  )}
                  <input
                    type="text"
                    dir="ltr"
                    value={value}
                    onChange={(e) => setBranding((prev) => ({ ...prev, [field]: e.target.value }))}
                    placeholder="/api/v1/media/..."
                    className="min-w-0 flex-1 rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs text-[#141412]"
                  />
                  <button
                    type="button"
                    onClick={() => setBrandingPicker(field)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#8D7242] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>{isAr ? 'اختيار' : 'Pick'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Reset Confirmation Modal (Focus-trapped, Esc-dismissible) */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141412]/50 p-4 ea-fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-theme-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setResetModalOpen(false);
              triggerResetRef.current?.focus();
            }
          }}
        >
          <div
            ref={modalRef}
            className="w-full max-w-md rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 id="reset-theme-title" className="text-base font-semibold text-[#141412]">
                {isAr ? 'إعادة المظهر للوضع الافتراضي؟' : 'Reset theme to default?'}
              </h3>
              <button
                type="button"
                aria-label={isAr ? 'إغلاق' : 'Close'}
                onClick={() => {
                  setResetModalOpen(false);
                  triggerResetRef.current?.focus();
                }}
                className="rounded p-1 text-[#5E5952] hover:bg-[#EFECE6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#5E5952]">
              {isAr
                ? 'سيتم استعادة قالب Luxury Gold الافتراضي (فاتح، بدون توهج) وحفظه فوراً في قاعدة البيانات.'
                : 'This restores the default Luxury Gold preset (light mode, glow off) and saves it immediately to D1.'}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetModalOpen(false);
                  triggerResetRef.current?.focus();
                }}
                className="rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#141412] hover:bg-[#EFECE6]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                ref={confirmBtnRef}
                type="button"
                onClick={handleConfirmReset}
                className="rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:opacity-90"
              >
                {isAr ? 'تأكيد الاستعادة' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={Boolean(brandingPicker)}
        onClose={() => setBrandingPicker(null)}
        onSelect={handleBrandingMediaSelect}
        csrfToken={csrfToken}
        defaultFolder="branding"
        locale={locale}
      />
    </div>
  );
}
