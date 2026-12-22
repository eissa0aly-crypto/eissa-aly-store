import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Image as ImageIcon, Search, Upload, X } from 'lucide-react';
import { api } from '../services/api';
import type { MediaFileItem } from '../types/cms';

interface MediaPickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (item: MediaFileItem) => void;
  csrfToken: string | null;
  defaultFolder?: string;
  locale?: 'en' | 'ar';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MediaPickerModal({
  open,
  onClose,
  onSelect,
  csrfToken,
  defaultFolder = '',
  locale = 'en',
}: MediaPickerModalProps) {
  const isAr = locale === 'ar';
  const [tab, setTab] = useState<'library' | 'upload'>('library');
  const [items, setItems] = useState<MediaFileItem[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState<string>(defaultFolder);
  const [query, setQuery] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [uploadFolder, setUploadFolder] = useState(defaultFolder || 'general');
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const fetchMedia = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean; folderVal?: string; qVal?: string }) => {
      const append = Boolean(opts?.append);
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const res = await api.adminListMedia({
          folder: opts?.folderVal ?? folder,
          q: opts?.qVal ?? query,
          cursor: opts?.cursor ?? null,
          limit: 24,
        });
        setFolders(Array.isArray(res.folders) ? res.folders : []);
        setNextCursor(res.nextCursor ?? null);
        setItems((prev) => (append ? [...prev, ...(res.items || [])] : res.items || []));
      } catch (err) {
        setError(err instanceof Error ? err.message : isAr ? 'تعذر تحميل الوسائط.' : 'Failed to load media library.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [folder, query, isAr]
  );

  useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    setTab('library');
    setError('');
    setFolder(defaultFolder);
    setUploadFolder(defaultFolder || 'general');
    fetchMedia({ folderVal: defaultFolder, qVal: '' });
    window.setTimeout(() => closeBtnRef.current?.focus(), 40);
  }, [open, defaultFolder]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setUploading(true);
    setError('');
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
      setSelectedId(normalized.id);
      setTab('library');
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'فشل رفع الصورة.' : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const selectedItem = items.find((i) => i.id === selectedId) || null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 ea-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'مكتبة الوسائط' : 'Choose from Media Library'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E2DDD5] bg-white text-[#141412] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2DDD5] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="h-5 w-5 text-[#8D7242]" />
            <h2 className="text-base font-semibold">{isAr ? 'اختر صورة من المكتبة' : 'Choose from Media Library'}</h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#5E5952] hover:bg-[#F7F5F2] hover:text-[#141412]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 border-b border-[#E2DDD5] bg-[#F7F5F2] px-5 py-2">
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'library'
                ? 'bg-[#141412] text-white'
                : 'text-[#5E5952] hover:bg-white hover:text-[#141412]'
            }`}
          >
            {isAr ? 'المكتبة' : 'Library'}
          </button>
          <button
            type="button"
            onClick={() => setTab('upload')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'upload'
                ? 'bg-[#141412] text-white'
                : 'text-[#5E5952] hover:bg-white hover:text-[#141412]'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            {isAr ? 'رفع جديد' : 'Upload New'}
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-md border border-[#8B3A2E]/30 bg-[#FBF1EF] px-3 py-2 text-xs text-[#8B3A2E]">
            {error}
          </div>
        )}

        {/* Body */}
        {tab === 'library' ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#E2DDD5] px-5 py-3">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-[#5E5952]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') fetchMedia({ qVal: query });
                  }}
                  placeholder={isAr ? 'ابحث باسم الملف...' : 'Search by filename...'}
                  className="w-full rounded-md border border-[#E2DDD5] bg-white py-1.5 pe-3 ps-8 text-xs focus:border-[#8D7242] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <FolderOpen className="h-3.5 w-3.5 text-[#5E5952]" />
                <select
                  value={folder}
                  onChange={(e) => {
                    setFolder(e.target.value);
                    fetchMedia({ folderVal: e.target.value });
                  }}
                  className="rounded-md border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs focus:border-[#8D7242] focus:outline-none"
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
                onClick={() => fetchMedia()}
                className="rounded-md border border-[#E2DDD5] px-3 py-1.5 text-xs font-medium hover:bg-[#F7F5F2]"
              >
                {isAr ? 'بحث' : 'Filter'}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {loading ? (
                <p className="py-12 text-center text-sm text-[#5E5952]">
                  {isAr ? 'جاري التحميل...' : 'Loading media...'}
                </p>
              ) : items.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm text-[#5E5952]">
                    {isAr ? 'لا توجد صور مطابقة.' : 'No images found in this view.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('upload')}
                    className="mt-3 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
                  >
                    {isAr ? 'رفع أول صورة' : 'Upload First Image'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                    {items.map((item) => {
                      const active = selectedId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={`group relative flex flex-col overflow-hidden rounded-lg border text-start transition-all ${
                            active
                              ? 'border-[#8D7242] ring-2 ring-[#8D7242]/30'
                              : 'border-[#E2DDD5] hover:border-[#8D7242]/60'
                          }`}
                        >
                          <div className="relative aspect-square w-full overflow-hidden bg-[#F7F5F2]">
                            <img
                              src={item.url}
                              alt={item.original_name || item.key}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                            {active && (
                              <span className="absolute end-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#8D7242] text-white shadow">
                                <Check className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </div>
                          <div className="px-2 py-1.5">
                            <p className="truncate text-[11px] font-medium text-[#141412]">
                              {item.original_name || item.id}
                            </p>
                            <p className="text-[10px] text-[#5E5952] tabular-nums">
                              {formatBytes(item.size)}
                              {item.folder ? ` · ${item.folder}` : ''}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {nextCursor && (
                    <div className="mt-4 text-center">
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => fetchMedia({ cursor: nextCursor, append: true })}
                        className="rounded-md border border-[#E2DDD5] px-4 py-1.5 text-xs font-medium hover:bg-[#F7F5F2] disabled:opacity-50"
                      >
                        {loadingMore
                          ? isAr
                            ? 'جاري التحميل...'
                            : 'Loading...'
                          : isAr
                          ? 'تحميل المزيد'
                          : 'Load more'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
            <div className="w-full max-w-md">
              <label className="mb-1 block text-xs font-medium text-[#5E5952]">
                {isAr ? 'المجلد (اختياري)' : 'Folder (optional)'}
              </label>
              <input
                type="text"
                value={uploadFolder}
                onChange={(e) => setUploadFolder(e.target.value)}
                placeholder="products / banners / pages"
                className="w-full rounded-md border border-[#E2DDD5] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
              />
            </div>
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
              className={`flex w-full max-w-md flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
                dragActive ? 'border-[#8D7242] bg-[#F7F5F2]' : 'border-[#E2DDD5] bg-[#FAF9F7]'
              }`}
            >
              <Upload className="h-8 w-8 text-[#8D7242]" />
              <p className="mt-3 text-sm font-medium text-[#141412]">
                {uploading
                  ? isAr
                    ? 'جاري الرفع...'
                    : 'Uploading...'
                  : isAr
                  ? 'اسحب وأفلت الصورة هنا'
                  : 'Drag & drop an image here'}
              </p>
              <p className="mt-1 text-xs text-[#5E5952]">
                {isAr ? 'JPEG, PNG, WebP, GIF, SVG · الحد الأقصى 5MB' : 'JPEG, PNG, WebP, GIF, SVG · Max 5 MB'}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml"
                disabled={uploading}
                onChange={(e) => handleUploadFiles(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {isAr ? 'اختيار ملف' : 'Choose File'}
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E2DDD5] bg-[#F7F5F2] px-5 py-3">
          <div className="min-w-0 truncate text-xs text-[#5E5952]">
            {selectedItem ? selectedItem.url : isAr ? 'لم يتم اختيار صورة' : 'No image selected'}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#E2DDD5] bg-white px-3.5 py-1.5 text-xs font-medium hover:bg-[#F7F5F2]"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!selectedItem}
              onClick={() => {
                if (!selectedItem) return;
                onSelect(selectedItem);
                onClose();
              }}
              className="rounded-md bg-[#8D7242] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isAr ? 'استخدام الصورة' : 'Use Selected Image'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
