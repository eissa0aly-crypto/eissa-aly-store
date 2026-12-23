import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  GripVertical,
  Home,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { MediaPickerModal } from '../../components/MediaPickerModal';
import { api } from '../../services/api';
import type { MediaFileItem } from '../../types/cms';
import {
  MAX_CAROUSEL_INTERVAL_MS,
  MIN_CAROUSEL_INTERVAL_MS,
  cloneDefaultHomepageConfig,
  extractCustomBannerConfig,
  validateHomepagePayload,
  type HomepageConfig,
  type HomepageSectionType,
} from '../../types/homepage';

interface HomepageSettingsProps {
  csrfToken: string | null;
  locale: 'en' | 'ar';
  onToast: (message: string, tone?: 'neutral' | 'error' | 'success') => void;
}

const SECTION_LABELS: Record<HomepageSectionType, { en: string; ar: string }> = {
  brand_marquee: { en: 'Brand Marquee', ar: 'شريط الماركات' },
  featured_products: { en: 'Featured & House Collections', ar: 'المنتجات والتشكيلات المميزة' },
  categories: { en: 'Shop by Category', ar: 'التسوق حسب القسم' },
  carousel: { en: 'Promotional Carousel', ar: 'كاروسيل العروض' },
  custom_banner: { en: 'Custom Banner', ar: 'بنر مخصص' },
  newsletter: { en: 'Newsletter Signup', ar: 'النشرة البريدية' },
};

export function HomepageSettings({ csrfToken, locale, onToast }: HomepageSettingsProps) {
  const isAr = locale === 'ar';
  const [config, setConfig] = useState<HomepageConfig>(cloneDefaultHomepageConfig);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [updatedByName, setUpdatedByName] = useState<string | null>(null);
  const [previewLocale, setPreviewLocale] = useState<'en' | 'ar'>(locale);

  const [dragSectionIdx, setDragSectionIdx] = useState<number | null>(null);
  const [dragSlideIdx, setDragSlideIdx] = useState<number | null>(null);

  const [pickerTarget, setPickerTarget] = useState<
    | { kind: 'hero' }
    | { kind: 'banner'; sectionIdx: number }
    | { kind: 'slide'; slideIdx: number }
    | null
  >(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .adminGetHomepage()
      .then((res) => {
        if (!active || !res?.config) return;
        setConfig(res.config);
        setUpdatedAt(res.updatedAt || null);
        setUpdatedByName(res.updatedByName || null);
      })
      .catch((err) => {
        if (!active) return;
        onToast(
          err instanceof Error
            ? err.message
            : isAr
            ? 'تعذر تحميل إعدادات الصفحة الرئيسية.'
            : 'Failed to load homepage settings.',
          'error'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (nextConfig: HomepageConfig = config) => {
    const normalized: HomepageConfig = {
      ...nextConfig,
      sections: nextConfig.sections.map((s, i) => ({ ...s, order: i + 1 })),
    };
    const checked = validateHomepagePayload(normalized);
    if (!checked.ok) {
      onToast(checked.error, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await api.adminUpdateHomepage(checked.config, csrfToken);
      setConfig(res.config);
      setUpdatedAt(res.updatedAt || new Date().toISOString());
      setUpdatedByName(res.updatedByName || updatedByName);
      onToast(isAr ? 'تم حفظ إعدادات الصفحة الرئيسية بنجاح.' : 'Homepage settings saved.', 'success');
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : isAr
          ? 'فشل حفظ إعدادات الصفحة الرئيسية.'
          : 'Failed to save homepage settings.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const def = cloneDefaultHomepageConfig();
    setConfig(def);
    handleSave(def);
  };

  const moveSection = (from: number, to: number) => {
    if (to < 0 || to >= config.sections.length || from === to) return;
    setConfig((prev) => {
      const copy = [...prev.sections];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return { ...prev, sections: copy.map((s, i) => ({ ...s, order: i + 1 })) };
    });
  };

  const moveSlide = (from: number, to: number) => {
    if (to < 0 || to >= config.carousel.slides.length || from === to) return;
    setConfig((prev) => {
      const copy = [...prev.carousel.slides];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return { ...prev, carousel: { ...prev.carousel, slides: copy } };
    });
  };

  const handleMediaSelect = (item: MediaFileItem) => {
    if (!pickerTarget) return;
    if (pickerTarget.kind === 'hero') {
      setConfig((prev) => ({
        ...prev,
        hero: { ...prev.hero, background_image_url: item.url },
      }));
    } else if (pickerTarget.kind === 'banner') {
      setConfig((prev) => ({
        ...prev,
        sections: prev.sections.map((s, idx) =>
          idx === pickerTarget.sectionIdx
            ? { ...s, config: { ...extractCustomBannerConfig(s.config), image_url: item.url } }
            : s
        ),
      }));
    } else if (pickerTarget.kind === 'slide') {
      setConfig((prev) => ({
        ...prev,
        carousel: {
          ...prev.carousel,
          slides: prev.carousel.slides.map((sl, idx) =>
            idx === pickerTarget.slideIdx ? { ...sl, image_url: item.url } : sl
          ),
        },
      }));
    }
    setPickerTarget(null);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-white p-10 text-center text-sm text-[#5E5952]">
        {isAr ? 'جاري تحميل إعدادات الصفحة الرئيسية...' : 'Loading homepage settings...'}
      </div>
    );
  }

  const h = config.hero;
  const heroTitlePreview = previewLocale === 'ar' ? h.title_ar || h.title_en : h.title_en || h.title_ar;
  const heroSubPreview = previewLocale === 'ar' ? h.subtitle_ar || h.subtitle_en : h.subtitle_en || h.subtitle_ar;
  const cta1Preview =
    previewLocale === 'ar'
      ? h.cta_primary_text_ar || h.cta_primary_text_en
      : h.cta_primary_text_en || h.cta_primary_text_ar;
  const cta2Preview =
    previewLocale === 'ar'
      ? h.cta_secondary_text_ar || h.cta_secondary_text_en
      : h.cta_secondary_text_en || h.cta_secondary_text_ar;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F7F5F2] text-[#8D7242]">
            <Home className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#141412]">
              {isAr ? 'إدارة الصفحة الرئيسية' : 'Homepage Manager'}
            </h2>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'عدّل الهيرو وترتيب الأقسام والبنر المخصص وكاروسيل العروض دون تعديل الكود.'
                : 'Customize hero content, section ordering, custom banner, and carousel live.'}
            </p>
            {updatedAt && (
              <p className="mt-1 text-[11px] text-[#7D766D]">
                {isAr ? 'آخر تحديث: ' : 'Last updated: '}
                {new Date(updatedAt).toLocaleString()}
                {updatedByName ? ` · ${updatedByName}` : ''}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-white px-3.5 py-2 text-xs font-medium text-[#141412] hover:bg-[#F7F5F2]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{isAr ? 'عرض المتجر' : 'View Storefront'}</span>
          </a>
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-white px-3.5 py-2 text-xs font-medium text-[#141412] hover:bg-[#F7F5F2] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{isAr ? 'استعادة الافتراضي' : 'Reset Default'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(config)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ وتطبيق' : 'Save & Apply'}</span>
          </button>
        </div>
      </div>

      {/* Section 1: Hero Editor */}
      <div className="grid grid-cols-1 gap-6 rounded-xl border border-[#E2DDD5] bg-white p-5 xl:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? '1) إعدادات الهيرو (Hero)' : '1) Hero Editor'}
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5E5952]">Title (EN)</label>
              <input
                type="text"
                dir="ltr"
                value={h.title_en}
                onChange={(e) => setConfig((p) => ({ ...p, hero: { ...p.hero, title_en: e.target.value } }))}
                className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5E5952]">العنوان (عربي)</label>
              <input
                type="text"
                dir="rtl"
                value={h.title_ar}
                onChange={(e) => setConfig((p) => ({ ...p, hero: { ...p.hero, title_ar: e.target.value } }))}
                className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5E5952]">Subtitle (EN)</label>
              <textarea
                rows={2}
                dir="ltr"
                value={h.subtitle_en}
                onChange={(e) => setConfig((p) => ({ ...p, hero: { ...p.hero, subtitle_en: e.target.value } }))}
                className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#5E5952]">الوصف (عربي)</label>
              <textarea
                rows={2}
                dir="rtl"
                value={h.subtitle_ar}
                onChange={(e) => setConfig((p) => ({ ...p, hero: { ...p.hero, subtitle_ar: e.target.value } }))}
                className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              dir="ltr"
              value={h.cta_primary_text_en}
              onChange={(e) =>
                setConfig((p) => ({ ...p, hero: { ...p.hero, cta_primary_text_en: e.target.value } }))
              }
              placeholder="Primary CTA (EN)"
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
            />
            <input
              type="text"
              dir="rtl"
              value={h.cta_primary_text_ar}
              onChange={(e) =>
                setConfig((p) => ({ ...p, hero: { ...p.hero, cta_primary_text_ar: e.target.value } }))
              }
              placeholder="الزر الأساسي (عربي)"
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
            />
            <input
              type="text"
              dir="ltr"
              value={h.cta_primary_href}
              onChange={(e) =>
                setConfig((p) => ({ ...p, hero: { ...p.hero, cta_primary_href: e.target.value } }))
              }
              placeholder="/sunglasses"
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-mono"
            />
            <input
              type="text"
              dir="ltr"
              value={h.cta_secondary_text_en}
              onChange={(e) =>
                setConfig((p) => ({ ...p, hero: { ...p.hero, cta_secondary_text_en: e.target.value } }))
              }
              placeholder="Secondary CTA (EN)"
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
            />
            <input
              type="text"
              dir="rtl"
              value={h.cta_secondary_text_ar}
              onChange={(e) =>
                setConfig((p) => ({ ...p, hero: { ...p.hero, cta_secondary_text_ar: e.target.value } }))
              }
              placeholder="الزر الثانوي (عربي)"
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
            />
            <input
              type="text"
              dir="ltr"
              value={h.cta_secondary_href}
              onChange={(e) =>
                setConfig((p) => ({ ...p, hero: { ...p.hero, cta_secondary_href: e.target.value } }))
              }
              placeholder="/optical-frames"
              className="rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-mono"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#5E5952]">
              {isAr ? 'صورة خلفية الهيرو' : 'Hero Background Image'}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={h.background_image_url}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, hero: { ...p.hero, background_image_url: e.target.value } }))
                }
                placeholder="/api/v1/media/..."
                className="min-w-[200px] flex-1 rounded-md border border-[#E2DDD5] px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => setPickerTarget({ kind: 'hero' })}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#8D7242] bg-white px-3 py-2 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {isAr ? 'اختر من المكتبة' : 'Choose from Media'}
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-[#5E5952]">
                {isAr ? 'عتامة الطبقة العلوية (Overlay)' : 'Overlay Opacity'}
              </span>
              <span className="font-semibold tabular-nums text-[#141412]">
                {Math.round(h.overlay_opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={h.overlay_opacity}
              onChange={(e) =>
                setConfig((p) => ({
                  ...p,
                  hero: { ...p.hero, overlay_opacity: Number(e.target.value) },
                }))
              }
              className="w-full accent-[#8D7242]"
            />
          </div>
        </div>

        {/* Live Hero Preview */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#8D7242]">
              {isAr ? 'معاينة الهيرو' : 'Live Hero Preview'}
            </span>
            <div className="flex items-center gap-1 rounded-md border border-[#E2DDD5] p-0.5">
              {(['en', 'ar'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setPreviewLocale(lang)}
                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                    previewLocale === lang ? 'bg-[#141412] text-white' : 'text-[#5E5952]'
                  }`}
                >
                  {lang.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div
            dir={previewLocale === 'ar' ? 'rtl' : 'ltr'}
            className="relative flex min-h-[260px] flex-1 flex-col justify-center overflow-hidden rounded-xl border border-[#E2DDD5] bg-[#0B0D12] p-6"
          >
            {h.background_image_url && (
              <img
                src={h.background_image_url}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            <div
              className="absolute inset-0"
              style={{
                backgroundColor: `rgba(8, 10, 16, ${Math.min(1, Math.max(0, h.overlay_opacity))})`,
              }}
            />
            <div className="relative z-10 max-w-md text-white">
              <p className="text-2xl font-semibold leading-tight sm:text-3xl">{heroTitlePreview}</p>
              <p className="mt-2 text-xs leading-relaxed text-white/85">{heroSubPreview}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {cta1Preview && (
                  <span className="neon-gradient rounded px-3.5 py-1.5 text-[11px] font-semibold">
                    {cta1Preview}
                  </span>
                )}
                {cta2Preview && (
                  <span className="rounded border border-white/50 bg-black/30 px-3.5 py-1.5 text-[11px] font-medium text-white">
                    {cta2Preview}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Sections Manager */}
      <div className="space-y-3 rounded-xl border border-[#E2DDD5] bg-white p-5">
        <div>
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? '2) ترتيب وتفعيل الأقسام' : '2) Sections Order & Visibility'}
          </h3>
          <p className="text-xs text-[#5E5952]">
            {isAr
              ? 'اسحب الأقسام لإعادة الترتيب أو استخدم الأسهم وفعّل/عطّل كل قسم.'
              : 'Drag sections or use arrows to reorder, and toggle each section on or off.'}
          </p>
        </div>

        <div className="space-y-2.5">
          {config.sections.map((section, idx) => {
            const label = SECTION_LABELS[section.type] || { en: section.type, ar: section.type };
            const bannerCfg =
              section.type === 'custom_banner' ? extractCustomBannerConfig(section.config) : null;
            return (
              <div
                key={section.type}
                draggable
                onDragStart={() => setDragSectionIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragSectionIdx !== null && dragSectionIdx !== idx) {
                    moveSection(dragSectionIdx, idx);
                  }
                  setDragSectionIdx(null);
                }}
                onDragEnd={() => setDragSectionIdx(null)}
                className={`rounded-lg border bg-[#FAF9F7] p-3.5 transition-all ${
                  dragSectionIdx === idx ? 'border-[#8D7242] opacity-70' : 'border-[#E2DDD5]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="cursor-grab text-[#5E5952]">
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <input
                      type="checkbox"
                      checked={section.enabled}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          sections: p.sections.map((s, i) =>
                            i === idx ? { ...s, enabled: e.target.checked } : s
                          ),
                        }))
                      }
                      className="h-4 w-4 accent-[#8D7242]"
                    />
                    <div>
                      <p className="text-xs font-semibold text-[#141412]">
                        {isAr ? label.ar : label.en}
                      </p>
                      <p className="font-mono text-[10px] text-[#7D766D]">{section.type}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, idx - 1)}
                      className="rounded p-1 text-[#5E5952] hover:bg-white disabled:opacity-30"
                      aria-label="Move up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.sections.length - 1}
                      onClick={() => moveSection(idx, idx + 1)}
                      className="rounded p-1 text-[#5E5952] hover:bg-white disabled:opacity-30"
                      aria-label="Move down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {bannerCfg && (
                  <div className="mt-3 space-y-2 border-t border-[#E2DDD5] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={bannerCfg.image_url}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, image_url: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="Banner image URL"
                        className="min-w-[180px] flex-1 rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setPickerTarget({ kind: 'banner', sectionIdx: idx })}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#8D7242] bg-white px-3 py-1.5 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        {isAr ? 'اختيار صورة' : 'Choose Image'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={bannerCfg.title_en}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, title_en: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="Banner title (EN)"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        dir="rtl"
                        value={bannerCfg.title_ar}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, title_ar: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="عنوان البنر (عربي)"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={bannerCfg.text_en}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, text_en: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="Banner text (EN)"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        dir="rtl"
                        value={bannerCfg.text_ar}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, text_ar: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="نص البنر (عربي)"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        dir="ltr"
                        value={bannerCfg.cta_text_en}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, cta_text_en: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="Button text (EN)"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        dir="rtl"
                        value={bannerCfg.cta_text_ar}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, cta_text_ar: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="نص الزر (عربي)"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={bannerCfg.link_href}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            sections: p.sections.map((s, i) =>
                              i === idx ? { ...s, config: { ...bannerCfg, link_href: e.target.value } } : s
                            ),
                          }))
                        }
                        placeholder="/offers"
                        className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 3: Carousel Editor */}
      <div className="space-y-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#141412]">
              {isAr ? '3) إعدادات كاروسيل العروض' : '3) Carousel Editor'}
            </h3>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'أضف شرائح الصور مع التشغيل التلقائي وإعادة الترتيب بالسحب.'
                : 'Add promotional slides with configurable autoplay interval (1,000–15,000 ms).'}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setConfig((p) => ({
                ...p,
                carousel: {
                  ...p.carousel,
                  slides: [...p.carousel.slides, { image_url: '', title_ar: '', title_en: '', link_href: '' }],
                },
              }))
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-[#8D7242] bg-white px-3 py-1.5 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
          >
            <Plus className="h-3.5 w-3.5" />
            {isAr ? 'إضافة شريحة' : 'Add Slide'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-5 border-y border-[#E2DDD5] py-3 text-xs">
          <label className="flex items-center gap-2 font-medium text-[#141412]">
            <input
              type="checkbox"
              checked={config.carousel.enabled}
              onChange={(e) =>
                setConfig((p) => ({ ...p, carousel: { ...p.carousel, enabled: e.target.checked } }))
              }
              className="accent-[#8D7242]"
            />
            {isAr ? 'تفعيل الكاروسيل' : 'Enable Carousel'}
          </label>
          <label className="flex items-center gap-2 font-medium text-[#141412]">
            <input
              type="checkbox"
              checked={config.carousel.autoplay}
              onChange={(e) =>
                setConfig((p) => ({ ...p, carousel: { ...p.carousel, autoplay: e.target.checked } }))
              }
              className="accent-[#8D7242]"
            />
            {isAr ? 'تشغيل تلقائي (Autoplay)' : 'Autoplay'}
          </label>
          <div className="flex items-center gap-2">
            <label className="font-medium text-[#5E5952]">
              {isAr ? 'المدة (ms):' : 'Interval (ms):'}
            </label>
            <input
              type="number"
              min={MIN_CAROUSEL_INTERVAL_MS}
              max={MAX_CAROUSEL_INTERVAL_MS}
              step={250}
              value={config.carousel.interval_ms}
              onChange={(e) =>
                setConfig((p) => ({
                  ...p,
                  carousel: { ...p.carousel, interval_ms: Number(e.target.value) },
                }))
              }
              className="w-24 rounded-md border border-[#E2DDD5] px-2.5 py-1 text-xs tabular-nums"
            />
          </div>
        </div>

        {config.carousel.slides.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#E2DDD5] p-6 text-center text-xs text-[#5E5952]">
            {isAr ? 'لا توجد شرائح بعد. اضغط "إضافة شريحة".' : 'No slides yet. Click "Add Slide".'}
          </p>
        ) : (
          <div className="space-y-3">
            {config.carousel.slides.map((slide, idx) => (
              <div
                key={idx}
                draggable
                onDragStart={() => setDragSlideIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragSlideIdx !== null && dragSlideIdx !== idx) {
                    moveSlide(dragSlideIdx, idx);
                  }
                  setDragSlideIdx(null);
                }}
                onDragEnd={() => setDragSlideIdx(null)}
                className={`rounded-lg border bg-[#FAF9F7] p-3.5 ${
                  dragSlideIdx === idx ? 'border-[#8D7242] opacity-70' : 'border-[#E2DDD5]'
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="cursor-grab text-[#5E5952]">
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-semibold text-[#141412]">
                      {isAr ? `شريحة ${idx + 1}` : `Slide ${idx + 1}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSlide(idx, idx - 1)}
                      className="rounded p-1 text-[#5E5952] hover:bg-white disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.carousel.slides.length - 1}
                      onClick={() => moveSlide(idx, idx + 1)}
                      className="rounded p-1 text-[#5E5952] hover:bg-white disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((p) => ({
                          ...p,
                          carousel: {
                            ...p.carousel,
                            slides: p.carousel.slides.filter((_, i) => i !== idx),
                          },
                        }))
                      }
                      className="rounded p-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {slide.image_url && (
                    <img
                      src={slide.image_url}
                      alt=""
                      className="h-12 w-20 rounded border border-[#E2DDD5] object-cover"
                    />
                  )}
                  <input
                    type="text"
                    dir="ltr"
                    value={slide.image_url}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        carousel: {
                          ...p.carousel,
                          slides: p.carousel.slides.map((s, i) =>
                            i === idx ? { ...s, image_url: e.target.value } : s
                          ),
                        },
                      }))
                    }
                    placeholder="/api/v1/media/..."
                    className="min-w-[160px] flex-1 rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setPickerTarget({ kind: 'slide', slideIdx: idx })}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#8D7242] bg-white px-3 py-1.5 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {isAr ? 'اختر من المكتبة' : 'Choose Image'}
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    dir="ltr"
                    value={slide.title_en}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        carousel: {
                          ...p.carousel,
                          slides: p.carousel.slides.map((s, i) =>
                            i === idx ? { ...s, title_en: e.target.value } : s
                          ),
                        },
                      }))
                    }
                    placeholder="Title (EN)"
                    className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    dir="rtl"
                    value={slide.title_ar}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        carousel: {
                          ...p.carousel,
                          slides: p.carousel.slides.map((s, i) =>
                            i === idx ? { ...s, title_ar: e.target.value } : s
                          ),
                        },
                      }))
                    }
                    placeholder="العنوان (عربي)"
                    className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={slide.link_href}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        carousel: {
                          ...p.carousel,
                          slides: p.carousel.slides.map((s, i) =>
                            i === idx ? { ...s, link_href: e.target.value } : s
                          ),
                        },
                      }))
                    }
                    placeholder="/sunglasses"
                    className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <MediaPickerModal
        open={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        onSelect={handleMediaSelect}
        csrfToken={csrfToken}
        defaultFolder="banners"
        locale={locale}
      />
    </div>
  );
}
