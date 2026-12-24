import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, Glasses, Loader2, Minus, Plus, Printer, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { AutoCarousel } from '../components/AutoCarousel';
import { PrescriptionForm } from '../components/PrescriptionForm';
import { PrescriptionOtpWidget } from '../components/PrescriptionOtpWidget';
import { PrescriptionSummary } from '../components/PrescriptionSummary';
import { useStore } from '../context/StoreContext';
import { api, type ApiError } from '../services/api';
import type { PrescriptionDraft, PrescriptionRecord } from '../types/prescriptions';
import type { OrderSummary, ShippingOption } from '../types/store';
import { formatEGP } from '../utils/money';

const COUNTRY_NAMES: Record<string, { en: string; ar: string }> = {
  EG: { en: 'Egypt', ar: 'مصر' },
  AE: { en: 'United Arab Emirates', ar: 'الإمارات العربية المتحدة' },
  SA: { en: 'Saudi Arabia', ar: 'المملكة العربية السعودية' },
  KW: { en: 'Kuwait', ar: 'الكويت' },
  JO: { en: 'Jordan', ar: 'الأردن' },
  QA: { en: 'Qatar', ar: 'قطر' },
  BH: { en: 'Bahrain', ar: 'البحرين' },
  OM: { en: 'Oman', ar: 'عُمان' },
  GB: { en: 'United Kingdom', ar: 'المملكة المتحدة' },
  DE: { en: 'Germany', ar: 'ألمانيا' },
  FR: { en: 'France', ar: 'فرنسا' },
  IT: { en: 'Italy', ar: 'إيطاليا' },
};

function getCountryLabel(code: string, locale: 'en' | 'ar') {
  const c = COUNTRY_NAMES[code.toUpperCase()];
  return c ? (locale === 'ar' ? c.ar : c.en) : code.toUpperCase();
}

export function CartPage() {
  const { locale, t, cart, cartSubtotalPiastres, updateCartQty, removeFromCart, navigate, toast } = useStore();
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountPiastres: number } | null>(null);
  const [egShipping, setEgShipping] = useState<ShippingOption | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getShippingOptions('EG')
      .then((res) => {
        if (!cancelled) setEgShipping(res.option || res.options?.[0] || null);
      })
      .catch(() => {
        if (!cancelled) setEgShipping(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    try {
      const res = await api.validateCoupon(couponInput.trim(), cartSubtotalPiastres);
      if (res.valid && res.code) {
        setAppliedCoupon({ code: res.code, discountPiastres: res.discountPiastres });
        toast(t.cart.couponApplied, 'success');
      }
    } catch (err) {
      setAppliedCoupon(null);
      toast(err instanceof Error ? err.message : 'Invalid code', 'error');
    }
  };

  const discountPiastres = appliedCoupon ? appliedCoupon.discountPiastres : 0;
  const afterDiscount = Math.max(0, cartSubtotalPiastres - discountPiastres);
  const estimatedShipping =
    cartSubtotalPiastres === 0
      ? 0
      : egShipping
        ? egShipping.freeThresholdPiastres !== null && afterDiscount >= egShipping.freeThresholdPiastres
          ? 0
          : egShipping.feePiastres
        : 0;
  const totalPiastres = afterDiscount + estimatedShipping;

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <h1 className="font-display text-4xl font-medium text-[var(--color-text)]">{t.cart.empty}</h1>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">{t.cart.emptyHint}</p>
        <button
          type="button"
          onClick={() => navigate('/sunglasses')}
          className="mt-7 rounded-md bg-[var(--color-primary)] px-7 py-3 text-sm font-medium text-[var(--color-on-primary)]"
        >
          {t.cart.exploreBtn}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="font-display text-4xl font-medium text-[var(--color-text)]">{t.cart.title}</h1>
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)] lg:col-span-8">
          {cart.map((item) => (
            <div key={item.key} className="flex gap-5 py-6">
              <AutoCarousel
                images={item.imageUrl ? [item.imageUrl] : []}
                interval={3000}
                alt={locale === 'ar' ? item.nameAr : item.nameEn}
                className="h-24 w-28 shrink-0 rounded-lg bg-[var(--color-surface-soft)]"
                imgClassName="object-cover"
              />
              <div className="flex flex-1 flex-col">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--color-primary)]">
                      {locale === 'ar' ? item.brandAr : item.brandEn}
                    </p>
                    <h2 className="text-base font-medium text-[var(--color-text)]">
                      {locale === 'ar' ? item.nameAr : item.nameEn}
                    </h2>
                    {item.variantLabel && <p className="text-xs text-[var(--color-text-muted)]">{item.variantLabel}</p>}
                    {item.prescription && <p className="mt-1 text-xs text-[var(--color-accent)]">{t.cart.rxAttached}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.key)}
                    className="text-[var(--color-text-subtle)] hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-auto flex items-center justify-between pt-4">
                  <div className="flex items-center rounded border border-[var(--color-border)] bg-[var(--color-surface)]">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.key, item.quantity - 1)}
                      className="flex h-8 w-8 items-center justify-center hover:bg-[var(--color-surface-soft)]"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-9 text-center text-xs font-medium tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.key, item.quantity + 1)}
                      className="flex h-8 w-8 items-center justify-center hover:bg-[var(--color-surface-soft)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="text-base font-semibold tabular-nums">
                    {formatEGP(item.unitPricePiastres * item.quantity, locale)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <aside className="lg:col-span-4">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
            <h2 className="font-display text-2xl font-medium">{t.checkout.orderSummary}</h2>
            <form onSubmit={applyCoupon} className="mt-5 flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder={t.cart.couponPlaceholder}
                className="flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-xs uppercase focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md border border-[var(--color-primary)] px-4 py-2 text-xs font-medium hover:bg-[var(--color-primary)] hover:text-[var(--color-on-primary)]"
              >
                {t.cart.applyCoupon}
              </button>
            </form>

            <dl className="mt-6 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-muted)]">{t.cart.subtotal}</dt>
                <dd className="tabular-nums font-medium">{formatEGP(cartSubtotalPiastres, locale)}</dd>
              </div>
              {discountPiastres > 0 && (
                <div className="flex justify-between text-[var(--color-accent)]">
                  <dt>
                    {t.cart.discount} ({appliedCoupon?.code})
                  </dt>
                  <dd className="tabular-nums">-{formatEGP(discountPiastres, locale)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-muted)]">{t.cart.shipping}</dt>
                <dd className="tabular-nums">
                  {estimatedShipping === 0 ? t.cart.free : formatEGP(estimatedShipping, locale)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-[var(--color-border)] pt-3 text-base font-semibold">
                <dt>{t.cart.total}</dt>
                <dd className="tabular-nums">{formatEGP(totalPiastres, locale)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] text-[var(--color-text-subtle)]">{t.cart.baseCurrencyNote}</p>
            <button
              type="button"
              onClick={() => navigate(`/checkout${appliedCoupon ? `?coupon=${appliedCoupon.code}` : ''}`)}
              className="mt-6 w-full rounded-md bg-[var(--color-primary)] py-3 text-sm font-medium text-[var(--color-on-primary)] hover:opacity-90"
            >
              {t.cart.checkoutBtn}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function CheckoutPage() {
  const {
    locale,
    t,
    cart,
    cartSubtotalPiastres,
    clearCart,
    navigate,
    setLastOrder,
    toast,
    search,
    settings,
    rxSession,
    setRxSession,
    selectedPrescription,
    setSelectedPrescription,
  } = useStore();
  const initialCoupon = new URLSearchParams(search).get('coupon') || '';

  const codEnabled = settings.payment_config?.codEnabled !== false;
  const walletEnabled = settings.payment_config?.walletEnabled !== false;
  const bankEnabled = settings.payment_config?.bankTransferEnabled !== false;
  const walletNumber = settings.payment_config?.walletNumber?.trim() || '01287556215';

  const [shippingOptions, setShippingOptions] = useState<ShippingOption[]>([]);
  const [countryCode, setCountryCode] = useState('EG');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'wallet' | 'bank_transfer'>(
    codEnabled ? 'cod' : walletEnabled ? 'wallet' : 'bank_transfer'
  );
  const [walletTransferred, setWalletTransferred] = useState(false);
  const [walletReference, setWalletReference] = useState('');
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [rxConsent, setRxConsent] = useState(false);
  const [couponCode, setCouponCode] = useState(initialCoupon);
  const [couponDiscountPiastres, setCouponDiscountPiastres] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  useEffect(() => {
    const enabled: Array<'cod' | 'wallet' | 'bank_transfer'> = [];
    if (codEnabled) enabled.push('cod');
    if (walletEnabled) enabled.push('wallet');
    if (bankEnabled) enabled.push('bank_transfer');
    if (enabled.length > 0 && !enabled.includes(paymentMethod)) {
      setPaymentMethod(enabled[0]);
    }
  }, [codEnabled, walletEnabled, bankEnabled, paymentMethod]);

  const handleCopyWallet = () => {
    navigator.clipboard?.writeText(walletNumber).catch(() => {});
    setCopiedWallet(true);
    toast(t.checkout.walletCopied, 'success');
    window.setTimeout(() => setCopiedWallet(false), 1800);
  };

  const [savedRxList, setSavedRxList] = useState<PrescriptionRecord[]>([]);
  const [loadingSavedRx, setLoadingSavedRx] = useState(false);
  const [rxMode, setRxMode] = useState<'none' | 'saved' | 'new' | 'verify'>(() =>
    selectedPrescription || rxSession ? 'saved' : 'none'
  );
  const [inlineRxDraft, setInlineRxDraft] = useState<PrescriptionDraft | null>(null);
  const [inlineRxSaving, setInlineRxSaving] = useState(false);

  const hasContacts = useMemo(() => cart.some((i) => i.productType === 'contact_lens'), [cart]);
  const hasOptical = useMemo(
    () => cart.some((i) => i.productType === 'optical_frame' || i.productType === 'prescription_lens'),
    [cart]
  );
  const needsPrescription = hasContacts || hasOptical || cart.some((i) => Boolean(i.prescription));
  const hasPrescription = useMemo(
    () =>
      Boolean(
        selectedPrescription ||
          inlineRxDraft ||
          cart.some((i) => Boolean(i.prescription) || i.productType === 'prescription_lens')
      ),
    [cart, selectedPrescription, inlineRxDraft]
  );
  const lockedRxType = hasContacts && !hasOptical ? 'contacts' : undefined;

  useEffect(() => {
    if (!rxSession?.token || !needsPrescription) return;
    let active = true;
    setLoadingSavedRx(true);
    api
      .listMyPrescriptions(rxSession.token)
      .then((res) => {
        if (!active) return;
        setSavedRxList(res.prescriptions || []);
        if (rxMode === 'none') setRxMode('saved');
      })
      .catch((err) => {
        if (!active) return;
        const status = (err as ApiError)?.status;
        if (status === 401 || status === 403) {
          setRxSession(null);
          setSavedRxList([]);
          setRxMode('verify');
        }
      })
      .finally(() => {
        if (active) setLoadingSavedRx(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rxSession?.token, needsPrescription]);

  useEffect(() => {
    api
      .getShippingOptions()
      .then((res) => {
        const opts = res.options || [];
        setShippingOptions(opts);
        const allCountries = opts.flatMap((o) => o.countries);
        if (allCountries.length > 0 && !allCountries.includes(countryCode)) {
          setCountryCode(allCountries[0]);
        }
      })
      .catch(() => {
        setShippingOptions([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const availableCountries = useMemo(() => {
    const out: Array<{ code: string; option: ShippingOption }> = [];
    for (const opt of shippingOptions) {
      for (const c of opt.countries) {
        out.push({ code: c.toUpperCase(), option: opt });
      }
    }
    return out;
  }, [shippingOptions]);

  const activeShipping = useMemo(
    () => availableCountries.find((c) => c.code === countryCode.toUpperCase())?.option || null,
    [availableCountries, countryCode]
  );

  if (cart.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <h1 className="font-display text-3xl">{t.cart.empty}</h1>
        <button
          type="button"
          onClick={() => navigate('/sunglasses')}
          className="mt-6 rounded-md bg-[var(--color-primary)] px-6 py-3 text-sm font-medium text-[var(--color-on-primary)]"
        >
          {t.cart.exploreBtn}
        </button>
      </div>
    );
  }

  const afterDiscount = Math.max(0, cartSubtotalPiastres - couponDiscountPiastres);
  const shippingPiastres = activeShipping
    ? activeShipping.freeThresholdPiastres !== null && afterDiscount >= activeShipping.freeThresholdPiastres
      ? 0
      : activeShipping.feePiastres
    : 0;
  const totalPiastres = afterDiscount + shippingPiastres;

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    try {
      const res = await api.validateCoupon(couponCode.trim(), cartSubtotalPiastres);
      if (res.valid) {
        setCouponDiscountPiastres(res.discountPiastres);
        toast(t.cart.couponApplied, 'success');
      }
    } catch (err) {
      setCouponDiscountPiastres(0);
      toast(err instanceof Error ? err.message : 'Invalid code', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!customerName.trim() || !phone.trim() || !city.trim() || !address.trim()) {
      setError(t.checkout.requiredError);
      return;
    }
    if (hasPrescription && !rxConsent) {
      setError(t.checkout.rxConsentError);
      return;
    }
    if (!codEnabled && !walletEnabled && !bankEnabled) {
      setError(locale === 'ar' ? 'لا توجد طريقة دفع مفعّلة حالياً.' : 'No payment method is currently enabled.');
      return;
    }
    setSubmitting(true);
    try {
      const prescriptionSnapshot = selectedPrescription
        ? (selectedPrescription as unknown as Record<string, unknown>)
        : inlineRxDraft
        ? (inlineRxDraft as unknown as Record<string, unknown>)
        : undefined;
      const res = await api.createOrder(
        {
          customerName: customerName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          countryCode: countryCode.toUpperCase(),
          city: city.trim(),
          address: address.trim(),
          postalCode: postalCode.trim(),
          notes: notes.trim(),
          paymentMethod,
          walletTransferred: paymentMethod === 'wallet' ? walletTransferred : undefined,
          walletReference: paymentMethod === 'wallet' ? walletReference.trim() : undefined,
          couponCode: couponCode.trim(),
          prescriptionConsent: hasPrescription ? rxConsent : false,
          prescriptionId: selectedPrescription?.id || undefined,
          prescriptionSnapshot,
          idempotencyKey,
          items: cart.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
            variantLabel: i.variantLabel,
            prescription: i.prescription || null,
          })),
        },
        idempotencyKey
      );
      setLastOrder(res.order);
      setSelectedPrescription(null);
      clearCart();
      setIdempotencyKey(
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      );
      navigate(`/order/${res.order.orderNumber}`, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="font-display text-4xl font-medium text-[var(--color-text)]">{t.checkout.title}</h1>
      <form onSubmit={handleSubmit} className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <div className="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
            <h2 className="font-display text-2xl font-medium">{t.checkout.customerInfo}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.fullName} *</label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.phone} *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.email}</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.country} *</label>
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                >
                  {availableCountries.length > 0 ? (
                    availableCountries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {getCountryLabel(c.code, locale)} ({c.code})
                      </option>
                    ))
                  ) : (
                    <option value="EG">{getCountryLabel('EG', locale)} (EG)</option>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.city} *</label>
                <input
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.address} *</label>
                <input
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.postalCode}</label>
                <input
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.notes}</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
            </div>

            {activeShipping && (
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 text-xs text-[var(--color-text-muted)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--color-text)]">
                    {t.checkout.shippingZone}: {locale === 'ar' ? activeShipping.nameAr : activeShipping.nameEn}
                  </span>
                  <span className="tabular-nums">
                    {t.checkout.deliveryEstimate}: {activeShipping.estimatedMinDays}–{activeShipping.estimatedMaxDays} {t.checkout.days}
                  </span>
                </div>
                {activeShipping.freeThresholdPiastres !== null && (
                  <p className="mt-1 text-[var(--color-accent)]">
                    {t.checkout.freeThreshold}: {formatEGP(activeShipping.freeThresholdPiastres, locale)}
                  </p>
                )}
                {(activeShipping.restrictionNoteEn || activeShipping.restrictionNoteAr) && (
                  <p className="mt-1 text-[var(--color-text-muted)]">
                    {locale === 'ar' ? activeShipping.restrictionNoteAr : activeShipping.restrictionNoteEn}
                  </p>
                )}
              </div>
            )}
          </div>

          {needsPrescription && (
            <div className="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display flex items-center gap-2 text-2xl font-medium text-[var(--color-text)]">
                  <Glasses className="h-5 w-5 text-[var(--color-primary)]" />
                  <span>
                    {rxSession
                      ? locale === 'ar'
                        ? 'اختر كشفك المحفوظ'
                        : 'Choose Your Saved Prescription'
                      : locale === 'ar'
                      ? 'كشف النظارة / العدسات'
                      : 'Eye Prescription'}
                  </span>
                </h2>
                {rxSession?.trustStatus === 'trusted' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    {locale === 'ar' ? 'موثوق ✓' : 'Trusted ✓'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setRxMode(rxSession ? 'saved' : 'verify')}
                  className={`rounded-md border px-3 py-1.5 font-medium ${
                    rxMode === 'saved' || rxMode === 'verify'
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'border-[var(--color-border)] bg-[var(--color-bg)]'
                  }`}
                >
                  {rxSession
                    ? locale === 'ar'
                      ? 'اختر كشفك المحفوظ'
                      : 'Saved Prescriptions'
                    : locale === 'ar'
                    ? 'استخدم وصفة محفوظة'
                    : 'Use Saved Prescription'}
                </button>
                <button
                  type="button"
                  onClick={() => setRxMode('new')}
                  className={`inline-flex items-center gap-1 rounded-md border px-3 py-1.5 font-medium ${
                    rxMode === 'new'
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                      : 'border-[var(--color-border)] bg-[var(--color-bg)]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{locale === 'ar' ? 'كشف جديد' : 'New Prescription'}</span>
                </button>
                {(selectedPrescription || inlineRxDraft) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPrescription(null);
                      setInlineRxDraft(null);
                      setRxMode(rxSession ? 'saved' : 'none');
                    }}
                    className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-[var(--color-danger)]"
                  >
                    {locale === 'ar' ? 'إزالة الكشف المرفق' : 'Remove Attached Rx'}
                  </button>
                )}
              </div>

              {selectedPrescription && (
                <div className="rounded-lg border border-[var(--color-primary)] bg-[var(--color-bg)] p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--color-text)]">
                      {locale === 'ar' ? 'الكشف المرفق:' : 'Attached Prescription:'} {selectedPrescription.customer_name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(selectedPrescription.customer_trust_status === 'trusted' || selectedPrescription.is_verified === 2) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="h-3 w-3" />
                          {locale === 'ar' ? 'موثوق ✓' : 'Trusted ✓'}
                        </span>
                      )}
                      <span className="rounded bg-[var(--color-surface-soft)] px-2 py-0.5 text-[10px]">
                        {selectedPrescription.prescription_type === 'contacts'
                          ? locale === 'ar'
                            ? 'عدسات'
                            : 'Contacts'
                          : locale === 'ar'
                          ? 'نظارة'
                          : 'Glasses'}
                      </span>
                    </div>
                  </div>
                  <PrescriptionSummary
                    rx={selectedPrescription as unknown as Partial<PrescriptionRecord> & Record<string, unknown>}
                    locale={locale}
                  />
                </div>
              )}

              {!selectedPrescription && inlineRxDraft && (
                <div className="rounded-lg border border-[var(--color-primary)] bg-[var(--color-bg)] p-4">
                  <p className="mb-2 text-xs font-semibold text-[var(--color-text)]">
                    {locale === 'ar' ? 'تم تجهيز الكشف الجديد لإرفاقه بالطلب:' : 'New prescription ready to attach:'}{' '}
                    {inlineRxDraft.customer_name}
                  </p>
                  <PrescriptionSummary
                    rx={inlineRxDraft as unknown as Partial<PrescriptionRecord> & Record<string, unknown>}
                    locale={locale}
                  />
                </div>
              )}

              {rxMode === 'verify' && !rxSession && (
                <PrescriptionOtpWidget
                  locale={locale}
                  initialPhone={phone}
                  initialEmail={email}
                  onVerified={(result) => {
                    setRxSession(result);
                    setRxMode('saved');
                    if (result.phone && !phone) setPhone(result.phone);
                    if (result.email && !email) setEmail(result.email);
                    toast(locale === 'ar' ? 'تم التحقق ✓' : 'Verified ✓', 'success');
                  }}
                />
              )}

              {rxMode === 'saved' && rxSession && (
                <div className="space-y-2">
                  {loadingSavedRx ? (
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 text-xs text-[var(--color-text-muted)]">
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--color-primary)]" />
                      <span>{locale === 'ar' ? 'جاري تحميل كشوفك المحفوظة...' : 'Loading saved prescriptions...'}</span>
                    </div>
                  ) : savedRxList.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-bg)] p-4 text-xs">
                      <p className="text-[var(--color-text-muted)]">
                        {locale === 'ar'
                          ? 'لا توجد كشوف محفوظة بعد.'
                          : 'No saved prescriptions yet.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setRxMode('new')}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-primary)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{locale === 'ar' ? 'إضافة كشف جديد' : 'Add New Prescription'}</span>
                      </button>
                    </div>
                  ) : (
                    savedRxList.map((rx) => (
                      <button
                        key={rx.id}
                        type="button"
                        onClick={() => {
                          setSelectedPrescription(rx);
                          setInlineRxDraft(null);
                          setRxConsent(true);
                          if (rx.customer_name && !customerName) setCustomerName(rx.customer_name);
                          if (rx.customer_phone && !phone) setPhone(rx.customer_phone);
                          if (rx.customer_email && !email) setEmail(rx.customer_email);
                        }}
                        className={`w-full rounded-lg border p-3 text-start text-xs transition-colors ${
                          selectedPrescription?.id === rx.id
                            ? 'border-[var(--color-primary)] bg-[var(--color-surface-soft)]'
                            : 'border-[var(--color-border)] bg-[var(--color-bg)] hover:border-[var(--color-primary)]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[var(--color-text)]">
                          <span className="inline-flex items-center gap-2">
                            <span>{rx.customer_name}</span>
                            {(rx.customer_trust_status === 'trusted' || rx.is_verified === 2) && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                {locale === 'ar' ? 'موثوق ✓' : 'Trusted ✓'}
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[11px] opacity-75" dir="ltr">{rx.customer_phone}</span>
                        </div>
                        <div className="mt-2">
                          <PrescriptionSummary
                            rx={rx as unknown as Partial<PrescriptionRecord> & Record<string, unknown>}
                            locale={locale}
                          />
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}

              {rxMode === 'new' && (
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
                  <PrescriptionForm
                    locale={locale}
                    lockedType={lockedRxType}
                    initial={{
                      customer_name: customerName,
                      customer_phone: phone,
                      customer_email: email,
                    }}
                    trustStatus={rxSession?.trustStatus}
                    settings={settings}
                    rxToken={rxSession?.token}
                    submitting={inlineRxSaving}
                    submitLabel={locale === 'ar' ? 'إرفاق الكشف بالطلب' : 'Attach Prescription to Order'}
                    onSubmit={async (draft, imageFile) => {
                      setInlineRxSaving(true);
                      try {
                        if (rxSession?.token) {
                          const res = await api.createPrescription(draft, rxSession.token);
                          let saved = res.prescription;
                          if (imageFile && saved?.id) {
                            const img = await api.uploadPrescriptionImage(saved.id, imageFile, rxSession.token);
                            saved = {
                              ...saved,
                              prescription_image_url: img.prescription_image_url,
                              prescription_image_signed_url: img.prescription_image_signed_url || img.signedUrl,
                            };
                          }
                          setSelectedPrescription(saved);
                          setInlineRxDraft(null);
                          setSavedRxList((prev) => [saved, ...prev]);
                        } else {
                          setInlineRxDraft(draft);
                          setSelectedPrescription(null);
                        }
                        if (draft.customer_name && !customerName) setCustomerName(draft.customer_name);
                        if (draft.customer_phone && !phone) setPhone(draft.customer_phone);
                        if (draft.customer_email && !email) setEmail(draft.customer_email);
                        setRxMode('none');
                        toast(locale === 'ar' ? 'تم إرفاق الكشف بالطلب.' : 'Prescription attached to order.', 'success');
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Could not attach prescription', 'error');
                      } finally {
                        setInlineRxSaving(false);
                      }
                    }}
                    onCancel={() => setRxMode('none')}
                  />
                </div>
              )}
            </div>
          )}

          {hasPrescription && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--color-primary)] bg-[var(--color-surface-soft)] p-5 text-xs leading-relaxed text-[var(--color-text)]">
              <input
                type="checkbox"
                checked={rxConsent}
                onChange={(e) => setRxConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
              />
              <span>{t.checkout.rxConsentCheckbox}</span>
            </label>
          )}

          <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
            <h2 className="font-display text-2xl font-medium">{t.checkout.paymentMethod}</h2>
            {!codEnabled && !walletEnabled && !bankEnabled && (
              <p className="rounded-md bg-[var(--color-danger-bg)] p-3 text-xs text-[var(--color-danger)]">
                {locale === 'ar'
                  ? 'طرق الدفع غير مفعّلة حالياً من إعدادات المتجر.'
                  : 'No payment methods are currently enabled in store settings.'}
              </p>
            )}
            {codEnabled && (
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${
                  paymentMethod === 'cod' ? 'border-[var(--color-primary)] bg-[var(--color-bg)]' : 'border-[var(--color-border)]'
                }`}
              >
                <input
                  type="radio"
                  name="pay"
                  checked={paymentMethod === 'cod'}
                  onChange={() => setPaymentMethod('cod')}
                  className="mt-1 accent-[var(--color-primary)]"
                />
                <div>
                  <p className="text-sm font-medium">{t.checkout.cod}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">{t.checkout.codDesc}</p>
                </div>
              </label>
            )}
            {walletEnabled && (
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${
                  paymentMethod === 'wallet' ? 'border-[var(--color-primary)] bg-[var(--color-bg)]' : 'border-[var(--color-border)]'
                }`}
              >
                <input
                  type="radio"
                  name="pay"
                  checked={paymentMethod === 'wallet'}
                  onChange={() => setPaymentMethod('wallet')}
                  className="mt-1 accent-[var(--color-primary)]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Smartphone className="h-4 w-4 text-[var(--color-primary)]" />
                    <p className="text-sm font-medium">{t.checkout.wallet}</p>
                    {walletTransferred && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <Check className="h-3 w-3" />
                        {t.checkout.walletTransferredBadge}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)]">{t.checkout.walletDesc}</p>
                  {paymentMethod === 'wallet' && (
                    <div className="mt-3 space-y-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5">
                        <div>
                          <span className="block text-[11px] text-[var(--color-text-muted)]">
                            {t.checkout.walletNumberLabel}
                          </span>
                          <span dir="ltr" className="font-mono text-base font-bold tracking-wider text-[var(--color-text)]">
                            {walletNumber}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyWallet}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
                        >
                          {copiedWallet ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedWallet ? t.checkout.walletCopied : t.checkout.walletCopyBtn}</span>
                        </button>
                      </div>

                      <p className="text-[var(--color-text-muted)]">
                        {locale === 'ar'
                          ? settings.payment_config?.walletInstructionsAr ||
                            `قم بتحويل إجمالي المبلغ (${formatEGP(totalPiastres, locale)}) إلى الرقم ${walletNumber} ثم فعّل خيار "تم التحويل".`
                          : settings.payment_config?.walletInstructionsEn ||
                            `Transfer the total (${formatEGP(totalPiastres, locale)}) to ${walletNumber}, then confirm "Transferred".`}
                      </p>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[var(--color-text-muted)]">
                          {t.checkout.walletRefLabel}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={walletReference}
                          onChange={(e) => setWalletReference(e.target.value)}
                          placeholder={t.checkout.walletRefPlaceholder}
                          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-xs font-mono focus:border-[var(--color-primary)] focus:outline-none"
                        />
                      </div>

                      <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-emerald-600/40 bg-emerald-600/10 px-3 py-2.5 font-medium text-[var(--color-text)]">
                        <input
                          type="checkbox"
                          checked={walletTransferred}
                          onChange={(e) => setWalletTransferred(e.target.checked)}
                          className="h-4 w-4 accent-emerald-600"
                        />
                        <span>{t.checkout.walletTransferredCheckbox}</span>
                      </label>
                    </div>
                  )}
                </div>
              </label>
            )}
            {bankEnabled && (
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${
                  paymentMethod === 'bank_transfer' ? 'border-[var(--color-primary)] bg-[var(--color-bg)]' : 'border-[var(--color-border)]'
                }`}
              >
                <input
                  type="radio"
                  name="pay"
                  checked={paymentMethod === 'bank_transfer'}
                  onChange={() => setPaymentMethod('bank_transfer')}
                  className="mt-1 accent-[var(--color-primary)]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{t.checkout.bankTransfer}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">{t.checkout.bankDesc}</p>
                  {paymentMethod === 'bank_transfer' && (
                    <div className="mt-3 space-y-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs text-[var(--color-text-muted)]">
                      {settings.payment_config?.bankName && (
                        <p>
                          <strong>{locale === 'ar' ? 'البنك:' : 'Bank:'}</strong> {settings.payment_config.bankName}
                        </p>
                      )}
                      {settings.payment_config?.accountName && (
                        <p>
                          <strong>{locale === 'ar' ? 'اسم الحساب:' : 'Account Name:'}</strong>{' '}
                          {settings.payment_config.accountName}
                        </p>
                      )}
                      {settings.payment_config?.iban && (
                        <p className="font-mono text-[11px] break-all">
                          <strong>IBAN:</strong> {settings.payment_config.iban}
                        </p>
                      )}
                      {(locale === 'ar'
                        ? settings.payment_config?.instructionsAr
                        : settings.payment_config?.instructionsEn) && (
                        <p className="pt-1 text-[var(--color-text-muted)]">
                          {locale === 'ar'
                            ? settings.payment_config?.instructionsAr
                            : settings.payment_config?.instructionsEn}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </label>
            )}
            <p className="text-[11px] text-[var(--color-text-subtle)]">{t.checkout.onlineNote}</p>
          </div>
        </div>

        <aside className="lg:col-span-5">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
            <h2 className="font-display text-2xl font-medium">{t.checkout.orderSummary}</h2>
            <ul className="mt-4 divide-y divide-[var(--color-border)] text-xs">
              {cart.map((item) => (
                <li key={item.key} className="flex justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium text-[var(--color-text)]">
                      {locale === 'ar' ? item.nameAr : item.nameEn} × {item.quantity}
                    </p>
                    {item.variantLabel && <p className="text-[var(--color-text-muted)]">{item.variantLabel}</p>}
                  </div>
                  <span className="font-semibold tabular-nums">
                    {formatEGP(item.unitPricePiastres * item.quantity, locale)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex gap-2">
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder={t.cart.couponPlaceholder}
                className="flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-xs uppercase"
              />
              <button
                type="button"
                onClick={handleApplyCoupon}
                className="rounded-md border border-[var(--color-primary)] px-4 py-2 text-xs font-medium"
              >
                {t.cart.applyCoupon}
              </button>
            </div>

            <dl className="mt-5 space-y-2 border-t border-[var(--color-border)] pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-muted)]">{t.cart.subtotal}</dt>
                <dd className="tabular-nums">{formatEGP(cartSubtotalPiastres, locale)}</dd>
              </div>
              {couponDiscountPiastres > 0 && (
                <div className="flex justify-between text-[var(--color-accent)]">
                  <dt>{t.cart.discount}</dt>
                  <dd className="tabular-nums">-{formatEGP(couponDiscountPiastres, locale)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-[var(--color-text-muted)]">{t.cart.shipping}</dt>
                <dd className="tabular-nums">
                  {shippingPiastres === 0 ? t.cart.free : formatEGP(shippingPiastres, locale)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-[var(--color-border)] pt-2 text-base font-semibold">
                <dt>{t.cart.total}</dt>
                <dd className="tabular-nums">{formatEGP(totalPiastres, locale)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] text-[var(--color-text-subtle)]">{t.cart.baseCurrencyNote}</p>

            {error && (
              <p className="mt-4 flex items-center gap-2 rounded-md bg-[var(--color-danger-bg)] p-3 text-xs text-[var(--color-danger)]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-6 w-full rounded-md bg-[var(--color-primary)] py-3.5 text-sm font-medium text-[var(--color-on-primary)] hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? t.checkout.placing : t.checkout.placeOrder}
            </button>
          </div>
        </aside>
      </form>
    </div>
  );
}

export function OrderConfirmationPage({ orderNumber }: { orderNumber: string }) {
  const { locale, t, lastOrder, navigate, settings, toast } = useStore();
  const [phoneVerify, setPhoneVerify] = useState('');
  const [lookedUp, setLookedUp] = useState<OrderSummary | null>(
    lastOrder && (lastOrder.orderNumber === orderNumber || lastOrder.order_number === orderNumber)
      ? lastOrder
      : null
  );
  const [verifyErr, setVerifyErr] = useState('');
  const [walletRefInput, setWalletRefInput] = useState('');
  const [confirmingWallet, setConfirmingWallet] = useState(false);
  const [copiedWallet, setCopiedWallet] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyErr('');
    try {
      const res = await api.lookupOrder(orderNumber, phoneVerify);
      setLookedUp(res.order);
    } catch (err) {
      setVerifyErr(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  if (!lookedUp) {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <h1 className="font-display text-center text-3xl">{t.checkout.trackOrder}</h1>
        <p className="mt-2 text-center text-xs tabular-nums text-[var(--color-text-muted)]">{orderNumber}</p>
        <form onSubmit={handleLookup} className="mt-6 space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
          <label className="block text-xs font-medium text-[var(--color-text-muted)]">{t.checkout.phone}</label>
          <input
            required
            value={phoneVerify}
            onChange={(e) => setPhoneVerify(e.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] px-3 py-2 text-sm"
          />
          {verifyErr && <p className="text-xs text-[var(--color-danger)]">{verifyErr}</p>}
          <button type="submit" className="w-full rounded-md bg-[var(--color-primary)] py-2.5 text-sm font-medium text-[var(--color-on-primary)]">
            {t.checkout.trackOrder}
          </button>
        </form>
      </div>
    );
  }

  const rxStatus = lookedUp.prescriptionStatus || lookedUp.prescription_status;
  const subtotalP = lookedUp.subtotalPiastres ?? lookedUp.subtotal_piastres ?? 0;
  const discountP = lookedUp.discountPiastres ?? lookedUp.discount_piastres ?? 0;
  const shippingP = lookedUp.shippingPiastres ?? lookedUp.shipping_piastres ?? 0;
  const totalP = lookedUp.totalPiastres ?? lookedUp.total_piastres ?? 0;
  const payMethod = lookedUp.paymentMethod || lookedUp.payment_method || 'cod';
  const rawPayStatus = String(lookedUp.paymentStatus || lookedUp.payment_status || 'pending');
  const payStatusKey = rawPayStatus as keyof typeof t.checkout.paymentStatusLabels;
  const isWalletOrder = payMethod === 'wallet';
  const isWalletTransferred = isWalletOrder && (Boolean(lookedUp.walletTransferred) || rawPayStatus === 'paid');
  const walletNumber = settings.payment_config?.walletNumber?.trim() || '01287556215';
  const payStatusLabel = isWalletOrder
    ? rawPayStatus === 'paid'
      ? t.checkout.walletVerifiedBadge
      : isWalletTransferred
      ? t.checkout.walletTransferredBadge
      : rawPayStatus === 'failed' || rawPayStatus === 'refunded'
      ? t.checkout.paymentStatusLabels[payStatusKey] || rawPayStatus
      : t.checkout.walletAwaitingBadge
    : t.checkout.paymentStatusLabels[payStatusKey] || rawPayStatus;

  const bankInstructions =
    lookedUp.paymentInstructions ||
    (locale === 'ar' ? settings.payment_config?.instructionsAr : settings.payment_config?.instructionsEn) ||
    '';

  const handleConfirmWalletTransferred = async () => {
    const verifyPhone = (lookedUp.phone || phoneVerify || '').trim();
    if (!verifyPhone) {
      toast(
        locale === 'ar' ? 'يرجى تأكيد رقم الهاتف أولاً.' : 'Please verify your phone number first.',
        'error'
      );
      return;
    }
    setConfirmingWallet(true);
    try {
      const res = await api.confirmWalletTransfer(orderNumber, verifyPhone, walletRefInput.trim());
      setLookedUp((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: res.paymentStatus,
              payment_status: res.paymentStatus,
              walletTransferred: res.walletTransferred,
              walletReference: res.walletReference,
            }
          : prev
      );
      toast(t.checkout.walletTransferredBadge, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to confirm transfer', 'error');
    } finally {
      setConfirmingWallet(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8 sm:p-10">
        <div className="flex flex-col items-center text-center">
          <CheckCircle2 className="h-10 w-10 text-[var(--color-accent)]" />
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-primary)]">
            {t.brand.name}
          </p>
          <h1 className="font-display mt-1 text-4xl font-medium text-[var(--color-text)]">
            {t.checkout.confirmationTitle}
          </h1>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">{t.checkout.confirmationDesc}</p>
          <p className="mt-4 rounded-md bg-[var(--color-bg)] px-4 py-2 text-sm font-semibold tabular-nums">
            {t.checkout.orderNumber}: {lookedUp.orderNumber || lookedUp.order_number}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-4 text-xs text-[var(--color-text-muted)]">
            <span>
              {t.checkout.orderStatus}: <strong className="uppercase text-[var(--color-text)]">{lookedUp.status}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              {t.checkout.paymentStatus}:{' '}
              <strong
                className={
                  isWalletTransferred
                    ? 'inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300'
                    : 'text-[var(--color-text)]'
                }
              >
                {isWalletTransferred && <Check className="h-3 w-3" />}
                {payStatusLabel}
              </strong>
            </span>
          </div>
        </div>

        {isWalletOrder && (
          <div className="mt-6 space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[var(--color-text)]">
                <Smartphone className="h-4 w-4 text-[var(--color-primary)]" />
                <span>{t.checkout.walletInstructionsTitle}</span>
              </div>
              {isWalletTransferred && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                  <Check className="h-3 w-3" />
                  {rawPayStatus === 'paid' ? t.checkout.walletVerifiedBadge : t.checkout.walletTransferredBadge}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2">
              <div>
                <span className="block text-[11px] text-[var(--color-text-muted)]">
                  {t.checkout.walletNumberLabel}
                </span>
                <span dir="ltr" className="font-mono text-base font-bold text-[var(--color-text)]">
                  {walletNumber}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(walletNumber).catch(() => {});
                  setCopiedWallet(true);
                  toast(t.checkout.walletCopied, 'success');
                  window.setTimeout(() => setCopiedWallet(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)]"
              >
                {copiedWallet ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedWallet ? t.checkout.walletCopied : t.checkout.walletCopyBtn}</span>
              </button>
            </div>

            {lookedUp.walletReference && (
              <p className="text-[var(--color-text-muted)]">
                <strong>{locale === 'ar' ? 'مرجع التحويل:' : 'Transfer Ref:'}</strong>{' '}
                <span dir="ltr" className="font-mono">{lookedUp.walletReference}</span>
              </p>
            )}

            {isWalletTransferred ? (
              <p className="text-emerald-700 dark:text-emerald-300">
                {locale === 'ar'
                  ? rawPayStatus === 'paid'
                    ? 'تم التحويل وتأكيد استلام المبلغ بنجاح.'
                    : 'تم تسجيل حالة الدفع: تم التحويل. سيقوم فريقنا بمراجعة التحويل وتأكيد الطلب قريباً.'
                  : rawPayStatus === 'paid'
                  ? 'Transfer verified and confirmed.'
                  : 'Marked as Transferred. Our team will verify your transfer shortly.'}
              </p>
            ) : (
              <div className="space-y-2 pt-1">
                <input
                  type="text"
                  dir="ltr"
                  value={walletRefInput}
                  onChange={(e) => setWalletRefInput(e.target.value)}
                  placeholder={t.checkout.walletRefPlaceholder}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={confirmingWallet}
                  onClick={handleConfirmWalletTransferred}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  <span>{confirmingWallet ? '...' : t.checkout.walletConfirmBtn}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {payMethod === 'bank_transfer' && bankInstructions && (
          <div className="mt-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 text-xs text-[var(--color-text-muted)]">
            <p className="font-semibold text-[var(--color-text)]">{t.checkout.bankInstructions}</p>
            <p className="mt-1 whitespace-pre-line">{bankInstructions}</p>
          </div>
        )}

        {rxStatus === 'pending_review' && (
          <div className="mt-6 rounded-lg border border-[var(--color-primary)] bg-[var(--color-surface-soft)] p-4 text-xs text-[var(--color-text-muted)]">
            {t.checkout.rxPendingNotice}
          </div>
        )}

        {lookedUp.prescription && (
          <div className="mt-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 text-xs">
            <p className="mb-2 flex items-center gap-1.5 font-semibold text-[var(--color-text)]">
              <Glasses className="h-4 w-4 text-[var(--color-primary)]" />
              <span>{locale === 'ar' ? 'ملخص كشف النظارة المرفق' : 'Attached Prescription Summary'}</span>
            </p>
            <PrescriptionSummary
              rx={lookedUp.prescription as Partial<PrescriptionRecord> & Record<string, unknown>}
              locale={locale}
            />
          </div>
        )}

        <ul className="mt-8 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)] text-sm">
          {(lookedUp.items || []).map((item, idx) => {
            const unitP = item.unitPricePiastres ?? item.unit_price_piastres ?? 0;
            const lineP = item.lineTotalPiastres ?? item.line_total_piastres ?? unitP * item.quantity;
            return (
              <li key={idx} className="flex justify-between py-3">
                <div>
                  <p className="font-medium">
                    {locale === 'ar'
                      ? item.nameAr || item.product_name_ar
                      : item.nameEn || item.product_name_en}{' '}
                    × {item.quantity}
                  </p>
                  {(item.variantLabel || item.variant_label) && (
                    <p className="text-xs text-[var(--color-text-muted)]">{item.variantLabel || item.variant_label}</p>
                  )}
                </div>
                <span className="font-medium tabular-nums">{formatEGP(lineP, locale)}</span>
              </li>
            );
          })}
        </ul>

        <dl className="mt-5 space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-[var(--color-text-muted)]">{t.cart.subtotal}</dt>
            <dd className="tabular-nums">{formatEGP(subtotalP, locale)}</dd>
          </div>
          {discountP > 0 && (
            <div className="flex justify-between text-[var(--color-accent)]">
              <dt>{t.cart.discount}</dt>
              <dd className="tabular-nums">-{formatEGP(discountP, locale)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-[var(--color-text-muted)]">{t.cart.shipping}</dt>
            <dd className="tabular-nums">{shippingP === 0 ? t.cart.free : formatEGP(shippingP, locale)}</dd>
          </div>
          <div className="flex justify-between border-t border-[var(--color-border)] pt-2 text-base font-semibold">
            <dt>{t.cart.total}</dt>
            <dd className="tabular-nums">{formatEGP(totalP, locale)}</dd>
          </div>
        </dl>

        <div className="no-print mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-5 py-2.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
          >
            <Printer className="h-4 w-4" />
            <span>{t.checkout.printReceipt}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="rounded-md bg-[var(--color-primary)] px-6 py-2.5 text-xs font-medium text-[var(--color-on-primary)]"
          >
            {t.checkout.continueShopping}
          </button>
        </div>
      </div>
    </div>
  );
}
