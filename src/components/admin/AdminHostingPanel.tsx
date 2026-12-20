import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Globe,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../../services/api';

interface AdminHostingPanelProps {
  locale: 'ar' | 'en';
  csrfToken: string | null;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type HostingData = Awaited<ReturnType<typeof api.adminGetHostingStatus>>;

export function AdminHostingPanel({ locale, csrfToken, toast }: AdminHostingPanelProps) {
  const isAr = locale === 'ar';
  const [data, setData] = useState<HostingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Domain config form
  const [primaryUrl, setPrimaryUrl] = useState('https://eissa-aly-store.eissa0aly.workers.dev');
  const [apiBaseUrl, setApiBaseUrl] = useState('https://eissa-aly-store.eissa0aly.workers.dev');
  const [allowedOriginsText, setAllowedOriginsText] = useState('');
  const [customDomainsText, setCustomDomainsText] = useState('eissaaly.com, www.eissaaly.com');
  const [pagesUrl, setPagesUrl] = useState('');
  const [netlifyUrl, setNetlifyUrl] = useState('');
  const [vercelUrl, setVercelUrl] = useState('');

  // Failover thresholds form
  const [checkRetries, setCheckRetries] = useState(3);
  const [timeoutMs, setTimeoutMs] = useState(5000);
  const [checkIntervalSeconds, setCheckIntervalSeconds] = useState(60);
  const [maxOutageSeconds, setMaxOutageSeconds] = useState(180);
  const [stabilitySeconds, setStabilitySeconds] = useState(300);
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useState(false);

  const [dryRunResult, setDryRunResult] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminGetHostingStatus();
      setData(res);
      setPrimaryUrl(res.domainConfig.primaryUrl);
      setApiBaseUrl(res.domainConfig.apiBaseUrl);
      setAllowedOriginsText(res.domainConfig.allowedOrigins.join(', '));
      setCustomDomainsText(res.domainConfig.futureCustomDomains.join(', '));
      setPagesUrl(res.domainConfig.pagesUrl || '');
      setNetlifyUrl(res.domainConfig.netlifyUrl || '');
      setVercelUrl(res.domainConfig.vercelUrl || '');

      setCheckRetries(res.failoverConfig.checkRetries);
      setTimeoutMs(res.failoverConfig.timeoutMs);
      setCheckIntervalSeconds(res.failoverConfig.checkIntervalSeconds);
      setMaxOutageSeconds(res.failoverConfig.maxOutageBeforeFailoverSeconds);
      setStabilitySeconds(res.failoverConfig.stabilityPeriodBeforeRecoverySeconds);
      setAutoFailoverEnabled(res.failoverConfig.autoFailoverEnabled);
    } catch (err) {
      toast(err instanceof Error ? err.message : isAr ? 'تعذر تحميل حالة الاستضافة' : 'Failed to load hosting status', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAr, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCheckPlatform = async (key: string) => {
    setBusyKey(`check:${key}`);
    try {
      const res = await api.adminCheckHostingPlatform(key, csrfToken);
      toast(res.outcome.message, res.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Check failed', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCheckAll = async () => {
    setBusyKey('check-all');
    try {
      const res = await api.adminCheckAllHostingPlatforms(csrfToken);
      toast(
        isAr ? `تم فحص ${res.checked} منصة` : `Checked ${res.checked} active platform(s)`,
        'success'
      );
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Health sweep failed', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDryRunOrder = async () => {
    setBusyKey('dryrun');
    try {
      const res = await api.adminRunHostingOrderDryRun(csrfToken);
      setDryRunResult(
        res.ok
          ? isAr
            ? `نجح الفحص الآمن للطلب (قراءة فقط): المنتج ${res.sampleProduct?.slug} — المخزون ${res.sampleProduct?.stock}. لم يُنشأ طلب فعلي.`
            : res.message
          : res.message
      );
      toast(res.ok ? (isAr ? 'نجح اختبار الطلب التجريبي الآمن' : 'Safe order dry-run passed') : res.message, res.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Dry-run failed', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTogglePlatform = async (key: string, nextEnabled: boolean) => {
    setBusyKey(`toggle:${key}`);
    try {
      await api.adminUpdateHostingPlatform(key, { isEnabled: nextEnabled }, csrfToken);
      toast(isAr ? 'تم تحديث حالة المنصة' : 'Platform status updated', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePlatformUrl = async (key: string, urlValue: string) => {
    setBusyKey(`url:${key}`);
    try {
      await api.adminUpdateHostingPlatform(key, { baseUrl: urlValue.trim() }, csrfToken);
      toast(isAr ? 'تم حفظ رابط المنصة' : 'Platform URL saved', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Invalid URL', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveDomainConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('domain');
    try {
      await api.adminUpdateDomainConfig(
        {
          primaryUrl: primaryUrl.trim(),
          apiBaseUrl: apiBaseUrl.trim(),
          allowedOrigins: allowedOriginsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          futureCustomDomains: customDomainsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          pagesUrl: pagesUrl.trim(),
          netlifyUrl: netlifyUrl.trim(),
          vercelUrl: vercelUrl.trim(),
        },
        csrfToken
      );
      toast(isAr ? 'تم حفظ إعدادات الدومين المركزي و CORS' : 'Central domain & CORS settings saved', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save domain config', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveFailoverConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('failover');
    try {
      await api.adminUpdateFailoverConfig(
        {
          checkRetries,
          timeoutMs,
          checkIntervalSeconds,
          maxOutageBeforeFailoverSeconds: maxOutageSeconds,
          stabilityPeriodBeforeRecoverySeconds: stabilitySeconds,
          autoFailoverEnabled,
        },
        csrfToken
      );
      toast(isAr ? 'تم حفظ سياسة التحويل التلقائي' : 'Failover policy saved', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save failover policy', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const statusTone = (st: string) => {
    if (st === 'healthy' || st === 'ok' || st === 'success' || st === 'synced' || st === 'primary') {
      return 'bg-[#EEF5F0] text-[#2D5A3D]';
    }
    if (st === 'degraded' || st === 'readonly' || st === 'pending' || st === 'lagging') {
      return 'bg-[#FDF6E8] text-[#8D7242]';
    }
    if (st === 'down' || st === 'failed' || st === 'unsynced') {
      return 'bg-[#FBF1EF] text-[#8B3A2E]';
    }
    return 'bg-[#F1EEE8] text-[#5E5952]';
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-8 text-center text-xs text-[#5E5952]">
        {isAr ? 'جاري تحميل مركز التحكم بالاستضافة والتحويل التلقائي...' : 'Loading Hosting & Failover Control Center...'}
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <div>
          <h2 className="flex items-center gap-2 font-display text-2xl text-[#141412]">
            <Server className="h-5 w-5 text-[#8D7242]" />
            {isAr ? 'مركز التحكم بالاستضافة والتحويل التلقائي' : 'Hosting & Failover Control Center'}
          </h2>
          <p className="mt-1 text-xs text-[#5E5952]">
            {isAr
              ? 'العنوان المجاني الأساسي المعتمد: '
              : 'Approved primary free URL: '}
            <code className="rounded bg-[#F7F5F2] px-1.5 py-0.5 font-mono text-[#141412]">
              {data?.domainConfig.primaryUrl || 'https://eissa-aly-store.eissa0aly.workers.dev'}
            </code>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyKey === 'check-all'}
            onClick={handleCheckAll}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#141412] px-3.5 py-2 font-medium text-[#FFFFFF] hover:bg-[#2C2A26] disabled:opacity-50"
          >
            <Activity className="h-3.5 w-3.5" />
            {isAr ? 'فحص صحة جميع المنصات' : 'Check All Platforms'}
          </button>
          <button
            type="button"
            disabled={busyKey === 'dryrun'}
            onClick={handleDryRunOrder}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#8D7242] px-3.5 py-2 font-medium text-[#8D7242] hover:bg-[#F7F5F2] disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {isAr ? 'اختبار طلب تجريبي آمن' : 'Safe Order Dry-Run'}
          </button>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DDD5] px-3 py-2 text-[#141412] hover:bg-[#F7F5F2]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Active alert / honest read-only notice */}
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FBF8F2] p-4 text-xs text-[#5E5952]">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8D7242]" />
          <div className="space-y-1">
            <p className="font-semibold text-[#141412]">
              {isAr
                ? 'سياسة الشفافية: لا يُفعّل التحويل التلقائي للطلبات على منصة ثابتة بلا قاعدة بيانات متزامنة'
                : 'Honesty Guard: Transactional failover is blocked for Static / Read-Only standbys'}
            </p>
            <p>
              {isAr
                ? 'منصات Cloudflare Pages و Netlify Free و Vercel Hobby تعمل حالياً كواجهات احتياطية ثابتة (Static/Read-only) فقط لأن D1 و KV و R2 غير متاحة محلياً خارج Cloudflare Workers. لا يتم عرض أي أسرار أو رموز API هنا.'
                : 'Cloudflare Pages, Netlify Free, and Vercel Hobby currently operate as Static / Read-Only frontend standbys because Cloudflare D1/KV/R2 bindings are unavailable natively outside Workers. No secrets or platform tokens are ever stored or displayed here.'}
            </p>
            {data?.failoverConfig.lastAlertMessage && (
              <p className="mt-1 flex items-center gap-1.5 font-medium text-[#8B3A2E]">
                <AlertTriangle className="h-3.5 w-3.5" />
                {data.failoverConfig.lastAlertMessage}
              </p>
            )}
            {dryRunResult && (
              <p className="mt-1 flex items-center gap-1.5 font-medium text-[#2D5A3D]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {dryRunResult}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Platform cards */}
      <div className="grid gap-4 md:grid-cols-2">
        {data?.platforms.map((p) => (
          <PlatformCard
            key={p.platformKey}
            platform={p}
            isActive={data.failoverConfig.activePlatformKey === p.platformKey}
            isAr={isAr}
            busyKey={busyKey}
            statusTone={statusTone}
            onCheck={() => handleCheckPlatform(p.platformKey)}
            onToggle={() => handleTogglePlatform(p.platformKey, !p.isEnabled)}
            onSaveUrl={(url) => handleSavePlatformUrl(p.platformKey, url)}
          />
        ))}
      </div>

      {/* Data Layer Compatibility Matrix */}
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <h3 className="flex items-center gap-2 font-display text-xl text-[#141412]">
          <Database className="h-4 w-4 text-[#8D7242]" />
          {isAr ? 'مصفوفة توافق طبقة البيانات والمخزون والطلبات' : 'Data Layer Compatibility & Sync Matrix'}
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] text-start text-xs">
            <thead>
              <tr className="border-b border-[#E2DDD5] text-[#5E5952]">
                <th className="py-2 text-start font-medium">{isAr ? 'المجال' : 'Domain'}</th>
                <th className="py-2 text-start font-medium">{isAr ? 'التخزين الأساسي' : 'Primary Backend'}</th>
                <th className="py-2 text-start font-medium">{isAr ? 'توافق المنصات البديلة' : 'Standby Support'}</th>
                <th className="py-2 text-start font-medium">{isAr ? 'سياسة التعارض' : 'Conflict Policy'}</th>
                <th className="py-2 text-start font-medium">{isAr ? 'الاسترجاع' : 'Recovery'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE6]">
              {data?.dataCompatibilityMatrix.map((row) => (
                <tr key={row.domain}>
                  <td className="py-2.5 font-medium text-[#141412]">{isAr ? row.labelAr : row.labelEn}</td>
                  <td className="py-2.5 text-[#5E5952]">{row.cloudflareBackend}</td>
                  <td className="py-2.5">
                    <span className="rounded bg-[#F1EEE8] px-2 py-0.5 text-[11px] text-[#5E5952]">
                      {row.externalPlatformSupport}
                    </span>
                  </td>
                  <td className="py-2.5 font-mono text-[11px] text-[#5E5952]">{row.conflictStrategy}</td>
                  <td className="py-2.5 text-[#5E5952]">{isAr ? row.recoveryPolicyAr : row.recoveryPolicyEn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Central Domain & Failover Policy Settings */}
      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={handleSaveDomainConfig} className="space-y-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="flex items-center gap-2 font-display text-xl text-[#141412]">
            <Globe className="h-4 w-4 text-[#8D7242]" />
            {isAr ? 'إعداد الدومين المركزي (دون إعادة بناء)' : 'Central Domain Config (No Rebuild Needed)'}
          </h3>
          <label className="block">
            <span className="text-[#5E5952]">{isAr ? 'الرابط الأساسي الحالي' : 'Primary Site URL'}</span>
            <input
              type="url"
              required
              value={primaryUrl}
              onChange={(e) => setPrimaryUrl(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
            />
          </label>
          <label className="block">
            <span className="text-[#5E5952]">{isAr ? 'عنوان الـ API الأساسي' : 'Primary API Base URL'}</span>
            <input
              type="url"
              required
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
            />
          </label>
          <label className="block">
            <span className="text-[#5E5952]">{isAr ? 'نطاقات CORS المسموح بها (مفصولة بفاصلة)' : 'Allowed CORS Origins (comma-separated HTTPS)'}</span>
            <input
              type="text"
              value={allowedOriginsText}
              onChange={(e) => setAllowedOriginsText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
              placeholder="https://eissa-aly-store.eissa0aly.workers.dev"
            />
          </label>
          <label className="block">
            <span className="text-[#5E5952]">{isAr ? 'الدومينات الخاصة المستقبلية (غير مشتراة بعد)' : 'Future Custom Domains (not purchased yet)'}</span>
            <input
              type="text"
              value={customDomainsText}
              onChange={(e) => setCustomDomainsText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
              placeholder="eissaaly.com, www.eissaaly.com"
            />
          </label>
          <button
            type="submit"
            disabled={busyKey === 'domain'}
            className="rounded-lg bg-[#141412] px-4 py-2 font-medium text-[#FFFFFF] hover:bg-[#2C2A26] disabled:opacity-50"
          >
            {isAr ? 'حفظ إعدادات الدومين و CORS' : 'Save Domain & CORS Config'}
          </button>
        </form>

        <form onSubmit={handleSaveFailoverConfig} className="space-y-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="flex items-center gap-2 font-display text-xl text-[#141412]">
            <Activity className="h-4 w-4 text-[#8D7242]" />
            {isAr ? 'إعدادات المراقبة والتحويل التلقائي' : 'Health Monitoring & Failover Policy'}
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[#5E5952]">{isAr ? 'عدد محاولات الفحص' : 'Check Retries'}</span>
              <input
                type="number"
                min={1}
                max={5}
                value={checkRetries}
                onChange={(e) => setCheckRetries(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-[#5E5952]">{isAr ? 'مهلة الاستجابة (ms)' : 'Response Timeout (ms)'}</span>
              <input
                type="number"
                min={1000}
                max={15000}
                step={500}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-[#5E5952]">{isAr ? 'فترة إعادة الفحص (ث)' : 'Re-check Interval (s)'}</span>
              <input
                type="number"
                min={30}
                max={3600}
                value={checkIntervalSeconds}
                onChange={(e) => setCheckIntervalSeconds(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-[#5E5952]">{isAr ? 'أقصى انقطاع قبل التحويل (ث)' : 'Max Outage Before Failover (s)'}</span>
              <input
                type="number"
                min={30}
                max={3600}
                value={maxOutageSeconds}
                onChange={(e) => setMaxOutageSeconds(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-[#5E5952]">{isAr ? 'فترة الاستقرار قبل العودة للأساسي (ث)' : 'Stability Window Before Recovery (s)'}</span>
            <input
              type="number"
              min={30}
              max={3600}
              value={stabilitySeconds}
              onChange={(e) => setStabilitySeconds(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-xs"
            />
          </label>
          <label className="flex items-center gap-2 pt-1 text-[#141412]">
            <input
              type="checkbox"
              checked={autoFailoverEnabled}
              onChange={(e) => setAutoFailoverEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#8D7242]"
            />
            <span>
              {isAr
                ? 'تفعيل التحويل التلقائي (فقط إذا توفرت منصة احتياطية متكاملة ومتزامنة)'
                : 'Enable auto-failover (only triggers when a synced full-stack standby exists)'}
            </span>
          </label>
          <button
            type="submit"
            disabled={busyKey === 'failover'}
            className="rounded-lg bg-[#141412] px-4 py-2 font-medium text-[#FFFFFF] hover:bg-[#2C2A26] disabled:opacity-50"
          >
            {isAr ? 'حفظ سياسة التحويل' : 'Save Failover Policy'}
          </button>
        </form>
      </div>

      {/* Event log & Operation Journal */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="font-display text-xl text-[#141412]">
            {isAr ? 'سجل الأعطال والتحويلات والتعافي' : 'Failover & Recovery Event Log'}
          </h3>
          {!data?.events.length ? (
            <p className="mt-3 text-[#5E5952]">{isAr ? 'لا توجد أحداث مسجلة بعد.' : 'No failover events recorded yet.'}</p>
          ) : (
            <ul className="mt-3 max-h-72 divide-y divide-[#EFECE6] overflow-y-auto">
              {data.events.map((ev) => (
                <li key={ev.id} className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#141412]">{ev.event_type}</span>
                    <span className="text-[11px] text-[#5E5952]">{ev.created_at}</span>
                  </div>
                  <p className="mt-0.5 text-[#5E5952]">{ev.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="font-display text-xl text-[#141412]">
            {isAr ? 'سجل العمليات الموثوق (Idempotency Journal)' : 'Reliable Operation Journal'}
          </h3>
          {!data?.journal.length ? (
            <p className="mt-3 text-[#5E5952]">{isAr ? 'لم تُسجل عمليات طلبات بعد.' : 'No journal entries yet.'}</p>
          ) : (
            <ul className="mt-3 max-h-72 divide-y divide-[#EFECE6] overflow-y-auto">
              {data.journal.map((j) => (
                <li key={j.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-mono text-[11px] text-[#141412]">{j.operation} · {j.entity_ref}</p>
                    <p className="text-[11px] text-[#5E5952]">{j.idempotency_key} ({j.platform_key})</p>
                  </div>
                  <span className={`rounded px-2 py-0.5 text-[10px] font-medium ${statusTone(j.sync_state)}`}>
                    {j.sync_state}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function PlatformCard({
  platform: p,
  isActive,
  isAr,
  busyKey,
  statusTone,
  onCheck,
  onToggle,
  onSaveUrl,
}: {
  platform: HostingData['platforms'][number];
  isActive: boolean;
  isAr: boolean;
  busyKey: string | null;
  statusTone: (st: string) => string;
  onCheck: () => void;
  onToggle: () => void;
  onSaveUrl: (url: string) => void;
}) {
  const [urlDraft, setUrlDraft] = useState(p.baseUrl);
  useEffect(() => {
    setUrlDraft(p.baseUrl);
  }, [p.baseUrl]);

  return (
    <div className="flex flex-col justify-between rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg text-[#141412]">{p.displayName}</h3>
              {isActive && (
                <span className="rounded bg-[#141412] px-2 py-0.5 text-[10px] font-medium text-[#FFFFFF]">
                  {isAr ? 'نشط' : 'ACTIVE'}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-[#5E5952]">
              {p.role === 'primary' ? (isAr ? 'المنصة الأساسية' : 'Primary') : isAr ? 'منصة احتياطية' : 'Standby'} ·{' '}
              {p.mode === 'full_stack'
                ? isAr ? 'تشغيل كامل (API + D1 + KV + R2)' : 'Full-Stack'
                : isAr ? 'ثابت / قراءة فقط (لا قاعدة بيانات محلية)' : 'Static / Read-Only'}
            </p>
          </div>
          <span className={`rounded px-2 py-1 text-[11px] font-medium ${statusTone(p.lastHealthStatus)}`}>
            {p.lastHealthStatus}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F7F5F2] p-3 text-[11px]">
          <div>API: <span className={`rounded px-1.5 py-0.5 ${statusTone(p.apiStatus)}`}>{p.apiStatus}</span></div>
          <div>DB: <span className={`rounded px-1.5 py-0.5 ${statusTone(p.dbStatus)}`}>{p.dbStatus}</span></div>
          <div>R2/Storage: <span className={`rounded px-1.5 py-0.5 ${statusTone(p.storageStatus)}`}>{p.storageStatus}</span></div>
          <div>Sync: <span className={`rounded px-1.5 py-0.5 ${statusTone(p.syncStatus)}`}>{p.syncStatus}</span></div>
          <div className="text-[#5E5952]">
            {isAr ? 'الاستجابة' : 'Latency'}: {p.lastResponseMs !== null ? `${p.lastResponseMs} ms` : '—'}
          </div>
          <div className="text-[#5E5952]">
            {isAr ? 'آخر نشر' : 'Deploy'}: <span className={`rounded px-1.5 py-0.5 ${statusTone(p.lastDeployStatus)}`}>{p.lastDeployStatus}</span>
          </div>
        </div>

        <p className="text-[11px] text-[#5E5952]">{isAr ? p.notesAr : p.notesEn}</p>
        <p className="text-[11px] text-[#8D7242]">{isAr ? p.freeTierLimitsAr : p.freeTierLimitsEn}</p>

        <div className="flex gap-2">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder="https://..."
            className="min-w-0 flex-1 rounded-lg border border-[#E2DDD5] px-2.5 py-1.5 text-[11px]"
          />
          <button
            type="button"
            disabled={busyKey === `url:${p.platformKey}`}
            onClick={() => onSaveUrl(urlDraft)}
            className="rounded-lg border border-[#E2DDD5] px-2.5 py-1.5 text-[11px] text-[#141412] hover:bg-[#F7F5F2]"
          >
            {isAr ? 'حفظ الرابط' : 'Save URL'}
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyKey === `check:${p.platformKey}`}
            onClick={onCheck}
            className="rounded-lg bg-[#141412] px-3 py-1.5 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#2C2A26] disabled:opacity-50"
          >
            {isAr ? 'فحص الاتصال والصحة' : 'Check Health'}
          </button>
          {p.role === 'standby' && (
            <button
              type="button"
              disabled={busyKey === `toggle:${p.platformKey}`}
              onClick={onToggle}
              className="rounded-lg border border-[#E2DDD5] px-3 py-1.5 text-[11px] font-medium text-[#141412] hover:bg-[#F7F5F2]"
            >
              {p.isEnabled ? (isAr ? 'تعطيل' : 'Disable') : isAr ? 'تفعيل' : 'Enable'}
            </button>
          )}
        </div>
        <span className="text-[10px] text-[#5E5952]">
          {p.lastCheckAt ? `${isAr ? 'آخر فحص' : 'Checked'}: ${p.lastCheckAt.slice(0, 19).replace('T', ' ')}` : isAr ? 'لم يُفحص بعد' : 'Not checked'}
        </span>
      </div>
    </div>
  );
}
