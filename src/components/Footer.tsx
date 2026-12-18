import { useStore } from '../context/StoreContext';

export function Footer() {
  const { locale, t, navigate, settings } = useStore();
  const cs = settings.contact_social;

  const link = (label: string, href: string) => (
    <li key={href}>
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault();
          navigate(href);
        }}
        className="text-sm text-[#C7BFAE] transition-colors hover:text-[#FFFFFF]"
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
    <footer className="no-print bg-[#141412] text-[#F7F5F2]">
      <div className="mx-auto max-w-[1380px] px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="font-display text-3xl font-semibold tracking-[0.16em] text-[#FFFFFF]">
              {t.brand.name}
            </p>
            <p className="mt-2 text-[11px] tracking-[0.22em] text-[#A89F91]">{t.brand.descriptor}</p>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#C7BFAE]">{t.footer.about}</p>
            <p className="mt-3 text-xs italic text-[#A89F91]">{t.brand.slogan}</p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#FFFFFF]">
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
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#FFFFFF]">
              {t.footer.clientCare}
            </h3>
            <ul className="mt-4 space-y-2.5">
              {link(t.pages.aboutTitle, '/about')}
              {link(t.pages.contactTitle, '/contact')}
              {link(t.pages.shippingTitle, '/shipping-policy')}
              {link(t.pages.returnsTitle, '/return-policy')}
              {link(t.pages.privacyTitle, '/privacy-policy')}
              {link(t.pages.termsTitle, '/terms')}
              {link(t.nav.brands, '/brands')}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#FFFFFF]">
              {t.footer.contact}
            </h3>
            <div className="mt-4 space-y-2.5 text-sm text-[#C7BFAE]">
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
                      className="underline underline-offset-4 hover:text-[#FFFFFF]"
                    >
                      WhatsApp
                    </a>
                  )}
                  {igHref && (
                    <a
                      href={igHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-4 hover:text-[#FFFFFF]"
                    >
                      Instagram
                    </a>
                  )}
                  {fbHref && (
                    <a
                      href={fbHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-4 hover:text-[#FFFFFF]"
                    >
                      Facebook
                    </a>
                  )}
                </div>
              )}
              <p className="pt-2 text-xs text-[#A89F91]">{t.footer.payments}</p>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-[#2A2925] pt-6 text-xs text-[#A89F91] sm:flex-row sm:items-center">
          <p>{t.footer.copyright}</p>
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              navigate('/admin');
            }}
            className="hover:text-[#FFFFFF]"
          >
            {t.nav.admin}
          </a>
        </div>
      </div>
    </footer>
  );
}
