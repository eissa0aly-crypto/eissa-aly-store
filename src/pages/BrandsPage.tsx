import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { STUDIO_IMAGES } from '../i18n/dictionary';
import { SafeImage } from '../components/SafeImage';
import { CatalogPage } from './CatalogPage';

export function BrandsDirectoryPage() {
  const { brands, locale, dir, t, navigate } = useStore();
  const Arrow = dir === 'rtl' ? ArrowLeft : ArrowRight;

  const house = brands.find((b) => b.slug === 'eissa-aly') ?? brands.find((b) => b.brand_type === 'private_label');
  const intl = brands.filter((b) => b.slug !== house?.slug);

  return (
    <div className="mx-auto max-w-[1380px] px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold tracking-[0.18em] text-[#8D7242] uppercase">
          {t.brand.descriptor}
        </p>
        <h1 className="font-display mt-2 text-4xl sm:text-5xl font-medium text-[#141412]">
          {locale === 'ar' ? 'علامتنا الخاصة والماركات العالمية' : 'House Brand & Brand Directory'}
        </h1>
        <p className="mt-3 text-sm text-[#5E5952] leading-relaxed">{t.home.intlNote}</p>
      </div>

      {/* Primary Private-Label Spotlight */}
      {house && (
        <div
          onClick={() => navigate(`/brands/${house.slug}`)}
          className="mt-10 grid cursor-pointer grid-cols-1 items-stretch overflow-hidden rounded-xl bg-[#141412] text-[#F7F5F2] lg:grid-cols-2"
        >
          <div className="min-h-[280px]">
            <SafeImage
              src={STUDIO_IMAGES.hero}
              alt="Eissa Aly Private Label"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col justify-center p-8 sm:p-12">
            <p className="text-xs font-medium tracking-[0.2em] text-[#D4C39F] uppercase">
              {t.brand.houseLabel}
            </p>
            <h2 className="font-display mt-3 text-4xl font-medium text-[#FFFFFF]">
              {locale === 'ar' ? `${house.name_en} · ${house.name_ar}` : house.name_en}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[#C7BFAE]">
              {locale === 'ar' ? house.description_ar : house.description_en}
            </p>
            <span className="mt-7 inline-flex items-center gap-2 text-sm font-medium text-[#FFFFFF] underline underline-offset-4">
              <span>{t.home.viewAllHouse}</span>
              <Arrow className="h-4 w-4" />
            </span>
          </div>
        </div>
      )}

      {/* International Brands Grid */}
      <h2 className="font-display mt-16 text-3xl font-medium text-[#141412]">
        {t.home.intlTitle}
      </h2>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {intl.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => navigate(`/brands/${b.slug}`)}
            className="group flex flex-col justify-between rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-6 text-start transition-colors hover:border-[#8D7242]"
          >
            <div>
              <p className="text-base font-medium tracking-[0.18em] text-[#141412]">{b.name_en}</p>
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5E5952]">
                {locale === 'ar' ? b.description_ar : b.description_en}
              </p>
            </div>
            <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-[#8D7242]">
              <span>{locale === 'ar' ? 'تصفح المجموعة' : 'View collection'}</span>
              <Arrow className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function BrandDetailPage({ slug }: { slug: string }) {
  const { brands, locale } = useStore();
  const brand = brands.find((b) => b.slug === slug);
  const title = brand
    ? brand.slug === 'eissa-aly'
      ? locale === 'ar'
        ? 'مجموعة عيسي علي الخاصة'
        : 'EISSA ALY Collection'
      : brand.name_en
    : slug.replace(/-/g, ' ').toUpperCase();
  const description = brand ? (locale === 'ar' ? brand.description_ar : brand.description_en) : '';

  return <CatalogPage title={title} description={description} initialBrand={slug} />;
}
