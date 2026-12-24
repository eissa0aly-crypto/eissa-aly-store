import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Glasses,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { PrescriptionForm } from '../components/PrescriptionForm';
import { PrescriptionOtpWidget } from '../components/PrescriptionOtpWidget';
import { PrescriptionSummary } from '../components/PrescriptionSummary';
import { RxImagePreview } from '../components/RxImagePreview';
import { useStore } from '../context/StoreContext';
import { api, type ApiError } from '../services/api';
import type { PrescriptionDraft, PrescriptionRecord, TrustStatus } from '../types/prescriptions';

function TrustBadge({ locale }: { locale: 'ar' | 'en' }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
      <ShieldCheck className="h-3.5 w-3.5" />
      <span>{locale === 'ar' ? 'موثوق ✓' : 'Trusted ✓'}</span>
    </span>
  );
}

export function PrescriptionsPage() {
  const {
    locale,
    cart,
    settings,
    rxSession,
    rxSessionValidating,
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
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [apiTrustStatus, setApiTrustStatus] = useState<TrustStatus | null>(null);

  const loadPrescriptions = useCallback(
    async (token: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await api.listMyPrescriptions(token);
        const list = res.prescriptions || [];
        setPrescriptions(list);

        const apiTrusted =
          res.trustStatus === 'trusted' ||
          list.some((p) => p.customer_trust_status === 'trusted' || p.is_verified === 2);
        const nextTrust: TrustStatus = apiTrusted ? 'trusted' : res.trustStatus || 'new';
        setApiTrustStatus(nextTrust);

        const firstName = list.find((p) => p.customer_name && p.customer_name.trim())?.customer_name?.trim();
        if (rxSession && rxSession.token === token) {
          const nameChanged = Boolean(firstName && firstName !== rxSession.customerName);
          const trustChanged = nextTrust !== rxSession.trustStatus;
          if (nameChanged || trustChanged) {
            setRxSession({
              ...rxSession,
              customerName: firstName || rxSession.customerName,
              trustStatus: nextTrust,
            });
          }
        }
      } catch (err) {
        const status = (err as ApiError)?.status;
        if (status === 401 || status === 403) {
          setRxSession(null);
          setSelectedPrescription(null);
          setPrescriptions([]);
          setError('');
          toast(
            isAr
              ? 'انتهت صلاحية الجلسة. يرجى التحقق من هويتك مرة أخرى.'
              : 'Your session expired. Please verify your identity again.',
            'error'
          );
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : isAr
            ? 'تعذر تحميل كشوف النظارات.'
            : 'Failed to load prescriptions.';
        setError(msg);
      } finally {
        setLoading(false);
      }
    },
    [isAr, rxSession, setRxSession, setSelectedPrescription, toast]
  );

  useEffect(() => {
    if (rxSession?.token) {
      loadPrescriptions(rxSession.token);
    } else {
      setPrescriptions([]);
      setApiTrustStatus(null);
      setError('');
    }
    // Only re-fetch when the active verification token changes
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
          saved = {
            ...saved,
            prescription_image_url: imgRes.prescription_image_url,
            prescription_image_signed_url: imgRes.prescription_image_signed_url || imgRes.signedUrl,
          };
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
            ? 'تم التعديل ✓'
            : 'Prescription updated ✓'
          : isAr
          ? 'تم حفظ الكشف ✓'
          : 'Prescription saved ✓',
        'success'
      );
      setEditorMode('none');
      setEditingRx(null);
      await loadPrescriptions(rxSession.token);
    } catch (err) {
      const status = (err as ApiError)?.status;
      if (status === 401 || status === 403) {
        setRxSession(null);
        setSelectedPrescription(null);
        setEditorMode('none');
        toast(
          isAr
            ? 'انتهت صلاحية الجلسة. يرجى إعادة التحقق.'
            : 'Session expired. Please verify again.',
          'error'
        );
        return;
      }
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
    setDeletingId(id);
    try {
      await api.deletePrescription(id, rxSession.token);
      if (selectedPrescription?.id === id) setSelectedPrescription(null);
      setConfirmDeleteId(null);
      toast(isAr ? 'تم الحذف' : 'Prescription deleted', 'success');
      await loadPrescriptions(rxSession.token);
    } catch (err) {
      toast(err instanceof Error ? err.message : isAr ? 'تعذر الحذف.' : 'Delete failed.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleUseInOrder = (rx: PrescriptionRecord) => {
    setSelectedPrescription(rx);
    toast(
      isAr ? 'تم اختيار الكشف لاستخدامه في طلبك ✓' : 'Prescription selected for your order ✓',
      'success'
    );
    if (cart.length > 0) {
      navigate('/checkout');
    } else {
      navigate(rx.prescription_type === 'contacts' ? '/contact-lenses' : '/optical-frames');
    }
  };

  const handleSignOut = () => {
    setRxSession(null);
    setSelectedPrescription(null);
    setPrescriptions([]);
    setApiTrustStatus(null);
    setEditorMode('none');
    setEditingRx(null);
    setConfirmDeleteId(null);
    toast(isAr ? 'تم تسجيل الخروج بنجاح.' : 'Signed out successfully.', 'neutral');
  };

  // Trust badge comes strictly from API response fields
  const isTrustedCustomer =
    apiTrustStatus === 'trusted' ||
    rxSession?.trustStatus === 'trusted' ||
    prescriptions.some((p) => p.customer_trust_status === 'trusted' || p.is_verified === 2);

  const displayName =
    rxSession?.customerName ||
    prescriptions.find((p) => p.customer_name && p.customer_name.trim())?.customer_name?.trim() ||
    (isAr ? 'عميلنا العزيز' : 'Valued Customer');

  const identityLabel = rxSession?.phone || rxSession?.phoneMasked || rxSession?.email || rxSession?.emailMasked || '';

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
      {/* Header adapts to session state */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-6">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-primary)]">
            <Glasses className="h-4 w-4" />
            <span>{isAr ? 'بوابة كشف النظارة' : 'Prescription Portal'}</span>
          </p>

          {rxSession && !rxSessionValidating ? (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-3xl font-medium text-[var(--color-text)] sm:text-4xl">
                  {isAr ? `أهلاً ${displayName} 👋` : `Welcome back, ${displayName} 👋`}
                </h1>
                {isTrustedCustomer && <TrustBadge locale={locale} />}
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)] sm:text-sm">
                <span className="inline-flex items-center gap-1 font-medium text-[var(--color-accent)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {isAr ? 'حساب موثّق' : 'Verified Account'}
                </span>
                {identityLabel && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span dir="ltr" className="font-mono text-xs text-[var(--color-text)]">
                      {identityLabel}
                    </span>
                  </>
                )}
              </p>
            </>
          ) : (
            <>
              <h1 className="font-display mt-1 text-3xl font-medium text-[var(--color-text)] sm:text-4xl">
                {isAr ? 'بوابة كشف النظارة' : 'My Prescriptions & Eye Rx'}
              </h1>
              <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
                {isAr
                  ? 'احفظ كشف النظارة أو العدسات اللاصقة بأمان واستخدمه في أي طلب قادم بضغطة واحدة.'
                  : 'Securely store your glasses or contact lens prescriptions and reuse them effortlessly at checkout.'}
              </p>
            </>
          )}
        </div>

        {rxSession && !rxSessionValidating && (
          <div className="flex flex-wrap items-center gap-2">
            {editorMode === 'none' && (
              <button
                type="button"
                onClick={() => {
                  setEditingRx(null);
                  setEditorMode('create');
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                <span>{isAr ? 'كشف جديد' : 'New Prescription'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3.5 py-2 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-text)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{isAr ? 'تسجيل الخروج' : 'Sign out'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Initial session validation state (prevents flashing OTP widget on reload) */}
      {rxSessionValidating ? (
        <div
          className="mt-10 flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-16 text-center"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)]" />
          <p className="text-sm text-[var(--color-text-muted)]">
            {isAr ? 'جاري التحقق من جلستك المحفوظة...' : 'Restoring your verified session...'}
          </p>
        </div>
      ) : !rxSession ? (
        /* STATE A — NOT VERIFIED */
        <div className="mt-8 space-y-4">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 sm:p-6">
            <h2 className="font-display mb-1 text-2xl font-medium text-[var(--color-text)]">
              {isAr ? 'تحقق من هويتك' : 'Verify Your Identity'}
            </h2>
            <p className="mb-5 text-xs text-[var(--color-text-muted)] sm:text-sm">
              {isAr
                ? 'اختر وسيلة التحقق المناسبة لعرض وإدارة كشوف النظارات المحفوظة لمدة 30 يوماً.'
                : 'Choose a verification channel to access and manage your saved prescriptions for 30 days.'}
            </p>
            <PrescriptionOtpWidget
              locale={locale}
              onVerified={(result) => {
                setRxSession({
                  token: result.token,
                  channel: result.channel,
                  phone: result.phone,
                  email: result.email,
                  trustStatus: result.trustStatus,
                });
                toast(isAr ? 'تم التحقق ✓' : 'Verified ✓', 'success');
              }}
            />
          </div>
        </div>
      ) : (
        /* STATE B & C — VERIFIED (OTP widget is NEVER shown here) */
        <div className="mt-8 space-y-6">
          {/* Create / Edit form */}
          {editorMode !== 'none' && (
            <section className="rounded-xl border border-[var(--color-primary)]/40 bg-[var(--color-surface)] p-5 sm:p-6">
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
                        customer_name: rxSession.customerName || '',
                        customer_phone: rxSession.phone || '',
                        customer_email: rxSession.email || '',
                      }
                }
                trustStatus={isTrustedCustomer ? 'trusted' : rxSession.trustStatus}
                settings={settings}
                rxToken={rxSession.token}
                submitting={submitting}
                onSubmit={handleSave}
                onCancel={() => {
                  setEditorMode('none');
                  setEditingRx(null);
                }}
              />
            </section>
          )}

          {/* Error state with Retry */}
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] p-4 text-xs text-[var(--color-danger)] sm:text-sm"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => loadPrescriptions(rxSession.token)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-danger)]/40 bg-[var(--color-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text)] hover:border-[var(--color-danger)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
              </button>
            </div>
          )}

          {/* Loading state */}
          {loading ? (
            <div
              className="flex items-center justify-center gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] py-14 text-sm text-[var(--color-text-muted)]"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary)]" />
              <span>{isAr ? 'جاري تحميل كشوف النظارات...' : 'Loading prescriptions...'}</span>
            </div>
          ) : prescriptions.length === 0 && !error ? (
            /* Friendly Empty State */
            <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-14 text-center">
              <Glasses className="mx-auto h-10 w-10 text-[var(--color-primary)] opacity-80" />
              <p className="mt-4 text-base font-semibold text-[var(--color-text)]">
                {isAr
                  ? 'مفيش كشوف محفوظة — ابدأ بإضافة كشفك الأول'
                  : 'No saved prescriptions yet — add your first prescription'}
              </p>
              <p className="mt-1.5 text-xs text-[var(--color-text-muted)] sm:text-sm">
                {isAr
                  ? 'احفظ مقاس نظارتك أو عدساتك اللاصقة لتطلبه بسرعة في المرات القادمة.'
                  : 'Save your glasses or contact lens Rx once and reuse it anytime at checkout.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingRx(null);
                  setEditorMode('create');
                }}
                className="mt-6 inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-6 py-3 text-sm font-semibold text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                <span>{isAr ? '+ كشف جديد' : '+ New Prescription'}</span>
              </button>
            </div>
          ) : (
            /* Saved Prescriptions Cards */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--color-text)]">
                  {isAr ? `كشوفك المحفوظة (${prescriptions.length})` : `Saved Prescriptions (${prescriptions.length})`}
                </h2>
                <button
                  type="button"
                  onClick={() => loadPrescriptions(rxSession.token)}
                  className="inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-primary)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                </button>
              </div>

              {prescriptions.map((rx) => {
                const isSelected = selectedPrescription?.id === rx.id;
                const rxTrusted = rx.customer_trust_status === 'trusted' || rx.is_verified === 2;
                const isDeleting = deletingId === rx.id;

                return (
                  <article
                    key={rx.id}
                    className={`rounded-xl border bg-[var(--color-surface)] p-5 transition-colors ${
                      isSelected
                        ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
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
                          {rxTrusted ? (
                            <TrustBadge locale={locale} />
                          ) : rx.is_verified === 1 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)]/15 px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-primary)]">
                              <CheckCircle2 className="h-3 w-3" />
                              {isAr ? 'موثّق' : 'Verified'}
                            </span>
                          ) : null}
                          {isSelected && (
                            <span className="rounded-full bg-[var(--color-accent)]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-accent)]">
                              {isAr ? 'محدد للطلب' : 'Selected'}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                          <span dir="ltr" className="font-mono">
                            {rx.customer_phone}
                          </span>
                          {rx.created_at &&
                            ` • ${new Date(rx.created_at).toLocaleDateString(isAr ? 'ar-EG' : 'en-GB')}`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUseInOrder(rx)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-primary)] hover:opacity-90"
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
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2.5 py-1.5 text-xs text-[var(--color-text)] hover:border-[var(--color-primary)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                        {confirmDeleteId === rx.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleDelete(rx.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--color-danger)] px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-60"
                            >
                              {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
                              <span>{isAr ? 'تأكيد الحذف' : 'Confirm'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-[var(--color-border)] px-2 py-1.5 text-xs text-[var(--color-text-muted)]"
                            >
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rx.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2 py-1.5 text-xs text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                            aria-label={isAr ? 'حذف' : 'Delete'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">{isAr ? 'حذف' : 'Delete'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
                      <PrescriptionSummary
                        rx={rx as unknown as Partial<PrescriptionRecord> & Record<string, unknown>}
                        locale={locale}
                      />
                    </div>

                    {rx.prescription_image_url && (
                      <div className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
                        <p className="mb-2 text-[11px] font-semibold text-[var(--color-text-muted)]">
                          {isAr ? 'صورة الكشف المرفقة' : 'Attached Prescription Image'}
                        </p>
                        <RxImagePreview
                          locale={locale}
                          src={rx.prescription_image_signed_url}
                          rawUrl={rx.prescription_image_url}
                          prescriptionId={rx.id}
                          rxToken={rxSession.token}
                          alt={isAr ? `صورة كشف ${rx.customer_name}` : `${rx.customer_name} prescription`}
                          onUrlRefreshed={(nextUrl) =>
                            setPrescriptions((prev) =>
                              prev.map((item) =>
                                item.id === rx.id ? { ...item, prescription_image_signed_url: nextUrl } : item
                              )
                            )
                          }
                        />
                      </div>
                    )}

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
