// Strict input validation, SQL allowlists, wildcard escaping, and magic-byte sniffing

export function escapeSqlLike(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

export function clampInt(value: string | null | undefined, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function safeInt(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

export function cleanText(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function sanitizeImageUrl(raw: unknown): string {
  const url = cleanText(raw, 500);
  if (!url) return '';
  if (url.startsWith('/src/assets/') || url.startsWith('/assets/') || url.startsWith('/api/v1/media/public/')) {
    return url;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return '';
  } catch {
    return '';
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').slice(0, 20);
}

export function isValidEmail(email: string): boolean {
  return Boolean(email) && email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const ALLOWED_PRODUCT_TYPES = new Set([
  'sunglasses',
  'optical_frame',
  'contact_lens',
  'prescription_lens',
  'accessory',
]);

export const ALLOWED_SORT_MAP: Record<string, string> = {
  featured: `CASE WHEN b.slug = 'eissa-aly' THEN 0 ELSE 1 END, p.popularity DESC, p.id DESC`,
  popular: 'p.popularity DESC, p.id DESC',
  newest: 'p.is_new DESC, p.created_at DESC, p.id DESC',
  price_asc: 'p.price_piastres ASC, p.id DESC',
  price_desc: 'p.price_piastres DESC, p.id DESC',
};

export const ALLOWED_ORDER_STATUSES = new Set([
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
]);

export const ALLOWED_PAYMENT_STATUSES = new Set([
  'pending',
  'paid',
  'failed',
  'refunded',
  'manual_review',
]);

export const ALLOWED_RX_STATUSES = new Set([
  'not_required',
  'pending_review',
  'verified',
  'clarification_needed',
]);

export const ALLOWED_ROLES = new Set([
  'owner',
  'manager',
  'catalog_staff',
  'order_staff',
  'inventory_staff',
  'support_staff',
  'accountant',
]);

export const LEGACY_ROLES = new Set([
  'owner',
  'manager',
  'catalog_staff',
  'order_staff',
  'support_staff',
]);

export function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9._-]{3,40}$/.test(username);
}

export function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(msg);
}

export function csvSafeCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize CSV formula injection (Excel / Sheets / LibreOffice)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export interface DetectedFileType {
  mimeType: string;
  extension: string;
}

/**
 * Inspects raw file magic bytes instead of trusting client-supplied filename or Content-Type.
 */
export function sniffFileMagicBytes(bytes: Uint8Array, allowPdf: boolean): DetectedFileType | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  // PDF: %PDF-
  if (
    allowPdf &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }
  return null;
}
