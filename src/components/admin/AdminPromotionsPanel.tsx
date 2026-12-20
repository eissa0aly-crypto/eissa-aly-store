import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale } from '../../types/store';
import { formatEGP } from '../../utils/money';

interface PromotionRow {
  id: number;
  code: string;
  title_en: string;
  title_ar: string;
  discount_type: 'percent' | 'fixed_piastres';
  discount_value: number;
  min_subtotal_piastres: number;
  max_uses: number | null;
  used_count: number;
  max_uses_per_customer: number | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

export function AdminPromotionsPanel({
  locale,
  csrfToken,
  toast,
}: {
  locale: Locale;
  csrfToken: string | null;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isAr = locale === 'ar';
  const [items, setItems] = useState<PromotionRow[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const [code, setCode] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed_piastres'>('percent');
  const [discountValEgpOrPct, setDiscountValEgpOrPct] = useState('10');
  const [minSubEgp, setMinSubEgp] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [maxPerCust, setMaxPerCust] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [isActive, setIsActive] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.adminGetPromotions();
      setItems(res.promotions);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load promotions', 'error');
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setTitleEn('');
    setTitleAr('');
    setDiscountType('percent');
    setDiscountValEgpOrPct('10');
    setMinSubEgp('0');
    setMaxUses('');
    setMaxPerCust('');
    setStartsAt('');
    setEndsAt('');
    setIsActive(true);
  };

  const handleEdit = (p: PromotionRow) => {
    setEditingId(p.id);
    setCode(p.code);
    setTitleEn(p.title_en);
    setTitleAr(p.title_ar);
    setDiscountType(p.discount_type);
    setDiscountValEgpOrPct(
      p.discount_type === 'fixed_piastres' ? String(p.discount_value / 100) : String(p.discount_value)
    );
    setMinSubEgp(String((p.min_subtotal_piastres || 0) / 100));
    setMaxUses(p.max_uses ? String(p.max_uses) : '');
    setMaxPerCust(p.max_uses_per_customer ? String(p.max_uses_per_customer) : '');
    setStartsAt(p.starts_at ? p.starts_at.slice(0, 10) : '');
    setEndsAt(p.ends_at ? p.ends_at.slice(0, 10) : '');
    setIsActive(p.is_active);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = parseFloat(discountValEgpOrPct);
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      toast(isAr ? 'أدخل قيمة خصم صالحة.' : 'Enter a valid discount value.', 'error');
      return;
    }
    const payload = {
      code: code.trim().toUpperCase(),
      title_en: titleEn.trim(),
      title_ar: titleAr.trim(),
      discount_type: discountType,
      discount_value: discountType === 'fixed_piastres' ? Math.round(numericVal * 100) : Math.round(numericVal),
      min_subtotal_piastres: Math.max(0, Math.round((parseFloat(minSubEgp) || 0) * 100)),
      max_uses: maxUses ? parseInt(maxUses, 10) : null,
      max_uses_per_customer: maxPerCust ? parseInt(maxPerCust, 10) : null,
      starts_at: startsAt || null,
      ends_at: endsAt || null,
      is_active: isActive,
    };
    try {
      if (editingId) {
        await api.adminUpdatePromotion(editingId, payload, csrfToken);
        toast(isAr ? 'تم تحديث الكوبون.' : 'Coupon updated.', 'success');
      } else {
        await api.adminCreatePromotion(payload, csrfToken);
        toast(isAr ? 'تم إضافة الكوبون.' : 'Coupon created.', 'success');
      }
      resetForm();
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.adminDeletePromotion(id, csrfToken);
      setConfirmDelete(null);
      toast(isAr ? 'تم حذف الكوبون.' : 'Coupon deleted.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="font-display text-2xl font-medium text-[#141412]">
        {isAr ? 'الكوبونات والعروض الترويجية' : 'Promotions & Coupons'}
      </h2>

      <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            required
            disabled={Boolean(editingId)}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={isAr ? 'كود الخصم (مثل: EISSA10)' : 'Code (e.g. EISSA10)'}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs uppercase disabled:opacity-60"
          />
          <input
            value={titleEn}
            onChange={(e) => setTitleEn(e.target.value)}
            placeholder="Title (EN)"
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <input
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
            placeholder="العنوان (عربي)"
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <select
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed_piastres')}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          >
            <option value="percent">{isAr ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
            <option value="fixed_piastres">{isAr ? 'مبلغ ثابت (EGP)' : 'Fixed Amount (EGP)'}</option>
          </select>
          <input
            required
            type="number"
            min="1"
            step="any"
            value={discountValEgpOrPct}
            onChange={(e) => setDiscountValEgpOrPct(e.target.value)}
            placeholder={discountType === 'percent' ? '%' : 'EGP'}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <input
            type="number"
            min="0"
            value={minSubEgp}
            onChange={(e) => setMinSubEgp(e.target.value)}
            placeholder={isAr ? 'الحد الأدنى للطلب (EGP)' : 'Min Subtotal (EGP)'}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <input
            type="number"
            min="1"
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
            placeholder={isAr ? 'أقصى عدد استخدامات' : 'Max Total Uses'}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <input
            type="number"
            min="1"
            value={maxPerCust}
            onChange={(e) => setMaxPerCust(e.target.value)}
            placeholder={isAr ? 'الحد لكل عميل' : 'Max Per Customer'}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            className="rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2 text-xs"
          />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-[#141412]" />
            <span>{isAr ? 'مفعّل' : 'Active'}</span>
          </label>
        </div>
        <div className="flex justify-end gap-2">
          {editingId && (
            <button type="button" onClick={resetForm} className="rounded-md border border-[#E2DDD5] px-4 py-2 text-xs">
              {isAr ? 'إلغاء التعديل' : 'Cancel'}
            </button>
          )}
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{editingId ? (isAr ? 'تحديث الكوبون' : 'Update Coupon') : isAr ? 'إضافة كوبون' : 'Add Coupon'}</span>
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
            <tr>
              <th className="px-4 py-3 text-start">{isAr ? 'الكود' : 'Code'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الخصم' : 'Discount'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الحد الأدنى' : 'Min Order'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الاستخدام' : 'Usage'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الصلاحية' : 'Dates'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'إجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE6]">
            {items.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3">
                  <p className="font-mono font-semibold text-[#141412]">{p.code}</p>
                  <p className="text-[11px] text-[#7D766D]">{isAr ? p.title_ar : p.title_en}</p>
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {p.discount_type === 'percent' ? `${p.discount_value}%` : formatEGP(p.discount_value, locale)}
                </td>
                <td className="px-4 py-3 tabular-nums">{formatEGP(p.min_subtotal_piastres || 0, locale)}</td>
                <td className="px-4 py-3 tabular-nums">
                  {p.used_count} / {p.max_uses ?? '∞'}
                </td>
                <td className="px-4 py-3 text-[11px] text-[#5E5952]">
                  {p.starts_at ? p.starts_at.slice(0, 10) : '—'} → {p.ends_at ? p.ends_at.slice(0, 10) : '—'}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleEdit(p)}
                      className="rounded border border-[#E2DDD5] px-2.5 py-1 text-[11px] hover:bg-[#EFECE6]"
                    >
                      {isAr ? 'تعديل' : 'Edit'}
                    </button>
                    {confirmDelete === p.id ? (
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        className="rounded bg-[#8B3A2E] px-2 py-1 text-[11px] text-[#FFFFFF]"
                      >
                        {isAr ? 'تأكيد' : 'Confirm'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(p.id)}
                        className="rounded border border-[#E2DDD5] p-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
