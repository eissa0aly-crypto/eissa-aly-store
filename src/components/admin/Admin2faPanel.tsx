import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, KeyRound, Loader2, ShieldCheck, ShieldOff } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale } from '../../types/store';

interface Admin2faPanelProps {
  locale: Locale;
  csrfToken: string | null;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function Admin2faPanel({ locale, csrfToken, toast }: Admin2faPanelProps) {
  const isAr = locale === 'ar';
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [globalEnabled, setGlobalEnabled] = useState(false);
  const [backupRemaining, setBackupRemaining] = useState(0);

  // Setup state
  const [setupSecret, setSetupSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.admin2faStatus();
      setEnabled(res.enabled);
      setGlobalEnabled(res.globalEnabled);
      setBackupRemaining(res.backupCodesRemaining);
    } catch {
      // Optional load failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleStartSetup = async () => {
    setBusy(true);
    setBackupCodes([]);
    try {
      const res = await api.admin2faSetup(csrfToken);
      setSetupSecret(res.secret);
      // Generate QR strictly in browser memory (never send TOTP secret to an external service)
      const dataUrl = await QRCode.toDataURL(res.otpauthUri, { width: 180, margin: 1 });
      setQrDataUrl(dataUrl);
    } catch (err) {
      toast(err instanceof Error ? err.message : '2FA setup failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifySetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyCode.trim()) return;
    setBusy(true);
    try {
      const res = await api.admin2faVerify(verifyCode.trim(), csrfToken);
      setEnabled(true);
      setBackupCodes(res.backupCodes || []);
      setBackupRemaining(res.backupCodes?.length || 0);
      setSetupSecret('');
      setQrDataUrl('');
      setVerifyCode('');
      toast(isAr ? 'تم تفعيل المصادقة الثنائية (2FA) بنجاح.' : '2FA enabled successfully.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Invalid code', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disableCode.trim()) return;
    setBusy(true);
    try {
      await api.admin2faDisable(disableCode.trim(), csrfToken);
      setEnabled(false);
      setBackupCodes([]);
      setBackupRemaining(0);
      setDisableCode('');
      toast(isAr ? 'تم تعطيل المصادقة الثنائية.' : '2FA disabled.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not disable 2FA', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 font-semibold text-[#141412]">
          <KeyRound className="h-4 w-4" />
          <span>{isAr ? 'المصادقة الثنائية (Google Authenticator)' : 'Two-Factor Auth (Google Authenticator)'}</span>
        </h4>
        {!loading && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              enabled ? 'bg-emerald-600/15 text-emerald-700' : 'bg-[#EFECE6] text-[#5E5952]'
            }`}
          >
            {enabled ? <ShieldCheck className="h-3 w-3" /> : <ShieldOff className="h-3 w-3" />}
            {enabled ? (isAr ? 'مفعّلة' : 'Enabled') : isAr ? 'غير مفعّلة' : 'Disabled'}
          </span>
        )}
      </div>

      {globalEnabled && (
        <p className="text-[11px] text-[#5E5952]">
          {isAr
            ? 'سياسة المتجر تتطلب تفعيل المصادقة الثنائية لحسابات المشرفين.'
            : 'Store policy enforces 2FA for staff accounts.'}
        </p>
      )}

      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin text-[#7D766D]" />
      ) : backupCodes.length > 0 ? (
        <div className="space-y-2 rounded border border-[#D8C9AB] bg-[#FBF8F1] p-3 text-[#5C4C2E]">
          <p className="font-semibold">
            {isAr
              ? 'احفظ رموز الاسترداد الاحتياطية (تظهر مرة واحدة فقط):'
              : 'Save your one-time backup codes (shown only once):'}
          </p>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]" dir="ltr">
            {backupCodes.map((code) => (
              <span key={code} className="rounded bg-[#FFFFFF] px-2 py-1 text-center border border-[#E2DDD5]">
                {code}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(backupCodes.join('\n')).catch(() => {});
              toast(isAr ? 'تم نسخ الرموز الاحتياطية.' : 'Backup codes copied.', 'success');
            }}
            className="inline-flex items-center gap-1 rounded border border-[#5C4C2E] px-2.5 py-1 text-[11px] font-medium"
          >
            <Copy className="h-3 w-3" />
            <span>{isAr ? 'نسخ الرموز' : 'Copy Codes'}</span>
          </button>
        </div>
      ) : enabled ? (
        <form onSubmit={handleDisable} className="space-y-2.5">
          <p className="text-[11px] text-[#7D766D]">
            {isAr
              ? `عدد رموز الاسترداد المتبقية: ${backupRemaining}`
              : `Remaining backup codes: ${backupRemaining}`}
          </p>
          <input
            required
            dir="ltr"
            placeholder={isAr ? 'رمز 6 أرقام أو رمز استرداد' : '6-digit code or backup code'}
            value={disableCode}
            onChange={(e) => setDisableCode(e.target.value)}
            className="w-full rounded border border-[#E2DDD5] px-3 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded border border-[#8B3A2E] py-2 font-medium text-[#8B3A2E] hover:bg-[#FBF1EF] disabled:opacity-50"
          >
            {isAr ? 'تعطيل المصادقة الثنائية' : 'Disable 2FA'}
          </button>
        </form>
      ) : setupSecret ? (
        <form onSubmit={handleVerifySetup} className="space-y-3">
          {qrDataUrl && (
            <div className="flex justify-center rounded border border-[#E2DDD5] bg-[#FFFFFF] p-3">
              <img src={qrDataUrl} alt="Authenticator QR Code" className="h-44 w-44" />
            </div>
          )}
          <div className="rounded bg-[#F7F5F2] p-2.5 text-center">
            <span className="block text-[10px] text-[#7D766D]">
              {isAr ? 'المفتاح السري للإدخال اليدوي:' : 'Manual Entry Secret:'}
            </span>
            <span dir="ltr" className="select-all font-mono text-xs font-semibold tracking-wider text-[#141412]">
              {setupSecret}
            </span>
          </div>
          <input
            required
            dir="ltr"
            inputMode="numeric"
            maxLength={6}
            placeholder="123456"
            value={verifyCode}
            onChange={(e) => setVerifyCode(e.target.value)}
            className="w-full rounded border border-[#E2DDD5] px-3 py-2 text-center font-mono text-sm tracking-widest"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSetupSecret('');
                setQrDataUrl('');
                setVerifyCode('');
              }}
              className="flex-1 rounded border border-[#E2DDD5] py-2 font-medium"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded bg-[#141412] py-2 font-medium text-[#FFFFFF] disabled:opacity-50"
            >
              {isAr ? 'تأكيد وتفعيل' : 'Verify & Enable'}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={handleStartSetup}
          className="w-full rounded bg-[#141412] py-2 font-medium text-[#FFFFFF] disabled:opacity-50"
        >
          {isAr ? 'إعداد Google Authenticator (2FA)' : 'Set Up Google Authenticator (2FA)'}
        </button>
      )}
    </div>
  );
}
