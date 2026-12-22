import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  GripVertical,
  Image as ImageIcon,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { BlockRenderer } from '../../components/BlockRenderer';
import { MediaPickerModal } from '../../components/MediaPickerModal';
import { api } from '../../services/api';
import {
  PAGE_SLUG_RE,
  type DynamicPageRecord,
  type MediaFileItem,
  type PageBlock,
  type PageBlockType,
} from '../../types/cms';

interface PageEditorProps {
  pageId: number | null; // null = creating new page
  csrfToken: string | null;
  locale: 'en' | 'ar';
  onBack: () => void;
  onSaved: (id: number, slug: string) => void;
  onDeleted: () => void;
  onToast: (message: string, tone?: 'neutral' | 'error' | 'success') => void;
}

function makeSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function createEmptyBlock(type: PageBlockType): PageBlock {
  switch (type) {
    case 'heading':
      return { type: 'heading', level: 2, text_ar: '', text_en: '' };
    case 'paragraph':
      return { type: 'paragraph', text_ar: '', text_en: '' };
    case 'image':
      return { type: 'image', url: '', alt_ar: '', alt_en: '', caption_ar: '', caption_en: '' };
    case 'gallery':
      return { type: 'gallery', images: [] };
    case 'list':
      return { type: 'list', ordered: false, items: [{ text_ar: '', text_en: '' }] };
    case 'quote':
      return { type: 'quote', text_ar: '', text_en: '', author: '' };
    case 'cta':
      return { type: 'cta', label_ar: '', label_en: '', href: '/' };
    case 'divider':
      return { type: 'divider' };
    case 'html':
      return { type: 'html', html: '' };
  }
}

const BLOCK_TYPES: Array<{ type: PageBlockType; labelEn: string; labelAr: string }> = [
  { type: 'heading', labelEn: 'Heading', labelAr: 'عنوان' },
  { type: 'paragraph', labelEn: 'Paragraph', labelAr: 'فقرة' },
  { type: 'image', labelEn: 'Image', labelAr: 'صورة' },
  { type: 'gallery', labelEn: 'Gallery', labelAr: 'معرض صور' },
  { type: 'list', labelEn: 'List', labelAr: 'قائمة' },
  { type: 'quote', labelEn: 'Quote', labelAr: 'اقتباس' },
  { type: 'cta', labelEn: 'CTA Button', labelAr: 'زر إجراء' },
  { type: 'divider', labelEn: 'Divider', labelAr: 'فاصل' },
  { type: 'html', labelEn: 'Safe HTML', labelAr: 'HTML آمن' },
];

export function PageEditor({
  pageId,
  csrfToken,
  locale,
  onBack,
  onSaved,
  onDeleted,
  onToast,
}: PageEditorProps) {
  const isAr = locale === 'ar';
  const [loading, setLoading] = useState(Boolean(pageId));
  const [saving, setSaving] = useState(false);
  const [slugTouched, setSlugTouched] = useState(Boolean(pageId));
  const [previewLocale, setPreviewLocale] = useState<'ar' | 'en'>(locale);
  const [showPreview, setShowPreview] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [slug, setSlug] = useState('');
  const [seoTitleAr, setSeoTitleAr] = useState('');
  const [seoTitleEn, setSeoTitleEn] = useState('');
  const [seoDescAr, setSeoDescAr] = useState('');
  const [seoDescEn, setSeoDescEn] = useState('');
  const [isPublished, setIsPublished] = useState(false);
  const [showInHeader, setShowInHeader] = useState(false);
  const [showInFooter, setShowInFooter] = useState(true);
  const [displayOrder, setDisplayOrder] = useState(10);
  const [blocks, setBlocks] = useState<PageBlock[]>([
    { type: 'heading', level: 2, text_ar: '', text_en: '' },
    { type: 'paragraph', text_ar: '', text_en: '' },
  ]);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [pickerTarget, setPickerTarget] = useState<
    | { mode: 'image'; blockIndex: number }
    | { mode: 'gallery'; blockIndex: number }
    | null
  >(null);

  const loadPage = useCallback(async () => {
    if (!pageId) return;
    setLoading(true);
    try {
      const res = await api.adminGetPage(pageId);
      const p: DynamicPageRecord = res.page;
      setTitleAr(p.title_ar || '');
      setTitleEn(p.title_en || '');
      setSlug(p.slug || '');
      setSlugTouched(true);
      setSeoTitleAr(p.seo_title_ar || '');
      setSeoTitleEn(p.seo_title_en || '');
      setSeoDescAr(p.seo_description_ar || '');
      setSeoDescEn(p.seo_description_en || '');
      setIsPublished(Boolean(p.is_published));
      setShowInHeader(Boolean(p.show_in_header));
      setShowInFooter(Boolean(p.show_in_footer));
      setDisplayOrder(Number(p.display_order ?? 0));
      setBlocks(Array.isArray(p.content_json) ? p.content_json : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'تعذر تحميل الصفحة.' : 'Failed to load page.', 'error');
      onBack();
    } finally {
      setLoading(false);
    }
  }, [pageId, isAr, onToast, onBack]);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

  const updateBlock = (index: number, next: PageBlock) => {
    setBlocks((prev) => prev.map((b, i) => (i === index ? next : b)));
  };

  const removeBlock = (index: number) => {
    setBlocks((prev) => prev.filter((_, i) => i !== index));
  };

  const moveBlock = (from: number, to: number) => {
    if (to < 0 || to >= blocks.length || from === to) return;
    setBlocks((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
  };

  const handleSave = async (forcePublish?: boolean) => {
    const cleanSlug = slug.trim().toLowerCase();
    if (!titleAr.trim() && !titleEn.trim()) {
      onToast(isAr ? 'أدخل عنواناً عربياً أو إنجليزياً.' : 'Enter at least an Arabic or English title.', 'error');
      return;
    }
    if (!cleanSlug || !PAGE_SLUG_RE.test(cleanSlug)) {
      onToast(
        isAr
          ? 'الرابط (slug) يجب أن يحتوي فقط على أحرف إنجليزية صغيرة وأرقام وشرطات.'
          : 'Slug must use only lowercase letters, numbers, and hyphens.',
        'error'
      );
      return;
    }

    const publishFlag = forcePublish !== undefined ? forcePublish : isPublished;
    setSaving(true);
    try {
      const payload = {
        slug: cleanSlug,
        title_ar: titleAr.trim(),
        title_en: titleEn.trim(),
        content_json: blocks,
        seo_title_ar: seoTitleAr.trim(),
        seo_title_en: seoTitleEn.trim(),
        seo_description_ar: seoDescAr.trim(),
        seo_description_en: seoDescEn.trim(),
        is_published: publishFlag,
        show_in_header: showInHeader,
        show_in_footer: showInFooter,
        display_order: Number.isFinite(displayOrder) ? Math.round(displayOrder) : 0,
      };
      if (pageId) {
        const res = await api.adminUpdatePage(pageId, payload, csrfToken);
        setIsPublished(publishFlag);
        onToast(isAr ? 'تم تحديث الصفحة.' : 'Page updated.', 'success');
        onSaved(res.id, res.slug);
      } else {
        const res = await api.adminCreatePage(payload, csrfToken);
        setIsPublished(publishFlag);
        onToast(isAr ? 'تم إنشاء الصفحة بنجاح.' : 'Page created.', 'success');
        onSaved(res.id, res.slug);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل حفظ الصفحة.' : 'Failed to save page.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!pageId) return;
    setSaving(true);
    try {
      await api.adminDeletePage(pageId, csrfToken);
      onToast(isAr ? 'تم حذف الصفحة.' : 'Page deleted.', 'success');
      onDeleted();
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل الحذف.' : 'Failed to delete page.', 'error');
    } finally {
      setSaving(false);
      setConfirmDelete(false);
    }
  };

  const handleMediaSelected = (item: MediaFileItem) => {
    if (!pickerTarget) return;
    const url = item.url;
    setBlocks((prev) =>
      prev.map((block, i) => {
        if (i !== pickerTarget.blockIndex) return block;
        if (pickerTarget.mode === 'image' && block.type === 'image') {
          return { ...block, url };
        }
        if (pickerTarget.mode === 'gallery' && block.type === 'gallery') {
          return {
            ...block,
            images: [...block.images, { url, alt_ar: '', alt_en: '' }],
          };
        }
        return block;
      })
    );
    setPickerTarget(null);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-white p-12 text-center text-sm text-[#5E5952]">
        {isAr ? 'جاري تحميل الصفحة...' : 'Loading page editor...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DDD5] bg-white p-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#E2DDD5] text-[#141412] hover:bg-[#F7F5F2]"
            aria-label={isAr ? 'رجوع' : 'Back'}
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          <div>
            <h2 className="text-base font-semibold text-[#141412]">
              {pageId ? (isAr ? 'تعديل الصفحة' : 'Edit Page') : isAr ? 'إنشاء صفحة جديدة' : 'Create New Page'}
            </h2>
            {slug && (
              <p className="text-[11px] text-[#5E5952]" dir="ltr">
                /p/{slug}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="flex items-center gap-1.5 rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-medium text-[#141412] hover:bg-[#F7F5F2]"
          >
            <Eye className="h-3.5 w-3.5" />
            {showPreview ? (isAr ? 'إخفاء المعاينة' : 'Hide Preview') : isAr ? 'معاينة' : 'Preview'}
          </button>
          {pageId && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex items-center gap-1.5 rounded-md border border-[#8B3A2E]/30 px-3 py-2 text-xs font-medium text-[#8B3A2E] hover:bg-[#FBF1EF]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isAr ? 'حذف' : 'Delete'}
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="rounded-md border border-[#E2DDD5] bg-white px-3.5 py-2 text-xs font-medium text-[#141412] hover:bg-[#F7F5F2] disabled:opacity-50"
          >
            {isAr ? 'حفظ كمسودة' : 'Save Draft'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ ونشر' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className={`grid grid-cols-1 gap-6 ${showPreview ? 'xl:grid-cols-2' : ''}`}>
        {/* Left: Metadata + Block Builder */}
        <div className="space-y-5">
          {/* Meta Card */}
          <div className="space-y-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#141412]">
              {isAr ? 'بيانات الصفحة والإعدادات' : 'Page Metadata & Visibility'}
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5E5952]">Title (English)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={titleEn}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTitleEn(val);
                    if (!slugTouched) setSlug(makeSlug(val));
                  }}
                  placeholder="About Eissa Aly"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5E5952]">العنوان (عربي)</label>
                <input
                  type="text"
                  dir="rtl"
                  value={titleAr}
                  onChange={(e) => setTitleAr(e.target.value)}
                  placeholder="عن عيسي علي"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#5E5952]">
                  Slug (URL: /p/...)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                  }}
                  placeholder="about-eissa-aly"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-mono focus:border-[#8D7242] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5E5952]">
                  {isAr ? 'الترتيب' : 'Display Order'}
                </label>
                <input
                  type="number"
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(Number(e.target.value))}
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs tabular-nums focus:border-[#8D7242] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 border-t border-[#E2DDD5] pt-3 text-xs">
              <label className="flex items-center gap-2 font-medium text-[#141412]">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="accent-[#8D7242]"
                />
                {isAr ? 'منشورة' : 'Published'}
              </label>
              <label className="flex items-center gap-2 font-medium text-[#141412]">
                <input
                  type="checkbox"
                  checked={showInHeader}
                  onChange={(e) => setShowInHeader(e.target.checked)}
                  className="accent-[#8D7242]"
                />
                {isAr ? 'إظهار في القائمة العلوية' : 'Show in Header'}
              </label>
              <label className="flex items-center gap-2 font-medium text-[#141412]">
                <input
                  type="checkbox"
                  checked={showInFooter}
                  onChange={(e) => setShowInFooter(e.target.checked)}
                  className="accent-[#8D7242]"
                />
                {isAr ? 'إظهار في التذييل' : 'Show in Footer'}
              </label>
            </div>

            {/* SEO */}
            <details className="border-t border-[#E2DDD5] pt-3">
              <summary className="cursor-pointer text-xs font-semibold text-[#8D7242]">
                {isAr ? 'إعدادات تحسين محركات البحث (SEO)' : 'SEO Title & Description (optional)'}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  dir="ltr"
                  value={seoTitleEn}
                  onChange={(e) => setSeoTitleEn(e.target.value)}
                  placeholder="SEO Title (EN)"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                />
                <input
                  type="text"
                  dir="rtl"
                  value={seoTitleAr}
                  onChange={(e) => setSeoTitleAr(e.target.value)}
                  placeholder="عنوان SEO (عربي)"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                />
                <textarea
                  rows={2}
                  dir="ltr"
                  value={seoDescEn}
                  onChange={(e) => setSeoDescEn(e.target.value)}
                  placeholder="SEO Description (EN)"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                />
                <textarea
                  rows={2}
                  dir="rtl"
                  value={seoDescAr}
                  onChange={(e) => setSeoDescAr(e.target.value)}
                  placeholder="وصف SEO (عربي)"
                  className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                />
              </div>
            </details>
          </div>

          {/* Blocks Builder */}
          <div className="space-y-3 rounded-xl border border-[#E2DDD5] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#141412]">
              {isAr ? 'مكونات الصفحة (Blocks)' : 'Content Blocks'}
            </h3>

            {blocks.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#E2DDD5] p-6 text-center text-xs text-[#5E5952]">
                {isAr ? 'لا توجد كتل بعد. أضف أول كتلة من الأزرار أدناه.' : 'No blocks yet. Add a block below.'}
              </p>
            ) : (
              <div className="space-y-3">
                {blocks.map((block, index) => (
                  <div
                    key={index}
                    draggable
                    onDragStart={() => setDragIndex(index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null && dragIndex !== index) {
                        moveBlock(dragIndex, index);
                      }
                      setDragIndex(null);
                    }}
                    onDragEnd={() => setDragIndex(null)}
                    className={`rounded-lg border bg-[#FAF9F7] p-3.5 transition-all ${
                      dragIndex === index ? 'border-[#8D7242] opacity-70' : 'border-[#E2DDD5]'
                    }`}
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="cursor-grab text-[#5E5952]" title="Drag to reorder">
                          <GripVertical className="h-4 w-4" />
                        </span>
                        <span className="rounded bg-[#141412] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                          {block.type}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => moveBlock(index, index - 1)}
                          className="rounded p-1 text-[#5E5952] hover:bg-white disabled:opacity-30"
                          aria-label="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === blocks.length - 1}
                          onClick={() => moveBlock(index, index + 1)}
                          className="rounded p-1 text-[#5E5952] hover:bg-white disabled:opacity-30"
                          aria-label="Move down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeBlock(index)}
                          className="rounded p-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                          aria-label="Remove block"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Block Fields */}
                    {block.type === 'heading' && (
                      <div className="space-y-2">
                        <select
                          value={block.level}
                          onChange={(e) =>
                            updateBlock(index, {
                              ...block,
                              level: Number(e.target.value) as 1 | 2 | 3,
                            })
                          }
                          className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1 text-xs"
                        >
                          <option value={1}>H1</option>
                          <option value={2}>H2</option>
                          <option value={3}>H3</option>
                        </select>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={block.text_en}
                            onChange={(e) => updateBlock(index, { ...block, text_en: e.target.value })}
                            placeholder="Heading (EN)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            dir="rtl"
                            value={block.text_ar}
                            onChange={(e) => updateBlock(index, { ...block, text_ar: e.target.value })}
                            placeholder="العنوان (عربي)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                    )}

                    {block.type === 'paragraph' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <textarea
                          rows={3}
                          dir="ltr"
                          value={block.text_en}
                          onChange={(e) => updateBlock(index, { ...block, text_en: e.target.value })}
                          placeholder="Paragraph text (EN)"
                          className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <textarea
                          rows={3}
                          dir="rtl"
                          value={block.text_ar}
                          onChange={(e) => updateBlock(index, { ...block, text_ar: e.target.value })}
                          placeholder="نص الفقرة (عربي)"
                          className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'image' && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={block.url}
                            onChange={(e) => updateBlock(index, { ...block, url: e.target.value })}
                            placeholder="/api/v1/media/..."
                            className="min-w-[180px] flex-1 rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setPickerTarget({ mode: 'image', blockIndex: index })}
                            className="flex items-center gap-1.5 rounded-md border border-[#8D7242] bg-white px-3 py-1.5 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            {isAr ? 'اختر من المكتبة' : 'Choose from Media'}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={block.alt_en}
                            onChange={(e) => updateBlock(index, { ...block, alt_en: e.target.value })}
                            placeholder="Alt text (EN)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            dir="rtl"
                            value={block.alt_ar}
                            onChange={(e) => updateBlock(index, { ...block, alt_ar: e.target.value })}
                            placeholder="النص البديل (عربي)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={block.caption_en}
                            onChange={(e) => updateBlock(index, { ...block, caption_en: e.target.value })}
                            placeholder="Caption (EN)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            dir="rtl"
                            value={block.caption_ar}
                            onChange={(e) => updateBlock(index, { ...block, caption_ar: e.target.value })}
                            placeholder="تعليق (عربي)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                    )}

                    {block.type === 'gallery' && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          {block.images.map((img, gi) => (
                            <div
                              key={gi}
                              className="relative flex w-24 flex-col overflow-hidden rounded border border-[#E2DDD5] bg-white"
                            >
                              <img src={img.url} alt="" className="h-16 w-full object-cover" />
                              <button
                                type="button"
                                onClick={() =>
                                  updateBlock(index, {
                                    ...block,
                                    images: block.images.filter((_, idx) => idx !== gi),
                                  })
                                }
                                className="absolute end-0.5 top-0.5 rounded bg-black/70 px-1 text-[10px] text-white"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPickerTarget({ mode: 'gallery', blockIndex: index })}
                          className="flex items-center gap-1.5 rounded-md border border-[#8D7242] bg-white px-3 py-1.5 text-xs font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {isAr ? 'إضافة صورة من المكتبة' : 'Add Image from Media'}
                        </button>
                      </div>
                    )}

                    {block.type === 'list' && (
                      <div className="space-y-2">
                        <label className="flex items-center gap-2 text-xs text-[#5E5952]">
                          <input
                            type="checkbox"
                            checked={block.ordered}
                            onChange={(e) => updateBlock(index, { ...block, ordered: e.target.checked })}
                            className="accent-[#8D7242]"
                          />
                          {isAr ? 'قائمة مرقمة' : 'Numbered list'}
                        </label>
                        {block.items.map((item, li) => (
                          <div key={li} className="flex items-center gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={item.text_en}
                              onChange={(e) => {
                                const nextItems = block.items.map((x, xi) =>
                                  xi === li ? { ...x, text_en: e.target.value } : x
                                );
                                updateBlock(index, { ...block, items: nextItems });
                              }}
                              placeholder={`Item ${li + 1} (EN)`}
                              className="flex-1 rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              dir="rtl"
                              value={item.text_ar}
                              onChange={(e) => {
                                const nextItems = block.items.map((x, xi) =>
                                  xi === li ? { ...x, text_ar: e.target.value } : x
                                );
                                updateBlock(index, { ...block, items: nextItems });
                              }}
                              placeholder={`عنصر ${li + 1} (عربي)`}
                              className="flex-1 rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateBlock(index, {
                                  ...block,
                                  items: block.items.filter((_, xi) => xi !== li),
                                })
                              }
                              className="text-xs text-[#8B3A2E]"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateBlock(index, {
                              ...block,
                              items: [...block.items, { text_ar: '', text_en: '' }],
                            })
                          }
                          className="text-xs font-medium text-[#8D7242] hover:underline"
                        >
                          + {isAr ? 'إضافة عنصر' : 'Add item'}
                        </button>
                      </div>
                    )}

                    {block.type === 'quote' && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <textarea
                            rows={2}
                            dir="ltr"
                            value={block.text_en}
                            onChange={(e) => updateBlock(index, { ...block, text_en: e.target.value })}
                            placeholder="Quote text (EN)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <textarea
                            rows={2}
                            dir="rtl"
                            value={block.text_ar}
                            onChange={(e) => updateBlock(index, { ...block, text_ar: e.target.value })}
                            placeholder="نص الاقتباس (عربي)"
                            className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <input
                          type="text"
                          value={block.author}
                          onChange={(e) => updateBlock(index, { ...block, author: e.target.value })}
                          placeholder={isAr ? 'المؤلف / المصدر' : 'Author / Attribution'}
                          className="w-full rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'cta' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          dir="ltr"
                          value={block.label_en}
                          onChange={(e) => updateBlock(index, { ...block, label_en: e.target.value })}
                          placeholder="Label (EN)"
                          className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          dir="rtl"
                          value={block.label_ar}
                          onChange={(e) => updateBlock(index, { ...block, label_ar: e.target.value })}
                          placeholder="نص الزر (عربي)"
                          className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={block.href}
                          onChange={(e) => updateBlock(index, { ...block, href: e.target.value })}
                          placeholder="/sunglasses or https://..."
                          className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'divider' && (
                      <p className="text-xs italic text-[#5E5952]">
                        {isAr ? 'خط فاصل أفقي' : 'Horizontal divider rule'}
                      </p>
                    )}

                    {block.type === 'html' && (
                      <div className="space-y-1">
                        <textarea
                          rows={4}
                          dir="ltr"
                          value={block.html}
                          onChange={(e) => updateBlock(index, { ...block, html: e.target.value })}
                          placeholder="<p>Safe HTML...</p>"
                          className="w-full rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                        <p className="text-[10px] text-[#5E5952]">
                          {isAr
                            ? 'الوسوم المسموح بها فقط: p, br, strong, em, ul, ol, li, a, h2, h3, blockquote'
                            : 'Allowed tags only: p, br, strong, em, ul, ol, li, a[href], h2, h3, blockquote. Scripts are stripped automatically.'}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Add Block Buttons */}
            <div className="border-t border-[#E2DDD5] pt-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#5E5952]">
                {isAr ? 'إضافة كتلة' : 'Add Block'}
              </p>
              <div className="flex flex-wrap gap-2">
                {BLOCK_TYPES.map((bt) => (
                  <button
                    key={bt.type}
                    type="button"
                    onClick={() => setBlocks((prev) => [...prev, createEmptyBlock(bt.type)])}
                    className="flex items-center gap-1 rounded-md border border-[#E2DDD5] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#141412] hover:border-[#8D7242] hover:bg-white"
                  >
                    <Plus className="h-3 w-3 text-[#8D7242]" />
                    {isAr ? bt.labelAr : bt.labelEn}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Live Bilingual Preview */}
        {showPreview && (
          <div className="rounded-xl border border-[#E2DDD5] bg-[var(--color-bg)] p-6 text-[var(--color-text)]">
            <div className="mb-5 flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
                {isAr ? 'معاينة حية للصفحة' : 'Live Storefront Preview'}
              </span>
              <div className="flex items-center gap-1 rounded-md border border-[var(--color-border)] p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewLocale('en')}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                    previewLocale === 'en'
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  EN (LTR)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLocale('ar')}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                    previewLocale === 'ar'
                      ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  AR (RTL)
                </button>
              </div>
            </div>

            <article dir={previewLocale === 'ar' ? 'rtl' : 'ltr'}>
              <h1 className="mb-6 font-display text-3xl font-semibold text-[var(--color-text)] glow-text">
                {previewLocale === 'ar'
                  ? titleAr || titleEn || 'عنوان الصفحة'
                  : titleEn || titleAr || 'Page Title'}
              </h1>
              <BlockRenderer blocks={blocks} locale={previewLocale} />
            </article>
          </div>
        )}
      </div>

      {/* Media Picker Modal */}
      <MediaPickerModal
        open={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        onSelect={handleMediaSelected}
        csrfToken={csrfToken}
        defaultFolder="pages"
        locale={locale}
      />

      {/* Delete Confirmation */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 ea-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E2DDD5] bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-[#141412]">
              {isAr ? 'تأكيد حذف الصفحة' : 'Delete Page?'}
            </h3>
            <p className="mt-2 text-xs text-[#5E5952]">
              {isAr
                ? `هل تريد حذف "${titleAr || titleEn}" نهائياً؟`
                : `Permanently delete "${titleEn || titleAr}" (/p/${slug})?`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-md border border-[#E2DDD5] px-3.5 py-1.5 text-xs font-medium hover:bg-[#F7F5F2]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="rounded-md bg-[#8B3A2E] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {isAr ? 'حذف' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
