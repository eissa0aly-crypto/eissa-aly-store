import { useEffect, useState } from 'react';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { api } from '../services/api';
import type { ShippingOption } from '../types/store';
import { formatEGP } from '../utils/money';
import { AutoCarousel } from './AutoCarousel';

export function CartDrawer() {
  const { locale, t, cart, cartOpen, setCartOpen, cartSubtotalPiastres, updateCartQty, removeFromCart, navigate } = useStore();
  const [shippingOpt, setShippingOpt] = useState<ShippingOption | null>(null);

  useEffect(() => {
    if (!cartOpen) return;
    let cancelled = false;
    api
      .getShippingOptions('EG')
      .then((res) => {
        if (!cancelled) setShippingOpt(res.option || res.options?.[0] || null);
      })
      .catch(() => {
        if (!cancelled) setShippingOpt(null);
      });
    return () => {
      cancelled = true;
    };
  }, [cartOpen]);

  if (!cartOpen) return null;

  const estimatedShipping =
    cartSubtotalPiastres === 0
      ? 0
      : shippingOpt
        ? shippingOpt.freeThresholdPiastres !== null && cartSubtotalPiastres >= shippingOpt.freeThresholdPiastres
          ? 0
          : shippingOpt.feePiastres
        : 0;
  const totalPiastres = cartSubtotalPiastres + estimatedShipping;

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end ea-fade-in">
      <div className="fixed inset-0 bg-[var(--color-overlay)]" onClick={() => setCartOpen(false)} />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-5">
          <h2 className="font-display text-2xl font-medium">{t.cart.title}</h2>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label={t.catalog.close}
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--color-surface-soft)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {cart.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="font-display text-xl text-[var(--color-text)]">{t.cart.empty}</p>
              <p className="mt-2 max-w-xs text-sm text-[var(--color-text-muted)]">{t.cart.emptyHint}</p>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  navigate('/sunglasses');
                }}
                className="mt-6 rounded-md bg-[var(--color-primary)] px-6 py-2.5 text-sm font-medium text-[var(--color-on-primary)] hover:opacity-90"
              >
                {t.cart.exploreBtn}
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {cart.map((item) => (
                <li key={item.key} className="flex gap-4 py-4">
                  <AutoCarousel
                    images={item.imageUrl ? [item.imageUrl] : []}
                    interval={3000}
                    alt={locale === 'ar' ? item.nameAr : item.nameEn}
                    className="h-20 w-24 shrink-0 rounded-md bg-[var(--color-surface-soft)]"
                    imgClassName="object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-[var(--color-primary)]">
                          {locale === 'ar' ? item.brandAr : item.brandEn}
                        </p>
                        <p className="truncate text-sm font-medium text-[var(--color-text)]">
                          {locale === 'ar' ? item.nameAr : item.nameEn}
                        </p>
                        {item.variantLabel && (
                          <p className="text-xs text-[var(--color-text-muted)]">{item.variantLabel}</p>
                        )}
                        {item.prescription && (
                          <p className="mt-0.5 text-[11px] text-[var(--color-accent)]">{t.cart.rxAttached}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.key)}
                        aria-label={t.cart.remove}
                        className="text-[var(--color-text-subtle)] hover:text-[var(--color-danger)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-auto flex items-center justify-between pt-3">
                      <div className="flex items-center rounded border border-[var(--color-border)] bg-[var(--color-surface)]">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.key, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="flex h-7 w-7 items-center justify-center hover:bg-[var(--color-surface-soft)]"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-8 text-center text-xs font-medium tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.key, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="flex h-7 w-7 items-center justify-center hover:bg-[var(--color-surface-soft)]"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="text-sm font-semibold tabular-nums">
                        {formatEGP(item.unitPricePiastres * item.quantity, locale)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {cart.length > 0 && (
          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-5">
            <p className="mb-3 text-xs text-[var(--color-text-muted)]">{t.cart.freeShippingHint}</p>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--color-text-muted)]">{t.cart.subtotal}</span>
                <span className="tabular-nums font-medium">{formatEGP(cartSubtotalPiastres, locale)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-text-muted)]">{t.cart.shipping}</span>
                <span className="tabular-nums">
                  {estimatedShipping === 0 ? t.cart.free : formatEGP(estimatedShipping, locale)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--color-border)] pt-2 text-base font-semibold">
                <span>{t.cart.total}</span>
                <span className="tabular-nums">{formatEGP(totalPiastres, locale)}</span>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  navigate('/checkout');
                }}
                className="w-full rounded-md bg-[var(--color-primary)] py-3 text-sm font-medium text-[var(--color-on-primary)] transition-colors hover:opacity-90"
              >
                {t.cart.checkoutBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  navigate('/cart');
                }}
                className="w-full rounded-md border border-[var(--color-border)] py-2.5 text-xs font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-soft)]"
              >
                {t.cart.viewFullBag}
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
