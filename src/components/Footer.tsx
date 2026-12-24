import { useStore } from '../context/StoreContext';

export function Footer() {
  const { locale, t, navigate, settings, navPages } = useStore();
  const cs = settings.contact_social;
  const storeInfo = settings.store_info;
  const brandTitle =
    (locale === 'ar' ? storeInfo?.storeNameAr : storeInfo?.storeNameEn) || t.brand.name;
  const brandSlogan =
    (locale === 'ar' ? storeInfo?.taglineAr : storeInfo?.taglineEn) || t.brand.slogan;
  const rawLogo = storeInfo?.logoUrl?.trim() || '';
  const logoUrl =
    rawLogo &&
    ((rawLogo.startsWith('/') && !rawLogo.startsWith('//')) ||
      rawLogo.startsWith('https://') ||
      rawLogo.startsWith('http://'))
      ? rawLogo
      : '';
  const dynamicFooterPages = (navPages || [])
    .filter((p) => p.show_in_footer)
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));

  const link = (label: string, href: string) => (
    <li key={href}>
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault();
          navigate(href);
        }}
        className="text-sm text-[var(--color-inverse-muted)] transition-colors hover:text-[var(--color-primary)]"
      >
        {label}
      </a>
    </li>
  );

  const safeHref = (url?: string) => {
    if (!url) return null;
    const trimmed = url.trim();
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
    return null;
  };

  const whatsappHref = cs?.whatsapp
    ? `https://wa.me/${cs.whatsapp.replace(/[^0-9]/g, '')}`
    : null;
  const fbHref = safeHref(cs?.facebook);
  const igHref = safeHref(cs?.instagram);

  return (
    <footer className="no-print border-t border-[var(--color-inverse-border)] bg-[var(--color-inverse-bg)] text-[var(--color-inverse-text)]">
      <div className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div>
            {logoUrl && (
              <img
                src={logoUrl}
                alt={brandTitle}
                className="mb-3 h-9 w-auto max-w-[160px] object-contain"
              />
            )}
            <p className="font-display text-3xl font-semibold tracking-[0.16em] text-[var(--color-inverse-text)] glow-text">
              {brandTitle}
            </p>
            <p className="mt-2 text-[11px] tracking-[0.22em] text-[var(--color-inverse-muted)]">{t.brand.descriptor}</p>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[var(--color-inverse-muted)]">{t.footer.about}</p>
            <p className="mt-3 text-xs italic text-[var(--color-inverse-muted)]">{brandSlogan}</p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--color-inverse-text)]">
              {t.footer.collections}
            </h3>
            <ul className="mt-4 space-y-2.5">
              {link('EISSA ALY', '/brands/eissa-aly')}
              {link(t.nav.sunglasses, '/sunglasses')}
              {link(t.nav.optical, '/optical-frames')}
              {link(t.nav.contacts, '/contact-lenses')}
              {link(t.nav.rxLenses, '/prescription-lenses')}
              {link(t.nav.accessories, '/accessories')}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--color-inverse-text)]">
              {t.footer.clientCare}
            </h3>
            <ul className="mt-4 space-y-2.5">
              {link(locale === 'ar' ? 'وصفاتي الطبية (كشف النظارة)' : 'My Prescriptions (Eye Rx)', '/account/prescriptions')}
              {link(t.pages.aboutTitle, '/about')}
              {link(t.pages.contactTitle, '/contact')}
              {link(t.pages.shippingTitle, '/shipping-policy')}
              {link(t.pages.returnsTitle, '/return-policy')}
              {link(t.pages.privacyTitle, '/privacy-policy')}
              {link(t.pages.termsTitle, '/terms')}
              {link(t.nav.brands, '/brands')}
              {dynamicFooterPages.map((p) =>
                link(locale === 'ar' ? p.title_ar || p.title_en : p.title_en || p.title_ar, `/p/${p.slug}`)
              )}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--color-inverse-text)]">
              {t.footer.contact}
            </h3>
            <div className="mt-4 space-y-2.5 text-sm text-[var(--color-inverse-muted)]">
              <p>{cs?.email || 'concierge@eissaaly.example'}</p>
              <p dir="ltr" className="tabular-nums">
                {cs?.phone || '+20 100 000 0000'}
              </p>
              <p>{locale === 'ar' ? cs?.hoursAr || t.footer.hours : cs?.hoursEn || t.footer.hours}</p>
              {(whatsappHref || fbHref || igHref) && (
                <div className="flex flex-wrap gap-3 pt-2 text-xs">
                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-4 hover:text-[var(--color-primary)]"
                    >
                      WhatsApp
                    </a>
                  )}
                  {igHref && (
                    <a
                      href={igHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-4 hover:text-[var(--color-primary)]"
                    >
                      Instagram
                    </a>
                  )}
                  {fbHref && (
                    <a
                      href={fbHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-4 hover:text-[var(--color-primary)]"
                    >
                      Facebook
                    </a>
                  )}
                </div>
              )}
              <p className="pt-2 text-xs text-[var(--color-inverse-muted)]">{t.footer.payments}</p>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-[var(--color-inverse-border)] pt-6 text-xs text-[var(--color-inverse-muted)] sm:flex-row sm:items-center">
          <p>{t.footer.copyright}</p>
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              navigate('/admin');
            }}
            className="hover:text-[var(--color-primary)]"
          >
            {t.nav.admin}
          </a>
        </div>
      </div>
    </footer>
  );
}
