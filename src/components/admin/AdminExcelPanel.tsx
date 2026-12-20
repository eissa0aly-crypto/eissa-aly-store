import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale } from '../../types/store';

const ENTITIES = [
  { id: 'products', en: 'Products', ar: 'المنتجات', exportOnly: false },
  { id: 'variants', en: 'Product Variants', ar: 'خيارات المنتجات', exportOnly: false },
  { id: 'inventory', en: 'Inventory Stock', ar: 'المخزون', exportOnly: false },
  { id: 'brands', en: 'Brands', ar: 'العلامات التجارية', exportOnly: false },
  { id: 'categories', en: 'Categories', ar: 'الأقسام', exportOnly: false },
  { id: 'customers', en: 'Customers', ar: 'العملاء', exportOnly: false },
  { id: 'orders', en: 'Orders (Export Only)', ar: 'الطلبات (تصدير فقط)', exportOnly: true },
  { id: 'coupons', en: 'Coupons / Promotions', ar: 'الكوبونات والعروض', exportOnly: false },
  { id: 'shipping', en: 'Shipping Rates', ar: 'أسعار الشحن', exportOnly: false },
];

interface PreviewState {
  entity: string;
  format: string;
  headers: string[];
  totalRows: number;
  validRows: number;
  insertCount: number;
  updateCount: number;
  errorCount: number;
  errors: Array<{ row: number; error: string }>;
  previewRows: Array<{
    rowNumber: number;
    valid: boolean;
    action: string;
    error?: string;
    data: Record<string, string>;
  }>;
}

interface ImportJob {
  id: number;
  entity_type: string;
  filename: string;
  format: string;
  total_rows: number;
  inserted_rows: number;
  updated_rows: number;
  failed_rows: number;
  status: string;
  actor_email: string;
  created_at: string;
}

export function AdminExcelPanel({
  locale,
  csrfToken,
  canImport,
  toast,
}: {
  locale: Locale;
  csrfToken: string | null;
  canImport: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isAr = locale === 'ar';
  const [entity, setEntity] = useState('products');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [busy, setBusy] = useState(false);

  const selectedMeta = ENTITIES.find((e) => e.id === entity) || ENTITIES[0];

  const loadJobs = useCallback(async () => {
    try {
      const res = await api.adminGetExcelJobs();
      setJobs(res.jobs);
    } catch {
      // Ignore if role lacks access
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const handlePreview = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await api.adminExcelPreview(entity, file, csrfToken);
      setPreview(res);
      toast(
        isAr
          ? `تم فحص ${res.totalRows} صف (${res.validRows} صالح، ${res.errorCount} أخطاء)`
          : `Validated ${res.totalRows} rows (${res.validRows} valid, ${res.errorCount} errors)`,
        res.errorCount > 0 ? 'info' : 'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Preview failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!file || !preview) return;
    setBusy(true);
    try {
      const res = await api.adminExcelImport(entity, file, csrfToken);
      toast(
        isAr
          ? `اكتمل الاستيراد: إضافة ${res.inserted}، تحديث ${res.updated}، فشل ${res.failed}`
          : `Import ${res.status}: ${res.inserted} inserted, ${res.updated} updated, ${res.failed} failed`,
        res.failed > 0 ? 'info' : 'success'
      );
      setFile(null);
      setPreview(null);
      await loadJobs();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-medium text-[#141412]">
          {isAr ? 'استيراد وتصدير Excel و CSV' : 'Excel (.xlsx) & CSV Import / Export'}
        </h2>
        <p className="mt-1 text-xs text-[#5E5952]">
          {isAr
            ? 'دعم كامل للغة العربية (UTF-8 BOM)، معاينة وفحص الأخطاء قبل الحفظ، وحماية ضد حقن معادلات CSV.'
            : 'Full Arabic UTF-8 support, dry-run preview & SKU validation before commit, and CSV formula injection protection.'}
        </p>
      </div>

      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-6 space-y-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[220px] flex-1">
            <label className="mb-1 block text-xs font-medium text-[#5E5952]">
              {isAr ? 'اختر نوع البيانات' : 'Select Entity'}
            </label>
            <select
              value={entity}
              onChange={(e) => {
                setEntity(e.target.value);
                setPreview(null);
              }}
              className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-sm"
            >
              {ENTITIES.map((ent) => (
                <option key={ent.id} value={ent.id}>
                  {isAr ? ent.ar : ent.en}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={api.adminExcelTemplateUrl(entity, 'xlsx')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-medium hover:bg-[#EFECE6]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#8D7242]" />
              <span>{isAr ? 'قالب XLSX' : 'XLSX Template'}</span>
            </a>
            <a
              href={api.adminExcelTemplateUrl(entity, 'csv')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] px-3 py-2 text-xs font-medium hover:bg-[#EFECE6]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isAr ? 'قالب CSV' : 'CSV Template'}</span>
            </a>
            <a
              href={api.adminExcelExportUrl(entity, 'xlsx')}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-3 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#2A2925]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isAr ? 'تصدير XLSX' : 'Export XLSX'}</span>
            </a>
            <a
              href={api.adminExcelExportUrl(entity, 'csv')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#141412] px-3 py-2 text-xs font-medium hover:bg-[#141412] hover:text-[#FFFFFF]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
            </a>
          </div>
        </div>

        {canImport && !selectedMeta.exportOnly && (
          <div className="border-t border-[#E2DDD5] pt-5 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-[#8D7242] bg-[#FBF8F1] px-4 py-2.5 text-xs font-medium text-[#141412] hover:bg-[#F5EFE0]">
                <Upload className="h-4 w-4 text-[#8D7242]" />
                <span>{file ? file.name : isAr ? 'اختر ملف .xlsx أو .csv (حد 4MB / 500 صف)' : 'Choose .xlsx or .csv file (max 4MB / 500 rows)'}</span>
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  className="hidden"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] || null);
                    setPreview(null);
                  }}
                />
              </label>

              <button
                type="button"
                disabled={!file || busy}
                onClick={handlePreview}
                className="rounded-md border border-[#141412] px-4 py-2 text-xs font-medium hover:bg-[#EFECE6] disabled:opacity-40"
              >
                {busy ? (isAr ? 'جاري الفحص...' : 'Checking...') : isAr ? 'معاينة وفحص الملف' : 'Preview & Validate'}
              </button>

              {preview && preview.validRows > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleImport}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#4F5642] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:opacity-90 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {isAr
                      ? `تنفيذ الاستيراد (${preview.validRows} صف)`
                      : `Confirm Import (${preview.validRows} rows)`}
                  </span>
                </button>
              )}
            </div>

            {preview && (
              <div className="space-y-3 rounded-lg border border-[#E2DDD5] bg-[#F7F5F2] p-4">
                <div className="flex flex-wrap gap-4 text-xs">
                  <span>
                    {isAr ? 'الإجمالي:' : 'Total:'} <strong>{preview.totalRows}</strong>
                  </span>
                  <span className="text-[#3E5031]">
                    {isAr ? 'إضافة جديدة:' : 'Insert:'} <strong>{preview.insertCount}</strong>
                  </span>
                  <span className="text-[#8D7242]">
                    {isAr ? 'تحديث:' : 'Update:'} <strong>{preview.updateCount}</strong>
                  </span>
                  <span className="text-[#8B3A2E]">
                    {isAr ? 'أخطاء:' : 'Errors:'} <strong>{preview.errorCount}</strong>
                  </span>
                </div>

                {preview.errors.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded border border-[#E5C5C0] bg-[#FBF1EF] p-3 text-xs text-[#8B3A2E]">
                    {preview.errors.map((err, i) => (
                      <p key={i} className="flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Row {err.row}: {err.error}
                        </span>
                      </p>
                    ))}
                  </div>
                )}

                <div className="max-h-60 overflow-auto rounded border border-[#E2DDD5] bg-[#FFFFFF]">
                  <table className="w-full text-start text-[11px]">
                    <thead className="sticky top-0 bg-[#EFECE6] text-[#5E5952]">
                      <tr>
                        <th className="px-2 py-1.5 text-start">#</th>
                        <th className="px-2 py-1.5 text-start">{isAr ? 'الإجراء' : 'Action'}</th>
                        {preview.headers.slice(0, 5).map((h) => (
                          <th key={h} className="px-2 py-1.5 text-start">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {preview.previewRows.map((row) => (
                        <tr key={row.rowNumber} className={row.valid ? '' : 'bg-[#FBF1EF]'}>
                          <td className="px-2 py-1 tabular-nums">{row.rowNumber}</td>
                          <td className="px-2 py-1 font-medium uppercase">{row.valid ? row.action : 'error'}</td>
                          {preview.headers.slice(0, 5).map((h) => (
                            <td key={h} className="max-w-[160px] truncate px-2 py-1">
                              {row.data[h] || ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {selectedMeta.exportOnly && (
          <p className="rounded-md bg-[#F7F5F2] p-3 text-xs text-[#5E5952]">
            {isAr
              ? 'الطلبات متاحة للتصدير فقط لحماية سلامة السجلات المالية والوصفات الطبية (لا يتم تصدير بيانات الوصفات الحساسة).'
              : 'Orders are export-only for audit integrity. Sensitive prescription files and credentials are never exported.'}
          </p>
        )}
      </div>

      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <h3 className="text-sm font-semibold text-[#141412]">
          {isAr ? 'سجل عمليات الاستيراد السابقة' : 'Import Job History'}
        </h3>
        {jobs.length === 0 ? (
          <p className="mt-3 text-xs text-[#7D766D]">
            {isAr ? 'لا توجد عمليات استيراد مسجلة بعد.' : 'No import jobs recorded yet.'}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-[#E2DDD5] text-[#5E5952]">
                <tr>
                  <th className="py-2 text-start">{isAr ? 'النوع' : 'Entity'}</th>
                  <th className="py-2 text-start">{isAr ? 'الملف' : 'File'}</th>
                  <th className="py-2 text-start">{isAr ? 'إضافة / تحديث / فشل' : 'Ins / Upd / Fail'}</th>
                  <th className="py-2 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="py-2 text-start">{isAr ? 'بواسطة' : 'By'}</th>
                  <th className="py-2 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="py-2 font-medium uppercase">{j.entity_type}</td>
                    <td className="py-2">{j.filename}</td>
                    <td className="py-2 tabular-nums">
                      {j.inserted_rows} / {j.updated_rows} / {j.failed_rows}
                    </td>
                    <td className="py-2 uppercase">{j.status}</td>
                    <td className="py-2 text-[#5E5952]">{j.actor_email}</td>
                    <td className="py-2 tabular-nums text-[#7D766D]">{j.created_at.slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
