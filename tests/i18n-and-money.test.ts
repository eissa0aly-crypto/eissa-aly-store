import { describe, expect, it } from 'vitest';
import { getTranslation } from '../src/i18n/dictionary';
import { formatEGP, formatIndicativeCurrency, parseEgpToPiastres, piastresToEgpInput } from '../src/utils/money';

describe('Exact integer EGP money utilities', () => {
  it('formats whole and fractional piastres without float drift', () => {
    expect(formatEGP(285000, 'en')).toBe('EGP 2,850');
    expect(formatEGP(285050, 'en')).toBe('EGP 2,850.50');
    expect(formatEGP(285000, 'ar')).toBe('2,850 ج.م');
    expect(formatEGP(100, 'en', true)).toBe('EGP 1.00');
  });

  it('parses EGP strings to exact integer piastres', () => {
    expect(parseEgpToPiastres('19.99')).toBe(1999);
    expect(parseEgpToPiastres('2850')).toBe(285000);
    expect(parseEgpToPiastres('1,250.5')).toBe(125050);
    expect(piastresToEgpInput(125050)).toBe('1250.50');
    expect(piastresToEgpInput(285000)).toBe('2850');
  });

  it('labels secondary currency display strictly indicative', () => {
    expect(formatIndicativeCurrency(500000, 50, 'USD', 'en')).toContain('indicative');
    expect(formatIndicativeCurrency(500000, 50, 'USD', 'ar')).toContain('تقديري');
  });
});

describe('Bilingual dictionary & brand identity parity', () => {
  it('contains English and Arabic translations referencing EISSA ALY and EGP', () => {
    const en = getTranslation('en');
    const ar = getTranslation('ar');
    expect(en.brand.name).toBe('EISSA ALY');
    expect(ar.brand.name).toBe('عيسي علي');
    expect(en.catalog.priceRange).toContain('EGP');
    expect(ar.catalog.priceRange).toContain('ج.م');
    expect(en.pages.termsTitle.length).toBeGreaterThan(0);
    expect(ar.pages.termsTitle.length).toBeGreaterThan(0);
    expect(en.rx.consentLabel.length).toBeGreaterThan(0);
    expect(ar.rx.consentLabel.length).toBeGreaterThan(0);
  });

  it('enforces explicit non-affiliation disclaimer in both languages', () => {
    const en = getTranslation('en');
    const ar = getTranslation('ar');
    expect(en.home.intlNote.toLowerCase()).toContain('no official authorization');
    expect(ar.home.intlNote).toContain('ولا توحي');
  });
});
