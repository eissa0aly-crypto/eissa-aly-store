import { useEffect, useState } from 'react';
import { ExternalLink, ImageOff, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../services/api';

interface RxImagePreviewProps {
  locale: 'ar' | 'en';
  src?: string | null;
  rawUrl?: string | null;
  prescriptionId?: number;
  rxToken?: string | null;
  isAdmin?: boolean;
  csrfToken?: string | null;
  alt?: string;
  compact?: boolean;
  onUrlRefreshed?: (newSignedUrl: string) => void;
}

function extractUploadId(raw?: string | null): string {
  if (!raw) return '';
  const m = raw.match(/\/api\/v1\/media\/prescriptions\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : '';
}

export function RxImagePreview({
  locale,
  src,
  rawUrl,
  prescriptionId,
  rxToken,
  isAdmin = false,
  csrfToken,
  alt,
  compact = false,
  onUrlRefreshed,
}: RxImagePreviewProps) {
  const isAr = locale === 'ar';
  const [activeUrl, setActiveUrl] = useState<string>(src || '');
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setActiveUrl(src || '');
    setFailed(false);
    setRetryCount(0);
  }, [src]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const uploadId = extractUploadId(rawUrl || activeUrl);
      if (isAdmin && uploadId) {
        const res = await api.adminIssueRxLink(uploadId, csrfToken ?? null);
        if (res.url) {
          setActiveUrl(res.url);
          setFailed(false);
          setRetryCount((c) => c + 1);
          onUrlRefreshed?.(res.url);
          return;
        }
      } else if (prescriptionId) {
        const res = await api.getPrescriptionImageUrl(prescriptionId, rxToken, csrfToken);
        if (res.prescription_image_signed_url) {
          setActiveUrl(res.prescription_image_signed_url);
          setFailed(false);
          setRetryCount((c) => c + 1);
          onUrlRefreshed?.(res.prescription_image_signed_url);
          return;
        }
      }
      // Fallback: retry current URL
      setFailed(false);
      setRetryCount((c) => c + 1);
    } catch {
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  };

  if (!activeUrl && !rawUrl) return null;

  // Never render raw unauthenticated /api/v1/media/prescriptions/... path without token
  const hasSignedUrl = Boolean(activeUrl);
  const displaySrc = hasSignedUrl
    ? retryCount > 0
      ? `${activeUrl}${activeUrl.includes('?') ? '&' : '?'}r=${retryCount}`
      : activeUrl
    : '';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start gap-3">
        {!hasSignedUrl || failed ? (
          <div
            className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-surface-soft)] px-4 text-center text-xs text-[var(--color-text-muted)] ${
              compact ? 'py-4 min-w-[200px]' : 'py-6 w-full sm:max-w-xs'
            }`}
          >
            <ImageOff className="h-5 w-5 opacity-70" />
            <span>
              {!hasSignedUrl
                ? isAr
                  ? 'صورة الكشف محفوظة — اضغط لتوليد رابط العرض.'
                  : 'Prescription image is stored — click to load.'
                : isAr
                ? 'تعذر تحميل صورة الكشف. قد يكون الرابط انتهى أو الملف بصيغة PDF.'
                : 'Could not display prescription image. The link may have expired or it may be a PDF.'}
            </span>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={refreshing}
                onClick={handleRefresh}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:border-[var(--color-primary)] disabled:opacity-60"
              >
                {refreshing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
              </button>
              {activeUrl && (
                <a
                  href={activeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:border-[var(--color-primary)]"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{isAr ? 'فتح في نافذة جديدة' : 'Open in new tab'}</span>
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <img
              src={displaySrc}
              alt={alt || (isAr ? 'صورة الكشف الطبي' : 'Prescription image')}
              loading="lazy"
              onError={() => setFailed(true)}
              className={`rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] object-contain ${
                compact ? 'max-h-28 max-w-[200px]' : 'max-h-56 max-w-full sm:max-w-sm'
              }`}
            />
            <div className="flex flex-col gap-1.5">
              <a
                href={activeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-text)] transition-colors hover:border-[var(--color-primary)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{isAr ? 'فتح في نافذة جديدة' : 'Open in new tab'}</span>
              </a>
              <button
                type="button"
                disabled={refreshing}
                onClick={handleRefresh}
                className="inline-flex items-center gap-1.5 text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-primary)] disabled:opacity-60"
              >
                {refreshing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                <span>{isAr ? 'تحديث الرابط' : 'Refresh link'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
