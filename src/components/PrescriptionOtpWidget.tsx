import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, Mail, MessageCircle, Send, ShieldCheck, Smartphone } from 'lucide-react';
import { api } from '../services/api';
import type { OtpChannel, TrustStatus } from '../types/prescriptions';

interface PrescriptionOtpWidgetProps {
  locale: 'ar' | 'en';
  initialPhone?: string;
  initialEmail?: string;
  onVerified: (result: {
    token: string;
    channel: OtpChannel;
    phone?: string;
    email?: string;
    trustStatus: TrustStatus;
  }) => void;
}

const CHANNEL_META: Record<
  OtpChannel,
  {
    labelAr: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  telegram: { labelAr: 'تحقق عبر تليجرام', labelEn: 'Verify via Telegram', icon: Send },
  email: { labelAr: 'تحقق عبر الإيميل', labelEn: 'Verify via Email', icon: Mail },
  whatsapp: { labelAr: 'تحقق عبر واتساب', labelEn: 'Verify via WhatsApp', icon: MessageCircle },
  sms: { labelAr: 'تحقق عبر SMS', labelEn: 'Verify via SMS', icon: Smartphone },
};

export function PrescriptionOtpWidget({
  locale,
  initialPhone = '',
  initialEmail = '',
  onVerified,
}: PrescriptionOtpWidgetProps) {
  const isAr = locale === 'ar';
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [available, setAvailable] = useState<OtpChannel[]>([]);
  const [activeChannel, setActiveChannel] = useState<OtpChannel | null>(null);
  const [phone, setPhone] = useState(initialPhone);
  const [email, setEmail] = useState(initialEmail);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Pending Telegram / WhatsApp polling state
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null);
  const [deepLink, setDeepLink] = useState('');
  const [waCode, setWaCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPrescriptionChannels()
      .then((res) => {
        if (!active) return;
        const list = res.available || [];
        setAvailable(list);
        setActiveChannel(res.defaultChannel || list[0] || null);
      })
      .catch(() => {
        if (active) setAvailable([]);
      })
      .finally(() => {
        if (active) setLoadingChannels(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingSessionId) return;
    const interval = window.setInterval(async () => {
      try {
        const res = await api.pollVerificationSession(pendingSessionId);
        if (res.verified && res.verificationToken) {
          window.clearInterval(interval);
          setPendingSessionId(null);
          onVerified({
            token: res.verificationToken,
            channel: (res.channel as OtpChannel) || activeChannel || 'telegram',
            phone: res.phone || phone || undefined,
            email: res.email || email || undefined,
            trustStatus: res.trustStatus || 'new',
          });
        } else if (res.expired) {
          window.clearInterval(interval);
          setPendingSessionId(null);
          setError(isAr ? 'انتهت صلاحية الجلسة. حاول مرة أخرى.' : 'Verification session expired. Please retry.');
        }
      } catch {
        // Keep polling transiently
      }
    }, 2500);
    pollTimerRef.current = interval;
    return () => {
      window.clearInterval(interval);
    };
  }, [pendingSessionId, activeChannel, phone, email, onVerified, isAr]);

  const resetChannelState = (ch: OtpChannel) => {
    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    setActiveChannel(ch);
    setPendingSessionId(null);
    setDeepLink('');
    setWaCode('');
    setCodeInput('');
    setCodeSent(false);
    setError('');
    setInfo('');
  };

  const handleStartRequest = async () => {
    if (!activeChannel) return;
    setError('');
    setInfo('');
    if ((activeChannel === 'whatsapp' || activeChannel === 'sms') && !phone.trim()) {
      setError(isAr ? 'يرجى إدخال رقم الهاتف أولاً.' : 'Please enter your phone number first.');
      return;
    }
    if (activeChannel === 'email' && !email.trim()) {
      setError(isAr ? 'يرجى إدخال البريد الإلكتروني أولاً.' : 'Please enter your email address first.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.requestOtp({
        channel: activeChannel,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      });

      if (activeChannel === 'telegram') {
        setPendingSessionId(res.sessionId || null);
        setDeepLink(res.deepLink || '');
        setInfo(
          isAr
            ? 'افتح بوت تليجرام ثم اضغط "شارك رقمك" ليتم التحقق تلقائياً.'
            : 'Open our Telegram bot and tap "Share your phone" to verify automatically.'
        );
      } else if (activeChannel === 'whatsapp') {
        setPendingSessionId(res.sessionId || null);
        setDeepLink(res.waLink || '');
        setWaCode(res.code || '');
        setInfo(
          isAr
            ? 'اضغط لفتح واتساب وإرسال رمز التحقق الجاهز (بدون أي رسوم).'
            : 'Tap to open WhatsApp and send the pre-filled verification code (zero send cost).'
        );
      } else if (activeChannel === 'email') {
        setCodeSent(true);
        setInfo(
          isAr
            ? 'تم إرسال رمز مكون من 6 أرقام إلى بريدك الإلكتروني.'
            : 'A 6-digit verification code has been sent to your email.'
        );
      } else if (activeChannel === 'sms') {
        setCodeSent(true);
        setInfo(
          isAr
            ? 'تم إرسال رمز التحقق عبر رسالة SMS إلى هاتفك.'
            : 'A 6-digit verification code has been sent via SMS.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر بدء التحقق.' : 'Could not start verification.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;
    setError('');
    setBusy(true);
    try {
      if (activeChannel === 'email') {
        const res = await api.verifyEmailOtp(email.trim(), codeInput.trim());
        onVerified({
          token: res.verificationToken,
          channel: 'email',
          email: res.email,
          phone: phone.trim() || undefined,
          trustStatus: res.trustStatus,
        });
      } else if (activeChannel === 'sms') {
        const res = await api.verifySmsOtp(phone.trim(), codeInput.trim());
        onVerified({
          token: res.verificationToken,
          channel: 'sms',
          phone: res.phone,
          email: email.trim() || undefined,
          trustStatus: res.trustStatus,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'الرمز غير صحيح.' : 'Invalid code.');
    } finally {
      setBusy(false);
    }
  };

  if (loadingChannels) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-xs text-[var(--color-text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>{isAr ? 'جاري تحميل قنوات التحقق المتاحة...' : 'Loading available verification channels...'}</span>
      </div>
    );
  }

  if (available.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-xs text-[var(--color-text-muted)]">
        <div className="flex items-center gap-2 font-semibold text-[var(--color-text)]">
          <ShieldCheck className="h-4 w-4 text-[var(--color-primary)]" />
          <span>{isAr ? 'لا توجد قنوات تحقق مفعّلة حالياً' : 'No verification channels currently active'}</span>
        </div>
        <p className="mt-2 leading-relaxed">
          {isAr
            ? 'يرجى التواصل مع خدمة العملاء أو تفعيل إحدى قنوات التحقق (Telegram / Mailjet / WhatsApp / TextBee) من إعدادات لوحة التحكم.'
            : 'Please contact support or configure an OTP channel (Telegram / Mailjet / WhatsApp / TextBee) in Admin Settings.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-[var(--color-primary)]" />
        <h3 className="text-sm font-semibold text-[var(--color-text)]">
          {isAr ? 'تحقق من هويتك لحفظ واسترجاع كشف النظارة' : 'Verify Your Identity to Save & Access Prescriptions'}
        </h3>
      </div>

      {/* Available Channel Selector */}
      <div className="flex flex-wrap gap-2">
        {available.map((ch) => {
          const meta = CHANNEL_META[ch];
          const Icon = meta.icon;
          const active = activeChannel === ch;
          return (
            <button
              key={ch}
              type="button"
              onClick={() => resetChannelState(ch)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:border-[var(--color-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{isAr ? meta.labelAr : meta.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* Channel Inputs */}
      {activeChannel === 'email' ? (
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">
              {isAr ? 'البريد الإلكتروني' : 'Email Address'}
            </label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>
          {!codeSent ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleStartRequest}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isAr ? 'إرسال رمز التحقق' : 'Send Verification Code'}</span>
            </button>
          ) : (
            <form onSubmit={handleVerifyCode} className="flex flex-wrap gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="123456"
                className="w-40 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 font-mono text-sm tracking-widest focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] disabled:opacity-50"
              >
                {isAr ? 'تأكيد الرمز' : 'Verify Code'}
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-[var(--color-text-muted)]">
              {isAr ? 'رقم الهاتف' : 'Phone Number'} {activeChannel === 'telegram' ? (isAr ? '(اختياري)' : '(optional)') : ''}
            </label>
            <input
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01xxxxxxxxx"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          {activeChannel === 'sms' && codeSent ? (
            <form onSubmit={handleVerifyCode} className="flex flex-wrap gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="123456"
                className="w-40 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 font-mono text-sm tracking-widest focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] disabled:opacity-50"
              >
                {isAr ? 'تأكيد الرمز' : 'Verify Code'}
              </button>
            </form>
          ) : !pendingSessionId ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleStartRequest}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {activeChannel === 'telegram'
                  ? isAr
                    ? 'إنشاء رابط تليجرام'
                    : 'Generate Telegram Link'
                  : activeChannel === 'whatsapp'
                  ? isAr
                    ? 'إنشاء رمز واتساب'
                    : 'Generate WhatsApp Code'
                  : isAr
                  ? 'إرسال رسالة SMS'
                  : 'Send SMS Code'}
              </span>
            </button>
          ) : (
            <div className="space-y-3 rounded-lg border border-[var(--color-primary)]/40 bg-[var(--color-bg)] p-4 text-xs">
              {waCode && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--color-text-muted)]">{isAr ? 'رمز التحقق:' : 'Your code:'}</span>
                  <span dir="ltr" className="rounded bg-[var(--color-surface)] px-3 py-1 font-mono text-base font-bold tracking-wider">
                    {waCode}
                  </span>
                </div>
              )}
              {deepLink && (
                <a
                  href={deepLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>
                    {activeChannel === 'telegram'
                      ? isAr
                        ? 'افتح بوت تليجرام'
                        : 'Open Telegram Bot'
                      : isAr
                      ? 'إرسال الرمز عبر واتساب'
                      : 'Send Code via WhatsApp'}
                  </span>
                </a>
              )}
              <div className="flex items-center gap-2 text-[var(--color-text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-primary)]" />
                <span>
                  {isAr ? 'في انتظار إتمام التحقق...' : 'Waiting for verification confirmation...'}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {info && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--color-accent)]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{info}</span>
        </p>
      )}
      {error && <p className="text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}
