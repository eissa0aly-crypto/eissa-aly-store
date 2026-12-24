import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { RxImagePreview } from './RxImagePreview';
import { api } from '../services/api';
import type {
  ExtractedRxFields,
  PrescriptionDraft,
  PrescriptionRecord,
  PrescriptionType,
  TrustStatus,
} from '../types/prescriptions';
import type { SiteSettings } from '../types/store';

interface PrescriptionFormProps {
  locale: 'ar' | 'en';
  initial?: Partial<PrescriptionRecord> | null;
  lockedType?: PrescriptionType;
  trustStatus?: TrustStatus;
  settings?: SiteSettings;
  submitting?: boolean;
  submitLabel?: string;
  rxToken?: string | null;
  csrfToken?: string | null;
  isAdmin?: boolean;
  onSubmit: (draft: PrescriptionDraft, imageFile: File | null) => Promise<void>;
  onCancel?: () => void;
}

function extractUploadId(raw?: string | null): string {
  if (!raw) return '';
  const m = raw.match(/\/api\/v1\/media\/prescriptions\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : '';
}

function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function PrescriptionForm({
  locale,
  initial,
  lockedType,
  trustStatus,
  settings,
  submitting = false,
  submitLabel,
  rxToken,
  csrfToken,
  isAdmin = false,
  onSubmit,
  onCancel,
}: PrescriptionFormProps) {
  const isAr = locale === 'ar';
  const [rxType, setRxType] = useState<PrescriptionType>(lockedType || initial?.prescription_type || 'glasses');
  const [customerName, setCustomerName] = useState(initial?.customer_name || '');
  const [customerPhone, setCustomerPhone] = useState(initial?.customer_phone || '');
  const [customerEmail, setCustomerEmail] = useState(initial?.customer_email || '');

  // Glasses fields (exact text strings preserve +1.25 / -0.75)
  const [odSphere, setOdSphere] = useState(initial?.od_sphere || '');
  const [odCylinder, setOdCylinder] = useState(initial?.od_cylinder || '');
  const [odAxis, setOdAxis] = useState(initial?.od_axis || '');
  const [odAdd, setOdAdd] = useState(initial?.od_add || '');
  const [odPd, setOdPd] = useState(initial?.od_pd || '');
  const [osSphere, setOsSphere] = useState(initial?.os_sphere || '');
  const [osCylinder, setOsCylinder] = useState(initial?.os_cylinder || '');
  const [osAxis, setOsAxis] = useState(initial?.os_axis || '');
  const [osAdd, setOsAdd] = useState(initial?.os_add || '');
  const [osPd, setOsPd] = useState(initial?.os_pd || '');
  const [ipd, setIpd] = useState(initial?.ipd || '');

  // Contacts fields
  const [clBrand, setClBrand] = useState(initial?.contact_lens_brand || '');
  const [clType, setClType] = useState(initial?.contact_lens_type || 'monthly');
  const [clBc, setClBc] = useState(initial?.contact_lens_base_curve || '');
  const [clDia, setClDia] = useState(initial?.contact_lens_diameter || '');
  const [odPower, setOdPower] = useState(initial?.od_contact_power || '');
  const [osPower, setOsPower] = useState(initial?.os_contact_power || '');
  const [clQty, setClQty] = useState(initial?.contact_lens_quantity || '');
  const [clUsage, setClUsage] = useState(initial?.contact_lens_usage || '');
  const [clExpiry, setClExpiry] = useState(initial?.contact_lens_expiry_date || '');
  const [clRefill, setClRefill] = useState(initial?.contact_lens_refill_qty || '');

  // Optional extra fields (ALL nullable, NEVER required)
  const [extrasOpen, setExtrasOpen] = useState(
    Boolean(initial?.last_eye_exam_date || initial?.doctor_name || initial?.clinic_name || initial?.doctor_notes)
  );
  const [examDate, setExamDate] = useState(initial?.last_eye_exam_date || '');
  const [doctorName, setDoctorName] = useState(initial?.doctor_name || '');
  const [clinicName, setClinicName] = useState(initial?.clinic_name || '');
  const [doctorNotes, setDoctorNotes] = useState(initial?.doctor_notes || '');

  const [notes, setNotes] = useState(initial?.notes || '');
  const [preferredPayment, setPreferredPayment] = useState(initial?.preferred_payment_method || '');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string>('');
  const [extracting, setExtracting] = useState(false);
  const [extractNotice, setExtractNotice] = useState<{
    kind: 'success' | 'error' | 'unavailable';
    message: string;
    confidence?: 'high' | 'medium' | 'low';
    provider?: 'workers_ai' | 'groq';
    warnings?: string[];
  } | null>(null);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!imageFile || imageFile.type === 'application/pdf') {
      setLocalPreviewUrl('');
      return;
    }
    const objUrl = URL.createObjectURL(imageFile);
    setLocalPreviewUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [imageFile]);

  const existingUploadId = extractUploadId(initial?.prescription_image_url);
  const canExtract =
    Boolean(rxToken || isAdmin) &&
    ((imageFile && imageFile.type !== 'application/pdf') || Boolean(existingUploadId));

  const applyExtractedFields = (fields: ExtractedRxFields) => {
    const hasContactsData = Boolean(
      fields.contact_lens_brand ||
        fields.contact_lens_base_curve ||
        fields.contact_lens_diameter ||
        fields.od_contact_power ||
        fields.os_contact_power
    );
    const hasGlassesData = Boolean(
      fields.od_sphere ||
        fields.od_cylinder ||
        fields.os_sphere ||
        fields.os_cylinder ||
        fields.ipd
    );
    if (!lockedType) {
      if (fields.prescription_type === 'contacts' || (hasContactsData && !hasGlassesData)) {
        setRxType('contacts');
      } else if (fields.prescription_type === 'glasses' || hasGlassesData) {
        setRxType('glasses');
      }
    }

    if (fields.od_sphere) setOdSphere(fields.od_sphere);
    if (fields.od_cylinder) setOdCylinder(fields.od_cylinder);
    if (fields.od_axis) setOdAxis(fields.od_axis);
    if (fields.od_add) setOdAdd(fields.od_add);
    if (fields.od_pd) setOdPd(fields.od_pd);
    if (fields.os_sphere) setOsSphere(fields.os_sphere);
    if (fields.os_cylinder) setOsCylinder(fields.os_cylinder);
    if (fields.os_axis) setOsAxis(fields.os_axis);
    if (fields.os_add) setOsAdd(fields.os_add);
    if (fields.os_pd) setOsPd(fields.os_pd);
    if (fields.ipd) setIpd(fields.ipd);

    if (fields.contact_lens_brand) setClBrand(fields.contact_lens_brand);
    if (fields.contact_lens_type) {
      const normalized = fields.contact_lens_type.toLowerCase();
      if (['daily', 'biweekly', 'monthly', 'yearly'].includes(normalized)) {
        setClType(normalized);
      }
    }
    if (fields.contact_lens_base_curve) setClBc(fields.contact_lens_base_curve);
    if (fields.contact_lens_diameter) setClDia(fields.contact_lens_diameter);
    if (fields.od_contact_power) setOdPower(fields.od_contact_power);
    if (fields.os_contact_power) setOsPower(fields.os_contact_power);

    if (fields.doctor_name || fields.clinic_name || fields.last_eye_exam_date) {
      if (fields.doctor_name) setDoctorName(fields.doctor_name);
      if (fields.clinic_name) setClinicName(fields.clinic_name);
      if (fields.last_eye_exam_date && /^\d{4}-\d{2}-\d{2}$/.test(fields.last_eye_exam_date)) {
        setExamDate(fields.last_eye_exam_date);
      }
      setExtrasOpen(true);
    }
  };

  const handleAutoExtract = async () => {
    setExtracting(true);
    setExtractNotice(null);
    try {
      let payload: {
        uploadId?: string;
        prescriptionId?: number;
        imageBase64?: string;
        mimeType?: string;
        lang: 'ar' | 'en';
      };

      if (imageFile && imageFile.type !== 'application/pdf') {
        if (imageFile.size > 5 * 1024 * 1024) {
          setExtractNotice({
            kind: 'error',
            message: isAr
              ? 'حجم الصورة أكبر من 5 ميجابايت. يمكنك تقليل حجمها أو إدخال البيانات يدوياً.'
              : 'Image exceeds 5 MB. Please resize it or enter values manually.',
          });
          return;
        }
        const dataUrl = await fileToBase64DataUrl(imageFile);
        payload = {
          imageBase64: dataUrl,
          mimeType: imageFile.type,
          lang: locale,
        };
      } else if (existingUploadId) {
        payload = {
          uploadId: existingUploadId,
          prescriptionId: initial?.id,
          lang: locale,
        };
      } else {
        return;
      }

      const res = await api.extractPrescriptionFromImage(payload, rxToken, csrfToken);
      if (!res.configured) {
        setExtractNotice({
          kind: 'unavailable',
          message:
            res.error ||
            (isAr
              ? 'ميزة الاستخراج التلقائي غير مفعّلة حالياً. يمكنك إدخال البيانات يدوياً.'
              : 'Auto-extraction is not configured right now. You can enter values manually.'),
        });
        return;
      }
      applyExtractedFields(res.fields);
      setExtractNotice({
        kind: 'success',
        confidence: res.confidence,
        provider: res.provider,
        warnings: res.warnings || [],
        message: isAr
          ? 'تم استخراج البيانات — راجعها وعدّلها قبل الحفظ.'
          : 'Data extracted — please review and edit before saving.',
      });
    } catch (err) {
      const apiErr = err as Error & { status?: number; code?: string };
      if (
        apiErr.code === 'GROQ_NOT_CONFIGURED' ||
        apiErr.code === 'VISION_NOT_CONFIGURED' ||
        apiErr.code === 'NO_VISION_MODEL_AVAILABLE' ||
        apiErr.status === 503
      ) {
        setExtractNotice({
          kind: 'unavailable',
          message:
            apiErr.message ||
            (isAr
              ? 'ميزة الاستخراج التلقائي غير مفعّلة حالياً. يمكنك إدخال بيانات الكشف يدوياً.'
              : 'Auto-extraction is not currently configured. You can still enter your prescription manually.'),
        });
      } else {
        setExtractNotice({
          kind: 'error',
          message:
            apiErr.message ||
            (isAr
              ? 'تعذر استخراج البيانات من الصورة. يرجى المراجعة أو الإدخال يدوياً.'
              : 'Could not extract data from the image. Please enter the details manually.'),
        });
      }
    } finally {
      setExtracting(false);
    }
  };

  const payCfg = settings?.payment_config;
  const paymentOptions: Array<{ value: string; label: string }> = [];
  if (payCfg?.codEnabled !== false) paymentOptions.push({ value: 'cod', label: isAr ? 'الدفع عند الاستلام' : 'Cash on Delivery' });
  if (payCfg?.walletEnabled !== false) paymentOptions.push({ value: 'wallet', label: isAr ? 'محفظة إلكترونية' : 'Mobile Wallet' });
  if (payCfg?.bankTransferEnabled !== false) paymentOptions.push({ value: 'bank_transfer', label: isAr ? 'تحويل بنكي' : 'Bank Transfer' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!customerName.trim() || !customerPhone.trim()) {
      setFormError(isAr ? 'الاسم ورقم الهاتف مطلوبان.' : 'Name and phone number are required.');
      return;
    }
    const draft: PrescriptionDraft = {
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_email: customerEmail.trim() || undefined,
      prescription_type: rxType,
      od_sphere: rxType === 'glasses' ? odSphere.trim() : undefined,
      od_cylinder: rxType === 'glasses' ? odCylinder.trim() : undefined,
      od_axis: rxType === 'glasses' ? odAxis.trim() : undefined,
      od_add: rxType === 'glasses' ? odAdd.trim() : undefined,
      od_pd: rxType === 'glasses' ? odPd.trim() : undefined,
      os_sphere: rxType === 'glasses' ? osSphere.trim() : undefined,
      os_cylinder: rxType === 'glasses' ? osCylinder.trim() : undefined,
      os_axis: rxType === 'glasses' ? osAxis.trim() : undefined,
      os_add: rxType === 'glasses' ? osAdd.trim() : undefined,
      os_pd: rxType === 'glasses' ? osPd.trim() : undefined,
      ipd: rxType === 'glasses' ? ipd.trim() : undefined,
      contact_lens_brand: rxType === 'contacts' ? clBrand.trim() : undefined,
      contact_lens_type: rxType === 'contacts' ? clType.trim() : undefined,
      contact_lens_base_curve: rxType === 'contacts' ? clBc.trim() : undefined,
      contact_lens_diameter: rxType === 'contacts' ? clDia.trim() : undefined,
      od_contact_power: rxType === 'contacts' ? odPower.trim() : undefined,
      os_contact_power: rxType === 'contacts' ? osPower.trim() : undefined,
      contact_lens_quantity: rxType === 'contacts' ? clQty.trim() : undefined,
      contact_lens_usage: rxType === 'contacts' ? clUsage.trim() : undefined,
      contact_lens_expiry_date: rxType === 'contacts' ? clExpiry.trim() : undefined,
      contact_lens_refill_qty: rxType === 'contacts' ? clRefill.trim() : undefined,
      last_eye_exam_date: examDate.trim() || undefined,
      doctor_name: doctorName.trim() || undefined,
      clinic_name: clinicName.trim() || undefined,
      doctor_notes: doctorNotes.trim() || undefined,
      notes: notes.trim() || undefined,
      preferred_payment_method: preferredPayment || undefined,
      prescription_image_url: initial?.prescription_image_url || undefined,
    };
    await onSubmit(draft, imageFile);
  };

  const inputCls =
    'w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none';
  const cellInputCls =
    'w-full rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 text-center font-mono text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none';

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Trust badge */}
      {(trustStatus === 'trusted' || initial?.customer_trust_status === 'trusted' || initial?.is_verified === 2) && (
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{isAr ? 'عميل موثوق' : 'Trusted Customer'}</span>
        </div>
      )}

      {/* Type Selector */}
      {!lockedType && (
        <div className="grid grid-cols-2 gap-3">
          {([
            { id: 'glasses' as const, labelAr: 'نظارة طبية', labelEn: 'Glasses Rx' },
            { id: 'contacts' as const, labelAr: 'عدسات لاصقة', labelEn: 'Contact Lenses Rx' },
          ]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRxType(opt.id)}
              className={`rounded-lg border px-4 py-3 text-sm font-semibold transition-colors ${
                rxType === opt.id
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:border-[var(--color-primary)]'
              }`}
            >
              {isAr ? opt.labelAr : opt.labelEn}
            </button>
          ))}
        </div>
      )}

      {/* Required Basics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
            {isAr ? 'الاسم الكامل *' : 'Full Name *'}
          </label>
          <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
            {isAr ? 'رقم التليفون *' : 'Phone Number *'}
          </label>
          <input required dir="ltr" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
            {isAr ? 'البريد الإلكتروني (اختياري)' : 'Email (optional)'}
          </label>
          <input type="email" dir="ltr" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className={inputCls} />
        </div>
      </div>

      {/* Glasses OD/OS Table */}
      {rxType === 'glasses' ? (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <table className="w-full min-w-[520px] text-xs">
              <thead className="bg-[var(--color-surface-soft)] text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-3 py-2 text-start">{isAr ? 'العين' : 'Eye'}</th>
                  <th className="px-2 py-2">SPH</th>
                  <th className="px-2 py-2">CYL</th>
                  <th className="px-2 py-2">AXIS</th>
                  <th className="px-2 py-2">ADD</th>
                  <th className="px-2 py-2">PD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                <tr>
                  <td className="px-3 py-2 font-semibold whitespace-nowrap">{isAr ? 'اليمنى (OD)' : 'Right (OD)'}</td>
                  <td className="p-1.5"><input dir="ltr" placeholder="-1.25" value={odSphere} onChange={(e) => setOdSphere(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="-0.75" value={odCylinder} onChange={(e) => setOdCylinder(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="180" value={odAxis} onChange={(e) => setOdAxis(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="+1.50" value={odAdd} onChange={(e) => setOdAdd(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="31.5" value={odPd} onChange={(e) => setOdPd(e.target.value)} className={cellInputCls} /></td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-semibold whitespace-nowrap">{isAr ? 'اليسرى (OS)' : 'Left (OS)'}</td>
                  <td className="p-1.5"><input dir="ltr" placeholder="-1.00" value={osSphere} onChange={(e) => setOsSphere(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="-0.50" value={osCylinder} onChange={(e) => setOsCylinder(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="175" value={osAxis} onChange={(e) => setOsAxis(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="+1.50" value={osAdd} onChange={(e) => setOsAdd(e.target.value)} className={cellInputCls} /></td>
                  <td className="p-1.5"><input dir="ltr" placeholder="31.5" value={osPd} onChange={(e) => setOsPd(e.target.value)} className={cellInputCls} /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="max-w-[200px]">
            <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
              {isAr ? 'IPD (المسافة بين البؤبؤين)' : 'IPD (Pupillary Distance)'}
            </label>
            <input dir="ltr" placeholder="63" value={ipd} onChange={(e) => setIpd(e.target.value)} className={inputCls} />
          </div>
        </div>
      ) : (
        /* Contact Lenses Fields */
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'الماركة' : 'Brand'}</label>
            <input value={clBrand} onChange={(e) => setClBrand(e.target.value)} placeholder="Acuvue / Bella / ..." className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'النوع' : 'Type'}</label>
            <select value={clType} onChange={(e) => setClType(e.target.value)} className={inputCls}>
              <option value="daily">{isAr ? 'يومية' : 'Daily'}</option>
              <option value="biweekly">{isAr ? 'نصف شهرية' : 'Bi-weekly'}</option>
              <option value="monthly">{isAr ? 'شهرية' : 'Monthly'}</option>
              <option value="yearly">{isAr ? 'سنوية' : 'Yearly'}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'الاستخدام' : 'Usage'}</label>
            <input value={clUsage} onChange={(e) => setClUsage(e.target.value)} placeholder={isAr ? 'طبي / تجميلي' : 'Clear / Colored'} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'قوة اليمنى (OD)' : 'OD Power'}</label>
            <input dir="ltr" value={odPower} onChange={(e) => setOdPower(e.target.value)} placeholder="-2.00" className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'قوة اليسرى (OS)' : 'OS Power'}</label>
            <input dir="ltr" value={osPower} onChange={(e) => setOsPower(e.target.value)} placeholder="-2.25" className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'انحناء العدسة (BC)' : 'Base Curve (BC)'}</label>
            <input dir="ltr" value={clBc} onChange={(e) => setClBc(e.target.value)} placeholder="8.6" className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'القطر (DIA)' : 'Diameter (DIA)'}</label>
            <input dir="ltr" value={clDia} onChange={(e) => setClDia(e.target.value)} placeholder="14.2" className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'الكمية / العبوات' : 'Quantity / Boxes'}</label>
            <input value={clQty} onChange={(e) => setClQty(e.target.value)} placeholder="2" className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'تاريخ الانتهاء (اختياري)' : 'Expiry Date (optional)'}</label>
            <input type="date" value={clExpiry} onChange={(e) => setClExpiry(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">{isAr ? 'كمية إعادة الطلب (اختياري)' : 'Refill Qty (optional)'}</label>
            <input value={clRefill} onChange={(e) => setClRefill(e.target.value)} placeholder="1" className={inputCls} />
          </div>
        </div>
      )}

      {/* Optional Image Upload + Preferred Payment + Notes */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
            {isAr ? 'صورة الكشف (اختياري)' : 'Prescription Image (optional)'}
          </label>
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-xs text-[var(--color-text-muted)] hover:border-[var(--color-primary)]">
            <Upload className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            <span className="truncate">
              {imageFile
                ? imageFile.name
                : initial?.prescription_image_url
                ? isAr
                  ? 'تم رفع صورة (اضغط للاستبدال)'
                  : 'Image uploaded (click to replace)'
                : isAr
                ? 'رفع صورة JPG / PNG / PDF'
                : 'Upload JPG / PNG / PDF'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                setImageFile(e.target.files?.[0] || null);
                setExtractNotice(null);
              }}
            />
          </label>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
            {isAr ? 'طريقة الدفع المفضلة (اختياري)' : 'Preferred Payment Method (optional)'}
          </label>
          <select value={preferredPayment} onChange={(e) => setPreferredPayment(e.target.value)} className={inputCls}>
            <option value="">{isAr ? '— اختر لاحقاً —' : '— Choose later —'}</option>
            {paymentOptions.map((po) => (
              <option key={po.value} value={po.value}>{po.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Image preview + Groq Vision Auto-Extract */}
      {(localPreviewUrl || initial?.prescription_image_url || canExtract) && (
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-soft)] p-3.5">
          {localPreviewUrl ? (
            <div className="flex flex-wrap items-end gap-3">
              <img
                src={localPreviewUrl}
                alt={isAr ? 'معاينة صورة الكشف' : 'Prescription image preview'}
                className="max-h-40 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] object-contain"
              />
              <span className="text-[11px] text-[var(--color-text-muted)]">{imageFile?.name}</span>
            </div>
          ) : initial?.prescription_image_url ? (
            <RxImagePreview
              locale={locale}
              src={initial.prescription_image_signed_url}
              rawUrl={initial.prescription_image_url}
              prescriptionId={initial.id}
              rxToken={rxToken}
              isAdmin={isAdmin}
              csrfToken={csrfToken}
              compact
            />
          ) : null}

          {canExtract && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={extracting}
                onClick={handleAutoExtract}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-primary)] bg-[var(--color-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--color-primary)] transition-colors hover:bg-[var(--color-primary)] hover:text-[var(--color-on-primary)] disabled:opacity-60"
              >
                {extracting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {extracting
                    ? isAr
                      ? 'جاري قراءة الصورة...'
                      : 'Reading prescription image...'
                    : isAr
                    ? 'استخراج البيانات من الصورة تلقائياً'
                    : 'Auto-extract from image'}
                </span>
              </button>
              <span className="text-[11px] text-[var(--color-text-muted)]">
                {isAr
                  ? 'لا يتم الحفظ تلقائياً — يمكنك المراجعة والتعديل قبل الحفظ.'
                  : 'Nothing is auto-saved — you can review and edit before saving.'}
              </span>
            </div>
          )}

          {extractNotice && (
            <div
              role="status"
              className={`rounded-md border p-3 text-xs ${
                extractNotice.kind === 'success'
                  ? 'border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-200'
                  : extractNotice.kind === 'unavailable'
                  ? 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)]'
                  : 'border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                {extractNotice.kind === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span>{extractNotice.message}</span>
                {extractNotice.confidence && (
                  <span className="rounded-full bg-current/10 px-2 py-0.5 text-[10px] uppercase tracking-wider">
                    {isAr
                      ? `الدقة: ${
                          extractNotice.confidence === 'high'
                            ? 'عالية'
                            : extractNotice.confidence === 'medium'
                            ? 'متوسطة'
                            : 'منخفضة'
                        }`
                      : `Confidence: ${extractNotice.confidence}`}
                  </span>
                )}
                {extractNotice.provider && (
                  <span className="rounded-full bg-current/10 px-2 py-0.5 text-[10px] font-medium">
                    {extractNotice.provider === 'workers_ai'
                      ? isAr
                        ? 'تم الاستخراج عبر Cloudflare AI'
                        : 'Extracted via Cloudflare AI'
                      : isAr
                      ? 'تم الاستخراج عبر Groq Vision'
                      : 'Extracted via Groq Vision'}
                  </span>
                )}
              </div>
              {extractNotice.warnings && extractNotice.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-0.5 ps-5 text-[11px] opacity-90">
                  {extractNotice.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
          {isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
        </label>
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
      </div>

      {/* Collapsible Optional Extra Fields — NEVER required */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-soft)]">
        <button
          type="button"
          onClick={() => setExtrasOpen((o) => !o)}
          className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-[var(--color-text)]"
        >
          <span>{isAr ? 'بيانات إضافية (اختيارية)' : 'Additional Details (Optional)'}</span>
          {extrasOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {extrasOpen && (
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--color-border)] p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--color-text-muted)]">
                {isAr ? 'تاريخ آخر كشف نظر' : 'Last Eye Exam Date'}
              </label>
              <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--color-text-muted)]">
                {isAr ? 'اسم الطبيب' : 'Doctor Name'}
              </label>
              <input value={doctorName} onChange={(e) => setDoctorName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--color-text-muted)]">
                {isAr ? 'اسم العيادة / المركز' : 'Clinic Name'}
              </label>
              <input value={clinicName} onChange={(e) => setClinicName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--color-text-muted)]">
                {isAr ? 'ملاحظات الطبيب' : 'Doctor Notes'}
              </label>
              <input value={doctorNotes} onChange={(e) => setDoctorNotes(e.target.value)} className={inputCls} />
            </div>
          </div>
        )}
      </div>

      {formError && <p className="text-xs text-[var(--color-danger)]">{formError}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-[var(--color-border)] px-4 py-2.5 text-xs font-medium text-[var(--color-text)]"
          >
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-6 py-2.5 text-xs font-semibold text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
        >
          {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>{submitLabel || (isAr ? 'حفظ الكشف' : 'Save Prescription')}</span>
        </button>
      </div>
    </form>
  );
}
