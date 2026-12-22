import { useState } from 'react';
import { AlertCircle, Check, Upload, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { PrescriptionConfig, Product } from '../types/store';
import { formatEGP } from '../utils/money';

interface PrescriptionWizardProps {
  frame: Product;
  selectedVariant: string;
  onClose: () => void;
  onComplete: (rx: PrescriptionConfig) => void;
}

// Matches seeded prescription_lens product IDs and exact EGP piastre prices
const LENS_OPTIONS: Array<{
  id: PrescriptionConfig['lensType'];
  productId: number;
  labelEn: string;
  labelAr: string;
  descEn: string;
  descAr: string;
  feePiastres: number;
}> = [
  { id: 'single_vision', productId: 32, labelEn: 'Single Vision 1.56', labelAr: 'أحادية الرؤية 1.56', descEn: 'Distance or reading', descAr: 'للمسافات البعيدة أو القراءة', feePiastres: 110000 },
  { id: 'blue_light', productId: 33, labelEn: 'Blue Light Filter 1.61', labelAr: 'حماية من الضوء الأزرق 1.61', descEn: 'Digital screen comfort', descAr: 'مريحة للعمل أمام الشاشات', feePiastres: 185000 },
  { id: 'anti_reflective', productId: 34, labelEn: 'Ultra-Thin Anti-Reflective 1.67', labelAr: 'مضادة للانعكاس فائقة النحافة 1.67', descEn: 'Multi-layer glare reduction', descAr: 'طلاء متعدد الطبقات لنقاء أعلى', feePiastres: 295000 },
  { id: 'photochromic', productId: 35, labelEn: 'Photochromic 1.61', labelAr: 'فوتوكروميك متغيرة اللون 1.61', descEn: 'Adapts from clear to sun tint', descAr: 'شفافة بالداخل وتغمق بالشمس', feePiastres: 330000 },
  { id: 'progressive', productId: 36, labelEn: 'Progressive Digital 1.67', labelAr: 'متعددة البؤر (بروغريسيف) 1.67', descEn: 'Distance, intermediate & near', descAr: 'بعيد ومتوسط وقريب في عدسة واحدة', feePiastres: 490000 },
];

const INDEX_OPTIONS = [
  { id: '1.56', labelEn: '1.56 Standard Organic', labelAr: '1.56 قياسي' },
  { id: '1.61', labelEn: '1.61 Thin High-Index', labelAr: '1.61 رفيع عالي المعامل' },
  { id: '1.67', labelEn: '1.67 Ultra-Thin High-Index', labelAr: '1.67 فائق النحافة' },
];

const COATING_OPTIONS = [
  { id: 'anti_reflective', labelEn: 'Anti-Reflective Coating', labelAr: 'مانع للانعكاس' },
  { id: 'scratch_resistant', labelEn: 'Scratch Resistant Hard Coat', labelAr: 'مقاوم للخدش' },
  { id: 'hydrophobic', labelEn: 'Hydrophobic / Easy-Clean', labelAr: 'طارد للماء والبصمات' },
  { id: 'uv400', labelEn: 'UV400 Protection', labelAr: 'حماية UV400' },
];

export function PrescriptionWizard({ frame, selectedVariant, onClose, onComplete }: PrescriptionWizardProps) {
  const { locale, t } = useStore();
  const [step, setStep] = useState(1);
  const [lensType, setLensType] = useState<PrescriptionConfig['lensType']>('single_vision');
  const [materialIndex, setMaterialIndex] = useState('1.61');
  const [coatings, setCoatings] = useState<string[]>(['anti_reflective', 'scratch_resistant', 'uv400']);
  const [method, setMethod] = useState<PrescriptionConfig['method']>('manual');
  const [consent, setConsent] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadId, setUploadId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [usage, setUsage] = useState('everyday');
  const [od, setOd] = useState({ sph: '', cyl: '', axis: '', add: '' });
  const [os, setOs] = useState({ sph: '', cyl: '', axis: '', add: '' });
  const [pd, setPd] = useState('');
  const [error, setError] = useState('');

  const selectedLens = LENS_OPTIONS.find((l) => l.id === lensType) ?? LENS_OPTIONS[0];

  const toggleCoating = (id: string) => {
    setCoatings((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (!consent) {
      setError(t.rx.consentRequired);
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadPrescription(file, true);
      setUploadedFileName(file.name);
      setUploadId(res.uploadId);
    } catch (err) {
      setUploadedFileName('');
      setUploadId('');
      setError(err instanceof Error ? err.message : t.rx.uploadError);
    } finally {
      setUploading(false);
    }
  };

  const validateAndNext = () => {
    setError('');
    if (step === 4) {
      if (!consent) {
        setError(t.rx.consentRequired);
        return;
      }
      if (method === 'manual') {
        if (!od.sph.trim() || !os.sph.trim()) {
          setError(t.rx.rxRequiredErr);
          return;
        }
        if (od.cyl.trim() && (Number(od.axis) < 0 || Number(od.axis) > 180 || od.axis === '')) {
          setError(t.rx.axisErr);
          return;
        }
        if (os.cyl.trim() && (Number(os.axis) < 0 || Number(os.axis) > 180 || os.axis === '')) {
          setError(t.rx.axisErr);
          return;
        }
        if (lensType === 'progressive' && (!od.add.trim() || !os.add.trim())) {
          setError(t.rx.addErr);
          return;
        }
      } else if (method === 'upload' && !uploadId) {
        setError(t.rx.rxRequiredErr);
        return;
      }
    }
    if (step < 7) setStep((s) => s + 1);
  };

  const handleConfirm = () => {
    onComplete({
      lensProductId: selectedLens.productId,
      lensType,
      lensTypeLabel: locale === 'ar' ? selectedLens.labelAr : selectedLens.labelEn,
      materialIndex,
      coatings,
      usage,
      method,
      uploadedFileName: method === 'upload' ? uploadedFileName : undefined,
      uploadId: method === 'upload' ? uploadId : undefined,
      consent: true,
      od,
      os,
      pd,
      extraFeePiastres: selectedLens.feePiastres,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-primary)]/55 p-4 ea-fade-in">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-[var(--color-bg)] text-[var(--color-text)] shadow-2xl">
        <div className="flex items-start justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-5">
          <div>
            <h2 className="font-display text-2xl font-medium">{t.rx.title}</h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {t.rx.step} {step} {t.rx.of} 7 — {t.rx.steps[step - 1]}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-text)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-1 bg-[var(--color-surface-soft)] px-6 py-2">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div
              key={idx}
              className={`h-1 flex-1 rounded-full transition-colors ${
                idx + 1 <= step ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border)]'
              }`}
            />
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-[var(--color-primary)] bg-[var(--color-surface-soft)] p-3 text-xs leading-relaxed text-[var(--color-text-muted)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            <span>{t.rx.disclaimer}</span>
          </div>

          {step === 1 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t.rx.chooseType}</h3>
              {LENS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLensType(opt.id)}
                  className={`flex w-full items-center justify-between rounded-lg border p-4 text-start transition-colors ${
                    lensType === opt.id
                      ? 'border-[var(--color-primary)] bg-[var(--color-surface)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)]/60 hover:border-[var(--color-primary)]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-medium">{locale === 'ar' ? opt.labelAr : opt.labelEn}</p>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{locale === 'ar' ? opt.descAr : opt.descEn}</p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">+{formatEGP(opt.feePiastres, locale)}</span>
                </button>
              ))}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t.rx.chooseIndex}</h3>
              {INDEX_OPTIONS.map((idxOpt) => (
                <button
                  key={idxOpt.id}
                  type="button"
                  onClick={() => setMaterialIndex(idxOpt.id)}
                  className={`flex w-full items-center justify-between rounded-lg border p-4 text-start ${
                    materialIndex === idxOpt.id ? 'border-[var(--color-primary)] bg-[var(--color-surface)]' : 'border-[var(--color-border)] bg-[var(--color-surface)]/60'
                  }`}
                >
                  <span className="text-sm font-medium">{locale === 'ar' ? idxOpt.labelAr : idxOpt.labelEn}</span>
                  {materialIndex === idxOpt.id && <Check className="h-4 w-4 text-[var(--color-primary)]" />}
                </button>
              ))}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t.rx.chooseCoatings}</h3>
              {COATING_OPTIONS.map((c) => {
                const active = coatings.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center justify-between rounded-lg border p-4 ${
                      active ? 'border-[var(--color-primary)] bg-[var(--color-surface)]' : 'border-[var(--color-border)] bg-[var(--color-surface)]/60'
                    }`}
                  >
                    <span className="text-sm font-medium">{locale === 'ar' ? c.labelAr : c.labelEn}</span>
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleCoating(c.id)}
                      className="h-4 w-4 accent-[var(--color-primary)]"
                    />
                  </label>
                );
              })}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">{t.rx.enterRx}</h3>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--color-primary)] bg-[var(--color-surface)] p-3.5 text-xs leading-relaxed text-[var(--color-text)]">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    setError('');
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                />
                <span>{t.rx.consentLabel}</span>
              </label>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { id: 'manual' as const, label: t.rx.methodManual },
                  { id: 'upload' as const, label: t.rx.methodUpload },
                  { id: 'later' as const, label: t.rx.methodLater },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMethod(m.id);
                      setError('');
                    }}
                    className={`rounded-md border px-3 py-2 text-xs font-medium ${
                      method === m.id
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {method === 'manual' && (
                <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                  {[
                    { label: t.rx.odLabel, state: od, setter: setOd },
                    { label: t.rx.osLabel, state: os, setter: setOs },
                  ].map((eye) => (
                    <div key={eye.label}>
                      <p className="mb-2 text-xs font-semibold text-[var(--color-text)]">{eye.label}</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <input
                          type="text"
                          placeholder={`${t.rx.sph} (e.g. -1.50)`}
                          value={eye.state.sph}
                          onChange={(e) => eye.setter({ ...eye.state, sph: e.target.value })}
                          className="rounded border border-[var(--color-border)] px-2.5 py-2 text-xs tabular-nums"
                        />
                        <input
                          type="text"
                          placeholder={t.rx.cyl}
                          value={eye.state.cyl}
                          onChange={(e) => eye.setter({ ...eye.state, cyl: e.target.value })}
                          className="rounded border border-[var(--color-border)] px-2.5 py-2 text-xs tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          max={180}
                          placeholder={t.rx.axis}
                          value={eye.state.axis}
                          onChange={(e) => eye.setter({ ...eye.state, axis: e.target.value })}
                          className="rounded border border-[var(--color-border)] px-2.5 py-2 text-xs tabular-nums"
                        />
                        <input
                          type="text"
                          placeholder={t.rx.add}
                          value={eye.state.add}
                          onChange={(e) => eye.setter({ ...eye.state, add: e.target.value })}
                          className="rounded border border-[var(--color-border)] px-2.5 py-2 text-xs tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                  <div className="max-w-[220px]">
                    <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.rx.pd}</label>
                    <input
                      type="text"
                      placeholder="e.g. 62"
                      value={pd}
                      onChange={(e) => setPd(e.target.value)}
                      className="w-full rounded border border-[var(--color-border)] px-2.5 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>
              )}

              {method === 'upload' && (
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[var(--color-primary)] bg-[var(--color-surface)] p-8 text-center">
                  <Upload className="h-6 w-6 text-[var(--color-primary)]" />
                  <p className="mt-2 text-xs text-[var(--color-text-muted)]">{uploading ? t.rx.uploading : t.rx.uploadHint}</p>
                  {uploadId && (
                    <p className="mt-2 text-xs font-semibold text-[var(--color-accent)]">
                      {t.rx.uploadSuccess} ({uploadedFileName})
                    </p>
                  )}
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf"
                    disabled={uploading}
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </label>
              )}

              {method === 'later' && (
                <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-xs text-[var(--color-text-muted)]">
                  {t.rx.laterHint}
                </p>
              )}

              {error && <p className="text-xs font-medium text-[var(--color-danger)]">{error}</p>}
            </div>
          )}

          {step === 5 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t.rx.usageLabel}</h3>
              {[
                { id: 'everyday', en: 'Everyday Indoor & Outdoor Wear', ar: 'استخدام يومي شامل' },
                { id: 'office', en: 'Digital / Office Screen Focus', ar: 'عمل مكتبي وشاشات' },
                { id: 'driving', en: 'Driving & Daylight Glare Control', ar: 'قيادة وإضاءة خارجية' },
              ].map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setUsage(u.id)}
                  className={`flex w-full items-center justify-between rounded-lg border p-4 text-start ${
                    usage === u.id ? 'border-[var(--color-primary)] bg-[var(--color-surface)]' : 'border-[var(--color-border)] bg-[var(--color-surface)]/60'
                  }`}
                >
                  <span className="text-sm">{locale === 'ar' ? u.ar : u.en}</span>
                  {usage === u.id && <Check className="h-4 w-4 text-[var(--color-primary)]" />}
                </button>
              ))}
            </div>
          )}

          {(step === 6 || step === 7) && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">{t.rx.reviewTitle}</h3>
              <div className="space-y-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-[var(--color-text-muted)]">{t.rx.frameLabel}</span>
                  <span className="text-end font-medium">
                    {locale === 'ar' ? frame.name_ar : frame.name_en} ({selectedVariant || frame.frame_color}) —{' '}
                    {formatEGP(frame.price_piastres, locale)}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[var(--color-text-muted)]">{t.rx.steps[0]}</span>
                  <span className="font-medium">
                    {locale === 'ar' ? selectedLens.labelAr : selectedLens.labelEn} (+{formatEGP(selectedLens.feePiastres, locale)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">{t.rx.steps[1]}</span>
                  <span className="font-medium">{materialIndex}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">{t.rx.steps[3]}</span>
                  <span className="font-medium capitalize">{method}</span>
                </div>
                {method === 'upload' && uploadId && (
                  <p className="text-[11px] text-[var(--color-accent)]">
                    {uploadedFileName} (ID: {uploadId})
                  </p>
                )}
                {method === 'manual' && (
                  <div className="border-t border-[var(--color-border)] pt-2 text-[11px] text-[var(--color-text-muted)] tabular-nums">
                    <p>OD: SPH {od.sph || '-'} / CYL {od.cyl || '-'} / AXIS {od.axis || '-'} / ADD {od.add || '-'}</p>
                    <p>OS: SPH {os.sph || '-'} / CYL {os.cyl || '-'} / AXIS {os.axis || '-'} / ADD {os.add || '-'}</p>
                    {pd && <p>PD: {pd} mm</p>}
                  </div>
                )}
                <div className="flex justify-between border-t border-[var(--color-border)] pt-3 text-sm font-semibold">
                  <span>{t.rx.totalPackage}</span>
                  <span className="tabular-nums">{formatEGP(frame.price_piastres + selectedLens.feePiastres, locale)}</span>
                </div>
              </div>
              <p className="text-xs text-[var(--color-accent)]">{t.product.rxNotice}</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="rounded-md border border-[var(--color-border)] px-4 py-2 text-xs font-medium text-[var(--color-text)] disabled:opacity-40"
          >
            {t.rx.back}
          </button>
          {step < 7 ? (
            <button
              type="button"
              onClick={validateAndNext}
              className="rounded-md bg-[var(--color-primary)] px-6 py-2.5 text-xs font-medium text-[var(--color-on-primary)] hover:opacity-90"
            >
              {t.rx.next}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConfirm}
              className="rounded-md bg-[var(--color-accent)] px-6 py-2.5 text-xs font-medium text-[var(--color-on-accent)] hover:opacity-90"
            >
              {t.rx.finish}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
