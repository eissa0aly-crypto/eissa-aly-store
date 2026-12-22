import { useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal, X, Search } from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { PaginationInfo, Product } from '../types/store';
import { parseEgpToPiastres } from '../utils/money';

interface CatalogPageProps {
  title: string;
  description?: string;
  productType?: Product['product_type'];
  initialBrand?: string;
  initialSale?: boolean;
  isSearchPage?: boolean;
}

const FRAME_SHAPES = ['aviator', 'wayfarer', 'round', 'square', 'rectangle', 'cat-eye', 'geometric', 'oversized'];
const FRAME_MATERIALS = ['acetate', 'metal', 'titanium', 'tr90', 'mixed'];
const CONTACT_LENS_TYPES = ['Daily Clear', 'Monthly Clear', 'Daily Colored', 'Monthly Colored', 'Toric', 'Multifocal'];
const RX_LENS_TYPES = ['Single Vision', 'Blue Light', 'Anti-Reflective', 'Photochromic', 'Progressive'];

export function CatalogPage({
  title,
  description,
  productType,
  initialBrand,
  initialSale,
  isSearchPage = false,
}: CatalogPageProps) {
  const { locale, t, brands, search, navigate } = useStore();
  const params = useMemo(() => new URLSearchParams(search), [search]);

  const [q, setQ] = useState(params.get('q') || '');
  const [gender, setGender] = useState(params.get('gender') || '');
  const [brand, setBrand] = useState(initialBrand || params.get('brand') || '');
  const [shape, setShape] = useState(params.get('shape') || '');
  const [material, setMaterial] = useState(params.get('material') || '');
  const [lensType, setLensType] = useState(params.get('lensType') || '');
  const [minPrice, setMinPrice] = useState(params.get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(params.get('maxPrice') || '');
  const [polarized, setPolarized] = useState(params.get('polarized') === '1');
  const [inStock, setInStock] = useState(params.get('inStock') === '1');
  const [onSale, setOnSale] = useState(Boolean(initialSale) || params.get('sale') === '1');
  const [sort, setSort] = useState(params.get('sort') || 'featured');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [products, setProducts] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<PaginationInfo>({ total: 0, limit: 12, offset: 0, page: 1, hasMore: false });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  // Sync URL query parameters when route changes
  useEffect(() => {
    const p = new URLSearchParams(search);
    setQ(p.get('q') || '');
    setGender(p.get('gender') || '');
    setBrand(initialBrand || p.get('brand') || '');
    setOnSale(Boolean(initialSale) || p.get('sale') === '1');
  }, [search, initialBrand, initialSale, productType]);

  const fetchList = async (offset = 0, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const minP = minPrice.trim() ? parseEgpToPiastres(minPrice) : undefined;
      const maxP = maxPrice.trim() ? parseEgpToPiastres(maxPrice) : undefined;
      const res = await api.getProducts({
        q: q.trim() || undefined,
        type: productType,
        brand: brand || undefined,
        gender: gender || undefined,
        shape: shape || undefined,
        material: material || undefined,
        lensType: lensType || undefined,
        minPricePiastres: minP && minP > 0 ? minP : undefined,
        maxPricePiastres: maxP && maxP > 0 ? maxP : undefined,
        polarized,
        inStock,
        sale: onSale,
        sort,
        limit: 12,
        offset,
      });
      setProducts((prev) => (append ? [...prev, ...res.products] : res.products));
      setPagination(res.pagination);
    } catch {
      if (!append) setProducts([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchList(0, false);
    }, isSearchPage ? 180 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productType, q, gender, brand, shape, material, lensType, minPrice, maxPrice, polarized, inStock, onSale, sort]);

  const clearAll = () => {
    setGender('');
    if (!initialBrand) setBrand('');
    setShape('');
    setMaterial('');
    setLensType('');
    setMinPrice('');
    setMaxPrice('');
    setPolarized(false);
    setInStock(false);
    if (!initialSale) setOnSale(false);
    if (isSearchPage) {
      setQ('');
      navigate('/search', true);
    }
  };

  const showFrameFilters = !productType || productType === 'sunglasses' || productType === 'optical_frame';

  const filterControls = (
    <div className="space-y-6 text-sm">
      {showFrameFilters && (
        <div>
          <label className="block text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
            {t.catalog.gender}
          </label>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {[
              { id: '', label: t.catalog.all },
              { id: 'men', label: t.catalog.men },
              { id: 'women', label: t.catalog.women },
              { id: 'unisex', label: t.catalog.unisex },
            ].map((g) => (
              <button
                key={g.id || 'all'}
                type="button"
                onClick={() => setGender(g.id)}
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  gender === g.id
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:border-[var(--color-primary)]'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!initialBrand && (
        <div>
          <label className="block text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
            {t.catalog.brand}
          </label>
          <select
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className="mt-2 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          >
            <option value="">{t.catalog.all}</option>
            {brands.map((b) => (
              <option key={b.id} value={b.slug}>
                {locale === 'ar' ? `${b.name_ar} (${b.name_en})` : b.name_en}
              </option>
            ))}
          </select>
        </div>
      )}

      {showFrameFilters && (
        <>
          <div>
            <label className="block text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
              {t.catalog.shape}
            </label>
            <select
              value={shape}
              onChange={(e) => setShape(e.target.value)}
              className="mt-2 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs capitalize text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            >
              <option value="">{t.catalog.all}</option>
              {FRAME_SHAPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
              {t.catalog.material}
            </label>
            <select
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              className="mt-2 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs capitalize text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            >
              <option value="">{t.catalog.all}</option>
              {FRAME_MATERIALS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      {(productType === 'contact_lens' || productType === 'prescription_lens') && (
        <div>
          <label className="block text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
            {t.catalog.lensType}
          </label>
          <select
            value={lensType}
            onChange={(e) => setLensType(e.target.value)}
            className="mt-2 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          >
            <option value="">{t.catalog.all}</option>
            {(productType === 'contact_lens' ? CONTACT_LENS_TYPES : RX_LENS_TYPES).map((lt) => (
              <option key={lt} value={lt}>
                {lt}
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label className="block text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
          {t.catalog.priceRange}
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            placeholder={t.catalog.min}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs tabular-nums focus:border-[var(--color-primary)] focus:outline-none"
          />
          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder={t.catalog.max}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs tabular-nums focus:border-[var(--color-primary)] focus:outline-none"
          />
        </div>
      </div>

      <div className="space-y-2.5 border-t border-[var(--color-border)] pt-4 text-xs text-[var(--color-text-muted)]">
        {(!productType || productType === 'sunglasses') && (
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={polarized}
              onChange={(e) => setPolarized(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
            />
            <span>{t.catalog.polarizedOnly}</span>
          </label>
        )}
        <label className="flex cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={inStock}
            onChange={(e) => setInStock(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
          />
          <span>{t.catalog.inStockOnly}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={onSale}
            onChange={(e) => setOnSale(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)]"
          />
          <span>{t.catalog.onSaleOnly}</span>
        </label>
      </div>

      <button
        type="button"
        onClick={clearAll}
        className="w-full rounded-md border border-[var(--color-border)] py-2 text-xs font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
      >
        {t.catalog.clearFilters}
      </button>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1380px] px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <div className="border-b border-[var(--color-border)] pb-8">
        <h1 className="font-display text-3xl sm:text-5xl font-medium text-[var(--color-text)]">{title}</h1>
        {description && <p className="mt-2.5 max-w-2xl text-sm text-[var(--color-text-muted)] leading-relaxed">{description}</p>}

        {isSearchPage && (
          <div className="mt-6 flex max-w-xl items-center gap-2 border-b border-[var(--color-primary)] pb-2">
            <Search className="h-4 w-4 text-[var(--color-text-muted)]" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.catalog.searchPlaceholder}
              className="w-full bg-transparent text-sm text-[var(--color-text)] focus:outline-none"
            />
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-[var(--color-text-muted)]">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] lg:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t.catalog.filters}</span>
            </button>
            <span className="tabular-nums">
              {pagination.total} {t.catalog.resultsCount}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--color-text-muted)]">{t.catalog.sortBy}:</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            >
              <option value="featured">{t.catalog.sortFeatured}</option>
              <option value="popular">{t.catalog.sortPopular}</option>
              <option value="newest">{t.catalog.sortNewest}</option>
              <option value="price_asc">{t.catalog.sortPriceAsc}</option>
              <option value="price_desc">{t.catalog.sortPriceDesc}</option>
            </select>
          </div>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[240px_1fr]">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block">{filterControls}</aside>

        {/* Product Grid */}
        <div>
          {loading ? (
            <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="animate-pulse">
                  <div className="aspect-[4/3] rounded-lg bg-[var(--color-surface-alt)]" />
                  <div className="mt-3 h-3 w-20 rounded bg-[var(--color-surface-alt)]" />
                  <div className="mt-2 h-4 w-44 rounded bg-[var(--color-surface-alt)]" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] py-20 text-center">
              <p className="font-display text-2xl text-[var(--color-text)]">{t.catalog.noResults}</p>
              <p className="mt-2 text-sm text-[var(--color-text-muted)]">{t.catalog.noResultsHint}</p>
              <button
                type="button"
                onClick={clearAll}
                className="mt-6 rounded-md bg-[var(--color-primary)] px-5 py-2.5 text-xs font-medium text-[var(--color-on-primary)]"
              >
                {t.catalog.clearFilters}
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              {pagination.hasMore && (
                <div className="mt-12 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchList(products.length, true)}
                    className="rounded-md border border-[var(--color-primary)] px-8 py-3 text-sm font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-primary)] hover:text-[var(--color-on-primary)] disabled:opacity-50"
                  >
                    {loadingMore ? '...' : t.catalog.loadMore}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden ea-fade-in">
          <div className="fixed inset-0 bg-[var(--color-overlay)]" onClick={() => setMobileFiltersOpen(false)} />
          <div className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col bg-[var(--color-bg)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-4">
              <h2 className="font-display text-2xl">{t.catalog.filters}</h2>
              <button type="button" onClick={() => setMobileFiltersOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5 flex-1 overflow-y-auto">{filterControls}</div>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="mt-4 w-full rounded-md bg-[var(--color-primary)] py-3 text-sm font-medium text-[var(--color-on-primary)]"
            >
              {t.catalog.apply}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
