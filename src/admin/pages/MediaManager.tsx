import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, FolderOpen, Image as ImageIcon, Search, Trash2, Upload } from 'lucide-react';
import { api } from '../../services/api';
import type { MediaFileItem } from '../../types/cms';

interface MediaManagerProps {
  csrfToken: string | null;
  locale: 'en' | 'ar';
  onToast: (message: string, tone?: 'neutral' | 'error' | 'success') => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MediaManager({ csrfToken, locale, onToast }: MediaManagerProps) {
  const isAr = locale === 'ar';
  const [items, setItems] = useState<MediaFileItem[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [filterFolder, setFilterFolder] = useState('');
  const [search, setSearch] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [uploadFolder, setUploadFolder] = useState('general');
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<MediaFileItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadMedia = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean; folderVal?: string; qVal?: string }) => {
      const append = Boolean(opts?.append);
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await api.adminListMedia({
          folder: opts?.folderVal ?? filterFolder,
          q: opts?.qVal ?? search,
          cursor: opts?.cursor ?? null,
          limit: 30,
        });
        setFolders(Array.isArray(res.folders) ? res.folders : []);
        setNextCursor(res.nextCursor ?? null);
        setItems((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
      } catch (err) {
        onToast(
          err instanceof Error ? err.message : isAr ? 'تعذر تحميل مكتبة الوسائط.' : 'Failed to load media library.',
          'error'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [filterFolder, search, isAr, onToast]
  );

  useEffect(() => {
    loadMedia({ folderVal: '', qVal: '' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    let successCount = 0;
    try {
      for (const file of Array.from(files)) {
        try {
          const uploaded = await api.adminUploadMedia(file, csrfToken, undefined, uploadFolder.trim());
          const normalized: MediaFileItem = {
            id: uploaded.id,
            url: uploaded.url || uploaded.publicUrl || '',
            key: uploaded.key || uploaded.objectKey || '',
            size: uploaded.size || uploaded.sizeBytes || file.size,
            mime: uploaded.mime || uploaded.mimeType || file.type,
            original_name: uploaded.original_name || file.name,
            folder: uploaded.folder || uploadFolder.trim(),
            created_at: uploaded.created_at || new Date().toISOString(),
          };
          setItems((prev) => [normalized, ...prev]);
          if (normalized.folder && !folders.includes(normalized.folder)) {
            setFolders((prev) => [...prev, normalized.folder].sort());
          }
          successCount++;
        } catch (err) {
          onToast(
            `${file.name}: ${err instanceof Error ? err.message : isAr ? 'فشل الرفع' : 'Upload failed'}`,
            'error'
          );
        }
      }
      if (successCount > 0) {
        onToast(
          isAr ? `تم رفع ${successCount} صورة بنجاح.` : `Uploaded ${successCount} image(s) to R2.`,
          'success'
        );
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCopyUrl = async (item: MediaFileItem) => {
    const fullUrl = item.url.startsWith('http') ? item.url : `${window.location.origin}${item.url}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(item.id);
      onToast(isAr ? 'تم نسخ رابط الصورة.' : 'Image URL copied.', 'success');
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {
      onToast(isAr ? 'تعذر النسخ التلقائي.' : 'Could not copy automatically.', 'error');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await api.adminDeleteMedia(confirmDelete.id, csrfToken);
      setItems((prev) => prev.filter((i) => i.id !== confirmDelete.id));
      setConfirmDelete(null);
      onToast(isAr ? 'تم حذف الصورة نهائياً.' : 'Image deleted from R2 and database.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : isAr ? 'فشل الحذف.' : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2DDD5] bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F7F5F2] text-[#8D7242]">
            <ImageIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#141412]">
              {isAr ? 'مدير الوسائط (R2)' : 'Media Manager (R2)'}
            </h2>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'ارفع وأدر الصور المستخدمة في المنتجات والصفحات (JPEG, PNG, WebP, GIF, SVG حتى 5MB).'
                : 'Upload and manage storefront images stored on Cloudflare R2 (JPEG, PNG, WebP, GIF, SVG up to 5 MB).'}
            </p>
          </div>
        </div>
        <div className="text-xs font-medium text-[#5E5952] tabular-nums">
          {items.length} {isAr ? 'ملف معروض' : 'files shown'}
        </div>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleUploadFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors sm:flex-row sm:justify-between sm:text-start ${
          dragActive ? 'border-[#8D7242] bg-[#FAF7F0]' : 'border-[#E2DDD5] bg-white'
        }`}
      >
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#F7F5F2] text-[#8D7242]">
            <Upload className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#141412]">
              {uploading
                ? isAr
                  ? 'جاري رفع الصور...'
                  : 'Uploading images...'
                : isAr
                ? 'اسحب وأفلت الصور هنا أو اختر ملفات'
                : 'Drag & drop images here or browse files'}
            </p>
            <p className="text-xs text-[#5E5952]">
              {isAr
                ? 'الأنواع المدعومة: JPEG, PNG, WebP, GIF, SVG · الحد الأقصى 5MB لكل ملف'
                : 'Allowed: JPEG, PNG, WebP, GIF, SVG · Max 5 MB per file · SVG active scripts blocked'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={uploadFolder}
            onChange={(e) => setUploadFolder(e.target.value)}
            placeholder={isAr ? 'المجلد (مثل products)' : 'Folder (e.g. products)'}
            className="w-40 rounded-md border border-[#E2DDD5] bg-white px-3 py-2 text-xs text-[#141412] focus:border-[#8D7242] focus:outline-none"
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml"
            disabled={uploading}
            onChange={(e) => handleUploadFiles(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {isAr ? 'اختيار صور' : 'Upload Images'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2DDD5] bg-white p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-[#5E5952]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') loadMedia({ qVal: search });
            }}
            placeholder={isAr ? 'ابحث باسم الملف...' : 'Search by filename...'}
            className="w-full rounded-md border border-[#E2DDD5] py-2 pe-3 ps-9 text-xs focus:border-[#8D7242] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          <FolderOpen className="h-4 w-4 text-[#5E5952]" />
          <select
            value={filterFolder}
            onChange={(e) => {
              setFilterFolder(e.target.value);
              loadMedia({ folderVal: e.target.value });
            }}
            className="rounded-md border border-[#E2DDD5] bg-white px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
          >
            <option value="">{isAr ? 'كل المجلدات' : 'All folders'}</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => loadMedia()}
          className="rounded-md border border-[#E2DDD5] px-4 py-2 text-xs font-medium hover:bg-[#F7F5F2]"
        >
          {isAr ? 'تصفية' : 'Apply Filter'}
        </button>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="rounded-xl border border-[#E2DDD5] bg-white p-12 text-center text-sm text-[#5E5952]">
          {isAr ? 'جاري تحميل الصور...' : 'Loading media library...'}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[#E2DDD5] bg-white p-12 text-center text-sm text-[#5E5952]">
          {isAr ? 'لا توجد صور حتى الآن. ارفع أول صورة أعلاه.' : 'No media files found. Upload your first image above.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col overflow-hidden rounded-xl border border-[#E2DDD5] bg-white transition-shadow hover:shadow-md"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F7F5F2]">
                  <img
                    src={item.url}
                    alt={item.original_name || item.key}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  {item.folder && (
                    <span className="absolute start-2 top-2 rounded bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white">
                      {item.folder}
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-3">
                  <p className="truncate text-xs font-semibold text-[#141412]" title={item.original_name || item.id}>
                    {item.original_name || item.id}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#5E5952] tabular-nums">
                    {formatBytes(item.size)} · {item.mime.replace('image/', '').toUpperCase()}
                  </p>
                  <div className="mt-3 flex items-center gap-2 pt-2 border-t border-[#E2DDD5]">
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(item)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#E2DDD5] px-2.5 py-1.5 text-[11px] font-medium text-[#141412] hover:bg-[#F7F5F2]"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-700" />
                          {isAr ? 'تم النسخ' : 'Copied'}
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          {isAr ? 'نسخ الرابط' : 'Copy URL'}
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(item)}
                      aria-label={isAr ? 'حذف' : 'Delete'}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#8B3A2E]/25 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {nextCursor && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadMedia({ cursor: nextCursor, append: true })}
                className="rounded-md border border-[#E2DDD5] bg-white px-5 py-2 text-xs font-medium text-[#141412] hover:bg-[#F7F5F2] disabled:opacity-50"
              >
                {loadingMore ? (isAr ? 'جاري التحميل...' : 'Loading...') : isAr ? 'تحميل المزيد' : 'Load More'}
              </button>
            </div>
          )}
        </>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 ea-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E2DDD5] bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-[#141412]">
              {isAr ? 'تأكيد حذف الصورة' : 'Delete Image?'}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#5E5952]">
              {isAr
                ? `هل أنت متأكد من حذف "${confirmDelete.original_name || confirmDelete.id}" نهائياً من R2؟`
                : `Permanently delete "${confirmDelete.original_name || confirmDelete.id}" from R2 storage? Any product or page referencing this URL will show a broken image.`}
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
                onClick={handleDeleteConfirm}
                className="rounded-md bg-[#8B3A2E] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {deleting ? (isAr ? 'جاري الحذف...' : 'Deleting...') : isAr ? 'حذف نهائياً' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
