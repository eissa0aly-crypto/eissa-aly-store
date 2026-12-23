import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, Minus, Plus, Share2, Glasses, AlertCircle } from 'lucide-react';
import { PrescriptionWizard } from '../components/PrescriptionWizard';
import { ProductCard } from '../components/ProductCard';
import { AutoCarousel } from '../components/AutoCarousel';
import { SafeImage } from '../components/SafeImage';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { PrescriptionConfig, Product, ProductImage, ProductVariant } from '../types/store';
import { formatEGP } from '../utils/money';

export function ProductDetailPage({ idOrSlug }: { idOrSlug: string }) {
  const {
    locale,
    dir,
    t,
    navigate,
    addToCart,
    toggleWishlist,
    isWishlisted,
    recentlyViewed,
    recordRecentlyViewed,
    toast,
  } = useStore();
  const BackArrow = dir === 'rtl' ? ArrowRight : ArrowLeft;

  const [product, setProduct] = useState<Product | null>(null);
  const [images, setImages] = useState<ProductImage[]>([]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [rxOpen, setRxOpen] = useState(false);

  // Contact lens parameter entry (optional customer-provided)
  const [clPower, setClPower] = useState('');
  const [clColor, setClColor] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setQuantity(1);
    api
      .getProductDetail(idOrSlug)
      .then((res) => {
        if (!alive) return;
        setProduct(res.product);
        setImages(res.images || []);
        setVariants(res.variants);
        setRelated(res.related);
        setActiveIndex(0);
        setSelectedVariant(res.variants[0] ?? null);
        recordRecentlyViewed(res.product);
      })
      .catch(() => {
        if (alive) setError('Product not found');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [idOrSlug, recordRecentlyViewed]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1380px] px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          <div className="aspect-[4/3] animate-pulse rounded-xl bg-[var(--color-surface-alt)]" />
          <div className="space-y-4">
            <div className="h-4 w-28 animate-pulse rounded bg-[var(--color-surface-alt)]" />
            <div className="h-10 w-3/4 animate-pulse rounded bg-[var(--color-surface-alt)]" />
            <div className="h-6 w-24 animate-pulse rounded bg-[var(--color-surface-alt)]" />
            <div className="h-24 w-full animate-pulse rounded bg-[var(--color-surface-alt)]" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <h1 className="font-display text-4xl text-[var(--color-text)]">{t.pages.notFoundTitle}</h1>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">{t.pages.notFoundDesc}</p>
        <button
          type="button"
          onClick={() => navigate('/sunglasses')}
          className="mt-6 rounded-md bg-[var(--color-primary)] px-6 py-3 text-sm font-medium text-[var(--color-on-primary)]"
        >
          {t.product.backToCatalog}
        </button>
      </div>
    );
  }

  const name = locale === 'ar' ? product.name_ar : product.name_en;
  const description = locale === 'ar' ? product.description_ar : product.description_en;
  const brandName = locale === 'ar' ? product.brand_name_ar || product.brand_name_en : product.brand_name_en;
  const isHouse = product.brand_slug === 'eissa-aly' || product.brand_type === 'private_label';
  const gallery =
    images.length > 0
      ? images.map((im) => im.url).filter(Boolean)
      : product.image_url
      ? [product.image_url]
      : [];
  const displayPricePiastres = selectedVariant ? selectedVariant.price_piastres : product.price_piastres;
  const availableStock = selectedVariant ? selectedVariant.stock : product.stock;
  const wishlisted = isWishlisted(product.id);
  const specsObj = (product.specs || {}) as Record<string, unknown>;

  const handleAdd = (prescription: PrescriptionConfig | null = null) => {
    if (availableStock <= 0) return;
    const variantLabelParts = [
      selectedVariant ? `${selectedVariant.color} ${selectedVariant.size}`.trim() : product.frame_color,
      clColor,
      clPower ? `PWR ${clPower}` : '',
      prescription ? prescription.lensTypeLabel : '',
    ].filter(Boolean);
    const extraFeePiastres = prescription ? prescription.extraFeePiastres : 0;

    addToCart({
      key: `${product.id}-${selectedVariant?.id || 'def'}-${prescription?.lensType || 'none'}-${clPower || 'np'}-${clColor || 'nc'}`,
      productId: product.id,
      variantId: selectedVariant?.id ?? null,
      slug: product.slug,
      nameEn: product.name_en,
      nameAr: product.name_ar,
      brandEn: product.brand_name_en || 'EISSA ALY',
      brandAr: product.brand_name_ar || 'عيسي علي',
      imageUrl: product.image_url,
      unitPricePiastres: displayPricePiastres + extraFeePiastres,
      quantity,
      variantLabel: variantLabelParts.join(' · '),
      maxStock: availableStock,
      productType: product.product_type,
      prescription,
    });
    setRxOpen(false);
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast(t.product.linkCopied, 'success');
    } catch {
      toast(window.location.href, 'neutral');
    }
  };

  const stockLabel =
    availableStock <= 0
      ? t.product.outOfStock
      : availableStock <= 5
      ? `${t.product.lowStock} (${availableStock})`
      : t.product.inStock;

  return (
    <div className="mx-auto max-w-[1380px] px-4 py-10 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={() => navigate(product.category_slug ? `/${product.category_slug}` : '/sunglasses')}
        className="mb-8 inline-flex items-center gap-2 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
      >
        <BackArrow className="h-3.5 w-3.5" />
        <span>{t.product.backToCatalog}</span>
      </button>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Sticky Gallery */}
        <div className="lg:col-span-7">
          <div className="overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
            <AutoCarousel
              images={gallery}
              interval={3000}
              alt={name}
              loading="eager"
              activeIndex={activeIndex}
              onIndexChange={setActiveIndex}
              className="aspect-[4/3] w-full"
              imgClassName="object-cover"
            />
          </div>
          {gallery.length > 1 && (
            <div className="mt-4 flex gap-3 overflow-x-auto">
              {gallery.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => setActiveIndex(i)}
                  className={`h-20 w-24 shrink-0 overflow-hidden rounded-md border transition-colors ${
                    activeIndex === i ? 'border-[var(--color-primary)]' : 'border-[var(--color-border)]'
                  }`}
                >
                  <SafeImage src={img} alt={`${name} ${i + 1}`} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Purchase Module */}
        <div className="lg:col-span-5">
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => navigate(`/brands/${product.brand_slug}`)}
              className={`hover:underline ${isHouse ? 'font-semibold text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]'}`}
            >
              {brandName}
            </button>
            {isHouse && (
              <>
                <span aria-hidden="true" className="text-[var(--color-inverse-muted)]">·</span>
                <span className="text-[var(--color-text-muted)]">{t.product.houseTag}</span>
              </>
            )}
          </div>

          <h1 className="font-display mt-2 text-3xl sm:text-4xl font-medium text-[var(--color-text)]">
            {name}
          </h1>

          <div className="mt-4 flex items-baseline gap-3 tabular-nums">
            <span className="text-2xl font-semibold text-[var(--color-text)]">
              {formatEGP(displayPricePiastres, locale)}
            </span>
            {product.compare_at_piastres !== null && product.compare_at_piastres > displayPricePiastres && (
              <span className="text-base text-[var(--color-text-subtle)] line-through">
                {formatEGP(Number(product.compare_at_piastres), locale)}
              </span>
            )}
            <span className={`ms-auto text-xs font-medium ${availableStock <= 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-accent)]'}`}>
              {stockLabel}
            </span>
          </div>

          <p className="mt-5 text-sm leading-relaxed text-[var(--color-text-muted)]">{description}</p>

          {/* Variants */}
          {variants.length > 0 && (
            <div className="mt-6">
              <p className="text-xs font-semibold tracking-wider text-[var(--color-text)] uppercase">
                {t.product.color} / {t.product.size}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariant(v)}
                    className={`rounded-md border px-3.5 py-2 text-xs font-medium transition-colors ${
                      selectedVariant?.id === v.id
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:border-[var(--color-primary)]'
                    }`}
                  >
                    {v.color}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Contact Lens Optional Parameters */}
          {product.product_type === 'contact_lens' && (
            <div className="mt-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
              <p className="flex items-start gap-2 text-xs text-[var(--color-text-muted)]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                <span>{t.product.contactNotice}</span>
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--color-text-muted)]">Power (PWR)</label>
                  <input
                    type="text"
                    value={clPower}
                    onChange={(e) => setClPower(e.target.value)}
                    placeholder="e.g. -2.00"
                    className="w-full rounded border border-[var(--color-border)] px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                {product.lens_type.toLowerCase().includes('colored') && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--color-text-muted)]">{t.product.color}</label>
                    <input
                      type="text"
                      value={clColor}
                      onChange={(e) => setClColor(e.target.value)}
                      placeholder={product.frame_color}
                      className="w-full rounded border border-[var(--color-border)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Quantity + CTAs */}
          <div className="mt-7 space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-11 w-10 items-center justify-center hover:bg-[var(--color-surface-soft)]"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-10 text-center text-sm font-medium tabular-nums">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, availableStock), q + 1))}
                  className="flex h-11 w-10 items-center justify-center hover:bg-[var(--color-surface-soft)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={availableStock <= 0}
                onClick={() => handleAdd(null)}
                className="h-11 flex-1 rounded-md bg-[var(--color-primary)] px-6 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:opacity-90 disabled:opacity-40"
              >
                {availableStock <= 0 ? t.product.outOfStock : t.product.addToBag}
              </button>
            </div>

            {product.product_type === 'optical_frame' && (
              <button
                type="button"
                onClick={() => setRxOpen(true)}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-md border border-[var(--color-primary)] bg-[var(--color-surface-soft)] px-5 text-sm font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)]"
              >
                <Glasses className="h-4 w-4 text-[var(--color-primary)]" />
                <span>{t.product.addRxLenses}</span>
              </button>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => toggleWishlist(product)}
                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
              >
                <Heart className={`h-4 w-4 ${wishlisted ? 'fill-[var(--color-accent)] text-[var(--color-primary)]' : ''}`} />
                <span>{wishlisted ? t.product.savedWishlist : t.product.saveWishlist}</span>
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="flex h-10 items-center justify-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
              >
                <Share2 className="h-4 w-4" />
                <span>{t.product.share}</span>
              </button>
            </div>
          </div>

          {(product.product_type === 'prescription_lens' || product.product_type === 'optical_frame') && (
            <p className="mt-4 text-xs leading-relaxed text-[var(--color-text-muted)]">{t.product.rxNotice}</p>
          )}

          {/* Specifications Table */}
          <div className="mt-8 border-t border-[var(--color-border)] pt-6">
            <h2 className="text-xs font-semibold tracking-[0.16em] text-[var(--color-text)] uppercase">
              {t.product.specifications}
            </h2>
            <dl className="mt-4 divide-y divide-[var(--color-border)] text-xs">
              {product.frame_shape && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.frameShape}</dt>
                  <dd className="font-medium capitalize">{product.frame_shape}</dd>
                </div>
              )}
              {product.frame_material && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.frameMaterial}</dt>
                  <dd className="font-medium capitalize">{product.frame_material}</dd>
                </div>
              )}
              {product.frame_size && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.frameSize}</dt>
                  <dd className="font-medium tabular-nums">{product.frame_size}</dd>
                </div>
              )}
              {product.lens_color && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.lensColor}</dt>
                  <dd className="font-medium">{product.lens_color}</dd>
                </div>
              )}
              {product.uv_protection && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.uvProtection}</dt>
                  <dd className="font-medium">{product.uv_protection}</dd>
                </div>
              )}
              {product.product_type === 'sunglasses' && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.polarized}</dt>
                  <dd className="font-medium">{product.polarized ? t.product.yes : t.product.no}</dd>
                </div>
              )}
              {product.lens_type && (
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--color-text-muted)]">{t.product.lensType}</dt>
                  <dd className="font-medium">{product.lens_type}</dd>
                </div>
              )}
              {Object.entries(specsObj).map(([k, v]) => {
                if (typeof v === 'object' || k === 'rxReady') return null;
                return (
                  <div key={k} className="flex justify-between py-2.5">
                    <dt className="capitalize text-[var(--color-text-muted)]">{k.replace(/([A-Z])/g, ' $1')}</dt>
                    <dd className="font-medium tabular-nums">{String(v)}</dd>
                  </div>
                );
              })}
            </dl>
          </div>
        </div>
      </div>

      {/* Related Products */}
      {related.length > 0 && (
        <section className="mt-20 border-t border-[var(--color-border)] pt-12">
          <h2 className="font-display text-3xl font-medium text-[var(--color-text)]">{t.product.related}</h2>
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}

      {/* Recently Viewed */}
      {recentlyViewed.filter((p) => p.id !== product.id).length > 0 && (
        <section className="mt-16 border-t border-[var(--color-border)] pt-12">
          <h2 className="font-display text-2xl font-medium text-[var(--color-text)]">{t.product.recentlyViewed}</h2>
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {recentlyViewed
              .filter((p) => p.id !== product.id)
              .slice(0, 4)
              .map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
          </div>
        </section>
      )}

      {rxOpen && (
        <PrescriptionWizard
          frame={product}
          selectedVariant={selectedVariant?.color || product.frame_color}
          onClose={() => setRxOpen(false)}
          onComplete={(rx) => handleAdd(rx)}
        />
      )}
    </div>
  );
}
