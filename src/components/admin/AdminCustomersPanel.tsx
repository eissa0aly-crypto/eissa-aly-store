import { useCallback, useEffect, useState } from 'react';
import { Save, Search, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import type { TrustStatus } from '../../types/prescriptions';
import type { Locale } from '../../types/store';
import { formatEGP } from '../../utils/money';

interface CustomerRow {
  id: number;
  full_name: string;
  phone: string;
  email: string;
  notes: string;
  trust_status?: TrustStatus;
  orders_count: number;
  total_spent_piastres: number;
  created_at: string;
}

interface SubscriberRow {
  id: number;
  email: string;
  locale: string;
  created_at: string;
}

export function AdminCustomersPanel({
  locale,
  csrfToken,
  canManageNewsletter,
  toast,
}: {
  locale: Locale;
  csrfToken: string | null;
  canManageNewsletter: boolean;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const isAr = locale === 'ar';
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [query, setQuery] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [confirmDelSub, setConfirmDelSub] = useState<number | null>(null);

  const load = useCallback(
    async (q = '') => {
      try {
        const res = await api.adminGetCustomers(q);
        setCustomers(res.customers);
        const notes: Record<number, string> = {};
        for (const c of res.customers) notes[c.id] = c.notes || '';
        setNoteDrafts(notes);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to load customers', 'error');
      }
      if (canManageNewsletter) {
        try {
          const nRes = await api.adminGetNewsletter();
          setSubscribers(nRes.subscribers);
        } catch {
          // Optional permission
        }
      }
    },
    [canManageNewsletter, toast]
  );

  useEffect(() => {
    load('');
  }, [load]);

  const handleSaveNote = async (id: number) => {
    try {
      await api.adminUpdateCustomerNotes(id, noteDrafts[id] || '', csrfToken);
      toast(isAr ? 'تم حفظ ملاحظة العميل.' : 'Customer note saved.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleTrustChange = async (id: number, status: TrustStatus) => {
    try {
      await api.adminUpdateCustomerTrust(id, status, csrfToken);
      setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, trust_status: status } : c)));
      toast(isAr ? 'تم تحديث حالة الثقة.' : 'Trust status updated.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Trust update failed', 'error');
    }
  };

  const handleDeleteSub = async (id: number) => {
    try {
      await api.adminDeleteSubscriber(id, csrfToken);
      setConfirmDelSub(null);
      toast(isAr ? 'تم حذف المشترك.' : 'Subscriber removed.', 'success');
      await load(query);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-medium text-[#141412]">
          {isAr ? 'العملاء والنشرة البريدية' : 'Customers & Newsletter'}
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(query);
          }}
          className="flex items-center gap-2"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-[#7D766D]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isAr ? 'بحث بالاسم أو الهاتف...' : 'Search name or phone...'}
              className="rounded-md border border-[#E2DDD5] bg-[#FFFFFF] py-1.5 ps-8 pe-3 text-xs"
            />
          </div>
          <button type="submit" className="rounded-md bg-[#141412] px-3 py-1.5 text-xs text-[#FFFFFF]">
            {isAr ? 'بحث' : 'Search'}
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
            <tr>
              <th className="px-4 py-3 text-start">{isAr ? 'العميل' : 'Customer'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'الطلبات' : 'Orders'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'إجمالي الإنفاق' : 'Total Spent'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'حالة الثقة' : 'Trust'}</th>
              <th className="px-4 py-3 text-start">{isAr ? 'ملاحظات داخلية' : 'Internal Notes'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE6]">
            {customers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#7D766D]">
                  {isAr ? 'لا يوجد عملاء مسجلون.' : 'No customers found.'}
                </td>
              </tr>
            ) : (
              customers.map((c) => {
                const trust: TrustStatus = c.trust_status || 'new';
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#141412]">{c.full_name}</p>
                      {c.email && <p className="text-[11px] text-[#7D766D]">{c.email}</p>}
                    </td>
                    <td className="px-4 py-3 tabular-nums" dir="ltr">{c.phone}</td>
                    <td className="px-4 py-3 tabular-nums">{c.orders_count}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums">
                      {formatEGP(Number(c.total_spent_piastres || 0), locale)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        {trust === 'trusted' ? (
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                        ) : trust === 'blocked' ? (
                          <ShieldAlert className="h-3.5 w-3.5 text-[#8B3A2E]" />
                        ) : null}
                        <select
                          value={trust}
                          onChange={(e) => handleTrustChange(c.id, e.target.value as TrustStatus)}
                          className="rounded border border-[#E2DDD5] bg-[#F7F5F2] px-2 py-1 text-[11px]"
                        >
                          <option value="trusted">{isAr ? 'موثوق' : 'Trusted'}</option>
                          <option value="new">{isAr ? 'جديد' : 'New'}</option>
                          <option value="blocked">{isAr ? 'محظور' : 'Blocked'}</option>
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          value={noteDrafts[c.id] ?? ''}
                          onChange={(e) => setNoteDrafts((p) => ({ ...p, [c.id]: e.target.value }))}
                          placeholder={isAr ? 'أضف ملاحظة...' : 'Add note...'}
                          className="w-full min-w-[160px] rounded border border-[#E2DDD5] bg-[#F7F5F2] px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveNote(c.id)}
                          className="rounded border border-[#E2DDD5] p-1.5 hover:bg-[#EFECE6]"
                          title={isAr ? 'حفظ' : 'Save'}
                        >
                          <Save className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {canManageNewsletter && (
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? 'مشتركو النشرة البريدية' : 'Newsletter Subscribers'} ({subscribers.length})
          </h3>
          {subscribers.length === 0 ? (
            <p className="mt-3 text-xs text-[#7D766D]">{isAr ? 'لا يوجد مشتركون بعد.' : 'No subscribers yet.'}</p>
          ) : (
            <ul className="mt-3 divide-y divide-[#EFECE6] text-xs">
              {subscribers.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <span className="font-medium text-[#141412]">{s.email}</span>
                    <span className="ms-2 rounded bg-[#F7F5F2] px-1.5 py-0.5 text-[10px] uppercase text-[#5E5952]">
                      {s.locale}
                    </span>
                  </div>
                  {confirmDelSub === s.id ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteSub(s.id)}
                      className="rounded bg-[#8B3A2E] px-2 py-1 text-[11px] text-[#FFFFFF]"
                    >
                      {isAr ? 'تأكيد' : 'Confirm'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelSub(s.id)}
                      className="rounded p-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
