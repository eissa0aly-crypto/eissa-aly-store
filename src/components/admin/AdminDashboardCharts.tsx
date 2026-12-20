import { useEffect, useState } from 'react';
import { BarChart3, TrendingUp, Users } from 'lucide-react';
import { api } from '../../services/api';
import type { Locale } from '../../types/store';
import { formatEGP } from '../../utils/money';

interface PeriodRow {
  period: string;
  orders_count: number;
  revenue_piastres: number;
}

interface AnalyticsData {
  daily: PeriodRow[];
  weekly: PeriodRow[];
  monthly: PeriodRow[];
  topProducts: Array<{
    product_id: number;
    product_name_en: string;
    product_name_ar: string;
    units_sold: number;
    revenue_piastres: number;
  }>;
  orderBreakdown: Array<{ status: string; count: number }>;
  totalCustomers: number;
}

export function AdminDashboardCharts({ locale }: { locale: Locale }) {
  const isAr = locale === 'ar';
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .adminDashboardAnalytics()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load analytics');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 text-xs text-[#8B3A2E]">
        {error}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-6 text-xs text-[#5E5952]">
        {isAr ? 'جاري تحميل التحليلات...' : 'Loading analytics...'}
      </div>
    );
  }

  const series = range === 'daily' ? data.daily : range === 'weekly' ? data.weekly : data.monthly;
  const maxRev = Math.max(1, ...series.map((s) => Number(s.revenue_piastres || 0)));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#8D7242]" />
              <h3 className="text-sm font-semibold text-[#141412]">
                {isAr ? 'الإيرادات والطلبات (EGP)' : 'Revenue & Orders (EGP)'}
              </h3>
            </div>
            <div className="inline-flex rounded-md border border-[#E2DDD5] bg-[#F7F5F2] p-0.5 text-xs">
              {(['daily', 'weekly', 'monthly'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    range === r ? 'bg-[#141412] text-[#FFFFFF]' : 'text-[#5E5952] hover:text-[#141412]'
                  }`}
                >
                  {r === 'daily'
                    ? isAr
                      ? 'يومي'
                      : 'Daily'
                    : r === 'weekly'
                      ? isAr
                        ? 'أسبوعي'
                        : 'Weekly'
                      : isAr
                        ? 'شهري'
                        : 'Monthly'}
                </button>
              ))}
            </div>
          </div>

          {series.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#7D766D]">
              {isAr ? 'لا توجد طلبات مسجلة في هذه الفترة بعد.' : 'No orders recorded in this period yet.'}
            </p>
          ) : (
            <div className="mt-5 flex h-48 items-end gap-2 overflow-x-auto pb-2">
              {series.map((row) => {
                const rev = Number(row.revenue_piastres || 0);
                const pct = Math.max(4, Math.round((rev / maxRev) * 100));
                return (
                  <div key={row.period} className="group flex min-w-[42px] flex-1 flex-col items-center justify-end gap-1.5">
                    <span className="text-[10px] tabular-nums text-[#5E5952] opacity-0 transition-opacity group-hover:opacity-100">
                      {row.orders_count}
                    </span>
                    <div
                      title={`${row.period}: ${formatEGP(rev, locale)} (${row.orders_count})`}
                      className="w-full max-w-[36px] rounded-t bg-[#141412] transition-all group-hover:bg-[#8D7242]"
                      style={{ height: `${pct}%` }}
                    />
                    <span className="w-full truncate text-center text-[10px] tabular-nums text-[#7D766D]">
                      {row.period.slice(-5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5E5952]">
                {isAr ? 'إجمالي العملاء' : 'Total Customers'}
              </span>
              <Users className="h-4 w-4 text-[#8D7242]" />
            </div>
            <p className="mt-2 font-display text-3xl font-medium tabular-nums text-[#141412]">
              {data.totalCustomers}
            </p>
          </div>

          <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5E5952]">
              {isAr ? 'توزيع حالات الطلبات' : 'Order Status Breakdown'}
            </h3>
            <ul className="mt-3 space-y-2 text-xs">
              {data.orderBreakdown.length === 0 ? (
                <li className="text-[#7D766D]">{isAr ? 'لا توجد بيانات' : 'No orders yet'}</li>
              ) : (
                data.orderBreakdown.map((b) => (
                  <li key={b.status} className="flex items-center justify-between">
                    <span className="uppercase text-[#4A4640]">{b.status}</span>
                    <span className="rounded bg-[#F7F5F2] px-2 py-0.5 font-semibold tabular-nums">
                      {b.count}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#8D7242]" />
          <h3 className="text-sm font-semibold text-[#141412]">
            {isAr ? 'الأكثر مبيعاً' : 'Top Selling Products'}
          </h3>
        </div>
        {data.topProducts.length === 0 ? (
          <p className="mt-4 text-xs text-[#7D766D]">
            {isAr ? 'لا توجد مبيعات مسجلة بعد.' : 'No product sales recorded yet.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-[#E2DDD5] text-[#5E5952]">
                <tr>
                  <th className="py-2 text-start font-medium">{isAr ? 'المنتج' : 'Product'}</th>
                  <th className="py-2 text-start font-medium">{isAr ? 'الكمية المباعة' : 'Units Sold'}</th>
                  <th className="py-2 text-start font-medium">{isAr ? 'الإيرادات' : 'Revenue'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {data.topProducts.map((p) => (
                  <tr key={`${p.product_id}-${p.product_name_en}`}>
                    <td className="py-2.5 font-medium text-[#141412]">
                      {isAr ? p.product_name_ar : p.product_name_en}
                    </td>
                    <td className="py-2.5 tabular-nums">{p.units_sold}</td>
                    <td className="py-2.5 font-semibold tabular-nums">
                      {formatEGP(Number(p.revenue_piastres || 0), locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
