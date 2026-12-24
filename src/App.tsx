import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CartDrawer } from './components/CartDrawer';
import { Footer } from './components/Footer';
import { GroqAssistant } from './components/GroqAssistant';
import { Header } from './components/Header';
import { StoreProvider, useStore } from './context/StoreContext';
import { AdminPage } from './pages/AdminPage';
import { BrandDetailPage, BrandsDirectoryPage } from './pages/BrandsPage';
import { CartPage, CheckoutPage, OrderConfirmationPage } from './pages/CartAndCheckoutPages';
import { CatalogPage } from './pages/CatalogPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage, StaticPolicyPage, WishlistPage } from './pages/InfoAndUtilityPages';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { PrescriptionsPage } from './pages/PrescriptionsPage';
import { DynamicPage } from './components/DynamicPage';
import { api } from './services/api';
import { applyTheme, getStoredTheme, saveThemeLocal } from './theme/themeEngine';
import { applyFonts, getStoredFonts, saveFontsLocal } from './theme/fontEngine';

function ToastHost() {
  const { toasts, dismissToast } = useStore();
  if (toasts.length === 0) return null;
  return (
    <div className="no-print fixed bottom-5 start-5 z-50 flex flex-col gap-2">
      {toasts.map((item) => (
        <div
          key={item.id}
          className={`flex items-center gap-3 rounded-lg px-4 py-3 text-xs font-medium shadow-lg ea-fade-in ${
            item.tone === 'error'
              ? 'bg-[var(--color-danger)] text-white'
              : item.tone === 'success'
              ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] glow-border'
              : 'bg-[var(--color-surface)] text-[var(--color-text)] border border-[var(--color-border)]'
          }`}
        >
          <span>{item.message}</span>
          <button type="button" onClick={() => dismissToast(item.id)} aria-label="Close">
            <X className="h-3.5 w-3.5 opacity-80" />
          </button>
        </div>
      ))}
    </div>
  );
}

function RouterView() {
  const { path, t, locale } = useStore();
  const cleanPath = path.replace(/\/+$/, '') || '/';

  if (cleanPath === '/') return <HomePage />;
  if (cleanPath === '/sunglasses') {
    return (
      <CatalogPage
        title={t.nav.sunglasses}
        description={
          locale === 'ar'
            ? 'نظارات شمسية من علامة عيسي علي والماركات العالمية بحماية UV400 وخيارات عدسات مستقطبة.'
            : 'Eissa Aly house editions and curated international sun silhouettes with UV400 protection.'
        }
        productType="sunglasses"
      />
    );
  }
  if (cleanPath === '/optical-frames') {
    return (
      <CatalogPage
        title={t.nav.optical}
        description={
          locale === 'ar'
            ? 'إطارات طبية من التيتانيوم والأسيتات جاهزة لتخصيص العدسات حسب وصفتك الطبية.'
            : 'Lightweight titanium and sculpted acetate optical frames ready for custom prescription lenses.'
        }
        productType="optical_frame"
      />
    );
  }
  if (cleanPath === '/contact-lenses') {
    return (
      <CatalogPage
        title={t.nav.contacts}
        description={
          locale === 'ar'
            ? 'عدسات لاصقة شفافة وملونة وطبية للاستبدال اليومي والشهري.'
            : 'Clear, colored, daily, monthly, toric, and multifocal contact lens packs.'
        }
        productType="contact_lens"
      />
    );
  }
  if (cleanPath === '/prescription-lenses') {
    return (
      <CatalogPage
        title={t.nav.rxLenses}
        description={
          locale === 'ar'
            ? 'عدسات أحادية الرؤية وحماية الضوء الأزرق وفوتوكروميك وبروغريسيف بمراجعة يدوية من أخصائي البصريات.'
            : 'Single vision, blue-light, anti-reflective, photochromic, and progressive options verified manually by our optician team.'
        }
        productType="prescription_lens"
      />
    );
  }
  if (cleanPath === '/accessories') {
    return (
      <CatalogPage
        title={t.nav.accessories}
        description={
          locale === 'ar'
            ? 'حافظات جلدية، سلاسل نظارات، وأطقم تنظيف عالية الدقة.'
            : 'Structured leather cases, brushed gold chains, microfiber cloths, and lens care essentials.'
        }
        productType="accessory"
      />
    );
  }
  if (cleanPath === '/offers') {
    return <CatalogPage title={t.nav.offers} initialSale />;
  }
  if (cleanPath === '/search') {
    return <CatalogPage title={t.catalog.searchTitle} isSearchPage />;
  }
  if (cleanPath === '/brands') return <BrandsDirectoryPage />;
  if (cleanPath.startsWith('/brands/')) {
    return <BrandDetailPage slug={decodeURIComponent(cleanPath.slice('/brands/'.length))} />;
  }
  if (cleanPath.startsWith('/product/')) {
    return <ProductDetailPage idOrSlug={decodeURIComponent(cleanPath.slice('/product/'.length))} />;
  }
  if (cleanPath === '/wishlist') return <WishlistPage />;
  if (cleanPath === '/account/prescriptions') return <PrescriptionsPage />;
  if (cleanPath === '/cart') return <CartPage />;
  if (cleanPath === '/checkout') return <CheckoutPage />;
  if (cleanPath.startsWith('/order/')) {
    return <OrderConfirmationPage orderNumber={decodeURIComponent(cleanPath.slice('/order/'.length))} />;
  }
  if (cleanPath === '/about') return <StaticPolicyPage kind="about" />;
  if (cleanPath === '/contact') return <StaticPolicyPage kind="contact" />;
  if (cleanPath === '/shipping-policy') return <StaticPolicyPage kind="shipping" />;
  if (cleanPath === '/return-policy') return <StaticPolicyPage kind="returns" />;
  if (cleanPath === '/privacy-policy') return <StaticPolicyPage kind="privacy" />;
  if (cleanPath === '/terms') return <StaticPolicyPage kind="terms" />;
  if (cleanPath.startsWith('/p/')) {
    return <DynamicPage slug={decodeURIComponent(cleanPath.slice('/p/'.length))} />;
  }
  if (cleanPath.startsWith('/page/')) {
    return <DynamicPage slug={decodeURIComponent(cleanPath.slice('/page/'.length))} />;
  }
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) return <AdminPage />;

  return <NotFoundPage />;
}

export default function App() {
  useEffect(() => {
    // Reconcile instant localStorage theme and fonts with D1/KV source of truth
    applyTheme(getStoredTheme());
    applyFonts(getStoredFonts());
    let active = true;
    api
      .getTheme()
      .then((res) => {
        if (active && res?.theme) {
          applyTheme(res.theme);
          saveThemeLocal(res.theme);
        }
      })
      .catch(() => {
        // Gracefully keep cached localStorage or default theme
      });
    api
      .getFonts()
      .then((res) => {
        if (active && res?.fonts) {
          applyFonts(res.fonts);
          saveFontsLocal(res.fonts);
        }
      })
      .catch(() => {
        // Gracefully keep cached localStorage or default fonts
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <StoreProvider>
      <div className="flex min-h-screen flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
        <Header />
        <main className="flex-1">
          <RouterView />
        </main>
        <Footer />
        <CartDrawer />
        <GroqAssistant />
        <ToastHost />
      </div>
    </StoreProvider>
  );
}
