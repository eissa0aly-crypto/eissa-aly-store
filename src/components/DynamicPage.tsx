import { useEffect, useState } from 'react';
import { useStore } from '../context/StoreContext';
import { NotFoundPage } from '../pages/InfoAndUtilityPages';
import { api } from '../services/api';
import type { DynamicPageRecord } from '../types/cms';
import { BlockRenderer } from './BlockRenderer';

export function DynamicPage({ slug }: { slug: string }) {
  const { locale, navigate } = useStore();
  const isAr = locale === 'ar';
  const [page, setPage] = useState<DynamicPageRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setPage(null);

    api
      .getPageBySlug(slug)
      .then((res) => {
        if (!active) return;
        if (res?.page) {
          setPage(res.page);
        } else {
          setNotFound(true);
        }
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!page) return;
    const prevTitle = document.title;
    const title = isAr
      ? page.seo_title_ar || page.title_ar || page.title_en
      : page.seo_title_en || page.title_en || page.title_ar;
    const desc = isAr
      ? page.seo_description_ar || page.seo_description_en
      : page.seo_description_en || page.seo_description_ar;

    if (title) document.title = `${title} · EISSA ALY`;

    let meta = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    const prevDesc = meta?.content ?? '';
    if (desc) {
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'description';
        document.head.appendChild(meta);
      }
      meta.content = desc;
    }

    return () => {
      document.title = prevTitle;
      if (meta && desc) meta.content = prevDesc;
    };
  }, [page, isAr]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-24 sm:px-6">
        <div className="space-y-4 animate-pulse">
          <div className="h-10 w-2/3 rounded-lg bg-[var(--color-surface-soft)]" />
          <div className="h-4 w-full rounded bg-[var(--color-surface-soft)]" />
          <div className="h-4 w-5/6 rounded bg-[var(--color-surface-soft)]" />
          <div className="h-64 w-full rounded-xl bg-[var(--color-surface-soft)]" />
        </div>
      </div>
    );
  }

  if (notFound || !page) {
    return <NotFoundPage />;
  }

  const pageTitle = isAr ? page.title_ar || page.title_en : page.title_en || page.title_ar;

  return (
    <article
      dir={isAr ? 'rtl' : 'ltr'}
      className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20"
    >
      <header className="mb-10 border-b border-[var(--color-border)] pb-6">
        <h1 className="font-display text-3xl font-semibold leading-tight text-[var(--color-text)] sm:text-5xl glow-text">
          {pageTitle}
        </h1>
      </header>
      <BlockRenderer blocks={page.content_json || []} locale={locale} onNavigate={navigate} />
    </article>
  );
}
