import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import type { DynamicPageRecord } from '../../types/cms';
import { PageEditor } from './PageEditor';

interface PagesManagerProps {
  csrfToken: string | null;
  locale: 'en' | 'ar';
  onToast: (message: string, tone?: 'neutral' | 'error' | 'success') => void;
  onChanged?: () => void;
  initialEditId?: number | 'new' | null;
  onRouteChange?: (subpath: string) => void;
}

export function PagesManager({
  csrfToken,
  locale,
  onToast,
  onChanged,
  initialEditId = null,
  onRouteChange,
}: PagesManagerProps) {
  const isAr = locale === 'ar';
  const [pages, setPages] = useState<DynamicPageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<number | 'new' | null>(initialEditId);
  const [confirmDelete, setConfirmDelete] = useState<DynamicPageRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setEditing(initialEditId);
  }, [initialEditId]);

  const loadPages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetPages();
      setPages(Array.isArray(res.pages) ? res.pages : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'تعذر تحميل الصفحات.' : 'Failed to load pages.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAr, onToast]);

  useEffect(() => {
    loadPages();
  }, [loadPages]);

  const openEditor = (target: number | 'new' | null) => {
    setEditing(target);
    if (onRouteChange) {
      if (target === 'new') onRouteChange('/admin/pages/new');
      else if (typeof target === 'number') onRouteChange(`/admin/pages/${target}`);
      else onRouteChange('/admin/pages');
    }
  };

  const handleQuickToggle = async (
    page: DynamicPageRecord,
    field: 'is_published' | 'show_in_header' | 'show_in_footer'
  ) => {
    const nextVal = !page[field];
    try {
      await api.adminUpdatePage(page.id, { [field]: nextVal }, csrfToken);
      setPages((prev) => prev.map((p) => (p.id === page.id ? { ...p, [field]: nextVal } : p)));
      onChanged?.();
      onToast(isAr ? 'تم تحديث حالة الصفحة.' : 'Page updated.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل التحديث.' : 'Update failed.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api.adminDeletePage(confirmDelete.id, csrfToken);
      setPages((prev) => prev.filter((p) => p.id !== confirmDelete.id));
      setConfirmDelete(null);
      onChanged?.();
      onToast(isAr ? 'تم حذف الصفحة.' : 'Page deleted.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل الحذف.' : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (editing !== null) {
    return (
      <PageEditor
        pageId={editing === 'new' ? null : editing}
        csrfToken={csrfToken}
        locale={locale}
        onBack={() => openEditor(null)}
        onSaved={() => {
          loadPages();
          onChanged?.();
          openEditor(null);
        }}
        onDeleted={() => {
          loadPages();
          onChanged?.();
          openEditor(null);
        }}
        onToast={onToast}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F7F5F2] text-[#8D7242]">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#141412]">
              {isAr ? 'إدارة الصفحات (CMS)' : 'Pages Manager'}
            </h2>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'أنشئ وعدّل صفحات المتجر الديناميكية (/p/slug) وأظهرها في الهيدر أو الفوتر.'
                : 'Create and manage bilingual storefront pages (/p/slug) with Header and Footer placement.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openEditor('new')}
          className="flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          {isAr ? 'إنشاء صفحة جديدة' : 'Create New Page'}
        </button>
      </div>

      {loading ? (
        <div className="rounded-xl border border-[#E2DDD5] bg-white p-12 text-center text-sm text-[#5E5952]">
          {isAr ? 'جاري تحميل الصفحات...' : 'Loading pages...'}
        </div>
      ) : pages.length === 0 ? (
        <div className="rounded-xl border border-[#E2DDD5] bg-white p-12 text-center">
          <p className="text-sm text-[#5E5952]">
            {isAr ? 'لا توجد صفحات ديناميكية بعد.' : 'No dynamic pages created yet.'}
          </p>
          <button
            type="button"
            onClick={() => openEditor('new')}
            className="mt-4 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
          >
            {isAr ? 'أنشئ أول صفحة' : 'Create First Page'}
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-white">
          <table className="w-full min-w-[720px] text-start text-xs">
            <thead className="border-b border-[#E2DDD5] bg-[#FAF9F7] text-[11px] uppercase tracking-wider text-[#5E5952]">
              <tr>
                <th className="px-4 py-3 text-start">{isAr ? 'العنوان (EN / AR)' : 'Title (EN / AR)'}</th>
                <th className="px-4 py-3 text-start">Slug</th>
                <th className="px-4 py-3 text-center">{isAr ? 'الحالة' : 'Published'}</th>
                <th className="px-4 py-3 text-center">{isAr ? 'القائمة العلوية' : 'Header'}</th>
                <th className="px-4 py-3 text-center">{isAr ? 'التذييل' : 'Footer'}</th>
                <th className="px-4 py-3 text-start">{isAr ? 'آخر تعديل' : 'Updated'}</th>
                <th className="px-4 py-3 text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2DDD5]">
              {pages.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAF9F7]">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#141412]">{p.title_en || '—'}</p>
                    <p className="text-[#5E5952]" dir="rtl">
                      {p.title_ar || '—'}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[#5E5952]" dir="ltr">
                    /p/{p.slug}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleQuickToggle(p, 'is_published')}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        p.is_published
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-[#F7F5F2] text-[#5E5952] border border-[#E2DDD5]'
                      }`}
                    >
                      {p.is_published ? (isAr ? 'منشورة' : 'Live') : isAr ? 'مسودة' : 'Draft'}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={Boolean(p.show_in_header)}
                      onChange={() => handleQuickToggle(p, 'show_in_header')}
                      className="accent-[#8D7242]"
                      aria-label="Show in header"
                    />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={Boolean(p.show_in_footer)}
                      onChange={() => handleQuickToggle(p, 'show_in_footer')}
                      className="accent-[#8D7242]"
                      aria-label="Show in footer"
                    />
                  </td>
                  <td className="px-4 py-3 text-[#5E5952] tabular-nums">
                    {p.updated_at ? new Date(p.updated_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      {p.is_published && (
                        <a
                          href={`/p/${p.slug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex h-7 w-7 items-center justify-center rounded border border-[#E2DDD5] text-[#5E5952] hover:bg-[#F7F5F2]"
                          title={isAr ? 'فتح الصفحة' : 'View Live Page'}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditor(p.id)}
                        className="flex h-7 w-7 items-center justify-center rounded border border-[#E2DDD5] text-[#141412] hover:bg-[#F7F5F2]"
                        title={isAr ? 'تعديل' : 'Edit'}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(p)}
                        className="flex h-7 w-7 items-center justify-center rounded border border-[#8B3A2E]/25 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                        title={isAr ? 'حذف' : 'Delete'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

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
                ? `هل تريد حذف "${confirmDelete.title_ar || confirmDelete.title_en}"؟`
                : `Permanently delete "${confirmDelete.title_en || confirmDelete.title_ar}" (/p/${confirmDelete.slug})?`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="rounded-md border border-[#E2DDD5] px-3.5 py-1.5 text-xs font-medium hover:bg-[#F7F5F2]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="rounded-md bg-[#8B3A2E] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {deleting ? (isAr ? 'جاري الحذف...' : 'Deleting...') : isAr ? 'حذف' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
