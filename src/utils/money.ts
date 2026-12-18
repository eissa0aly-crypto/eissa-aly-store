import type { Locale } from '../types/store';

/**
 * Formats integer EGP piastres (100 = 1.00 EGP) without floating-point arithmetic drift.
 */
export function formatEGP(piastres: number, locale: Locale = 'en', showDecimals = false): string {
  const safe = Math.round(Number.isFinite(piastres) ? piastres : 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;

  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const numStr =
    showDecimals || rem !== 0 ? `${grouped}.${String(rem).padStart(2, '0')}` : grouped;
  const prefix = negative ? '-' : '';
  return locale === 'ar' ? `${prefix}${numStr} ج.م` : `${prefix}EGP ${numStr}`;
}

/**
 * Converts a user-entered EGP string (e.g. "1250.50") to exact integer piastres without float drift.
 */
export function parseEgpToPiastres(input: string | number): number {
  const cleaned = String(input ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const [wholePart = '0', fracPart = ''] = cleaned.split('.');
  const whole = parseInt(wholePart || '0', 10);
  const fracStr = (fracPart + '00').slice(0, 2);
  const frac = parseInt(fracStr || '0', 10);
  if (!Number.isFinite(whole) || !Number.isFinite(frac)) return 0;
  return Math.max(0, whole * 100 + frac);
}

/**
 * Formats integer piastres as a plain EGP input string (e.g. 125050 -> "1250.50").
 */
export function piastresToEgpInput(piastres: number | null | undefined): string {
  if (piastres === null || piastres === undefined || !Number.isFinite(piastres)) return '';
  const abs = Math.max(0, Math.round(piastres));
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

/**
 * Formats an indicative secondary currency amount strictly for visual reference.
 * Checkout and invoices are always charged in EGP.
 */
export function formatIndicativeCurrency(
  piastres: number,
  egpPerUnit: number,
  currencyCode: 'USD' | 'EUR' | 'SAR' | 'AED',
  locale: Locale = 'en'
): string {
  if (!Number.isFinite(egpPerUnit) || egpPerUnit <= 0) return '';
  const approx = Math.round((piastres / 100 / egpPerUnit) * 100) / 100;
  const formatted = approx.toFixed(0);
  return locale === 'ar'
    ? `≈ ${formatted} ${currencyCode} (تقديري)`
    : `≈ ${currencyCode} ${formatted} (indicative)`;
}
