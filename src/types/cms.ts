export type PageBlockType =
  | 'heading'
  | 'paragraph'
  | 'image'
  | 'gallery'
  | 'list'
  | 'quote'
  | 'cta'
  | 'divider'
  | 'html';

export interface HeadingBlock {
  type: 'heading';
  level: 1 | 2 | 3;
  text_ar: string;
  text_en: string;
}

export interface ParagraphBlock {
  type: 'paragraph';
  text_ar: string;
  text_en: string;
}

export interface ImageBlock {
  type: 'image';
  url: string;
  alt_ar: string;
  alt_en: string;
  caption_ar: string;
  caption_en: string;
}

export interface GalleryBlock {
  type: 'gallery';
  images: Array<{ url: string; alt_ar: string; alt_en: string }>;
}

export interface ListBlock {
  type: 'list';
  ordered: boolean;
  items: Array<{ text_ar: string; text_en: string }>;
}

export interface QuoteBlock {
  type: 'quote';
  text_ar: string;
  text_en: string;
  author: string;
}

export interface CtaBlock {
  type: 'cta';
  label_ar: string;
  label_en: string;
  href: string;
}

export interface DividerBlock {
  type: 'divider';
}

export interface HtmlBlock {
  type: 'html';
  html: string;
}

export type PageBlock =
  | HeadingBlock
  | ParagraphBlock
  | ImageBlock
  | GalleryBlock
  | ListBlock
  | QuoteBlock
  | CtaBlock
  | DividerBlock
  | HtmlBlock;

export interface DynamicPageSummary {
  id?: number;
  slug: string;
  title_ar: string;
  title_en: string;
  show_in_header: boolean;
  show_in_footer: boolean;
  display_order: number;
  is_published?: boolean;
  updated_at?: string;
}

export interface DynamicPageRecord extends DynamicPageSummary {
  id: number;
  content_json: PageBlock[];
  seo_title_ar: string;
  seo_title_en: string;
  seo_description_ar: string;
  seo_description_en: string;
  is_published: boolean;
  created_at: string;
  updated_at: string;
  updated_by: number | null;
}

export interface MediaFileItem {
  id: string;
  url: string;
  key: string;
  size: number;
  mime: string;
  original_name: string;
  folder: string;
  created_at: string;
}

export const ALLOWED_PAGE_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'heading',
  'paragraph',
  'image',
  'gallery',
  'list',
  'quote',
  'cta',
  'divider',
  'html',
]);

export const PAGE_SLUG_RE = /^[a-z0-9-]+$/;

export const ALLOWED_HTML_TAGS: ReadonlySet<string> = new Set([
  'p',
  'br',
  'strong',
  'em',
  'ul',
  'ol',
  'li',
  'a',
  'h2',
  'h3',
  'blockquote',
]);

export function sanitizeHref(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 600);
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/api/v1/media/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/assets/')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return '';
  } catch {
    return '';
  }
}

/**
 * Strips script/style/iframe/object blocks, comments, unknown tags, and all event-handler/style attributes.
 * Only allows: p, br, strong, em, ul, ol, li, a[href], h2, h3, blockquote.
 */
export function sanitizeHtmlAllowlist(input: string): string {
  if (!input || typeof input !== 'string') return '';
  // Remove dangerous element bodies completely
  let cleaned = input
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|noscript)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|link|meta|base)[^>]*\/?>/gi, '');

  // Filter every remaining tag against the strict allowlist
  cleaned = cleaned.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_match, slash: string, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_HTML_TAGS.has(tag)) return '';
    if (slash) return tag === 'br' ? '' : `</${tag}>`;
    if (tag === 'br') return '<br />';
    if (tag === 'a') {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
      const safeUrl = sanitizeHref(hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '');
      if (!safeUrl) return '<a>';
      const escaped = safeUrl
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const isExternal = /^https?:/i.test(safeUrl);
      return `<a href="${escaped}"${isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>`;
    }
    return `<${tag}>`;
  });

  return cleaned.trim();
}

export function validateAndNormalizeBlocks(raw: unknown): PageBlock[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > 80) return null;

  const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const out: PageBlock[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const b = item as Record<string, unknown>;
    const type = typeof b.type === 'string' ? b.type : '';
    if (!ALLOWED_PAGE_BLOCK_TYPES.has(type)) return null;

    switch (type) {
      case 'heading': {
        const lvl = Number(b.level);
        out.push({
          type: 'heading',
          level: lvl === 1 || lvl === 2 || lvl === 3 ? lvl : 2,
          text_ar: str(b.text_ar, 300),
          text_en: str(b.text_en, 300),
        });
        break;
      }
      case 'paragraph':
        out.push({
          type: 'paragraph',
          text_ar: str(b.text_ar, 5000),
          text_en: str(b.text_en, 5000),
        });
        break;
      case 'image':
        out.push({
          type: 'image',
          url: sanitizeMediaUrl(b.url),
          alt_ar: str(b.alt_ar, 300),
          alt_en: str(b.alt_en, 300),
          caption_ar: str(b.caption_ar, 400),
          caption_en: str(b.caption_en, 400),
        });
        break;
      case 'gallery': {
        const imgs = Array.isArray(b.images) ? b.images : [];
        out.push({
          type: 'gallery',
          images: imgs.slice(0, 24).map((g) => {
            const rec = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
            return {
              url: sanitizeMediaUrl(rec.url),
              alt_ar: str(rec.alt_ar, 250),
              alt_en: str(rec.alt_en, 250),
            };
          }),
        });
        break;
      }
      case 'list': {
        const items = Array.isArray(b.items) ? b.items : [];
        out.push({
          type: 'list',
          ordered: Boolean(b.ordered),
          items: items.slice(0, 50).map((li) => {
            const rec = (li && typeof li === 'object' ? li : {}) as Record<string, unknown>;
            return { text_ar: str(rec.text_ar, 500), text_en: str(rec.text_en, 500) };
          }),
        });
        break;
      }
      case 'quote':
        out.push({
          type: 'quote',
          text_ar: str(b.text_ar, 1200),
          text_en: str(b.text_en, 1200),
          author: str(b.author, 160),
        });
        break;
      case 'cta':
        out.push({
          type: 'cta',
          label_ar: str(b.label_ar, 120),
          label_en: str(b.label_en, 120),
          href: sanitizeHref(b.href) || '/',
        });
        break;
      case 'divider':
        out.push({ type: 'divider' });
        break;
      case 'html':
        out.push({
          type: 'html',
          html: sanitizeHtmlAllowlist(str(b.html, 12000)),
        });
        break;
    }
  }

  return out;
}
