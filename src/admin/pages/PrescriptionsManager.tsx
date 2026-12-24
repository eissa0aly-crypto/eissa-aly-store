import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  Glasses,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { PrescriptionForm } from '../../components/PrescriptionForm';
import { PrescriptionSummary } from '../../components/PrescriptionSummary';
import { RxImagePreview } from '../../components/RxImagePreview';
import { api } from '../../services/api';
import type {
  AdminOtpChannelsResponse,
  OtpChannel,
  OtpChannelSettings,
  PrescriptionDraft,
  PrescriptionRecord,
  TrustStatus,
} from '../../types/prescriptions';
import type { Locale } from '../../types/store';

interface PrescriptionsManagerProps {
  locale: Locale;
  csrfToken: string | null;
  canEdit: boolean;
  canManageOtpSettings: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const CHANNEL_ROWS: Array<{
  id: OtpChannel;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'telegram',
    labelAr: 'تليجرام بوت (أساسي - مجاني)',
    labelEn: 'Telegram Bot (Primary - Free)',
    descAr: 'يتم التحقق عبر مشاركة رقم الهاتف في بوت تليجرام أو رمز 6 أرقام.',
    descEn: 'Verifies via Telegram contact sharing or 6-digit bot code.',
    icon: Send,
  },
  {
    id: 'email',
    labelAr: 'البريد الإلكتروني (Mailjet - بديل مجاني)',
    labelEn: 'Email via Mailjet (Fallback)',
    descAr: 'يرسل رمز OTP من 6 أرقام عبر Mailjet Send API v3.1.',
    descEn: 'Sends 6-digit OTP via Mailjet Send API v3.1.',
    icon: Mail,
  },
  {
    id: 'whatsapp',
    labelAr: 'واتساب عكسي (Meta Cloud API - صفر تكلفة إرسال)',
    labelEn: 'WhatsApp Reverse OTP (Zero Send Cost)',
    descAr: 'يرسل العميل رمز VQ-XXXXXX إلى رقم واتساب المتجر عبر رابط wa.me.',
    descEn: 'Customer sends VQ-XXXXXX to your WhatsApp number via wa.me link.',
    icon: MessageCircle,
  },
  {
    id: 'sms',
    labelAr: 'رسائل SMS (TextBee - اختياري)',
    labelEn: 'SMS via TextBee (Optional)',
    descAr: 'يتطلب بوابة هاتف Android مرتبطة بحساب TextBee.',
    descEn: 'Requires an Android phone gateway connected to TextBee.',
    icon: Smartphone,
  },
];

const TRUST_BADGE: Record<TrustStatus, { ar: string; en: string; cls: string }> = {
  trusted: {
    ar: 'موثوق',
    en: 'Trusted',
    cls: 'bg-emerald-600/15 text-emerald-700',
  },
  new: {
    ar: 'جديد',
    en: 'New',
    cls: 'bg-[#EFECE6] text-[#5E5952]',
  },
  blocked: {
    ar: 'محظور',
    en: 'Blocked',
    cls: 'bg-[#FBF1EF] text-[#8B3A2E]',
  },
};

export function PrescriptionsManager({
  locale,
  csrfToken,
  canEdit,
  canManageOtpSettings,
  toast,
}: PrescriptionsManagerProps) {
  const isAr = locale === 'ar';
  const [subTab, setSubTab] = useState<'list' | 'otp'>('list');

  // List state
  const [items, setItems] = useState<PrescriptionRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [typeFilter, setTypeFilter] = useState('');
  const [trustFilter, setTrustFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 25;

  // Detail/Edit modal state
  const [activeRx, setActiveRx] = useState<PrescriptionRecord | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [signedImgUrl, setSignedImgUrl] = useState('');
  const [imgBusy, setImgBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // OTP settings state
  const [otpData, setOtpData] = useState<AdminOtpChannelsResponse | null>(null);
  const [otpDraft, setOtpDraft] = useState<OtpChannelSettings | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpSaving, setOtpSaving] = useState(false);

  const loadList = useCallback(
    async (nextOffset = offset) => {
      setLoading(true);
      try {
        const res = await api.adminGetPrescriptions({
          type: typeFilter || undefined,
          trust_status: trustFilter || undefined,
          channel: channelFilter || undefined,
          q: query.trim() || undefined,
          limit,
          offset: nextOffset,
        });
        setItems(res.prescriptions || []);
        setTotal(res.total || 0);
      } catch (err) {
        toast(err instanceof Error ? err.message : isAr ? 'تعذر تحميل الكشوف.' : 'Failed to load prescriptions.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [typeFilter, trustFilter, channelFilter, query, offset, toast, isAr]
  );

  const loadOtpSettings = useCallback(async () => {
    if (!canManageOtpSettings) return;
    setOtpLoading(true);
    try {
      const res = await api.adminGetOtpChannels();
      setOtpData(res);
      setOtpDraft({ ...res.config });
    } catch (err) {
      toast(err instanceof Error ? err.message : isAr ? 'تعذر تحميل إعدادات التحقق.' : 'Failed to load OTP settings.', 'error');
    } finally {
      setOtpLoading(false);
    }
  }, [canManageOtpSettings, toast, isAr]);

  useEffect(() => {
    loadList(offset);
  }, [typeFilter, trustFilter, channelFilter, offset, loadList]);

  useEffect(() => {
    if (subTab === 'otp') {
      loadOtpSettings();
    }
  }, [subTab, loadOtpSettings]);

  const openDetail = (rx: PrescriptionRecord, startEditing = false) => {
    setActiveRx(rx);
    setEditMode(startEditing);
    setSignedImgUrl('');
  };

  const extractUploadId = (url: string | null): string => {
    if (!url) return '';
    const m = url.match(/\/api\/v1\/media\/prescriptions\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  };

  const handleLoadSignedImage = async (rx: PrescriptionRecord) => {
    const uploadId = extractUploadId(rx.prescription_image_url);
    if (!uploadId) return;
    setImgBusy(true);
    try {
      const res = await api.adminIssueRxLink(uploadId, csrfToken);
      setSignedImgUrl(res.url);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to issue signed link', 'error');
    } finally {
      setImgBusy(false);
    }
  };

  const handleSaveRxEdit = async (draft: PrescriptionDraft, imageFile: File | null) => {
    if (!activeRx) return;
    setSaving(true);
    try {
      const res = await api.adminUpdatePrescription(activeRx.id, draft, csrfToken);
      let updated = res.prescription;
      if (imageFile) {
        const imgRes = await api.uploadPrescriptionImage(activeRx.id, imageFile, null, csrfToken);
        updated = {
          ...updated,
          prescription_image_url: imgRes.prescription_image_url,
          prescription_image_signed_url: imgRes.prescription_image_signed_url || imgRes.signedUrl,
        };
      }
      setActiveRx(updated);
      setEditMode(false);
      toast(isAr ? 'تم تحديث الكشف الطبي.' : 'Prescription updated.', 'success');
      await loadList(offset);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTrustChange = async (rx: PrescriptionRecord, nextStatus: TrustStatus) => {
    try {
      const res = await api.adminUpdatePrescription(rx.id, { customer_trust_status: nextStatus }, csrfToken);
      if (activeRx?.id === rx.id) setActiveRx(res.prescription);
      toast(isAr ? 'تم تحديث حالة الثقة.' : 'Trust status updated.', 'success');
      await loadList(offset);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Status update failed', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.adminDeletePrescription(id, csrfToken);
      setConfirmDeleteId(null);
      if (activeRx?.id === id) setActiveRx(null);
      toast(isAr ? 'تم حذف الكشف.' : 'Prescription deleted.', 'success');
      await loadList(offset);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleSaveOtp = async () => {
    if (!otpDraft) return;
    setOtpSaving(true);
    try {
      const res = await api.adminUpdateOtpChannels(otpDraft, csrfToken);
      setOtpData(res);
      setOtpDraft({ ...res.config });
      toast(isAr ? 'تم حفظ إعدادات قنوات التحقق.' : 'OTP channel settings saved.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setOtpSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display flex items-center gap-2 text-2xl font-medium text-[#141412]">
            <Glasses className="h-5 w-5" />
            <span>{isAr ? 'كشوف النظارات والعدسات' : 'Prescriptions (Eye Rx)'}</span>
          </h2>
          <p className="text-xs text-[#7D766D]">
            {isAr
              ? 'مراجعة الوصفات الطبية، حالات موثوقية العملاء، وإعدادات قنوات التحقق OTP.'
              : 'Review customer prescriptions, trust status, and multi-channel OTP settings.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`rounded-md px-3.5 py-2 text-xs font-medium ${
              subTab === 'list' ? 'bg-[#141412] text-[#FFFFFF]' : 'border border-[#E2DDD5] bg-[#FFFFFF] text-[#5E5952]'
            }`}
          >
            {isAr ? `الوصفات (${total})` : `Prescriptions (${total})`}
          </button>
          {canManageOtpSettings && (
            <button
              type="button"
              onClick={() => setSubTab('otp')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ${
                subTab === 'otp' ? 'bg-[#141412] text-[#FFFFFF]' : 'border border-[#E2DDD5] bg-[#FFFFFF] text-[#5E5952]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{isAr ? 'إعدادات التحقق (OTP)' : 'OTP Settings'}</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'list' ? (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setOffset(0);
                loadList(0);
              }}
              className="flex flex-1 min-w-[200px] items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-[#7D766D]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={isAr ? 'بحث بالاسم أو الهاتف أو البريد...' : 'Search name, phone, or email...'}
                  className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] py-1.5 ps-8 pe-3 text-xs"
                />
              </div>
              <button type="submit" className="rounded-md bg-[#141412] px-3 py-1.5 text-xs text-[#FFFFFF]">
                {isAr ? 'بحث' : 'Search'}
              </button>
            </form>

            <select
              value={typeFilter}
              onChange={(e) => {
                setOffset(0);
                setTypeFilter(e.target.value);
              }}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-2.5 py-1.5 text-xs"
            >
              <option value="">{isAr ? 'كل الأنواع' : 'All Types'}</option>
              <option value="glasses">{isAr ? 'نظارة طبية' : 'Glasses'}</option>
              <option value="contacts">{isAr ? 'عدسات لاصقة' : 'Contacts'}</option>
            </select>

            <select
              value={trustFilter}
              onChange={(e) => {
                setOffset(0);
                setTrustFilter(e.target.value);
              }}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-2.5 py-1.5 text-xs"
            >
              <option value="">{isAr ? 'كل حالات الثقة' : 'All Trust'}</option>
              <option value="trusted">{isAr ? 'موثوق' : 'Trusted'}</option>
              <option value="new">{isAr ? 'جديد' : 'New'}</option>
              <option value="blocked">{isAr ? 'محظور' : 'Blocked'}</option>
            </select>

            <select
              value={channelFilter}
              onChange={(e) => {
                setOffset(0);
                setChannelFilter(e.target.value);
              }}
              className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-2.5 py-1.5 text-xs"
            >
              <option value="">{isAr ? 'كل القنوات' : 'All Channels'}</option>
              <option value="telegram">Telegram</option>
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="sms">SMS</option>
              <option value="session">Admin</option>
            </select>

            <button
              type="button"
              onClick={() => loadList(offset)}
              className="rounded-md border border-[#E2DDD5] p-1.5 hover:bg-[#F7F5F2]"
              title={isAr ? 'تحديث' : 'Refresh'}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                <tr>
                  <th className="px-4 py-3 text-start">{isAr ? 'العميل' : 'Customer'}</th>
                  <th className="px-4 py-3 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                  <th className="px-4 py-3 text-start">{isAr ? 'النوع' : 'Type'}</th>
                  <th className="px-4 py-3 text-start">{isAr ? 'الثقة' : 'Trust'}</th>
                  <th className="px-4 py-3 text-start">{isAr ? 'التحقق' : 'Verified'}</th>
                  <th className="px-4 py-3 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                  <th className="px-4 py-3 text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#7D766D]">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[#7D766D]">
                      {isAr ? 'لا توجد كشوف نظارات مطابقة.' : 'No matching prescriptions found.'}
                    </td>
                  </tr>
                ) : (
                  items.map((rx) => {
                    const trust = TRUST_BADGE[rx.customer_trust_status] || TRUST_BADGE.new;
                    return (
                      <tr key={rx.id} className="hover:bg-[#FAF9F7]">
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#141412]">{rx.customer_name}</p>
                          {rx.customer_email && <p className="text-[11px] text-[#7D766D]" dir="ltr">{rx.customer_email}</p>}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums" dir="ltr">{rx.customer_phone}</td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-[#F7F5F2] px-2 py-0.5 text-[11px]">
                            {rx.prescription_type === 'contacts'
                              ? isAr
                                ? 'عدسات'
                                : 'Contacts'
                              : isAr
                              ? 'نظارة'
                              : 'Glasses'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${trust.cls}`}>
                            {rx.customer_trust_status === 'trusted' ? (
                              <ShieldCheck className="h-3 w-3" />
                            ) : rx.customer_trust_status === 'blocked' ? (
                              <ShieldAlert className="h-3 w-3" />
                            ) : null}
                            {isAr ? trust.ar : trust.en}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {rx.is_verified > 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              {rx.verification_channel || 'otp'}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#7D766D]">{isAr ? 'غير محقق' : 'Unverified'}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#7D766D]">
                          {new Date(rx.created_at).toLocaleDateString(isAr ? 'ar-EG' : 'en-GB')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openDetail(rx, false)}
                              className="rounded border border-[#E2DDD5] p-1.5 hover:bg-[#EFECE6]"
                              title={isAr ? 'عرض' : 'View'}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openDetail(rx, true)}
                                  className="rounded border border-[#E2DDD5] p-1.5 hover:bg-[#EFECE6]"
                                  title={isAr ? 'تعديل' : 'Edit'}
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                {confirmDeleteId === rx.id ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(rx.id)}
                                    className="rounded bg-[#8B3A2E] px-2 py-1 text-[10px] font-medium text-white"
                                  >
                                    {isAr ? 'تأكيد' : 'Confirm'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(rx.id)}
                                    className="rounded border border-[#E2DDD5] p-1.5 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                                    title={isAr ? 'حذف' : 'Delete'}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {total > limit && (
            <div className="flex items-center justify-between text-xs text-[#5E5952]">
              <span>
                {offset + 1}–{Math.min(offset + limit, total)} / {total}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                  className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-1 disabled:opacity-40"
                >
                  {isAr ? 'السابق' : 'Prev'}
                </button>
                <button
                  type="button"
                  disabled={offset + limit >= total}
                  onClick={() => setOffset(offset + limit)}
                  className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-1 disabled:opacity-40"
                >
                  {isAr ? 'التالي' : 'Next'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* OTP SETTINGS SUB-TAB */
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-6 space-y-5">
          {otpLoading || !otpData || !otpDraft ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#7D766D]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{isAr ? 'جاري تحميل إعدادات القنوات...' : 'Loading channel settings...'}</span>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-[#E2DDD5] bg-[#F7F5F2] p-3.5 text-xs text-[#5E5952]">
                {isAr
                  ? 'لا يتم عرض أو تخزين أي مفاتيح سرية هنا. حالة التهيئة تعكس وجود المتغيرات السرية في بيئة Cloudflare Worker فقط.'
                  : 'Secret values are never displayed or stored here. Configuration status reflects only whether secrets exist in the Worker environment.'}
              </div>

              <div className="space-y-3">
                {CHANNEL_ROWS.map((row) => {
                  const Icon = row.icon;
                  const isConfigured = otpData.configured[row.id];
                  const isEnabled = otpDraft[row.id];
                  return (
                    <div
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#E2DDD5] p-4"
                    >
                      <div className="flex items-start gap-3">
                        <Icon className="mt-0.5 h-4 w-4 text-[#141412]" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#141412]">{isAr ? row.labelAr : row.labelEn}</p>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isConfigured
                                  ? 'bg-emerald-600/15 text-emerald-700'
                                  : 'bg-[#FBF1EF] text-[#8B3A2E]'
                              }`}
                            >
                              {isConfigured
                                ? isAr
                                  ? 'مُهيأ عبر الأسرار'
                                  : 'Configured'
                                : isAr
                                ? 'غير مُهيأ'
                                : 'Not Configured'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#7D766D]">{isAr ? row.descAr : row.descEn}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex cursor-pointer items-center gap-1.5">
                          <input
                            type="radio"
                            name="defaultOtpChannel"
                            checked={otpDraft.defaultChannel === row.id}
                            onChange={() => setOtpDraft((prev) => (prev ? { ...prev, defaultChannel: row.id } : prev))}
                            className="accent-[#141412]"
                          />
                          <span>{isAr ? 'افتراضي' : 'Default'}</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-1.5 font-medium">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={(e) =>
                              setOtpDraft((prev) => (prev ? { ...prev, [row.id]: e.target.checked } : prev))
                            }
                            className="h-4 w-4 accent-[#141412]"
                          />
                          <span>{isEnabled ? (isAr ? 'مفعّل' : 'Enabled') : isAr ? 'معطّل' : 'Disabled'}</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFECE6] pt-4 text-xs">
                <span className="text-[#5E5952]">
                  {isAr ? 'المصادقة الثنائية للمشرفين (TOTP):' : 'Admin Staff 2FA (TOTP):'}{' '}
                  <strong>
                    {otpData.admin2faGlobalEnabled
                      ? isAr
                        ? 'مفعّلة عالمياً (ADMIN_2FA_ENABLED=true)'
                        : 'Enforced globally (ADMIN_2FA_ENABLED=true)'
                      : isAr
                      ? 'اختيارية لكل مشرف من "أمان الحساب"'
                      : 'Optional per staff member in Account Security'}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={otpSaving}
                  onClick={handleSaveOtp}
                  className="inline-flex items-center gap-2 rounded-md bg-[#141412] px-5 py-2.5 text-xs font-semibold text-[#FFFFFF] disabled:opacity-50"
                >
                  {otpSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{isAr ? 'حفظ إعدادات القنوات' : 'Save Channel Settings'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Detail / Edit Modal */}
      {activeRx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141412]/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-[#F7F5F2] p-6 text-xs space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2DDD5] pb-3">
              <div>
                <h3 className="font-display text-2xl text-[#141412]">{activeRx.customer_name}</h3>
                <p className="mt-0.5 font-mono text-[#7D766D]" dir="ltr">
                  {activeRx.customer_phone} {activeRx.customer_email ? `• ${activeRx.customer_email}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setActiveRx(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            {editMode && canEdit ? (
              <div className="rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4">
                <PrescriptionForm
                  locale={locale}
                  initial={activeRx}
                  trustStatus={activeRx.customer_trust_status}
                  csrfToken={csrfToken}
                  isAdmin
                  submitting={saving}
                  onSubmit={handleSaveRxEdit}
                  onCancel={() => setEditMode(false)}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4">
                  <PrescriptionSummary
                    rx={activeRx as unknown as Partial<PrescriptionRecord> & Record<string, unknown>}
                    locale={locale}
                  />
                </div>

                {/* Metadata */}
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-2">
                  <p><strong>{isAr ? 'طريقة الدفع المفضلة:' : 'Preferred Payment:'}</strong> {activeRx.preferred_payment_method || '—'}</p>
                  <p><strong>{isAr ? 'قناة التحقق:' : 'Verification Channel:'}</strong> {activeRx.verification_channel || '—'}</p>
                  {activeRx.last_eye_exam_date && (
                    <p><strong>{isAr ? 'تاريخ آخر كشف:' : 'Last Exam:'}</strong> {activeRx.last_eye_exam_date}</p>
                  )}
                  {activeRx.doctor_name && (
                    <p><strong>{isAr ? 'الطبيب:' : 'Doctor:'}</strong> {activeRx.doctor_name}</p>
                  )}
                  {activeRx.clinic_name && (
                    <p><strong>{isAr ? 'العيادة:' : 'Clinic:'}</strong> {activeRx.clinic_name}</p>
                  )}
                  {activeRx.doctor_notes && (
                    <p className="sm:col-span-2"><strong>{isAr ? 'ملاحظات الطبيب:' : 'Doctor Notes:'}</strong> {activeRx.doctor_notes}</p>
                  )}
                  {activeRx.notes && (
                    <p className="sm:col-span-2"><strong>{isAr ? 'ملاحظات العميل:' : 'Customer Notes:'}</strong> {activeRx.notes}</p>
                  )}
                </div>

                {/* Signed Image Preview */}
                {activeRx.prescription_image_url && (
                  <div className="rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4 space-y-2">
                    <p className="font-semibold text-[#141412]">{isAr ? 'صورة الكشف المرفقة' : 'Attached Prescription Image'}</p>
                    <RxImagePreview
                      locale={locale}
                      src={signedImgUrl || activeRx.prescription_image_signed_url}
                      rawUrl={activeRx.prescription_image_url}
                      prescriptionId={activeRx.id}
                      isAdmin
                      csrfToken={csrfToken}
                      alt={isAr ? `صورة كشف ${activeRx.customer_name}` : `${activeRx.customer_name} prescription`}
                      onUrlRefreshed={(nextUrl) => setSignedImgUrl(nextUrl)}
                    />
                    {!signedImgUrl && !activeRx.prescription_image_signed_url && (
                      <button
                        type="button"
                        disabled={imgBusy}
                        onClick={() => handleLoadSignedImage(activeRx)}
                        className="rounded border border-[#141412] px-3 py-1.5 font-medium hover:bg-[#EFECE6]"
                      >
                        {imgBusy
                          ? '...'
                          : isAr
                          ? 'توليد رابط مؤقت آمن (10 دقائق)'
                          : 'Generate 10-min signed link'}
                      </button>
                    )}
                  </div>
                )}

                {/* Trust Toggle + Actions */}
                {canEdit && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DDD5] pt-4">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#5E5952]">{isAr ? 'حالة ثقة العميل:' : 'Customer Trust:'}</span>
                      <select
                        value={activeRx.customer_trust_status}
                        onChange={(e) => handleTrustChange(activeRx, e.target.value as TrustStatus)}
                        className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                      >
                        <option value="trusted">{isAr ? 'عميل موثوق' : 'Trusted'}</option>
                        <option value="new">{isAr ? 'جديد' : 'New'}</option>
                        <option value="blocked">{isAr ? 'محظور' : 'Blocked'}</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditMode(true)}
                        className="inline-flex items-center gap-1.5 rounded bg-[#141412] px-4 py-2 font-medium text-[#FFFFFF]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>{isAr ? 'تعديل البيانات' : 'Edit'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
