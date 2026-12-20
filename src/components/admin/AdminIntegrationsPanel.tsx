import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Plus, RefreshCw, ShieldAlert, Trash2, Zap } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale } from '../../types/store';

interface IntegrationItem {
  id: number;
  provider: string;
  displayName: string;
  category: string;
  isEnabled: boolean;
  hasKey: boolean;
  keyHint: string;
  config: Record<string, unknown>;
  status: string;
  lastTestAt: string | null;
  lastTestMessage: string;
  updatedAt: string;
}

export function AdminIntegrationsPanel({
  locale,
  csrfToken,
  toast,
}: {
  locale: Locale;
  csrfToken: string | null;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isAr = locale === 'ar';
  const [masterKeyConfigured, setMasterKeyConfigured] = useState(true);
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [baseUrlDrafts, setBaseUrlDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [newProvider, setNewProvider] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newCategory, setNewCategory] = useState('other');
  const [newApiKey, setNewApiKey] = useState('');
  const [newBaseUrl, setNewBaseUrl] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.adminGetIntegrations();
      setMasterKeyConfigured(res.masterKeyConfigured);
      setItems(res.integrations);
      const urls: Record<string, string> = {};
      for (const it of res.integrations) {
        if (typeof it.config?.baseUrl === 'string') urls[it.provider] = it.config.baseUrl;
      }
      setBaseUrlDrafts(urls);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load integrations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (item: IntegrationItem, nextEnabled?: boolean) => {
    setBusy(item.provider);
    try {
      const apiKey = keyDrafts[item.provider]?.trim() || undefined;
      const baseUrl = baseUrlDrafts[item.provider]?.trim();
      const nextConfig = {
        ...item.config,
        ...(baseUrl !== undefined ? { baseUrl } : {}),
      };
      await api.adminUpdateIntegration(
        item.provider,
        {
          apiKey,
          isEnabled: nextEnabled !== undefined ? nextEnabled : item.isEnabled,
          config: nextConfig,
        },
        csrfToken
      );
      setKeyDrafts((prev) => ({ ...prev, [item.provider]: '' }));
      toast(isAr ? 'تم حفظ الإعدادات وتشفير المفتاح بنجاح.' : 'Integration saved and encrypted.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async (provider: string) => {
    setBusy(`test:${provider}`);
    try {
      const res = await api.adminTestIntegration(provider, csrfToken);
      toast(res.message, res.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Connection test failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteKey = async (provider: string) => {
    setBusy(`del:${provider}`);
    try {
      await api.adminDeleteIntegration(provider, csrfToken);
      setConfirmDelete(null);
      toast(isAr ? 'تم حذف المفتاح وتعطيل التكامل.' : 'API key cleared and disabled.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProvider.trim() || !newDisplayName.trim()) return;
    setBusy('create');
    try {
      await api.adminCreateIntegration(
        {
          provider: newProvider.trim(),
          displayName: newDisplayName.trim(),
          category: newCategory,
          apiKey: newApiKey.trim() || undefined,
          isEnabled: Boolean(newApiKey.trim()),
          config: newBaseUrl.trim() ? { baseUrl: newBaseUrl.trim() } : {},
        },
        csrfToken
      );
      setNewProvider('');
      setNewDisplayName('');
      setNewApiKey('');
      setNewBaseUrl('');
      setShowAdd(false);
      toast(isAr ? 'تم إضافة التكامل بنجاح.' : 'Custom integration added.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Create failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const statusStyle = (status: string) => {
    if (status === 'connected') return 'bg-[#EEF3EA] text-[#3E5031]';
    if (status === 'configured') return 'bg-[#FBF8F1] text-[#8D7242]';
    if (status === 'error') return 'bg-[#FBF1EF] text-[#8B3A2E]';
    return 'bg-[#EFECE6] text-[#5E5952]';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#141412]">
            {isAr ? 'التكاملات ومفاتيح API المشفرة' : 'Integrations & Encrypted API Keys'}
          </h2>
          <p className="mt-1 text-xs text-[#5E5952]">
            {isAr
              ? 'يتم تشفير جميع مفاتيح الخدمات الخارجية باستخدام AES-256-GCM ولا يُعرض النص الأصلي أبداً بعد الحفظ.'
              : 'All external API keys are encrypted via AES-256-GCM and never returned in plaintext after saving.'}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs font-medium hover:bg-[#EFECE6]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-3 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#2A2925]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isAr ? 'إضافة مزود مخصص' : 'Add Custom Provider'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#D8C9AB] bg-[#FBF8F1] p-4 text-xs leading-relaxed text-[#5C4C2E]">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold text-[#141412]">
              {isAr ? 'فصل أسرار المنصة الأساسية (Cloudflare Worker Secrets)' : 'Platform Core Secrets Separation'}
            </p>
            <p>
              {isAr
                ? 'لا يمكن تعديل الأسرار الأساسية للمنصة من هذه اللوحة ويجب ضبطها عبر wrangler secret put: MASTER_ENCRYPTION_KEY و SESSION_JWT_SECRET و BOOTSTRAP_SECRET.'
                : 'Core platform secrets cannot be edited here and must be configured via wrangler secret put: MASTER_ENCRYPTION_KEY, SESSION_JWT_SECRET, and BOOTSTRAP_SECRET.'}
            </p>
            {!masterKeyConfigured && (
              <p className="font-semibold text-[#8B3A2E]">
                {isAr
                  ? 'تنبيه: MASTER_ENCRYPTION_KEY غير مضبوط حالياً — لن يعمل حفظ أو فك تشفير المفاتيح حتى يتم إضافته.'
                  : 'Warning: MASTER_ENCRYPTION_KEY is not configured — encrypting/decrypting keys is disabled until set.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? 'إضافة مزود خدمة خارجي (HTTPS)' : 'Add Custom HTTPS Integration'}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              required
              value={newProvider}
              onChange={(e) => setNewProvider(e.target.value)}
              placeholder={isAr ? 'المعرّف (مثل: whatsapp_api)' : 'Provider key (e.g. whatsapp_api)'}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
            />
            <input
              required
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder={isAr ? 'الاسم المعروض' : 'Display Name'}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
            >
              <option value="ai">AI</option>
              <option value="payment">Payment</option>
              <option value="shipping">Shipping</option>
              <option value="sms">SMS</option>
              <option value="email">Email</option>
              <option value="other">Other</option>
            </select>
            <input
              type="password"
              autoComplete="off"
              value={newApiKey}
              onChange={(e) => setNewApiKey(e.target.value)}
              placeholder={isAr ? 'مفتاح API (اختياري)' : 'API Key (optional)'}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
            />
            <input
              value={newBaseUrl}
              onChange={(e) => setNewBaseUrl(e.target.value)}
              placeholder={isAr ? 'رابط HTTPS للفحص (اختياري)' : 'HTTPS Base URL (optional)'}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs sm:col-span-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-md border border-[#E2DDD5] px-4 py-2 text-xs"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy === 'create'}
              className="rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF] disabled:opacity-50"
            >
              {isAr ? 'حفظ المزود' : 'Save Provider'}
            </button>
          </div>
        </form>
      )}

      {error && <p className="rounded-md bg-[#FBF1EF] p-3 text-xs text-[#8B3A2E]">{error}</p>}
      {loading ? (
        <p className="text-xs text-[#5E5952]">{isAr ? 'جاري التحميل...' : 'Loading...'}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((item) => (
            <div key={item.provider} className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#8D7242]" />
                    <h3 className="text-sm font-semibold text-[#141412]">{item.displayName}</h3>
                  </div>
                  <p className="mt-0.5 text-[11px] uppercase tracking-wider text-[#7D766D]">
                    {item.provider} · {item.category}
                  </p>
                </div>
                <span className={`rounded px-2 py-0.5 text-[11px] font-medium uppercase ${statusStyle(item.status)}`}>
                  {item.status}
                </span>
              </div>

              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-md bg-[#F7F5F2] px-3 py-2 text-xs">
                  <span className="text-[#5E5952]">{isAr ? 'المفتاح المخزن:' : 'Stored Key:'}</span>
                  <span className="font-mono text-[#141412]">
                    {item.hasKey ? item.keyHint : isAr ? 'غير مهيأ' : 'Not set'}
                  </span>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[#5E5952]">
                    {isAr ? 'إضافة / تدوير مفتاح API (يُمسح من الحقل بعد الحفظ)' : 'Set / Rotate API Key (cleared after save)'}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={keyDrafts[item.provider] || ''}
                    onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [item.provider]: e.target.value }))}
                    placeholder={item.hasKey ? '••••••••••••' : isAr ? 'أدخل المفتاح السري' : 'Paste secret API key'}
                    className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 font-mono text-xs focus:border-[#8D7242] focus:outline-none"
                  />
                </div>

                {item.category !== 'ai' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-[#5E5952]">
                      {isAr ? 'رابط الخدمة (HTTPS)' : 'Service Base URL (HTTPS)'}
                    </label>
                    <input
                      value={baseUrlDrafts[item.provider] || ''}
                      onChange={(e) => setBaseUrlDrafts((prev) => ({ ...prev, [item.provider]: e.target.value }))}
                      placeholder="https://api.example.com/..."
                      className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs focus:border-[#8D7242] focus:outline-none"
                    />
                  </div>
                )}

                {item.lastTestMessage && (
                  <p className="text-[11px] text-[#5E5952]">
                    <strong>{isAr ? 'آخر فحص:' : 'Last test:'}</strong> {item.lastTestMessage}
                    {item.lastTestAt ? ` (${item.lastTestAt.slice(0, 16)})` : ''}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#141412]">
                    <input
                      type="checkbox"
                      checked={item.isEnabled}
                      onChange={(e) => handleSave(item, e.target.checked)}
                      className="accent-[#141412]"
                    />
                    <span>{isAr ? 'مفعّل' : 'Enabled'}</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {item.hasKey && (
                      <button
                        type="button"
                        disabled={busy === `test:${item.provider}`}
                        onClick={() => handleTest(item.provider)}
                        className="inline-flex items-center gap-1 rounded border border-[#E2DDD5] px-2.5 py-1.5 text-[11px] font-medium hover:bg-[#EFECE6] disabled:opacity-50"
                      >
                        <Zap className="h-3 w-3 text-[#8D7242]" />
                        <span>{isAr ? 'اختبار الاتصال' : 'Test'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy === item.provider || (!masterKeyConfigured && Boolean(keyDrafts[item.provider]?.trim()))}
                      onClick={() => handleSave(item)}
                      className="inline-flex items-center gap-1 rounded bg-[#141412] px-3 py-1.5 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#2A2925] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{isAr ? 'حفظ' : 'Save'}</span>
                    </button>
                    {item.hasKey &&
                      (confirmDelete === item.provider ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteKey(item.provider)}
                          className="rounded bg-[#8B3A2E] px-2.5 py-1.5 text-[11px] font-medium text-[#FFFFFF]"
                        >
                          {isAr ? 'تأكيد الحذف' : 'Confirm'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(item.provider)}
                          className="inline-flex items-center rounded border border-[#E2DDD5] p-1.5 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                          title={isAr ? 'حذف المفتاح' : 'Delete Key'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
