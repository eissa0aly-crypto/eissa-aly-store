import { useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import type { Brand } from '../types/store';

const FALLBACK_MARQUEE: Array<Pick<Brand, 'slug' | 'name_en' | 'name_ar' | 'brand_type'>> = [
  { slug: 'eissa-aly', name_en: 'EISSA ALY', name_ar: 'عيسي علي', brand_type: 'private_label' },
  { slug: 'ray-ban', name_en: 'RAY-BAN', name_ar: 'راي بان', brand_type: 'international' },
  { slug: 'oakley', name_en: 'OAKLEY', name_ar: 'أوكلي', brand_type: 'international' },
  { slug: 'prada', name_en: 'PRADA', name_ar: 'برادا', brand_type: 'international' },
  { slug: 'gucci', name_en: 'GUCCI', name_ar: 'غوتشي', brand_type: 'international' },
  { slug: 'versace', name_en: 'VERSACE', name_ar: 'فيرساتشي', brand_type: 'international' },
  { slug: 'tom-ford', name_en: 'TOM FORD', name_ar: 'توم فورد', brand_type: 'international' },
  { slug: 'carrera', name_en: 'CARRERA', name_ar: 'كاريرا', brand_type: 'international' },
  { slug: 'persol', name_en: 'PERSOL', name_ar: 'بيرسول', brand_type: 'international' },
  { slug: 'armani', name_en: 'ARMANI', name_ar: 'أرماني', brand_type: 'international' },
  { slug: 'burberry', name_en: 'BURBERRY', name_ar: 'بربري', brand_type: 'international' },
  { slug: 'michael-kors', name_en: 'MICHAEL KORS', name_ar: 'مايكل كورس', brand_type: 'international' },
  { slug: 'dolce-gabbana', name_en: 'DOLCE & GABBANA', name_ar: 'دولتشي آند غابانا', brand_type: 'international' },
  { slug: 'police', name_en: 'POLICE', name_ar: 'بوليس', brand_type: 'international' },
  { slug: 'vogue-eyewear', name_en: 'VOGUE EYEWEAR', name_ar: 'فوغ آي وير', brand_type: 'international' },
  { slug: 'moscot', name_en: 'MOSCOT', name_ar: 'موسكوت', brand_type: 'international' },
  { slug: 'gentle-monster', name_en: 'GENTLE MONSTER', name_ar: 'جنتل مونستر', brand_type: 'international' },
];

export function BrandMarquee() {
  const { brands, locale, navigate, t } = useStore();

  const sequence = useMemo(() => {
    const activeMarquee = brands.filter((b) => b.is_active && b.show_in_marquee);
    const source = activeMarquee.length > 0 ? activeMarquee : FALLBACK_MARQUEE;
    // Guarantee EISSA ALY is strictly FIRST in every repeated sequence
    const eissa = source.find((b) => b.slug === 'eissa-aly') ?? FALLBACK_MARQUEE[0];
    const others = source.filter((b) => b.slug !== 'eissa-aly');
    return [eissa, ...others];
  }, [brands]);

  const renderGroup = (keyPrefix: string) => (
    <div className="flex shrink-0 items-center" aria-hidden={keyPrefix === 'dup'}>
      {sequence.map((brand) => {
        const isHouse = brand.slug === 'eissa-aly' || brand.brand_type === 'private_label';
        const displayName = locale === 'ar' ? (isHouse ? 'EISSA ALY · عيسي علي' : brand.name_en) : brand.name_en;
        return (
          <button
            key={`${keyPrefix}-${brand.slug}`}
            type="button"
            onClick={() => navigate(`/brands/${brand.slug}`)}
            className="group flex shrink-0 items-center gap-8 px-6 sm:px-8 py-4 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-primary)]"
          >
            <span
              className={
                isHouse
                  ? 'font-display text-lg sm:text-xl font-semibold tracking-[0.18em] text-[var(--color-text)] border-b border-[var(--color-primary)] pb-0.5 whitespace-nowrap glow-text'
                  : 'text-[13px] sm:text-sm font-medium tracking-[0.22em] text-[var(--color-text-muted)] group-hover:text-[var(--color-primary)] transition-colors whitespace-nowrap'
              }
            >
              {displayName}
            </span>
            <span className="h-1 w-1 rounded-full bg-[var(--color-border)]" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );

  return (
    <section
      aria-label={t.marquee.label}
      className="ea-marquee-wrapper relative w-full overflow-hidden border-y border-[var(--color-border)] bg-[var(--color-surface)]"
    >
      <div className="ea-marquee-track">
        {renderGroup('main')}
        {renderGroup('dup')}
      </div>
    </section>
  );
}
