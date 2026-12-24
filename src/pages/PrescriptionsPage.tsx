import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Glasses,
  Loader2,
  LogOut,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { PrescriptionForm } from '../components/PrescriptionForm';
import { PrescriptionOtpWidget } from '../components/PrescriptionOtpWidget';
import { PrescriptionSummary } from '../components/PrescriptionSummary';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { PrescriptionDraft, PrescriptionRecord } from '../types/prescriptions';

export function PrescriptionsPage() {
  const {
    locale,
    cart,
    settings,
    rxSession,
    setRxSession,
    selectedPrescription,
    setSelectedPrescription,
    navigate,
    toast,
  } = useStore();
  const isAr = locale === 'ar';

  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editorMode, setEditorMode] = useState<'none' | 'create' | 'edit'>('none');
  const [editingRx, setEditingRx] = useState<PrescriptionRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadPrescriptions = useCallback(
    async (token: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await api.listMyPrescriptions(token);
        setPrescriptions(res.prescriptions || []);
        if (res.trustStatus && rxSession && res.trustStatus !== rxSession.trustStatus) {
          setRxSession({ ...rxSession, trustStatus: res.trustStatus });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : isAr ? 'تعذر تحميل الوصفات.' : 'Failed to load prescriptions.';
        setError(msg);
      } finally {
        setLoading(false);
      }
    },
    [isAr, rxSession, setRxSession]
  );

  useEffect(() => {
    if (rxSession?.token) {
      loadPrescriptions(rxSession.token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rxSession?.token]);

  const handleSave = async (draft: PrescriptionDraft, imageFile: File | null) => {
    if (!rxSession?.token) return;
    setSubmitting(true);
    try {
      let saved: PrescriptionRecord;
      if (editorMode === 'edit' && editingRx) {
        const res = await api.updatePrescription(editingRx.id, draft, rxSession.token);
        saved = res.prescription;
      } else {
        const res = await api.createPrescription(draft, rxSession.token);
        saved = res.prescription;
      }

      if (imageFile && saved?.id) {
        try {
          const imgRes = await api.uploadPrescriptionImage(saved.id, imageFile, rxSession.token);
          saved = { ...saved, prescription_image_url: imgRes.prescription_image_url };
        } catch (imgErr) {
          toast(
            imgErr instanceof Error
              ? imgErr.message
              : isAr
              ? 'تم حفظ الكشف لكن فشل رفع الصورة.'
              : 'Prescription saved, but image upload failed.',
            'error'
          );
        }
      }

      toast(
        editorMode === 'edit'
          ? isAr
            ? 'تم تحديث الكشف الطبي بنجاح.'
            : 'Prescription updated.'
          : isAr
          ? 'تم حفظ الكشف الطبي بنجاح.'
          : 'Prescription saved.',
        'success'
      );
      setEditorMode('none');
      setEditingRx(null);
      await loadPrescriptions(rxSession.token);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : isAr ? 'فشل حفظ الكشف.' : 'Could not save prescription.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!rxSession?.token) return;
    try {
      await api.deletePrescription(id, rxSession.token);
      if (selectedPrescription?.id === id) setSelectedPrescription(null);
      setConfirmDeleteId(null);
      toast(isAr ? 'تم حذف الكشف.' : 'Prescription removed.', 'success');
      await loadPrescriptions(rxSession.token);
    } catch (err) {
      toast(err instanceof Error ? err.message : isAr ? 'تعذر الحذف.' : 'Delete failed.', 'error');
    }
  };

  const handleUseInOrder = (rx: PrescriptionRecord) => {
    setSelectedPrescription(rx);
    toast(
      isAr ? 'تم اختيار الكشف لاستخدامه في طلبك.' : 'Prescription selected for your order.',
      'success'
    );
    if (cart.length > 0) {
      navigate('/checkout');
    } else {
      navigate(rx.prescription_type === 'contacts' ? '/contact-lenses' : '/optical-frames');
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-6">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-primary)]">
            <Glasses className="h-4 w-4" />
            <span>{isAr ? 'بوابة كشف النظارة' : 'Prescription Portal'}</span>
          </p>
          <h1 className="font-display mt-1 text-3xl font-medium text-[var(--color-text)] sm:text-4xl">
            {isAr ? 'وصفاتي الطبية وكشف النظارة' : 'My Prescriptions & Eye Rx'}
          </h1>
          <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
            {isAr
              ? 'احفظ كشف النظارة أو العدسات اللاصقة بأمان واستخدمه في أي طلب قادم دون إعادة الإدخال.'
              : 'Securely store your glasses or contact lens prescriptions and reuse them effortlessly at checkout.'}
          </p>
        </div>

        {rxSession && (
          <div className="flex flex-wrap items-center gap-2">
            {rxSession.trustStatus === 'trusted' && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{isAr ? 'عميل موثوق' : 'Trusted Customer'}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setRxSession(null);
                setPrescriptions([]);
                setEditorMode('none');
                setEditingRx(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-muted)] hover:border-[var(--color-primary)] hover:text-[var(--color-text)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{isAr ? 'إنهاء الجلسة' : 'Sign Out'}</span>
            </button>
          </div>
        )}
      </div>

      {!rxSession ? (
        <div className="mt-8">
          <PrescriptionOtpWidget
            locale={locale}
            onVerified={(result) => {
              setRxSession(result);
              toast(
                isAr ? 'تم التحقق بنجاح! يمكنك الآن إدارة وصفاتك.' : 'Verified! You can now manage your prescriptions.',
                'success'
              );
            }}
          />
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          {/* Verified identity bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-[var(--color-text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-accent)]">
                <CheckCircle2 className="h-4 w-4" />
                {isAr ? 'تم التحقق' : 'Verified'}
              </span>
              {rxSession.phone && <span dir="ltr" className="font-mono text-[var(--color-text)]">{rxSession.phone}</span>}
              {rxSession.email && <span dir="ltr" className="font-mono text-[var(--color-text)]">{rxSession.email}</span>}
            </div>
            {editorMode === 'none' && (
              <button
                type="button"
                onClick={() => {
                  setEditingRx(null);
                  setEditorMode('create');
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة كشف جديد' : 'Add New Prescription'}</span>
              </button>
            )}
          </div>

          {editorMode !== 'none' && (
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 sm:p-6">
              <h2 className="font-display mb-4 text-2xl font-medium text-[var(--color-text)]">
                {editorMode === 'edit'
                  ? isAr
                    ? 'تعديل الكشف الطبي'
                    : 'Edit Prescription'
                  : isAr
                  ? 'إضافة كشف طبي جديد'
                  : 'New Prescription'}
              </h2>
              <PrescriptionForm
                locale={locale}
                initial={
                  editorMode === 'edit'
                    ? editingRx
                    : {
                        customer_phone: rxSession.phone || '',
                        customer_email: rxSession.email || '',
                      }
                }
                trustStatus={rxSession.trustStatus}
                settings={settings}
                submitting={submitting}
                onSubmit={handleSave}
                onCancel={() => {
                  setEditorMode('none');
                  setEditingRx(null);
                }}
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] p-4 text-xs text-[var(--color-danger)]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--color-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{isAr ? 'جاري تحميل كشوف النظارات...' : 'Loading prescriptions...'}</span>
            </div>
          ) : prescriptions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-12 text-center">
              <Glasses className="mx-auto h-8 w-8 text-[var(--color-text-subtle)]" />
              <p className="mt-3 text-sm font-medium text-[var(--color-text)]">
                {isAr ? 'لا توجد وصفات محفوظة بعد.' : 'No saved prescriptions yet.'}
              </p>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                {isAr
                  ? 'أضف كشف نظارتك أو عدساتك الآن لتسهيل الطلب في أي وقت.'
                  : 'Add your glasses or contact lens Rx now for faster ordering anytime.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {prescriptions.map((rx) => {
                const isSelected = selectedPrescription?.id === rx.id;
                return (
                  <article
                    key={rx.id}
                    className={`rounded-xl border bg-[var(--color-surface)] p-5 transition-colors ${
                      isSelected ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary)]' : 'border-[var(--color-border)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--color-text)]">{rx.customer_name}</h3>
                          <span className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text)]">
                            {rx.prescription_type === 'contacts'
                              ? isAr
                                ? 'عدسات لاصقة'
                                : 'Contact Lenses'
                              : isAr
                              ? 'نظارة طبية'
                              : 'Glasses'}
                          </span>
                          {(rx.customer_trust_status === 'trusted' || rx.is_verified === 2) && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <ShieldCheck className="h-3 w-3" />
                              {isAr ? 'عميل موثوق' : 'Trusted Customer'}
                            </span>
                          )}
                          {isSelected && (
                            <span className="rounded-full bg-[var(--color-primary)]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-primary)]">
                              {isAr ? 'محدد للطلب' : 'Selected'}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                          <span dir="ltr" className="font-mono">{rx.customer_phone}</span>
                          {rx.created_at && ` • ${new Date(rx.created_at).toLocaleDateString(isAr ? 'ar-EG' : 'en-GB')}`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUseInOrder(rx)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)]"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          <span>{isAr ? 'استخدم في الطلب' : 'Use in Order'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRx(rx);
                            setEditorMode('edit');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-xs hover:border-[var(--color-primary)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                        {confirmDeleteId === rx.id ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(rx.id)}
                            className="rounded-md bg-[var(--color-danger)] px-2.5 py-1.5 text-xs font-medium text-white"
                          >
                            {isAr ? 'تأكيد الحذف' : 'Confirm'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rx.id)}
                            className="rounded-md border border-[var(--color-border)] p-1.5 text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                            aria-label={isAr ? 'حذف' : 'Delete'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
                      <PrescriptionSummary rx={rx as unknown as Partial<PrescriptionRecord> & Record<string, unknown>} locale={locale} />
                    </div>

                    {rx.notes && (
                      <p className="mt-2.5 text-xs text-[var(--color-text-muted)]">
                        <strong className="text-[var(--color-text)]">{isAr ? 'ملاحظات:' : 'Notes:'}</strong> {rx.notes}
                      </p>
                    )}
                    {(rx.doctor_name || rx.clinic_name || rx.last_eye_exam_date) && (
                      <p className="mt-1 text-[11px] text-[var(--color-text-subtle)]">
                        {rx.doctor_name && `${isAr ? 'د.' : 'Dr.'} ${rx.doctor_name}`}
                        {rx.clinic_name && ` • ${rx.clinic_name}`}
                        {rx.last_eye_exam_date && ` • ${rx.last_eye_exam_date}`}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
