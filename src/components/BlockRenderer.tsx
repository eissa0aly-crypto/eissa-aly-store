import React from 'react';
import {
  ALLOWED_HTML_TAGS,
  type PageBlock,
  sanitizeHref,
  sanitizeHtmlAllowlist,
  sanitizeMediaUrl,
} from '../types/cms';

interface BlockRendererProps {
  blocks: PageBlock[];
  locale: 'en' | 'ar';
  onNavigate?: (href: string) => void;
}

function renderSafeHtmlNode(node: ChildNode, key: string): React.ReactNode {
  if (node.nodeType === 3) {
    return node.textContent;
  }
  if (node.nodeType !== 1) return null;

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const children = Array.from(el.childNodes).map((child, idx) =>
    renderSafeHtmlNode(child, `${key}-${idx}`)
  );

  if (!ALLOWED_HTML_TAGS.has(tag)) {
    return <React.Fragment key={key}>{children}</React.Fragment>;
  }

  if (tag === 'br') return <br key={key} />;

  if (tag === 'a') {
    const safeUrl = sanitizeHref(el.getAttribute('href') || '');
    const isExternal = /^https?:/i.test(safeUrl);
    if (!safeUrl) {
      return (
        <span key={key} className="underline">
          {children}
        </span>
      );
    }
    return (
      <a
        key={key}
        href={safeUrl}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        className="text-[var(--color-primary)] underline underline-offset-4 hover:opacity-80"
      >
        {children}
      </a>
    );
  }

  const classMap: Record<string, string> = {
    p: 'mb-4 leading-relaxed text-[var(--color-text-muted)]',
    strong: 'font-semibold text-[var(--color-text)]',
    em: 'italic',
    ul: 'mb-4 list-disc space-y-1.5 ps-6 text-[var(--color-text-muted)]',
    ol: 'mb-4 list-decimal space-y-1.5 ps-6 text-[var(--color-text-muted)]',
    li: 'leading-relaxed',
    h2: 'mt-8 mb-3 font-display text-2xl font-semibold text-[var(--color-text)]',
    h3: 'mt-6 mb-2 font-display text-xl font-semibold text-[var(--color-text)]',
    blockquote: 'my-6 border-s-2 border-[var(--color-primary)] ps-4 italic text-[var(--color-text-muted)]',
  };

  return React.createElement(tag, { key, className: classMap[tag] || undefined }, ...children);
}

function SafeHtmlBlock({ html }: { html: string }) {
  const sanitized = sanitizeHtmlAllowlist(html || '');
  if (!sanitized) return null;

  if (typeof DOMParser === 'undefined') {
    return <p className="text-[var(--color-text-muted)]">{sanitized.replace(/<[^>]+>/g, '')}</p>;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, 'text/html');
  const nodes = Array.from(doc.body.childNodes).map((child, idx) =>
    renderSafeHtmlNode(child, `safe-html-${idx}`)
  );
  return <div className="text-base">{nodes}</div>;
}

export function BlockRenderer({ blocks, locale, onNavigate }: BlockRendererProps) {
  const isAr = locale === 'ar';

  if (!Array.isArray(blocks) || blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-6">
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;
        switch (block.type) {
          case 'heading': {
            const text = isAr ? block.text_ar || block.text_en : block.text_en || block.text_ar;
            if (!text) return null;
            if (block.level === 1) {
              return (
                <h1
                  key={key}
                  className="font-display text-3xl font-semibold leading-tight text-[var(--color-text)] sm:text-4xl lg:text-5xl glow-text"
                >
                  {text}
                </h1>
              );
            }
            if (block.level === 3) {
              return (
                <h3 key={key} className="font-display text-xl font-semibold text-[var(--color-text)] sm:text-2xl">
                  {text}
                </h3>
              );
            }
            return (
              <h2 key={key} className="font-display text-2xl font-semibold text-[var(--color-text)] sm:text-3xl">
                {text}
              </h2>
            );
          }

          case 'paragraph': {
            const text = isAr ? block.text_ar || block.text_en : block.text_en || block.text_ar;
            if (!text) return null;
            return (
              <p key={key} className="whitespace-pre-line text-base leading-relaxed text-[var(--color-text-muted)]">
                {text}
              </p>
            );
          }

          case 'image': {
            const safeUrl = sanitizeMediaUrl(block.url);
            if (!safeUrl) return null;
            const alt = isAr ? block.alt_ar || block.alt_en : block.alt_en || block.alt_ar;
            const caption = isAr
              ? block.caption_ar || block.caption_en
              : block.caption_en || block.caption_ar;
            return (
              <figure key={key} className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
                <img src={safeUrl} alt={alt || ''} loading="lazy" className="max-h-[540px] w-full object-cover" />
                {caption && (
                  <figcaption className="border-t border-[var(--color-border)] px-4 py-2.5 text-center text-xs text-[var(--color-text-subtle)]">
                    {caption}
                  </figcaption>
                )}
              </figure>
            );
          }

          case 'gallery': {
            const validImages = (block.images || [])
              .map((img) => ({
                ...img,
                url: sanitizeMediaUrl(img.url),
              }))
              .filter((img) => img.url);
            if (validImages.length === 0) return null;
            return (
              <div key={key} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {validImages.map((img, i) => (
                  <div
                    key={`${key}-img-${i}`}
                    className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] glow-card-hover"
                  >
                    <img
                      src={img.url}
                      alt={(isAr ? img.alt_ar || img.alt_en : img.alt_en || img.alt_ar) || ''}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            );
          }

          case 'list': {
            const items = (block.items || [])
              .map((item) => (isAr ? item.text_ar || item.text_en : item.text_en || item.text_ar))
              .filter(Boolean);
            if (items.length === 0) return null;
            const ListTag = block.ordered ? 'ol' : 'ul';
            return (
              <ListTag
                key={key}
                className={`space-y-2 ps-6 text-base text-[var(--color-text-muted)] ${
                  block.ordered ? 'list-decimal' : 'list-disc'
                }`}
              >
                {items.map((text, i) => (
                  <li key={`${key}-li-${i}`} className="leading-relaxed">
                    {text}
                  </li>
                ))}
              </ListTag>
            );
          }

          case 'quote': {
            const text = isAr ? block.text_ar || block.text_en : block.text_en || block.text_ar;
            if (!text) return null;
            return (
              <blockquote
                key={key}
                className="rounded-xl border-s-4 border-[var(--color-primary)] bg-[var(--color-surface-soft)] px-6 py-5"
              >
                <p className="font-display text-xl italic leading-relaxed text-[var(--color-text)]">“{text}”</p>
                {block.author && (
                  <footer className="mt-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--color-primary)]">
                    — {block.author}
                  </footer>
                )}
              </blockquote>
            );
          }

          case 'cta': {
            const label = isAr ? block.label_ar || block.label_en : block.label_en || block.label_ar;
            const href = sanitizeHref(block.href) || '/';
            if (!label) return null;
            const isInternal = href.startsWith('/') && !href.startsWith('//');
            return (
              <div key={key} className="pt-2">
                <a
                  href={href}
                  target={isInternal ? undefined : '_blank'}
                  rel={isInternal ? undefined : 'noopener noreferrer'}
                  onClick={
                    isInternal && onNavigate
                      ? (e) => {
                          e.preventDefault();
                          onNavigate(href);
                        }
                      : undefined
                  }
                  className="inline-flex items-center justify-center rounded-lg bg-[var(--color-primary)] px-6 py-3 text-sm font-semibold text-[var(--color-on-primary)] transition-opacity hover:opacity-90 glow-border"
                >
                  {label}
                </a>
              </div>
            );
          }

          case 'divider':
            return <hr key={key} className="my-8 border-[var(--color-border)]" />;

          case 'html':
            return <SafeHtmlBlock key={key} html={block.html} />;

          default:
            return null;
        }
      })}
    </div>
  );
}
