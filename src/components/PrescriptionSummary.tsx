import type { PrescriptionRecord } from '../types/prescriptions';

export function PrescriptionSummary({
  rx,
  locale,
}: {
  rx: Partial<PrescriptionRecord> & Record<string, unknown>;
  locale: 'ar' | 'en';
}) {
  const isAr = locale === 'ar';
  const rxType = String(rx.prescription_type || (rx.contact_lens_brand ? 'contacts' : 'glasses'));

  if (rxType === 'contacts') {
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        {rx.contact_lens_brand && (
          <p><strong className="opacity-70">{isAr ? 'الماركة:' : 'Brand:'}</strong> {String(rx.contact_lens_brand)}</p>
        )}
        {rx.contact_lens_type && (
          <p><strong className="opacity-70">{isAr ? 'النوع:' : 'Type:'}</strong> {String(rx.contact_lens_type)}</p>
        )}
        {rx.od_contact_power && (
          <p dir="ltr"><strong>OD:</strong> {String(rx.od_contact_power)}</p>
        )}
        {rx.os_contact_power && (
          <p dir="ltr"><strong>OS:</strong> {String(rx.os_contact_power)}</p>
        )}
        {rx.contact_lens_base_curve && (
          <p dir="ltr"><strong>BC:</strong> {String(rx.contact_lens_base_curve)}</p>
        )}
        {rx.contact_lens_diameter && (
          <p dir="ltr"><strong>DIA:</strong> {String(rx.contact_lens_diameter)}</p>
        )}
        {rx.contact_lens_quantity && (
          <p><strong className="opacity-70">{isAr ? 'الكمية:' : 'Qty:'}</strong> {String(rx.contact_lens_quantity)}</p>
        )}
      </div>
    );
  }

  // Handle both new flat fields (od_sphere) and legacy wizard fields (od.sph)
  const legacyOd = rx.od && typeof rx.od === 'object' ? (rx.od as Record<string, unknown>) : null;
  const legacyOs = rx.os && typeof rx.os === 'object' ? (rx.os as Record<string, unknown>) : null;

  const odSph = rx.od_sphere ?? legacyOd?.sph ?? '—';
  const odCyl = rx.od_cylinder ?? legacyOd?.cyl ?? '—';
  const odAxis = rx.od_axis ?? legacyOd?.axis ?? '—';
  const odAdd = rx.od_add ?? legacyOd?.add ?? '—';
  const odPd = rx.od_pd ?? '—';
  const osSph = rx.os_sphere ?? legacyOs?.sph ?? '—';
  const osCyl = rx.os_cylinder ?? legacyOs?.cyl ?? '—';
  const osAxis = rx.os_axis ?? legacyOs?.axis ?? '—';
  const osAdd = rx.os_add ?? legacyOs?.add ?? '—';
  const osPd = rx.os_pd ?? '—';
  const ipd = rx.ipd ?? rx.pd ?? '—';

  return (
    <div className="space-y-2 text-xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[360px] border-collapse font-mono text-[11px]">
          <thead>
            <tr className="border-b border-current/15 opacity-70">
              <th className="py-1 text-start">{isAr ? 'العين' : 'Eye'}</th>
              <th className="py-1 text-center">SPH</th>
              <th className="py-1 text-center">CYL</th>
              <th className="py-1 text-center">AXIS</th>
              <th className="py-1 text-center">ADD</th>
              <th className="py-1 text-center">PD</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-current/10">
              <td className="py-1 font-sans font-semibold">{isAr ? 'OD (يمنى)' : 'OD (R)'}</td>
              <td className="py-1 text-center" dir="ltr">{String(odSph || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(odCyl || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(odAxis || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(odAdd || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(odPd || '—')}</td>
            </tr>
            <tr>
              <td className="py-1 font-sans font-semibold">{isAr ? 'OS (يسرى)' : 'OS (L)'}</td>
              <td className="py-1 text-center" dir="ltr">{String(osSph || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(osCyl || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(osAxis || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(osAdd || '—')}</td>
              <td className="py-1 text-center" dir="ltr">{String(osPd || '—')}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {ipd && ipd !== '—' && (
        <p className="font-mono text-[11px]" dir="ltr"><strong>IPD:</strong> {String(ipd)}</p>
      )}
    </div>
  );
}
