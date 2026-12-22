import { useEffect, useState } from 'react';
import { Check, RotateCcw, Save, Type } from 'lucide-react';
import { api } from '../../services/api';
import {
  ALL_FONTS,
  ARABIC_FONTS,
  DEFAULT_FONT_CONFIG,
  FONT_PRESETS,
  LATIN_FONTS,
  applyFonts,
  isValidGoogleFontsUrl,
  resetFonts,
  saveFontsLocal,
  validateFontPayload,
  type FontConfig,
} from '../../theme/fontEngine';

interface FontSettingsProps {
  csrfToken: string | null;
  locale: 'en' | 'ar';
  onToast: (message: string, tone?: 'neutral' | 'error' | 'success') => void;
}

export function FontSettings({ csrfToken, locale, onToast }: FontSettingsProps) {
  const isAr = locale === 'ar';
  const [savedConfig, setSavedConfig] = useState<FontConfig>({ ...DEFAULT_FONT_CONFIG });
  const [draft, setDraft] = useState<FontConfig>({ ...DEFAULT_FONT_CONFIG });
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [updatedByName, setUpdatedByName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .adminGetFonts()
      .then((res) => {
        if (!active) return;
        const cfg = res?.fonts || { ...DEFAULT_FONT_CONFIG };
        setSavedConfig(cfg);
        setDraft(cfg);
        setUpdatedAt(res?.updatedAt ?? null);
        setUpdatedByName(res?.updatedByName ?? null);
        applyFonts(cfg);
      })
      .catch((err) => {
        if (!active) return;
        onToast(err instanceof Error ? err.message : isAr ? 'تعذر تحميل إعدادات الخطوط.' : 'Failed to load font settings.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Live preview of draft fonts (reverted if unmounted without saving)
  useEffect(() => {
    const check = validateFontPayload(draft);
    if (check.ok) {
      applyFonts(check.config);
    }
  }, [draft]);

  const urlInvalid = Boolean(draft.google_fonts_url.trim() && !isValidGoogleFontsUrl(draft.google_fonts_url));
  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedConfig);

  const handleSave = async () => {
    const checked = validateFontPayload(draft);
    if (!checked.ok) {
      onToast(checked.error, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await api.adminUpdateFonts(checked.config, csrfToken);
      const next = res.fonts || checked.config;
      setSavedConfig(next);
      setDraft(next);
      setUpdatedAt(res.updatedAt ?? new Date().toISOString());
      setUpdatedByName(res.updatedByName ?? updatedByName);
      saveFontsLocal(next);
      applyFonts(next);
      onToast(isAr ? 'تم حفظ إعدادات الخطوط بنجاح.' : 'Font settings saved and published.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل حفظ الخطوط.' : 'Failed to save fonts.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    const def = resetFonts();
    setDraft(def);
    setSaving(true);
    try {
      const res = await api.adminUpdateFonts(def, csrfToken);
      const next = res.fonts || def;
      setSavedConfig(next);
      setDraft(next);
      setUpdatedAt(res.updatedAt ?? new Date().toISOString());
      saveFontsLocal(next);
      applyFonts(next);
      onToast(isAr ? 'تمت استعادة الخط الافتراضي (Cairo).' : 'Reset to default font (Cairo).', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل إعادة التعيين.' : 'Failed to reset fonts.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = () => {
    setDraft(savedConfig);
    applyFonts(savedConfig);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-white p-8 text-center text-sm text-[#5E5952]">
        {isAr ? 'جاري تحميل إعدادات الخطوط...' : 'Loading font settings...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F7F5F2] text-[#8D7242]">
            <Type className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#141412]">
              {isAr ? 'إدارة الخطوط' : 'Font Manager'}
            </h2>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'غيّر خطوط العناوين والنصوص والخط العربي لجميع زوار المتجر دون إعادة نشر.'
                : 'Change heading, body, and Arabic site-wide fonts live without redeploying.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <button
              type="button"
              onClick={handleRevert}
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-medium text-[#5E5952] hover:bg-[#F7F5F2]"
            >
              {isAr ? 'تراجع' : 'Revert'}
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="flex items-center gap-1.5 rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-medium text-[#141412] hover:bg-[#F7F5F2] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {isAr ? 'استعادة الافتراضي' : 'Reset Default'}
          </button>
          <button
            type="button"
            disabled={saving || urlInvalid}
            onClick={handleSave}
            className="flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ ونشر' : 'Save & Apply'}
          </button>
        </div>
      </div>

      {/* Presets */}
      <div className="rounded-xl border border-[#E2DDD5] bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-[#141412]">
          {isAr ? 'قوالب خطوط جاهزة' : 'Curated Font Presets'}
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {FONT_PRESETS.map((preset) => {
            const active =
              draft.heading_font === preset.config.heading_font &&
              draft.body_font === preset.config.body_font &&
              draft.arabic_font === preset.config.arabic_font &&
              !draft.google_fonts_url;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDraft({ ...preset.config })}
                className={`relative rounded-lg border p-3.5 text-start transition-all ${
                  active
                    ? 'border-[#8D7242] bg-[#FAF7F0] ring-1 ring-[#8D7242]'
                    : 'border-[#E2DDD5] bg-white hover:border-[#8D7242]/60'
                }`}
              >
                {active && (
                  <span className="absolute end-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#8D7242] text-white">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <p className="text-sm font-semibold text-[#141412]">
                  {isAr ? preset.labelAr : preset.labelEn}
                </p>
                <p className="mt-1 text-[11px] text-[#5E5952]">
                  {preset.config.heading_font} · {preset.config.arabic_font}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selectors */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? 'تخصيص الخطوط' : 'Font Family Selection'}
          </h3>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#5E5952]">
              {isAr ? 'خط العناوين (Heading Font)' : 'Heading Font'}
            </label>
            <select
              value={draft.heading_font}
              onChange={(e) => setDraft((prev) => ({ ...prev, heading_font: e.target.value }))}
              className="w-full rounded-md border border-[#E2DDD5] bg-white px-3 py-2 text-sm text-[#141412] focus:border-[#8D7242] focus:outline-none"
            >
              <optgroup label={isAr ? 'خطوط عربية' : 'Arabic Fonts'}>
                {ARABIC_FONTS.map((f) => (
                  <option key={`h-ar-${f}`} value={f}>
                    {f}
                  </option>
                ))}
              </optgroup>
              <optgroup label={isAr ? 'خطوط لاتينية' : 'Latin Fonts'}>
                {LATIN_FONTS.map((f) => (
                  <option key={`h-en-${f}`} value={f}>
                    {f}
                  </option>
                ))}
              </optgroup>
              {!ALL_FONTS.includes(draft.heading_font) && (
                <option value={draft.heading_font}>{draft.heading_font}</option>
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#5E5952]">
              {isAr ? 'خط النصوص (Body Font)' : 'Body Font'}
            </label>
            <select
              value={draft.body_font}
              onChange={(e) => setDraft((prev) => ({ ...prev, body_font: e.target.value }))}
              className="w-full rounded-md border border-[#E2DDD5] bg-white px-3 py-2 text-sm text-[#141412] focus:border-[#8D7242] focus:outline-none"
            >
              <optgroup label={isAr ? 'خطوط عربية' : 'Arabic Fonts'}>
                {ARABIC_FONTS.map((f) => (
                  <option key={`b-ar-${f}`} value={f}>
                    {f}
                  </option>
                ))}
              </optgroup>
              <optgroup label={isAr ? 'خطوط لاتينية' : 'Latin Fonts'}>
                {LATIN_FONTS.map((f) => (
                  <option key={`b-en-${f}`} value={f}>
                    {f}
                  </option>
                ))}
              </optgroup>
              {!ALL_FONTS.includes(draft.body_font) && (
                <option value={draft.body_font}>{draft.body_font}</option>
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#5E5952]">
              {isAr ? 'الخط العربي الأساسي (Arabic Font)' : 'Arabic Fallback / Primary Font'}
            </label>
            <select
              value={draft.arabic_font}
              onChange={(e) => setDraft((prev) => ({ ...prev, arabic_font: e.target.value }))}
              className="w-full rounded-md border border-[#E2DDD5] bg-white px-3 py-2 text-sm text-[#141412] focus:border-[#8D7242] focus:outline-none"
            >
              {ARABIC_FONTS.map((f) => (
                <option key={`ar-${f}`} value={f}>
                  {f}
                </option>
              ))}
              {!ARABIC_FONTS.includes(draft.arabic_font) && (
                <option value={draft.arabic_font}>{draft.arabic_font}</option>
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#5E5952]">
              {isAr ? 'رابط Google Fonts مخصص (اختياري)' : 'Custom Google Fonts URL (optional)'}
            </label>
            <input
              type="url"
              dir="ltr"
              value={draft.google_fonts_url}
              onChange={(e) => setDraft((prev) => ({ ...prev, google_fonts_url: e.target.value }))}
              placeholder="https://fonts.googleapis.com/css2?family=..."
              className={`w-full rounded-md border px-3 py-2 text-xs text-[#141412] focus:outline-none ${
                urlInvalid ? 'border-[#8B3A2E] bg-[#FBF1EF]' : 'border-[#E2DDD5] focus:border-[#8D7242]'
              }`}
            />
            {urlInvalid ? (
              <p className="mt-1 text-[11px] text-[#8B3A2E]">
                {isAr
                  ? 'يجب أن يبدأ الرابط بـ https://fonts.googleapis.com/'
                  : 'URL must start with https://fonts.googleapis.com/'}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#5E5952]">
                {isAr
                  ? 'اتركه فارغاً ليتم تحميل الخطوط المختارة تلقائياً من Google Fonts.'
                  : 'Leave empty to auto-generate the stylesheet URL for the selected families.'}
              </p>
            )}
          </div>

          {updatedAt && (
            <p className="border-t border-[#E2DDD5] pt-3 text-[11px] text-[#5E5952]">
              {isAr ? 'آخر تحديث: ' : 'Last updated: '}
              {new Date(updatedAt).toLocaleString()}
              {updatedByName ? ` · ${updatedByName}` : ''}
            </p>
          )}
        </div>

        {/* Live AR / EN Preview */}
        <div className="space-y-4">
          <div dir="ltr" className="rounded-xl border border-[#E2DDD5] bg-white p-5">
            <span className="mb-2 inline-block text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8D7242]">
              Live Preview · English (LTR)
            </span>
            <h4
              style={{ fontFamily: `"${draft.heading_font}", "${draft.arabic_font}", sans-serif` }}
              className="text-3xl font-semibold text-[#141412]"
            >
              See your style. Define your vision.
            </h4>
            <p
              style={{ fontFamily: `"${draft.body_font}", "${draft.arabic_font}", sans-serif` }}
              className="mt-2 text-sm leading-relaxed text-[#5E5952]"
            >
              EISSA ALY curates sculpted acetate and lightweight titanium eyewear with UV400 polarized sun lenses and
              precision prescription tailoring across Egypt.
            </p>
            <p
              style={{ fontFamily: `"${draft.body_font}", sans-serif` }}
              className="mt-3 text-xs font-semibold tabular-nums text-[#8D7242]"
            >
              3,500 EGP · Free Shipping · EISSA10
            </p>
          </div>

          <div dir="rtl" className="rounded-xl border border-[#E2DDD5] bg-white p-5">
            <span className="mb-2 inline-block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8D7242]">
              معاينة مباشرة · العربية (RTL)
            </span>
            <h4
              style={{ fontFamily: `"${draft.arabic_font}", "${draft.heading_font}", sans-serif` }}
              className="text-3xl font-semibold text-[#141412]"
            >
              شوف ستايلك.. وحدد رؤيتك.
            </h4>
            <p
              style={{ fontFamily: `"${draft.arabic_font}", "${draft.body_font}", sans-serif` }}
              className="mt-2 text-sm leading-relaxed text-[#5E5952]"
            >
              دار عيسي علي للنظارات تقدم تشكيلة منتقاة من النظارات الشمسية والإطارات الطبية والعدسات اللاصقة من أشهر
              العلامات العالمية مع فحص ومراجعة دقيقة للوصفات الطبية.
            </p>
            <p
              style={{ fontFamily: `"${draft.arabic_font}", sans-serif` }}
              className="mt-3 text-xs font-semibold tabular-nums text-[#8D7242]"
            >
              3,500 ج.م · توصيل مجاني · EISSA10
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
