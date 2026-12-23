import { Heart, Plus } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Product } from '../types/store';
import { formatEGP } from '../utils/money';
import { AutoCarousel, getProductImages } from './AutoCarousel';

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const { locale, t, navigate, toggleWishlist, isWishlisted, addToCart } = useStore();
  const wishlisted = isWishlisted(product.id);
  const name = locale === 'ar' ? product.name_ar : product.name_en;
  const brandLabel = locale === 'ar' ? product.brand_name_ar || product.brand_name_en : product.brand_name_en;
  const isHouse = product.brand_slug === 'eissa-aly' || product.brand_type === 'private_label';
  const hasDiscount =
    product.compare_at_piastres !== null && product.compare_at_piastres > product.price_piastres;

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (product.stock <= 0) return;
    addToCart({
      key: `${product.id}-default`,
      productId: product.id,
      variantId: null,
      slug: product.slug,
      nameEn: product.name_en,
      nameAr: product.name_ar,
      brandEn: product.brand_name_en || 'EISSA ALY',
      brandAr: product.brand_name_ar || 'عيسي علي',
      imageUrl: product.image_url,
      unitPricePiastres: product.price_piastres,
      quantity: 1,
      variantLabel: product.frame_color || product.frame_size || '',
      maxStock: product.stock,
      productType: product.product_type,
      prescription: null,
    });
  };

  const handleWishlist = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleWishlist(product);
  };

  return (
    <article
      onClick={() => navigate(`/product/${product.id}`)}
      className="group glow-card-hover flex h-full cursor-pointer flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 hover:-translate-y-0.5"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-[var(--color-surface-soft)]">
        <AutoCarousel
          images={getProductImages(product)}
          interval={3000}
          alt={name}
          className="h-full w-full"
          imgClassName="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
        />

        <button
          type="button"
          onClick={handleWishlist}
          aria-label={wishlisted ? t.product.savedWishlist : t.product.saveWishlist}
          className="absolute top-3 end-3 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/90 text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
        >
          <Heart className={`h-4 w-4 ${wishlisted ? 'fill-[var(--color-accent)] text-[var(--color-accent)]' : ''}`} />
        </button>

        {product.stock > 0 && product.product_type !== 'prescription_lens' && (
          <button
            type="button"
            onClick={handleQuickAdd}
            className="neon-gradient absolute bottom-3 inset-x-3 flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.product.quickAdd}</span>
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col pt-3.5 px-1 pb-1">
        <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <span className={isHouse ? 'font-semibold text-[var(--color-primary)]' : ''}>{brandLabel}</span>
          {product.polarized && (
            <>
              <span aria-hidden="true">·</span>
              <span>{t.product.polarized}</span>
            </>
          )}
          {product.stock <= 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--color-danger)]">{t.product.outOfStock}</span>
            </>
          )}
        </div>

        <h3 className="mt-1 text-[15px] font-medium leading-snug text-[var(--color-text)] line-clamp-2">
          {name}
        </h3>

        <div className="mt-auto flex flex-wrap items-baseline gap-2.5 pt-2 tabular-nums">
          <span className="text-[15px] font-semibold text-[var(--color-accent)]">
            {formatEGP(product.price_piastres, locale)}
          </span>
          {hasDiscount && (
            <span className="text-xs text-[var(--color-text-subtle)] line-through">
              {formatEGP(Number(product.compare_at_piastres), locale)}
            </span>
          )}
          {hasDiscount && (
            <span className="rounded px-1.5 py-0.5 text-[11px] font-semibold bg-[var(--color-accent)]/15 text-[var(--color-accent)]">
              {t.product.save} {formatEGP(Number(product.compare_at_piastres) - product.price_piastres, locale)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
