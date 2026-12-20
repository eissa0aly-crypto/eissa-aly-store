import { useCallback, useEffect, useState } from 'react';
import { DatabaseBackup, Download, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale } from '../../types/store';

interface BackupRecord {
  id: string;
  schema_version: string;
  backup_type: string;
  size_bytes: number;
  row_count: number;
  checksum_sha256: string;
  status: string;
  notes: string;
  created_by_email: string;
  created_at: string;
}

export function AdminBackupPanel({
  locale,
  csrfToken,
  isOwner,
  toast,
}: {
  locale: Locale;
  csrfToken: string | null;
  isOwner: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isAr = locale === 'ar';
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    id: string;
    checksumValid: boolean;
    schemaVersion: string;
    createdAt: string;
    totalRows: number;
    tables: Array<{ table: string; rowCount: number }>;
  } | null>(null);
  const [confirmPhrase, setConfirmPhrase] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.adminGetBackups();
      setBackups(res.backups);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load backups', 'error');
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    setBusy('create');
    try {
      const res = await api.adminCreateBackup(notes.trim(), csrfToken);
      setNotes('');
      toast(
        isAr
          ? `تم إنشاء نسخة احتياطية (${res.backup.rowCount} سجل)`
          : `Backup created (${res.backup.rowCount} rows)`,
        'success'
      );
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Backup failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = async (id: string) => {
    setBusy(`verify:${id}`);
    try {
      const res = await api.adminVerifyBackup(id, csrfToken);
      toast(
        res.checksumValid
          ? isAr
            ? 'تم التحقق من سلامة SHA-256 بنجاح.'
            : 'SHA-256 checksum verified.'
          : isAr
            ? 'تحذير: فشل التحقق من Checksum!'
            : 'Warning: Checksum verification failed!',
        res.checksumValid ? 'success' : 'error'
      );
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Verify failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handlePreviewRestore = async (id: string) => {
    setBusy(`prev:${id}`);
    try {
      const res = await api.adminRestorePreview(id, csrfToken);
      setPreviewTarget({
        id,
        checksumValid: res.checksumValid,
        ...res.preview,
      });
      setConfirmPhrase('');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Preview failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async () => {
    if (!previewTarget) return;
    setBusy('restore');
    try {
      const res = await api.adminRestoreBackup(previewTarget.id, confirmPhrase, csrfToken);
      toast(
        isAr
          ? `تمت الاستعادة الآمنة (${res.restoredRows} سجل) مع إنشاء نسخة أمان: ${res.safetyBackupId}`
          : `Restored ${res.restoredRows} rows. Safety snapshot: ${res.safetyBackupId}`,
        'success'
      );
      setPreviewTarget(null);
      setConfirmPhrase('');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Restore failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-medium text-[#141412]">
          {isAr ? 'النسخ الاحتياطي والاستعادة الآمنة' : 'Backup & Safe Merge Restore'}
        </h2>
        <p className="mt-1 text-xs text-[#5E5952]">
          {isAr
            ? 'تُحفظ النسخ في مساحة R2 الخاصة مع توقيع SHA-256، وتُستثنى كلمات المرور والجلسات ومفاتيح API وملفات الوصفات الحساسة.'
            : 'Stored privately in R2 with SHA-256 checksums. Password hashes, sessions, encrypted API keys, and raw Rx files are excluded.'}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <div className="min-w-[240px] flex-1">
          <label className="mb-1 block text-xs font-medium text-[#5E5952]">
            {isAr ? 'ملاحظة للنسخة الاحتياطية (اختياري)' : 'Backup Note (optional)'}
          </label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={isAr ? 'مثال: قبل تعديل أسعار الموسم' : 'e.g. Before seasonal price update'}
            className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-sm"
          />
        </div>
        <button
          type="button"
          disabled={busy === 'create'}
          onClick={handleCreate}
          className="inline-flex items-center gap-2 rounded-md bg-[#141412] px-5 py-2.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#2A2925] disabled:opacity-50"
        >
          <DatabaseBackup className="h-4 w-4" />
          <span>{busy === 'create' ? (isAr ? 'جاري الإنشاء...' : 'Creating...') : isAr ? 'إنشاء نسخة الآن' : 'Create Backup Now'}</span>
        </button>
      </div>

      {previewTarget && (
        <div className="space-y-4 rounded-xl border border-[#D8C9AB] bg-[#FBF8F1] p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#141412]">
                {isAr ? 'معاينة الاستعادة الآمنة (Merge Restore)' : 'Safe Merge Restore Preview'}:{' '}
                <span className="font-mono text-xs">{previewTarget.id}</span>
              </h3>
              <p className="mt-1 text-xs text-[#5C4C2E]">
                {isAr
                  ? 'سيتم إنشاء نسخة أمان تلقائية (pre_restore) قبل الدمج، ولن يتم حذف أي جدول أو بيانات غير متعارضة.'
                  : 'An automatic pre_restore safety snapshot is created before merging. No tables are dropped.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewTarget(null)}
              className="text-xs text-[#5E5952] underline"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            {previewTarget.tables.map((tb) => (
              <div key={tb.table} className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2">
                <p className="font-mono text-[11px] text-[#5E5952]">{tb.table}</p>
                <p className="font-semibold tabular-nums">{tb.rowCount}</p>
              </div>
            ))}
          </div>

          {isOwner ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-[#E2DDD5] pt-3">
              <input
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder={isAr ? 'اكتب RESTORE للتأكيد' : 'Type RESTORE to confirm'}
                className="rounded-md border border-[#8B3A2E] bg-[#FFFFFF] px-3 py-2 font-mono text-xs"
              />
              <button
                type="button"
                disabled={confirmPhrase !== 'RESTORE' || !previewTarget.checksumValid || busy === 'restore'}
                onClick={handleRestore}
                className="rounded-md bg-[#8B3A2E] px-4 py-2 text-xs font-medium text-[#FFFFFF] disabled:opacity-40"
              >
                {busy === 'restore' ? (isAr ? 'جاري الاستعادة...' : 'Restoring...') : isAr ? 'تنفيذ الاستعادة' : 'Execute Restore'}
              </button>
            </div>
          ) : (
            <p className="text-xs font-medium text-[#8B3A2E]">
              {isAr ? 'استعادة النسخ متاحة لمالك المتجر (owner) فقط.' : 'Only the store owner can execute restores.'}
            </p>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
            <tr>
              <th className="px-4 py-3 text-start">{isAr ? 'المعرّف' : 'ID'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'النوع' : 'Type'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'السجلات / الحجم' : 'Rows / Size'}</th>
              <th className="px-4 py-3 text-start">SHA-256</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الحالة' : 'Status'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'إجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE6]">
            {backups.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#7D766D]">
                  {isAr ? 'لا توجد نسخ احتياطية بعد.' : 'No backups created yet.'}
                </td>
              </tr>
            ) : (
              backups.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3">
                    <p className="font-mono text-[11px] font-medium text-[#141412]">{b.id}</p>
                    <p className="text-[11px] text-[#7D766D]">{b.notes || b.created_at.slice(0, 16)}</p>
                  </td>
                  <td className="px-4 py-3 uppercase">{b.backup_type}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {b.row_count} / {(b.size_bytes / 1024).toFixed(1)} KB
                  </td>
                  <td className="px-4 py-3 font-mono text-[10px] text-[#5E5952]">
                    {b.checksum_sha256.slice(0, 12)}…
                  </td>
                  <td className="px-4 py-3 uppercase">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                        b.status === 'corrupted'
                          ? 'bg-[#FBF1EF] text-[#8B3A2E]'
                          : 'bg-[#EEF3EA] text-[#3E5031]'
                      }`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busy === `verify:${b.id}`}
                        onClick={() => handleVerify(b.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#E2DDD5] px-2 py-1 text-[11px] hover:bg-[#EFECE6]"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>{isAr ? 'فحص' : 'Verify'}</span>
                      </button>
                      <a
                        href={api.adminBackupDownloadUrl(b.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#E2DDD5] px-2 py-1 text-[11px] hover:bg-[#EFECE6]"
                      >
                        <Download className="h-3 w-3" />
                        <span>{isAr ? 'تنزيل' : 'JSON'}</span>
                      </a>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => handlePreviewRestore(b.id)}
                          className="inline-flex items-center gap-1 rounded border border-[#D8C9AB] bg-[#FBF8F1] px-2 py-1 text-[11px] text-[#5C4C2E] hover:bg-[#F3EBD8]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{isAr ? 'استعادة' : 'Restore'}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
