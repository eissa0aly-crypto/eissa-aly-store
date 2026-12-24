import {
  assignUserRole,
  buildSessionCookie,
  checkRateLimit,
  createServerSession,
  getClientIp,
  getSessionSecret,
  loadUserRolesAndPermissions,
  requirePermission,
  revokeAllUserSessions,
  revokeSession,
  writeAuditLog,
} from './auth';
import { createCloudflareDataAdapter } from './dataAccess/cloudflareAdapter';
import { handleEnterpriseRoutes } from './enterpriseRoutes';
import { handlePrescriptionAndOtpRoutes, markCustomerTrustedByOrder } from './prescriptions';
import { signPending2faToken, verifyAndConsumeBackupCode, verifyTotpCode } from './totp';
import { DEFAULT_THEME_CONFIG, validateThemePayload, type ThemeConfig } from '../theme/ThemeConfig';
import { DEFAULT_FONT_CONFIG, validateFontPayload, type FontConfig } from '../theme/fontEngine';
import { PAGE_SLUG_RE, validateAndNormalizeBlocks } from '../types/cms';
import {
  cloneDefaultHomepageConfig,
  validateHomepagePayload,
  type HomepageConfig,
} from '../types/homepage';
import {
  DEFAULT_DOMAIN_CONFIG,
  readAllowedOriginsFromKV,
  syncAllowedOriginsToKV,
  type DomainConfig,
} from './hosting';
import { getDecryptedIntegrationKey, readCachedIntegrationKeyFromKV } from './integrations';
import {
  readCatalogSnapshotFromKV,
  rebuildCatalogSnapshot,
  scheduleCatalogRefresh,
} from './catalogCache';
import {
  baseSecurityHeaders,
  computeDiscountPiastres,
  computeShippingPiastres,
  errorResponse,
  getAllowedCorsOrigin,
  jsonResponse,
  makeRequestId,
  publicJsonResponse,
} from './config';
import {
  generateOrderNumber,
  hashPassword,
  sha256Hex,
  signPrescriptionAccessToken,
  timingSafeEqual,
  verifyPassword,
  verifyPrescriptionAccessToken,
} from './crypto';
import { runGroqShoppingAssistant, type ChatMessageInput } from './groq';
import {
  DEFAULT_WALLET_NUMBER,
  encodeWalletReference,
  getPaymentProvider,
  parseWalletPaymentMeta,
} from './payments/provider';
import {
  readR2Object,
  storePrivatePrescriptionFile,
  storePublicProductImage,
} from './storage/r2';
import type { D1PreparedStatement, Env, ExecutionContext } from './types';
import {
  ALLOWED_ORDER_STATUSES,
  ALLOWED_PAYMENT_STATUSES,
  ALLOWED_PRODUCT_TYPES,
  ALLOWED_ROLES,
  ALLOWED_RX_STATUSES,
  ALLOWED_SORT_MAP,
  clampInt,
  cleanText,
  escapeSqlLike,
  isUniqueConstraintError,
  isValidEmail,
  isValidUsername,
  normalizePhone,
  safeInt,
  safeJsonParse,
  sanitizeImageUrl,
  slugify,
  sniffFileMagicBytes,
} from './validation';

const MAX_JSON_BYTES = 128 * 1024;

async function readJsonBody<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  const len = Number(request.headers.get('content-length') || '0');
  if (len > MAX_JSON_BYTES) return null;
  try {
    const text = await request.text();
    if (text.length > MAX_JSON_BYTES) return null;
    if (!text.trim()) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function hydrateProduct(row: Record<string, unknown>) {
  return {
    ...row,
    polarized: Boolean(row.polarized),
    is_featured: Boolean(row.is_featured),
    is_new: Boolean(row.is_new),
    is_bestseller: Boolean(row.is_bestseller),
    is_active: Boolean(row.is_active),
    is_demo: Boolean(row.is_demo),
    specs: safeJsonParse<Record<string, unknown>>(String(row.specs_json || '{}'), {}),
  };
}

/**
 * Normalizes API path so `/api/v1/...` is canonical while `/api/...` works as a version alias.
 */
function normalizeApiPath(rawPath: string): string {
  const trimmed = rawPath.replace(/\/+$/, '') || '/';
  if (trimmed.startsWith('/api/v1/')) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/')) {
    return `/api/v1/${trimmed.slice('/api/'.length)}`;
  }
  return trimmed;
}

async function resolveShippingForCountry(db: Env['DB'], countryCode: string) {
  const zonesRes = await db
    .prepare(
      `SELECT z.id, z.code, z.name_en, z.name_ar, z.countries_json, z.is_active,
              z.restriction_note_en, z.restriction_note_ar,
              r.id AS rate_id, r.label_en, r.label_ar, r.fee_piastres,
              r.free_threshold_piastres, r.estimated_min_days, r.estimated_max_days, r.is_active AS rate_active
       FROM shipping_zones z
       LEFT JOIN shipping_rates r ON r.zone_id = z.id AND r.is_active = 1
       WHERE z.is_active = 1
       ORDER BY z.id ASC`
    )
    .all<Record<string, unknown>>();

  const code = countryCode.toUpperCase();
  for (const row of zonesRes.results) {
    const countries = safeJsonParse<string[]>(String(row.countries_json || '[]'), []);
    if (countries.map((c) => c.toUpperCase()).includes(code) && row.rate_id) {
      return {
        zoneId: Number(row.id),
        zoneCode: String(row.code),
        zoneNameEn: String(row.name_en),
        zoneNameAr: String(row.name_ar),
        labelEn: String(row.label_en),
        labelAr: String(row.label_ar),
        feePiastres: Number(row.fee_piastres),
        freeThresholdPiastres:
          row.free_threshold_piastres !== null && row.free_threshold_piastres !== undefined
            ? Number(row.free_threshold_piastres)
            : null,
        estimatedMinDays: Number(row.estimated_min_days),
        estimatedMaxDays: Number(row.estimated_max_days),
        restrictionNoteEn: String(row.restriction_note_en || ''),
        restrictionNoteAr: String(row.restriction_note_ar || ''),
      };
    }
  }
  return null;
}

async function handleApi(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  requestId: string,
  corsOrigin: string | null
): Promise<Response> {
  const url = new URL(request.url);
  const path = normalizeApiPath(url.pathname);
  const method = request.method.toUpperCase();
  const ip = getClientIp(request);

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...baseSecurityHeaders(requestId, corsOrigin),
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers':
          'Content-Type,Authorization,X-CSRF-Token,X-Requested-With,X-Bootstrap-Secret,Idempotency-Key,X-Rx-Token',
      },
    });
  }

  // Health
  if (path === '/api/v1/health' && method === 'GET') {
    const dbGroq = await getDecryptedIntegrationKey(env.DB, env, 'groq');
    const groqConfigured = Boolean(dbGroq?.apiKey || (env.GROQ_KEYS && env.GROQ_KEYS.trim().length >= 10));
    return jsonResponse(
      {
        ok: true,
        apiVersion: 'v1',
        currency: 'EGP',
        groqConfigured,
        requestId,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // Deep Health Probe (used by Hosting & Failover Control Center — zero secrets/PII)
  if (path === '/api/v1/health/deep' && method === 'GET') {
    const adapter = createCloudflareDataAdapter(env);
    const probe = await adapter.probeHealth();
    const ok = probe.db === 'ok' && probe.kv === 'ok' && probe.storage === 'ok' && probe.productsReadable;
    return jsonResponse(
      {
        ok,
        api: 'ok',
        db: probe.db,
        kv: probe.kv,
        storage: probe.storage,
        productsReadable: probe.productsReadable,
        authReady: probe.db === 'ok',
        platformKey: 'cloudflare_workers',
        mode: 'full_stack',
        primaryUrl: DEFAULT_DOMAIN_CONFIG.primaryUrl,
        timestamp: new Date().toISOString(),
        requestId,
      },
      probe.db === 'down' ? 503 : 200,
      requestId,
      corsOrigin
    );
  }

  // -------------------- PUBLIC SITE SETTINGS & SHIPPING --------------------

  if (path === '/api/v1/settings' && method === 'GET') {
    const res = await env.DB.prepare(
      `SELECT key, value_json FROM site_settings WHERE key IN ('store_info', 'contact_social', 'payment_config', 'homepage_banner', 'currency_config', 'domain_config')`
    ).all<{ key: string; value_json: string }>();
    const settings: Record<string, unknown> = {};
    for (const r of res.results) {
      settings[r.key] = safeJsonParse(r.value_json, {});
    }
    return jsonResponse({ settings }, 200, requestId, corsOrigin);
  }

  // PUBLIC STOREFRONT THEME (KV-cached 300s, strictly whitelisted fields)
  if (path === '/api/v1/theme' && method === 'GET') {
    const THEME_CACHE_KEY = 'theme:v1';
    const THEME_CACHE_TTL_SECONDS = 300;
    try {
      const cachedRaw = await env.CATALOG_CACHE.get(THEME_CACHE_KEY, 'text');
      if (cachedRaw) {
        const cached = safeJsonParse<{
          theme?: unknown;
          updatedAt?: string | null;
          updatedBy?: number | null;
        } | null>(cachedRaw, null);
        if (cached && cached.theme) {
          const checked = validateThemePayload(cached.theme);
          if (checked.ok) {
            return jsonResponse(
              {
                theme: checked.config,
                updatedAt: typeof cached.updatedAt === 'string' ? cached.updatedAt : null,
                updatedBy: typeof cached.updatedBy === 'number' ? cached.updatedBy : null,
              },
              200,
              requestId,
              corsOrigin
            );
          }
        }
      }
    } catch {
      // Cache read failure falls through to D1
    }

    let theme: ThemeConfig = { ...DEFAULT_THEME_CONFIG };
    let updatedAt: string | null = null;
    let updatedBy: number | null = null;

    try {
      const row = await env.DB.prepare(
        `SELECT config_json, updated_at, updated_by FROM theme_settings WHERE id = 1 LIMIT 1`
      ).first<{ config_json: string; updated_at: string; updated_by: number | null }>();
      if (row) {
        const parsed = safeJsonParse<unknown>(row.config_json, null);
        const checked = validateThemePayload(parsed);
        if (checked.ok) theme = checked.config;
        updatedAt = row.updated_at || null;
        updatedBy = typeof row.updated_by === 'number' ? row.updated_by : null;
      }
    } catch {
      // If migration 0005 has not been applied yet, safely return default theme
    }

    const payload = { theme, updatedAt, updatedBy };
    try {
      await env.CATALOG_CACHE.put(THEME_CACHE_KEY, JSON.stringify(payload), {
        expirationTtl: THEME_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal cache write failure
    }
    return jsonResponse(payload, 200, requestId, corsOrigin);
  }

  // PUBLIC STOREFRONT FONTS (KV-cached 300s)
  if (path === '/api/v1/fonts' && method === 'GET') {
    const FONTS_CACHE_KEY = 'fonts:v1';
    const FONTS_CACHE_TTL_SECONDS = 300;
    try {
      const cachedRaw = await env.CATALOG_CACHE.get(FONTS_CACHE_KEY, 'text');
      if (cachedRaw) {
        const cached = safeJsonParse<{ fonts?: unknown; updatedAt?: string | null; updatedBy?: number | null } | null>(
          cachedRaw,
          null
        );
        if (cached?.fonts) {
          const checked = validateFontPayload(cached.fonts);
          if (checked.ok) {
            return jsonResponse(
              {
                fonts: checked.config,
                updatedAt: typeof cached.updatedAt === 'string' ? cached.updatedAt : null,
                updatedBy: typeof cached.updatedBy === 'number' ? cached.updatedBy : null,
              },
              200,
              requestId,
              corsOrigin
            );
          }
        }
      }
    } catch {
      // Fall through to D1
    }

    let fonts: FontConfig = { ...DEFAULT_FONT_CONFIG };
    let updatedAt: string | null = null;
    let updatedBy: number | null = null;
    try {
      const row = await env.DB.prepare(
        `SELECT heading_font, body_font, arabic_font, google_fonts_url, updated_at, updated_by
         FROM font_settings WHERE id = 1 LIMIT 1`
      ).first<{
        heading_font: string;
        body_font: string;
        arabic_font: string;
        google_fonts_url: string;
        updated_at: string;
        updated_by: number | null;
      }>();
      if (row) {
        const checked = validateFontPayload({
          heading_font: row.heading_font,
          body_font: row.body_font,
          arabic_font: row.arabic_font,
          google_fonts_url: row.google_fonts_url || '',
        });
        if (checked.ok) fonts = checked.config;
        updatedAt = row.updated_at || null;
        updatedBy = typeof row.updated_by === 'number' ? row.updated_by : null;
      }
    } catch {
      // Migration 0006 not applied yet -> safe defaults
    }

    const payload = { fonts, updatedAt, updatedBy };
    try {
      await env.CATALOG_CACHE.put(FONTS_CACHE_KEY, JSON.stringify(payload), {
        expirationTtl: FONTS_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal
    }
    return jsonResponse(payload, 200, requestId, corsOrigin);
  }

  // PUBLIC HOMEPAGE CONFIG (KV cached 300s, browser no-store so admin saves appear immediately)
  if (path === '/api/v1/homepage' && method === 'GET') {
    const HOMEPAGE_CACHE_KEY = 'homepage:v1';
    const HOMEPAGE_CACHE_TTL_SECONDS = 300;
    try {
      const cached = await env.CATALOG_CACHE.get(HOMEPAGE_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as {
          config: HomepageConfig;
          updatedAt: string | null;
          updatedBy: number | null;
        };
        if (parsed && parsed.config) {
          return jsonResponse(parsed, 200, requestId, corsOrigin);
        }
      }
    } catch {
      // Cache miss or parse failure -> read from D1
    }

    let config: HomepageConfig = cloneDefaultHomepageConfig();
    let updatedAt: string | null = null;
    let updatedBy: number | null = null;
    try {
      const row = await env.DB.prepare(
        `SELECT config_json, updated_at, updated_by
         FROM homepage_settings
         WHERE id = 1
         LIMIT 1`
      ).first<{
        config_json: string;
        updated_at: string | null;
        updated_by: number | null;
      }>();
      if (row) {
        const parsedRaw = JSON.parse(row.config_json) as unknown;
        const checked = validateHomepagePayload(parsedRaw);
        if (checked.ok) config = checked.config;
        updatedAt = row.updated_at || null;
        updatedBy = typeof row.updated_by === 'number' ? row.updated_by : null;
      }
    } catch {
      // Migration 0011 not applied yet -> safe defaults
    }

    const payload = { config, updatedAt, updatedBy };
    try {
      await env.CATALOG_CACHE.put(HOMEPAGE_CACHE_KEY, JSON.stringify(payload), {
        expirationTtl: HOMEPAGE_CACHE_TTL_SECONDS,
      });
    } catch {
      // Non-fatal
    }
    return jsonResponse(payload, 200, requestId, corsOrigin);
  }

  // PUBLIC DYNAMIC PAGES LIST & DETAIL
  if (path === '/api/v1/pages' && method === 'GET') {
    try {
      const res = await env.DB.prepare(
        `SELECT slug, title_ar, title_en, show_in_header, show_in_footer, display_order
         FROM pages
         WHERE is_published = 1
         ORDER BY display_order ASC, id ASC`
      ).all<{
        slug: string;
        title_ar: string;
        title_en: string;
        show_in_header: number;
        show_in_footer: number;
        display_order: number;
      }>();
      return publicJsonResponse(
        {
          pages: res.results.map((r) => ({
            slug: r.slug,
            title_ar: r.title_ar,
            title_en: r.title_en,
            show_in_header: Boolean(r.show_in_header),
            show_in_footer: Boolean(r.show_in_footer),
            display_order: Number(r.display_order),
          })),
        },
        60,
        requestId,
        corsOrigin
      );
    } catch {
      return publicJsonResponse({ pages: [] }, 60, requestId, corsOrigin);
    }
  }

  const publicPageMatch = path.match(/^\/api\/v1\/pages\/([a-z0-9-]+)$/);
  if (publicPageMatch && method === 'GET') {
    const slug = publicPageMatch[1];
    try {
      const row = await env.DB.prepare(
        `SELECT id, slug, title_ar, title_en, content_json, seo_title_ar, seo_title_en,
                seo_description_ar, seo_description_en, is_published, show_in_header,
                show_in_footer, display_order, created_at, updated_at
         FROM pages
         WHERE slug = ? AND is_published = 1
         LIMIT 1`
      )
        .bind(slug)
        .first<Record<string, unknown>>();
      if (!row) return errorResponse('Page not found.', 404, requestId, corsOrigin, 'NOT_FOUND');
      const rawBlocks = safeJsonParse<unknown>(String(row.content_json || '[]'), []);
      const blocks = validateAndNormalizeBlocks(rawBlocks) || [];
      return publicJsonResponse(
        {
          page: {
            id: Number(row.id),
            slug: String(row.slug),
            title_ar: String(row.title_ar),
            title_en: String(row.title_en),
            content_json: blocks,
            seo_title_ar: String(row.seo_title_ar || ''),
            seo_title_en: String(row.seo_title_en || ''),
            seo_description_ar: String(row.seo_description_ar || ''),
            seo_description_en: String(row.seo_description_en || ''),
            is_published: Boolean(row.is_published),
            show_in_header: Boolean(row.show_in_header),
            show_in_footer: Boolean(row.show_in_footer),
            display_order: Number(row.display_order),
            created_at: String(row.created_at),
            updated_at: String(row.updated_at),
          },
        },
        60,
        requestId,
        corsOrigin
      );
    } catch {
      return errorResponse('Page not found.', 404, requestId, corsOrigin, 'NOT_FOUND');
    }
  }

  if (path === '/api/v1/shipping/options' && method === 'GET') {
    const zonesRes = await env.DB.prepare(
      `SELECT z.id, z.code, z.name_en, z.name_ar, z.countries_json, z.restriction_note_en, z.restriction_note_ar,
              r.label_en, r.label_ar, r.fee_piastres, r.free_threshold_piastres,
              r.estimated_min_days, r.estimated_max_days
       FROM shipping_zones z
       JOIN shipping_rates r ON r.zone_id = z.id AND r.is_active = 1
       WHERE z.is_active = 1
       ORDER BY z.id ASC`
    ).all<Record<string, unknown>>();

    const countryQuery = cleanText(url.searchParams.get('country'), 5).toUpperCase();
    const options = zonesRes.results.map((r) => ({
      zoneId: r.id,
      code: r.code,
      nameEn: r.name_en,
      nameAr: r.name_ar,
      countries: safeJsonParse<string[]>(String(r.countries_json || '[]'), []),
      labelEn: r.label_en,
      labelAr: r.label_ar,
      feePiastres: Number(r.fee_piastres),
      freeThresholdPiastres: r.free_threshold_piastres !== null ? Number(r.free_threshold_piastres) : null,
      estimatedMinDays: Number(r.estimated_min_days),
      estimatedMaxDays: Number(r.estimated_max_days),
      restrictionNoteEn: r.restriction_note_en,
      restrictionNoteAr: r.restriction_note_ar,
    }));

    if (countryQuery) {
      const matched = options.find((o) => o.countries.map((c) => c.toUpperCase()).includes(countryQuery));
      if (!matched) {
        return errorResponse(
          `Shipping to ${countryQuery} is not currently supported.`,
          400,
          requestId,
          corsOrigin,
          'COUNTRY_UNSUPPORTED'
        );
      }
      return publicJsonResponse({ option: matched, currency: 'EGP' }, 60, requestId, corsOrigin);
    }

    return publicJsonResponse({ options, currency: 'EGP' }, 60, requestId, corsOrigin);
  }

  // -------------------- PUBLIC CATALOG (EISSA ALY ALWAYS FIRST) --------------------

  if (path === '/api/v1/brands' && method === 'GET') {
    const marqueeOnly = url.searchParams.get('marquee') === '1';
    let sql = `SELECT id, name_ar, name_en, slug, logo_url, description_ar, description_en,
                      brand_type, is_active, show_in_marquee, display_order
               FROM brands WHERE is_active = 1`;
    if (marqueeOnly) sql += ` AND show_in_marquee = 1`;
    // Strict invariant: EISSA ALY ALWAYS FIRST regardless of sorting or caching
    sql += ` ORDER BY CASE WHEN slug = 'eissa-aly' THEN 0 WHEN brand_type = 'private_label' THEN 1 ELSE 2 END, display_order ASC, id ASC LIMIT 50`;
    const res = await env.DB.prepare(sql).all();
    return publicJsonResponse(
      {
        brands: res.results.map((b) => ({
          ...b,
          is_active: Boolean(b.is_active),
          show_in_marquee: Boolean(b.show_in_marquee),
        })),
      },
      60,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/categories' && method === 'GET') {
    const res = await env.DB.prepare(
      `SELECT c.id, c.slug, c.name_ar, c.name_en, c.description_ar, c.description_en, c.image_url, c.display_order,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count
       FROM categories c ORDER BY c.display_order ASC, c.id ASC LIMIT 25`
    ).all();
    return publicJsonResponse({ categories: res.results }, 60, requestId, corsOrigin);
  }

  if ((path === '/api/v1/products' || path === '/api/v1/products/search') && method === 'GET') {
    const q = cleanText(url.searchParams.get('q'), 100);
    const type = cleanText(url.searchParams.get('type'), 40);
    const brand = cleanText(url.searchParams.get('brand'), 60);
    const gender = cleanText(url.searchParams.get('gender'), 20);
    const shape = cleanText(url.searchParams.get('shape'), 40);
    const material = cleanText(url.searchParams.get('material'), 40);
    const lensType = cleanText(url.searchParams.get('lensType'), 40);
    const polarized = url.searchParams.get('polarized');
    const inStock = url.searchParams.get('inStock');
    const isNew = url.searchParams.get('new');
    const bestseller = url.searchParams.get('bestseller');
    const onSale = url.searchParams.get('sale');
    const minPricePiastres = url.searchParams.get('minPricePiastres');
    const maxPricePiastres = url.searchParams.get('maxPricePiastres');
    const sortKey = cleanText(url.searchParams.get('sort'), 30) || 'featured';
    const orderSql = ALLOWED_SORT_MAP[sortKey] || ALLOWED_SORT_MAP.featured;
    const limit = clampInt(url.searchParams.get('limit'), 24, 1, 50);
    const offset = clampInt(url.searchParams.get('offset'), 0, 0, 10000);

    const where: string[] = ['p.is_active = 1'];
    const binds: unknown[] = [];

    if (q) {
      const pattern = `%${escapeSqlLike(q)}%`;
      where.push(
        `(p.name_en LIKE ? ESCAPE '\\' OR p.name_ar LIKE ? ESCAPE '\\' OR p.description_en LIKE ? ESCAPE '\\' OR p.description_ar LIKE ? ESCAPE '\\' OR b.name_en LIKE ? ESCAPE '\\' OR b.name_ar LIKE ? ESCAPE '\\' OR c.name_en LIKE ? ESCAPE '\\' OR c.name_ar LIKE ? ESCAPE '\\')`
      );
      binds.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }
    if (type && ALLOWED_PRODUCT_TYPES.has(type)) {
      where.push('p.product_type = ?');
      binds.push(type);
    }
    if (brand) {
      where.push('b.slug = ?');
      binds.push(brand);
    }
    if (gender === 'men' || gender === 'women' || gender === 'unisex') {
      where.push('(p.gender = ? OR p.gender = ?)');
      binds.push(gender, 'unisex');
    }
    if (shape) {
      where.push('LOWER(p.frame_shape) = LOWER(?)');
      binds.push(shape);
    }
    if (material) {
      where.push('LOWER(p.frame_material) = LOWER(?)');
      binds.push(material);
    }
    if (lensType) {
      where.push(`p.lens_type LIKE ? ESCAPE '\\'`);
      binds.push(`%${escapeSqlLike(lensType)}%`);
    }
    if (polarized === '1' || polarized === 'true') where.push('p.polarized = 1');
    if (inStock === '1' || inStock === 'true') where.push('p.stock > 0');
    if (isNew === '1' || isNew === 'true') where.push('p.is_new = 1');
    if (bestseller === '1' || bestseller === 'true') where.push('p.is_bestseller = 1');
    if (onSale === '1' || onSale === 'true') {
      where.push('p.compare_at_piastres IS NOT NULL AND p.compare_at_piastres > p.price_piastres');
    }
    if (minPricePiastres) {
      const mn = safeInt(minPricePiastres, -1);
      if (mn >= 0) {
        where.push('p.price_piastres >= ?');
        binds.push(mn);
      }
    }
    if (maxPricePiastres) {
      const mx = safeInt(maxPricePiastres, -1);
      if (mx >= 0) {
        where.push('p.price_piastres <= ?');
        binds.push(mx);
      }
    }

    const whereClause = where.join(' AND ');
    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM products p
       JOIN brands b ON p.brand_id = b.id
       JOIN categories c ON p.category_id = c.id
       WHERE ${whereClause}`
    )
      .bind(...binds)
      .first<{ total: number }>();

    const rows = await env.DB.prepare(
      `SELECT p.id, p.slug, p.name_ar, p.name_en, p.description_ar, p.description_en,
              p.price_piastres, p.compare_at_piastres, p.category_id, p.brand_id, p.image_url,
              p.product_type, p.frame_shape, p.frame_material, p.frame_color, p.frame_size,
              p.lens_color, p.gender, p.uv_protection, p.polarized, p.lens_type, p.specs_json,
              p.stock, p.is_featured, p.is_new, p.is_bestseller, p.popularity, p.is_active, p.is_demo,
              b.name_en AS brand_name_en, b.name_ar AS brand_name_ar, b.slug AS brand_slug, b.brand_type,
              c.name_en AS category_name_en, c.name_ar AS category_name_ar, c.slug AS category_slug
       FROM products p
       JOIN brands b ON p.brand_id = b.id
       JOIN categories c ON p.category_id = c.id
       WHERE ${whereClause}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`
    )
      .bind(...binds, limit, offset)
      .all();

    return publicJsonResponse(
      {
        currency: 'EGP',
        products: rows.results.map(hydrateProduct),
        pagination: {
          total: countRow?.total ?? 0,
          limit,
          offset,
          page: Math.floor(offset / limit) + 1,
          hasMore: offset + rows.results.length < (countRow?.total ?? 0),
        },
      },
      30,
      requestId,
      corsOrigin
    );
  }

  const prodMatch = path.match(/^\/api\/v1\/products\/([^/]+)$/);
  if (prodMatch && method === 'GET') {
    const idOrSlug = decodeURIComponent(prodMatch[1]);
    const isNum = /^\d+$/.test(idOrSlug);
    const row = await env.DB.prepare(
      `SELECT p.*, b.name_en AS brand_name_en, b.name_ar AS brand_name_ar, b.slug AS brand_slug,
              b.brand_type, b.description_en AS brand_description_en, b.description_ar AS brand_description_ar,
              c.name_en AS category_name_en, c.name_ar AS category_name_ar, c.slug AS category_slug
       FROM products p
       JOIN brands b ON p.brand_id = b.id
       JOIN categories c ON p.category_id = c.id
       WHERE p.is_active = 1 AND ${isNum ? 'p.id = ?' : 'p.slug = ?'} LIMIT 1`
    )
      .bind(isNum ? parseInt(idOrSlug, 10) : idOrSlug)
      .first<Record<string, unknown>>();

    if (!row) return errorResponse('Product not found.', 404, requestId, corsOrigin);

    const [variantsRes, imagesRes, relatedRes] = await env.DB.batch([
      env.DB.prepare(
        `SELECT id, product_id, sku, color, size, lens_option, price_piastres, stock, attributes_json
         FROM product_variants WHERE product_id = ? ORDER BY id ASC LIMIT 30`
      ).bind(row.id),
      env.DB.prepare(
        `SELECT id, url, alt_en, alt_ar, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC LIMIT 12`
      ).bind(row.id),
      env.DB.prepare(
        `SELECT p.id, p.slug, p.name_ar, p.name_en, p.price_piastres, p.compare_at_piastres, p.image_url,
                p.product_type, p.stock, p.polarized, p.is_new, p.is_bestseller,
                b.name_en AS brand_name_en, b.name_ar AS brand_name_ar, b.slug AS brand_slug, b.brand_type
         FROM products p JOIN brands b ON p.brand_id = b.id
         WHERE p.is_active = 1 AND p.id != ? AND (p.category_id = ? OR p.brand_id = ?)
         ORDER BY CASE WHEN b.slug = 'eissa-aly' THEN 0 ELSE 1 END, p.popularity DESC LIMIT 4`
      ).bind(row.id, row.category_id, row.brand_id),
    ]);

    return publicJsonResponse(
      {
        currency: 'EGP',
        product: hydrateProduct(row),
        images: imagesRes.results,
        variants: variantsRes.results.map((v) => ({
          ...v,
          attributes: safeJsonParse(String(v.attributes_json || '{}'), {}),
        })),
        related: relatedRes.results.map((r) => ({ ...r, polarized: Boolean(r.polarized) })),
      },
      30,
      requestId,
      corsOrigin
    );
  }

  // -------------------- MEDIA DELIVERY & PRIVATE PRESCRIPTION UPLOAD --------------------

  const publicMediaMatch = path.match(/^\/api\/v1\/media\/public\/([a-zA-Z0-9._-]+)$/);
  if (publicMediaMatch && method === 'GET') {
    const obj = await readR2Object(env.MEDIA_BUCKET, `public/${publicMediaMatch[1]}`);
    if (!obj) return errorResponse('Media not found.', 404, requestId, corsOrigin);
    const bytes = await obj.arrayBuffer();
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // PUBLIC R2 MEDIA MANAGER DELIVERY (/api/v1/media/media/{uuid}.{ext} or /api/v1/media/{uuid}.{ext})
  const managedMediaMatch = path.match(/^\/api\/v1\/media\/(?:media\/)?([a-f0-9-]{8,64}\.(?:jpg|jpeg|png|webp|gif|svg))$/i);
  if (managedMediaMatch && method === 'GET') {
    const filename = managedMediaMatch[1];
    const obj = await readR2Object(env.MEDIA_BUCKET, `media/${filename}`);
    if (!obj) return errorResponse('Media not found.', 404, requestId, corsOrigin);
    const bytes = await obj.arrayBuffer();
    const contentType = obj.httpMetadata?.contentType || 'application/octet-stream';
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    };
    if (contentType === 'image/svg+xml' || filename.toLowerCase().endsWith('.svg')) {
      headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    }
    return new Response(bytes, { status: 200, headers });
  }

  if (path === '/api/v1/prescriptions/upload' && method === 'POST') {
    if (!checkRateLimit(`rx_upload:${ip}`, 10, 60_000)) {
      return errorResponse('Too many upload requests.', 429, requestId, corsOrigin);
    }
    const formData = await request.formData().catch(() => null);
    if (!formData) return errorResponse('Multipart form data required.', 400, requestId, corsOrigin);
    const consent = formData.get('consent');
    if (consent !== 'true' && consent !== '1') {
      return errorResponse('Explicit customer consent is required to upload a prescription file.', 400, requestId, corsOrigin);
    }
    const phone = normalizePhone(String(formData.get('phone') || ''));
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return errorResponse('Prescription file is required.', 400, requestId, corsOrigin);
    }
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    try {
      const stored = await storePrivatePrescriptionFile(env.MEDIA_BUCKET, rawBytes);
      const uploadId = `rx_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
      const phoneHash = phone ? await sha256Hex(phone.slice(-6)) : '';
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
      await env.DB.prepare(
        `INSERT INTO prescription_upload_metadata (id, object_key, mime_type, file_size_bytes, customer_consent, owner_phone_hash, expires_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`
      )
        .bind(uploadId, stored.objectKey, stored.mimeType, stored.sizeBytes, phoneHash, expiresAt)
        .run();

      return jsonResponse(
        {
          ok: true,
          uploadId,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
        },
        201,
        requestId,
        corsOrigin
      );
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : 'Upload rejected.', 400, requestId, corsOrigin);
    }
  }

  const rxMediaMatch = path.match(/^\/api\/v1\/media\/prescriptions\/([a-zA-Z0-9_-]+)$/);
  if (rxMediaMatch && method === 'GET') {
    const uploadId = rxMediaMatch[1];
    const token = url.searchParams.get('token') || '';
    const secret = getSessionSecret(env);

    let authorized = false;
    if (token && (await verifyPrescriptionAccessToken(uploadId, token, secret))) {
      authorized = true;
    } else {
      const staff = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
      if (!(staff instanceof Response)) authorized = true;
    }
    if (!authorized) {
      return errorResponse('Unauthorized access to private prescription file.', 403, requestId, corsOrigin);
    }

    const meta = await env.DB.prepare(
      `SELECT object_key, mime_type FROM prescription_upload_metadata WHERE id = ? LIMIT 1`
    )
      .bind(uploadId)
      .first<{ object_key: string; mime_type: string }>();
    if (!meta) return errorResponse('Prescription file not found.', 404, requestId, corsOrigin);

    const obj = await readR2Object(env.MEDIA_BUCKET, meta.object_key);
    if (!obj) return errorResponse('Stored object unavailable.', 404, requestId, corsOrigin);

    return new Response(await obj.arrayBuffer(), {
      status: 200,
      headers: {
        'Content-Type': meta.mime_type,
        'Content-Disposition': `inline; filename="prescription-${uploadId}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // -------------------- CONTACT & NEWSLETTER --------------------

  if (path === '/api/v1/contact' && method === 'POST') {
    if (!checkRateLimit(`contact:${ip}`, 8, 60_000)) {
      return errorResponse('Too many messages submitted. Please wait.', 429, requestId, corsOrigin);
    }
    const body = await readJsonBody<{
      name?: string;
      email?: string;
      phone?: string;
      subject?: string;
      message?: string;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const name = cleanText(body.name, 120);
    const email = cleanText(body.email, 160);
    const phone = normalizePhone(cleanText(body.phone, 30));
    const subject = cleanText(body.subject, 160);
    const message = cleanText(body.message, 2000);
    if (!name || !message) {
      return errorResponse('Name and message are required.', 400, requestId, corsOrigin);
    }
    if (email && !isValidEmail(email)) {
      return errorResponse('Invalid email format.', 400, requestId, corsOrigin);
    }
    const ins = await env.DB.prepare(
      `INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)`
    )
      .bind(name, email, phone, subject, message)
      .run();
    return jsonResponse({ ok: true, id: ins.meta?.last_row_id }, 201, requestId, corsOrigin);
  }

  if (path === '/api/v1/newsletter' && method === 'POST') {
    if (!checkRateLimit(`newsletter:${ip}`, 10, 60_000)) {
      return errorResponse('Too many requests.', 429, requestId, corsOrigin);
    }
    const body = await readJsonBody<{ email?: string; locale?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const email = cleanText(body.email, 160).toLowerCase();
    if (!isValidEmail(email)) return errorResponse('Valid email required.', 400, requestId, corsOrigin);
    await env.DB.prepare(`INSERT OR IGNORE INTO newsletter_subscribers (email, locale) VALUES (?, ?)`)
      .bind(email, body.locale === 'ar' ? 'ar' : 'en')
      .run();
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // -------------------- PROMOTIONS & CHECKOUT ORDERS (EXACT EGP PIASTRES) --------------------

  if (path === '/api/v1/orders/validate-coupon' && method === 'POST') {
    const body = await readJsonBody<{ code?: string; subtotalPiastres?: number }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const code = cleanText(body.code, 40).toUpperCase();
    const subtotalPiastres = Math.max(0, safeInt(body.subtotalPiastres, 0));
    if (!code) return errorResponse('Promo code required.', 400, requestId, corsOrigin);

    const promo = await env.DB.prepare(
      `SELECT id, code, discount_type, discount_value, min_subtotal_piastres, max_uses, used_count, starts_at, ends_at
       FROM promotions WHERE code = ? AND is_active = 1 LIMIT 1`
    )
      .bind(code)
      .first<{
        id: number;
        code: string;
        discount_type: 'percent' | 'fixed_piastres';
        discount_value: number;
        min_subtotal_piastres: number;
        max_uses: number | null;
        used_count: number;
        starts_at: string | null;
        ends_at: string | null;
      }>();

    if (!promo) return errorResponse('Invalid promo code.', 404, requestId, corsOrigin);
    const nowIso = new Date().toISOString();
    if (promo.starts_at && new Date(promo.starts_at).toISOString() > nowIso) {
      return errorResponse('Promo code is not active yet.', 400, requestId, corsOrigin, 'PROMO_NOT_STARTED');
    }
    if (promo.ends_at && new Date(promo.ends_at).toISOString() < nowIso) {
      return errorResponse('Promo code has expired.', 400, requestId, corsOrigin, 'PROMO_EXPIRED');
    }
    if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
      return errorResponse('Promo code usage limit reached.', 400, requestId, corsOrigin, 'PROMO_EXHAUSTED');
    }
    if (subtotalPiastres < promo.min_subtotal_piastres) {
      return errorResponse(
        `Minimum subtotal of EGP ${(promo.min_subtotal_piastres / 100).toFixed(0)} required.`,
        400,
        requestId,
        corsOrigin
      );
    }
    const discountPiastres = computeDiscountPiastres(
      subtotalPiastres,
      promo.discount_type,
      promo.discount_value
    );
    return jsonResponse(
      {
        valid: true,
        code: promo.code,
        discountType: promo.discount_type,
        discountValue: promo.discount_value,
        discountPiastres,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/orders' && method === 'POST') {
    if (!checkRateLimit(`order:${ip}`, 15, 60_000)) {
      return errorResponse('Too many order attempts. Please wait.', 429, requestId, corsOrigin);
    }
    const body = await readJsonBody<{
      customerName?: string;
      phone?: string;
      email?: string;
      countryCode?: string;
      city?: string;
      address?: string;
      postalCode?: string;
      notes?: string;
      paymentMethod?: string;
      walletTransferred?: boolean;
      walletReference?: string;
      couponCode?: string;
      idempotencyKey?: string;
      prescriptionConsent?: boolean;
      prescriptionId?: number | null;
      prescriptionSnapshot?: Record<string, unknown> | null;
      items?: Array<{
        productId: number;
        variantId?: number | null;
        quantity: number;
        variantLabel?: string;
        prescription?: Record<string, unknown> | null;
      }>;
    }>(request);

    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const idempotencyKey = cleanText(request.headers.get('idempotency-key') || body.idempotencyKey, 80);
    if (idempotencyKey) {
      const existingOrder = await env.DB.prepare(
        `SELECT o.id, o.order_number, o.customer_name, o.phone, o.country_code, o.currency,
                o.subtotal_piastres, o.shipping_piastres, o.discount_piastres, o.total_piastres,
                o.status, o.prescription_status, o.created_at,
                p.provider AS payment_method, p.payment_status, p.instructions_note, p.external_reference
         FROM orders o LEFT JOIN payments p ON p.order_id = o.id
         WHERE o.idempotency_key = ? LIMIT 1`
      )
        .bind(idempotencyKey)
        .first<Record<string, unknown>>();
      if (existingOrder) {
        const walletMeta = parseWalletPaymentMeta(
          existingOrder.payment_method,
          existingOrder.external_reference,
          existingOrder.payment_status
        );
        return jsonResponse(
          {
            ok: true,
            duplicatePrevented: true,
            order: {
              id: existingOrder.id,
              orderNumber: existingOrder.order_number,
              customerName: existingOrder.customer_name,
              phone: existingOrder.phone,
              countryCode: existingOrder.country_code,
              currency: existingOrder.currency,
              subtotalPiastres: existingOrder.subtotal_piastres,
              shippingPiastres: existingOrder.shipping_piastres,
              discountPiastres: existingOrder.discount_piastres,
              totalPiastres: existingOrder.total_piastres,
              status: existingOrder.status,
              paymentStatus: existingOrder.payment_status,
              paymentMethod: walletMeta.paymentMethod,
              walletTransferred: walletMeta.walletTransferred,
              walletReference: walletMeta.walletReference,
              paymentInstructions: existingOrder.instructions_note,
              prescriptionStatus: existingOrder.prescription_status,
              createdAt: existingOrder.created_at,
            },
          },
          200,
          requestId,
          corsOrigin
        );
      }
    }

    const customerName = cleanText(body.customerName, 120);
    const phone = normalizePhone(cleanText(body.phone, 30));
    const email = cleanText(body.email, 160);
    const countryCode = cleanText(body.countryCode || 'EG', 5).toUpperCase();
    const city = cleanText(body.city, 80);
    const address = cleanText(body.address, 300);
    const notes = cleanText(body.notes, 500);
    const paymentMethod = cleanText(body.paymentMethod || 'cod', 30);
    const couponCode = cleanText(body.couponCode, 40).toUpperCase();
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (!customerName || phone.length < 7 || !city || !address) {
      return errorResponse('Please fill all required customer and shipping fields.', 400, requestId, corsOrigin);
    }
    if (email && !isValidEmail(email)) {
      return errorResponse('Invalid email format.', 400, requestId, corsOrigin);
    }
    if (rawItems.length === 0 || rawItems.length > 20) {
      return errorResponse('Cart must contain between 1 and 20 items.', 400, requestId, corsOrigin);
    }

    // Validate shipping destination against admin-configured zones
    const shippingOption = await resolveShippingForCountry(env.DB, countryCode);
    if (!shippingOption) {
      return errorResponse(
        `Delivery to country code "${countryCode}" is not currently enabled.`,
        400,
        requestId,
        corsOrigin,
        'COUNTRY_UNSUPPORTED'
      );
    }

    // Payment provider check (COD, Mobile Wallet, Manual Bank Transfer active, respecting site_settings)
    const paySettingRowEarly = await env.DB.prepare(
      `SELECT value_json FROM site_settings WHERE key = 'payment_config' LIMIT 1`
    ).first<{ value_json: string }>();
    const payCfgEarly = safeJsonParse<{
      codEnabled?: boolean;
      bankTransferEnabled?: boolean;
      walletEnabled?: boolean;
      walletNumber?: string;
      walletInstructionsAr?: string;
      walletInstructionsEn?: string;
      instructionsEn?: string;
    }>(paySettingRowEarly?.value_json, {});
    const provider = getPaymentProvider(paymentMethod);
    const methodDisabled =
      (paymentMethod === 'cod' && payCfgEarly.codEnabled === false) ||
      (paymentMethod === 'bank_transfer' && payCfgEarly.bankTransferEnabled === false) ||
      (paymentMethod === 'wallet' && payCfgEarly.walletEnabled === false);
    if (!provider.isAvailable(env) || paymentMethod === 'paymob' || methodDisabled) {
      return errorResponse(
        'Selected payment method is not currently available.',
        400,
        requestId,
        corsOrigin,
        'PAYMENT_UNAVAILABLE'
      );
    }

    // Authoritative server-side pricing from D1 (INTEGER EGP piastres)
    const resolvedItems: Array<{
      productId: number;
      variantId: number | null;
      sku: string;
      nameEn: string;
      nameAr: string;
      variantLabel: string;
      quantity: number;
      unitPricePiastres: number;
      lineTotalPiastres: number;
      productType: string;
      prescription: Record<string, unknown> | null;
    }> = [];

    let subtotalPiastres = 0;
    let hasPrescription = false;

    for (const item of rawItems) {
      const productId = safeInt(item.productId, 0);
      const qty = safeInt(item.quantity, 0);
      if (productId <= 0 || qty <= 0 || qty > 20) {
        return errorResponse('Invalid cart item quantity.', 400, requestId, corsOrigin);
      }

      const prod = await env.DB.prepare(
        `SELECT id, name_en, name_ar, price_piastres, stock, product_type, is_active FROM products WHERE id = ? LIMIT 1`
      )
        .bind(productId)
        .first<{
          id: number;
          name_en: string;
          name_ar: string;
          price_piastres: number;
          stock: number;
          product_type: string;
          is_active: number;
        }>();

      if (!prod || !prod.is_active) {
        return errorResponse(`Product #${productId} is unavailable.`, 400, requestId, corsOrigin);
      }

      let unitPricePiastres = prod.price_piastres;
      let variantId: number | null = null;
      let sku = '';
      let variantLabel = cleanText(item.variantLabel, 120);

      if (item.variantId !== undefined && item.variantId !== null && item.variantId !== 0) {
        const requestedVid = safeInt(item.variantId, -1);
        const vRow = await env.DB.prepare(
          `SELECT id, sku, color, size, price_piastres, stock, is_active FROM product_variants WHERE id = ? AND product_id = ? LIMIT 1`
        )
          .bind(requestedVid, prod.id)
          .first<{ id: number; sku: string; color: string; size: string; price_piastres: number; stock: number; is_active?: number }>();
        if (!vRow || vRow.is_active === 0) {
          return errorResponse(
            `Selected variant #${item.variantId} is invalid or unavailable for "${prod.name_en}".`,
            400,
            requestId,
            corsOrigin,
            'INVALID_VARIANT'
          );
        }
        if (prod.product_type !== 'prescription_lens' && vRow.stock < qty) {
          return errorResponse(
            `Insufficient stock for variant "${vRow.sku}". Only ${vRow.stock} left.`,
            409,
            requestId,
            corsOrigin,
            'OUT_OF_STOCK'
          );
        }
        variantId = vRow.id;
        sku = vRow.sku;
        unitPricePiastres = vRow.price_piastres;
        if (!variantLabel) variantLabel = [vRow.color, vRow.size].filter(Boolean).join(' / ');
      } else if (prod.product_type !== 'prescription_lens' && prod.stock < qty) {
        return errorResponse(
          `Insufficient stock for "${prod.name_en}". Only ${prod.stock} left.`,
          409,
          requestId,
          corsOrigin,
          'OUT_OF_STOCK'
        );
      }

      let rxFeePiastres = 0;
      const itemRx = item.prescription && typeof item.prescription === 'object' ? item.prescription : null;
      if (itemRx) {
        hasPrescription = true;
        const lensProductId = safeInt((itemRx as { lensProductId?: number }).lensProductId, 0);
        if (lensProductId > 0) {
          const lensRow = await env.DB.prepare(
            `SELECT price_piastres FROM products WHERE id = ? AND product_type = 'prescription_lens' AND is_active = 1 LIMIT 1`
          )
            .bind(lensProductId)
            .first<{ price_piastres: number }>();
          if (lensRow) rxFeePiastres = lensRow.price_piastres;
        }
      }
      if (prod.product_type === 'prescription_lens') {
        hasPrescription = true;
      }

      const finalUnit = unitPricePiastres + rxFeePiastres;
      const lineTotal = finalUnit * qty;
      subtotalPiastres += lineTotal;

      resolvedItems.push({
        productId: prod.id,
        variantId,
        sku,
        nameEn: prod.name_en,
        nameAr: prod.name_ar,
        variantLabel,
        quantity: qty,
        unitPricePiastres: finalUnit,
        lineTotalPiastres: lineTotal,
        productType: prod.product_type,
        prescription: itemRx,
      });
    }

    if (hasPrescription && !body.prescriptionConsent) {
      return errorResponse(
        'Explicit customer consent is required for orders including prescription details.',
        400,
        requestId,
        corsOrigin,
        'RX_CONSENT_REQUIRED'
      );
    }

    // Validate promotion server-side (strict: rejects invalid/expired/ineligible coupon codes!)
    let discountPiastres = 0;
    let appliedCoupon = '';
    let promoId: number | null = null;
    let promoHasMaxUses = false;
    if (couponCode) {
      const promo = await env.DB.prepare(
        `SELECT id, code, discount_type, discount_value, min_subtotal_piastres, max_uses, used_count,
                max_uses_per_customer, starts_at, ends_at
         FROM promotions WHERE code = ? AND is_active = 1 LIMIT 1`
      )
        .bind(couponCode)
        .first<{
          id: number;
          code: string;
          discount_type: 'percent' | 'fixed_piastres';
          discount_value: number;
          min_subtotal_piastres: number;
          max_uses: number | null;
          used_count: number;
          max_uses_per_customer: number | null;
          starts_at: string | null;
          ends_at: string | null;
        }>();
      if (!promo) {
        return errorResponse('Invalid or inactive promo code.', 400, requestId, corsOrigin, 'INVALID_COUPON');
      }
      const nowIso = new Date().toISOString();
      if (promo.starts_at && new Date(promo.starts_at).toISOString() > nowIso) {
        return errorResponse('Promo code is not active yet.', 400, requestId, corsOrigin, 'PROMO_NOT_STARTED');
      }
      if (promo.ends_at && new Date(promo.ends_at).toISOString() < nowIso) {
        return errorResponse('Promo code has expired.', 400, requestId, corsOrigin, 'PROMO_EXPIRED');
      }
      if (subtotalPiastres < promo.min_subtotal_piastres) {
        return errorResponse(
          `Minimum subtotal of EGP ${(promo.min_subtotal_piastres / 100).toFixed(0)} required for this coupon.`,
          400,
          requestId,
          corsOrigin,
          'PROMO_MIN_SUBTOTAL'
        );
      }
      if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
        return errorResponse('Promo code usage limit reached.', 409, requestId, corsOrigin, 'PROMO_EXHAUSTED');
      }
      if (promo.max_uses_per_customer !== null && promo.max_uses_per_customer > 0) {
        const custRedemptions = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt FROM promotion_redemptions WHERE promotion_id = ? AND customer_phone = ?`
        )
          .bind(promo.id, phone)
          .first<{ cnt: number }>();
        if ((custRedemptions?.cnt ?? 0) >= promo.max_uses_per_customer) {
          return errorResponse('You have already reached the usage limit for this coupon.', 409, requestId, corsOrigin, 'PROMO_CUSTOMER_LIMIT');
        }
      }
      discountPiastres = computeDiscountPiastres(subtotalPiastres, promo.discount_type, promo.discount_value);
      appliedCoupon = promo.code;
      promoId = promo.id;
      promoHasMaxUses = promo.max_uses !== null;
    }

    const afterDiscount = Math.max(0, subtotalPiastres - discountPiastres);
    const shippingPiastres = computeShippingPiastres(
      afterDiscount,
      shippingOption.feePiastres,
      shippingOption.freeThresholdPiastres
    );
    const totalPiastres = afterDiscount + shippingPiastres;

    // Atomic conditional stock decrements with compensation rollback (products + variants)
    const decremented: Array<{ productId: number; variantId: number | null; quantity: number; prevStock: number }> = [];
    const rollbackDecrements = async () => {
      for (const prev of decremented) {
        await env.DB.prepare(`UPDATE products SET stock = stock + ? WHERE id = ?`)
          .bind(prev.quantity, prev.productId)
          .run();
        if (prev.variantId) {
          await env.DB.prepare(`UPDATE product_variants SET stock = stock + ? WHERE id = ?`)
            .bind(prev.quantity, prev.variantId)
            .run();
        }
      }
    };

    for (const item of resolvedItems) {
      if (item.productType === 'prescription_lens') continue;
      const before = await env.DB.prepare(`SELECT stock FROM products WHERE id = ? LIMIT 1`)
        .bind(item.productId)
        .first<{ stock: number }>();

      const upd = await env.DB.prepare(
        `UPDATE products SET stock = stock - ?, popularity = popularity + ?, updated_at = datetime('now')
         WHERE id = ? AND stock >= ?`
      )
        .bind(item.quantity, item.quantity, item.productId, item.quantity)
        .run();

      if ((upd.meta?.changes ?? 0) === 0) {
        await rollbackDecrements();
        return errorResponse(
          `Stock depleted while completing order for "${item.nameEn}".`,
          409,
          requestId,
          corsOrigin,
          'OVERSELL_PREVENTED'
        );
      }

      if (item.variantId) {
        const vUpd = await env.DB.prepare(
          `UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?`
        )
          .bind(item.quantity, item.variantId, item.quantity)
          .run();
        if ((vUpd.meta?.changes ?? 0) === 0) {
          // Restore product stock we just decremented and any previous items
          await env.DB.prepare(`UPDATE products SET stock = stock + ? WHERE id = ?`)
            .bind(item.quantity, item.productId)
            .run();
          await rollbackDecrements();
          return errorResponse(
            `Variant stock depleted while completing order for "${item.nameEn}".`,
            409,
            requestId,
            corsOrigin,
            'VARIANT_OVERSELL_PREVENTED'
          );
        }
      }
      decremented.push({
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        prevStock: before?.stock ?? 0,
      });
    }

    // Atomically reserve coupon usage before finalizing order
    if (promoId) {
      const pUpd = promoHasMaxUses
        ? await env.DB.prepare(
            `UPDATE promotions SET used_count = used_count + 1 WHERE id = ? AND used_count < max_uses`
          )
            .bind(promoId)
            .run()
        : await env.DB.prepare(`UPDATE promotions SET used_count = used_count + 1 WHERE id = ?`)
            .bind(promoId)
            .run();
      if ((pUpd.meta?.changes ?? 0) === 0) {
        await rollbackDecrements();
        return errorResponse('Promo code usage limit reached.', 409, requestId, corsOrigin, 'PROMO_EXHAUSTED');
      }
    }

    // Create customer record
    const custIns = await env.DB.prepare(
      `INSERT INTO customers (full_name, phone, email) VALUES (?, ?, ?)`
    )
      .bind(customerName, phone, email)
      .run();
    const customerId = custIns.meta?.last_row_id ?? null;

    if (customerId) {
      await env.DB.prepare(
        `INSERT INTO addresses (customer_id, country_code, country_name, city, street_address, postal_code, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(customerId, countryCode, shippingOption.zoneNameEn, city, address, cleanText(body.postalCode, 20), notes)
        .run();
    }

    const orderNumber = generateOrderNumber();
    let linkedPrescriptionId: number | null = null;
    let rxPayload: Record<string, unknown> | null = resolvedItems.find((i) => i.prescription)?.prescription || null;
    if (body.prescriptionId && Number.isFinite(Number(body.prescriptionId))) {
      const rxRow = await env.DB.prepare(
        `SELECT * FROM prescriptions WHERE id = ? AND is_active = 1 LIMIT 1`
      )
        .bind(Number(body.prescriptionId))
        .first<Record<string, unknown>>();
      if (rxRow) {
        linkedPrescriptionId = Number(rxRow.id);
        rxPayload = {
          ...(rxPayload || {}),
          prescription_id: rxRow.id,
          prescription_type: rxRow.prescription_type,
          customer_name: rxRow.customer_name,
          customer_phone: rxRow.customer_phone,
          od_sphere: rxRow.od_sphere,
          od_cylinder: rxRow.od_cylinder,
          od_axis: rxRow.od_axis,
          od_add: rxRow.od_add,
          od_pd: rxRow.od_pd,
          os_sphere: rxRow.os_sphere,
          os_cylinder: rxRow.os_cylinder,
          os_axis: rxRow.os_axis,
          os_add: rxRow.os_add,
          os_pd: rxRow.os_pd,
          ipd: rxRow.ipd,
          contact_lens_brand: rxRow.contact_lens_brand,
          contact_lens_type: rxRow.contact_lens_type,
          contact_lens_base_curve: rxRow.contact_lens_base_curve,
          contact_lens_diameter: rxRow.contact_lens_diameter,
          od_contact_power: rxRow.od_contact_power,
          os_contact_power: rxRow.os_contact_power,
          contact_lens_quantity: rxRow.contact_lens_quantity,
          contact_lens_usage: rxRow.contact_lens_usage,
          prescription_image_url: rxRow.prescription_image_url,
          notes: rxRow.notes,
        };
      }
    } else if (!rxPayload && body.prescriptionSnapshot && typeof body.prescriptionSnapshot === 'object') {
      rxPayload = body.prescriptionSnapshot;
    }
    const finalHasPrescription = hasPrescription || Boolean(rxPayload);
    const prescriptionStatus = finalHasPrescription ? 'pending_review' : 'not_required';

    let orderIns;
    try {
      orderIns = await env.DB.prepare(
        `INSERT INTO orders (
           order_number, customer_id, customer_name, phone, email, country_code, shipping_zone_id,
           address_json, prescription_id, prescription_json, prescription_consent, prescription_status,
           subtotal_piastres, shipping_piastres, discount_piastres, tax_piastres, total_piastres,
           currency, coupon_code, status, notes, idempotency_key
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'EGP', ?, 'pending', ?, ?)`
      )
        .bind(
          orderNumber,
          customerId,
          customerName,
          phone,
          email,
          countryCode,
          shippingOption.zoneId,
          JSON.stringify({ countryCode, city, address, postalCode: cleanText(body.postalCode, 20) }),
          linkedPrescriptionId,
          rxPayload ? JSON.stringify(rxPayload) : null,
          finalHasPrescription ? 1 : 0,
          prescriptionStatus,
          subtotalPiastres,
          shippingPiastres,
          discountPiastres,
          totalPiastres,
          appliedCoupon,
          notes,
          idempotencyKey || null
        )
        .run();
    } catch (err) {
      if (!(err instanceof Error && /prescription_id/i.test(err.message))) throw err;
      orderIns = await env.DB.prepare(
        `INSERT INTO orders (
           order_number, customer_id, customer_name, phone, email, country_code, shipping_zone_id,
           address_json, prescription_json, prescription_consent, prescription_status,
           subtotal_piastres, shipping_piastres, discount_piastres, tax_piastres, total_piastres,
           currency, coupon_code, status, notes, idempotency_key
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'EGP', ?, 'pending', ?, ?)`
      )
        .bind(
          orderNumber,
          customerId,
          customerName,
          phone,
          email,
          countryCode,
          shippingOption.zoneId,
          JSON.stringify({ countryCode, city, address, postalCode: cleanText(body.postalCode, 20) }),
          rxPayload ? JSON.stringify(rxPayload) : null,
          finalHasPrescription ? 1 : 0,
          prescriptionStatus,
          subtotalPiastres,
          shippingPiastres,
          discountPiastres,
          totalPiastres,
          appliedCoupon,
          notes,
          idempotencyKey || null
        )
        .run();
    }
    const orderId = Number(orderIns.meta?.last_row_id ?? 0);
    await createCloudflareDataAdapter(env).orders.recordOperation({
      idempotencyKey: idempotencyKey || `order:${orderNumber}`,
      entityType: 'order',
      operation: 'order.create',
      platformKey: 'cloudflare_workers',
      entityRef: orderNumber,
      syncState: 'committed',
    });

    const walletNumber = cleanText(payCfgEarly.walletNumber, 30) || DEFAULT_WALLET_NUMBER;
    const walletTransferred = paymentMethod === 'wallet' ? Boolean(body.walletTransferred) : false;
    const walletReference = paymentMethod === 'wallet' ? cleanText(body.walletReference, 80) : '';
    const paymentInit = await provider.initiate(
      {
        orderNumber,
        amountPiastres: totalPiastres,
        currency: 'EGP',
        customerName,
        phone,
        email,
        walletNumber,
        walletTransferred,
        walletReference,
      },
      env,
      paymentMethod === 'wallet'
        ? payCfgEarly.walletInstructionsAr || payCfgEarly.walletInstructionsEn
        : payCfgEarly.instructionsEn
    );

    const followUpStmts: D1PreparedStatement[] = [
      ...resolvedItems.map((it) =>
        env.DB.prepare(
          `INSERT INTO order_items (order_id, product_id, variant_id, product_name_en, product_name_ar, variant_label, sku, quantity, unit_price_piastres, line_total_piastres)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          orderId,
          it.productId,
          it.variantId,
          it.nameEn,
          it.nameAr,
          it.variantLabel,
          it.sku,
          it.quantity,
          it.unitPricePiastres,
          it.lineTotalPiastres
        )
      ),
      env.DB.prepare(
        `INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_email)
         VALUES (?, NULL, 'pending', 'Order placed via storefront checkout', 'customer')`
      ).bind(orderId),
      env.DB.prepare(
        `INSERT INTO payments (order_id, provider, payment_status, amount_piastres, currency, external_reference, instructions_note)
         VALUES (?, ?, ?, ?, 'EGP', ?, ?)`
      ).bind(
        orderId,
        paymentInit.provider,
        paymentInit.paymentStatus,
        totalPiastres,
        paymentInit.externalReference || '',
        paymentInit.instructionsNote
      ),
      ...decremented.map((d) =>
        env.DB.prepare(
          `INSERT INTO inventory_movements (product_id, variant_id, delta, previous_stock, new_stock, reason, actor_email)
           VALUES (?, ?, ?, ?, ?, ?, 'checkout')`
        ).bind(d.productId, d.variantId, -d.quantity, d.prevStock, Math.max(0, d.prevStock - d.quantity), `Order ${orderNumber}`)
      ),
    ];

    // Link all uploaded prescription files to this order
    for (const it of resolvedItems) {
      const uploadId = it.prescription ? cleanText((it.prescription as { uploadId?: string }).uploadId, 60) : '';
      if (uploadId) {
        followUpStmts.push(
          env.DB.prepare(`UPDATE prescription_upload_metadata SET order_id = ? WHERE id = ?`).bind(orderId, uploadId)
        );
      }
    }

    if (promoId) {
      followUpStmts.push(
        env.DB.prepare(
          `INSERT INTO promotion_redemptions (promotion_id, order_id, customer_phone, discount_piastres) VALUES (?, ?, ?, ?)`
        ).bind(promoId, orderId, phone, discountPiastres)
      );
    }

    await env.DB.batch(followUpStmts);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);

    return jsonResponse(
      {
        ok: true,
        order: {
          id: orderId,
          orderNumber,
          customerName,
          phone,
          countryCode,
          currency: 'EGP',
          subtotalPiastres,
          shippingPiastres,
          discountPiastres,
          totalPiastres,
          status: 'pending',
          paymentStatus: paymentInit.paymentStatus,
          paymentMethod: paymentInit.publicMethod,
          walletTransferred: Boolean(paymentInit.walletTransferred),
          walletReference: paymentInit.walletReference || '',
          paymentInstructions: paymentInit.instructionsNote,
          prescriptionStatus,
          prescriptionId: linkedPrescriptionId,
          prescription: rxPayload,
          items: resolvedItems,
          createdAt: new Date().toISOString(),
        },
      },
      201,
      requestId,
      corsOrigin
    );
  }

  const orderTrackMatch = path.match(/^\/api\/v1\/orders\/([^/]+)$/);
  if (orderTrackMatch && method === 'GET') {
    const orderNumber = decodeURIComponent(orderTrackMatch[1]).toUpperCase();
    const phoneParam = normalizePhone(cleanText(url.searchParams.get('phone'), 30));

    let order: Record<string, unknown> | null = null;
    try {
      order = await env.DB.prepare(
        `SELECT o.id, o.order_number, o.customer_name, o.phone, o.country_code, o.address_json,
                o.prescription_id, o.prescription_json,
                o.prescription_status, o.subtotal_piastres, o.shipping_piastres, o.discount_piastres,
                o.total_piastres, o.currency, o.coupon_code, o.status, o.created_at,
                p.provider AS payment_method, p.payment_status, p.instructions_note, p.external_reference
         FROM orders o
         LEFT JOIN payments p ON p.order_id = o.id
         WHERE o.order_number = ? LIMIT 1`
      )
        .bind(orderNumber)
        .first<Record<string, unknown>>();
    } catch (err) {
      if (!(err instanceof Error && /prescription_id/i.test(err.message))) throw err;
      order = await env.DB.prepare(
        `SELECT o.id, o.order_number, o.customer_name, o.phone, o.country_code, o.address_json,
                o.prescription_json,
                o.prescription_status, o.subtotal_piastres, o.shipping_piastres, o.discount_piastres,
                o.total_piastres, o.currency, o.coupon_code, o.status, o.created_at,
                p.provider AS payment_method, p.payment_status, p.instructions_note, p.external_reference
         FROM orders o
         LEFT JOIN payments p ON p.order_id = o.id
         WHERE o.order_number = ? LIMIT 1`
      )
        .bind(orderNumber)
        .first<Record<string, unknown>>();
    }

    if (!order) return errorResponse('Order not found.', 404, requestId, corsOrigin);

    const storedPhone = normalizePhone(String(order.phone || ''));
    if (!phoneParam || phoneParam.length < 4 || !storedPhone.endsWith(phoneParam.slice(-6))) {
      return errorResponse('Phone verification required to view this order.', 403, requestId, corsOrigin);
    }

    const itemsRes = await env.DB.prepare(
      `SELECT product_name_en, product_name_ar, variant_label, quantity, unit_price_piastres, line_total_piastres
       FROM order_items WHERE order_id = ? ORDER BY id ASC`
    )
      .bind(order.id)
      .all();

    const walletMeta = parseWalletPaymentMeta(
      order.payment_method,
      order.external_reference,
      order.payment_status
    );

    return jsonResponse(
      {
        order: {
          orderNumber: order.order_number,
          customerName: order.customer_name,
          countryCode: order.country_code,
          currency: order.currency,
          subtotalPiastres: order.subtotal_piastres,
          shippingPiastres: order.shipping_piastres,
          discountPiastres: order.discount_piastres,
          totalPiastres: order.total_piastres,
          status: order.status,
          paymentMethod: walletMeta.paymentMethod,
          paymentStatus: order.payment_status,
          walletTransferred: walletMeta.walletTransferred,
          walletReference: walletMeta.walletReference,
          paymentInstructions: order.instructions_note,
          prescriptionStatus: order.prescription_status,
          prescriptionId: order.prescription_id ?? null,
          prescription: order.prescription_json ? safeJsonParse(String(order.prescription_json), null) : null,
          address: safeJsonParse(String(order.address_json || '{}'), {}),
          items: itemsRes.results,
          createdAt: order.created_at,
        },
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // CUSTOMER WALLET TRANSFER CONFIRMATION (phone-verified, sets 'manual_review' — never auto-'paid')
  const walletConfirmMatch = path.match(/^\/api\/v1\/orders\/([^/]+)\/wallet-transfer$/);
  if (walletConfirmMatch && method === 'POST') {
    if (!checkRateLimit(`wallet-confirm:${ip}`, 10, 60_000)) {
      return errorResponse('Too many attempts. Please wait a moment.', 429, requestId, corsOrigin);
    }
    const orderNumber = decodeURIComponent(walletConfirmMatch[1]).toUpperCase();
    const body = await readJsonBody<{ phone?: string; walletReference?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const phoneParam = normalizePhone(cleanText(body.phone, 30));
    const walletReference = cleanText(body.walletReference, 80);

    const order = await env.DB.prepare(
      `SELECT o.id, o.phone, p.id AS payment_id, p.provider AS payment_method, p.payment_status, p.external_reference
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.order_number = ? LIMIT 1`
    )
      .bind(orderNumber)
      .first<{
        id: number;
        phone: string;
        payment_id: number | null;
        payment_method: string | null;
        payment_status: string | null;
        external_reference: string | null;
      }>();

    if (!order || !order.payment_id) return errorResponse('Order not found.', 404, requestId, corsOrigin);

    const storedPhone = normalizePhone(String(order.phone || ''));
    if (!phoneParam || phoneParam.length < 4 || !storedPhone.endsWith(phoneParam.slice(-6))) {
      return errorResponse('Phone verification required to update this order.', 403, requestId, corsOrigin);
    }

    const meta = parseWalletPaymentMeta(order.payment_method, order.external_reference, order.payment_status);
    if (meta.paymentMethod !== 'wallet') {
      return errorResponse('This order does not use mobile wallet payment.', 400, requestId, corsOrigin);
    }

    const currentStatus = String(order.payment_status || 'pending');
    if (currentStatus === 'paid' || currentStatus === 'refunded' || currentStatus === 'failed') {
      return jsonResponse(
        {
          ok: true,
          paymentStatus: currentStatus,
          walletTransferred: currentStatus === 'paid' || meta.walletTransferred,
          walletReference: meta.walletReference,
        },
        200,
        requestId,
        corsOrigin
      );
    }

    const mergedRef = walletReference || meta.walletReference;
    const encoded = encodeWalletReference(true, mergedRef);
    await env.DB.prepare(
      `UPDATE payments
       SET payment_status = 'manual_review', external_reference = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(encoded, order.payment_id)
      .run();

    return jsonResponse(
      {
        ok: true,
        paymentStatus: 'manual_review',
        walletTransferred: true,
        walletReference: mergedRef,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // -------------------- AI ASSISTANT (KV SNAPSHOT ONLY — ZERO D1 READS) --------------------

  if (path === '/api/v1/chat' && method === 'POST') {
    if (!checkRateLimit(`chat:${ip}`, 20, 60_000)) {
      return errorResponse('Rate limit reached. Please wait a moment.', 429, requestId, corsOrigin);
    }
    const body = await readJsonBody<{ message?: string; history?: ChatMessageInput[]; lang?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const message = cleanText(body.message, 500);
    if (!message) return errorResponse('Message is required.', 400, requestId, corsOrigin);
    const preferredLang: 'ar' | 'en' = body.lang === 'ar' ? 'ar' : 'en';

    const snapshot = await readCatalogSnapshotFromKV(env.CATALOG_CACHE);
    const kvGroq = await readCachedIntegrationKeyFromKV(env.CATALOG_CACHE, env, 'groq');
    const resolvedGroqKeys = kvGroq?.apiKey || env.GROQ_KEYS;

    if (!snapshot) {
      return jsonResponse(
        {
          configured: Boolean(resolvedGroqKeys && resolvedGroqKeys.trim().length >= 10),
          language: preferredLang,
          errorCode: 'CACHE_UNAVAILABLE',
          recommendedProducts: [],
          reply:
            preferredLang === 'ar'
              ? 'نسخة الكتالوج المؤقتة غير متاحة حالياً. يرجى استخدام البحث أو التواصل مع الدعم.'
              : 'The cached catalog snapshot is currently unavailable. Please use search or contact support.',
        },
        503,
        requestId,
        corsOrigin
      );
    }

    const result = await runGroqShoppingAssistant({
      message,
      history: Array.isArray(body.history) ? body.history : [],
      preferredLang,
      snapshot,
      groqKeysRaw: resolvedGroqKeys,
      kv: env.CATALOG_CACHE,
    });
    return jsonResponse(result, 200, requestId, corsOrigin);
  }

  // -------------------- SECURE OWNER BOOTSTRAP & ADMIN AUTH --------------------

  if (path === '/api/v1/admin/status' && method === 'GET') {
    const ownerRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM user_roles ur JOIN roles r ON ur.role_id = r.id WHERE r.name = 'owner'`
    ).first<{ cnt: number }>();
    const hasOwner = (ownerRow?.cnt ?? 0) > 0;
    const bootstrapConfigured = Boolean(env.BOOTSTRAP_SECRET && env.BOOTSTRAP_SECRET.trim().length >= 16);
    const previewClaimAllowed = !hasOwner && !bootstrapConfigured && env.ENVIRONMENT === 'preview';
    return jsonResponse(
      {
        hasOwner,
        bootstrapConfigured,
        previewClaimAllowed,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  /**
   * SECURE FIRST-OWNER BOOTSTRAP:
   * - Requires BOOTSTRAP_SECRET configured server-side (env binding / `wrangler secret put`).
   * - NEVER allows public unauthenticated claiming!
   * - Permanently locked (409) as soon as ANY owner account exists in D1.
   */
  if (path === '/api/v1/admin/bootstrap' && method === 'POST') {
    if (!checkRateLimit(`bootstrap:${ip}`, 5, 60_000)) {
      return errorResponse('Too many attempts.', 429, requestId, corsOrigin);
    }
    const configuredSecret = (env.BOOTSTRAP_SECRET || '').trim();
    const isPreviewOneTimeClaim = configuredSecret.length < 16 && env.ENVIRONMENT === 'preview';
    if (configuredSecret.length < 16 && !isPreviewOneTimeClaim) {
      return errorResponse(
        'Owner bootstrap secret is not configured on the server. Set BOOTSTRAP_SECRET or provision via Wrangler CLI.',
        403,
        requestId,
        corsOrigin,
        'BOOTSTRAP_DISABLED'
      );
    }
    const ownerRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM user_roles ur JOIN roles r ON ur.role_id = r.id WHERE r.name = 'owner'`
    ).first<{ cnt: number }>();
    if ((ownerRow?.cnt ?? 0) > 0) {
      return errorResponse(
        'Bootstrap is permanently disabled because an owner account already exists.',
        409,
        requestId,
        corsOrigin,
        'ALREADY_BOOTSTRAPPED'
      );
    }

    const body = await readJsonBody<{
      bootstrapSecret?: string;
      email?: string;
      username?: string;
      fullName?: string;
      password?: string;
      requirePasswordRotation?: boolean;
      mustRotatePassword?: boolean;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    if (!isPreviewOneTimeClaim) {
      const suppliedSecret = request.headers.get('x-bootstrap-secret') || cleanText(body.bootstrapSecret, 256);
      if (!suppliedSecret || !timingSafeEqual(suppliedSecret, configuredSecret)) {
        return errorResponse('Invalid bootstrap secret.', 403, requestId, corsOrigin, 'INVALID_BOOTSTRAP_SECRET');
      }
    }

    const rawUsername = cleanText(body.username, 60).toLowerCase() || (cleanText(body.email, 160).split('@')[0] || 'admin').toLowerCase();
    if (!isValidUsername(rawUsername)) {
      return errorResponse('Username must be 3–40 characters (letters, numbers, ., _, -).', 400, requestId, corsOrigin);
    }
    const rawEmail = cleanText(body.email, 160).toLowerCase();
    if (rawEmail && !isValidEmail(rawEmail)) {
      return errorResponse('Invalid optional email format.', 400, requestId, corsOrigin);
    }
    // Keep UNIQUE NOT NULL column satisfied when email is omitted
    const storedEmail = rawEmail || `${rawUsername}@internal.eissa-aly.local`;
    const fullName = cleanText(body.fullName, 120) || 'Store Owner';
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 10 || password.length > 128) {
      return errorResponse('Password must be between 10 and 128 characters.', 400, requestId, corsOrigin);
    }

    const mustRotate = body.requirePasswordRotation === true || body.mustRotatePassword === true ? 1 : 0;
    const passwordHash = await hashPassword(password);
    let userId = 0;
    try {
      const ins = await env.DB.prepare(
        `INSERT INTO users (email, username, full_name, password_hash, is_active, must_rotate_password) VALUES (?, ?, ?, ?, 1, ?)`
      )
        .bind(storedEmail, rawUsername, fullName, passwordHash, mustRotate)
        .run();
      userId = Number(ins.meta?.last_row_id ?? 0);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('Username or email already exists.', 409, requestId, corsOrigin, 'DUPLICATE_USER');
      }
      throw err;
    }

    // Re-check owner count immediately after insert to guard against concurrent bootstrap races
    const postOwnerCheck = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM user_roles ur JOIN roles r ON ur.role_id = r.id WHERE r.name = 'owner'`
    ).first<{ cnt: number }>();
    if ((postOwnerCheck?.cnt ?? 0) > 0) {
      await env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(userId).run();
      return errorResponse('Bootstrap is permanently disabled because an owner account already exists.', 409, requestId, corsOrigin, 'ALREADY_BOOTSTRAPPED');
    }

    await assignUserRole(env.DB, userId, 'owner');
    await writeAuditLog(env.DB, { id: userId, email: rawUsername }, 'owner.bootstrap', 'user', userId, { username: rawUsername }, requestId);
    const sess = await createServerSession(env, userId, request);
    const { roles, permissions } = await loadUserRolesAndPermissions(env.DB, userId);

    return jsonResponse(
      {
        ok: true,
        user: {
          id: userId,
          email: rawEmail,
          username: rawUsername,
          fullName,
          mustRotatePassword: Boolean(mustRotate),
          roles,
          permissions,
        },
        csrfToken: sess.csrfToken,
      },
      201,
      requestId,
      corsOrigin,
      { 'Set-Cookie': sess.cookie }
    );
  }

  if (path === '/api/v1/admin/login' && method === 'POST') {
    if (!checkRateLimit(`login:${ip}`, 8, 60_000)) {
      return errorResponse('Too many login attempts. Please wait a minute.', 429, requestId, corsOrigin);
    }
    const body = await readJsonBody<{
      identifier?: string;
      email?: string;
      username?: string;
      password?: string;
      totpCode?: string;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const identifier = cleanText(body.username || body.identifier || body.email, 160).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!identifier || !password) {
      return errorResponse('Invalid username or password.', 400, requestId, corsOrigin);
    }

    const user = await env.DB.prepare(
      `SELECT id, email, username, full_name, password_hash, is_active, must_rotate_password
       FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1`
    )
      .bind(identifier, identifier)
      .first<{
        id: number;
        email: string;
        username: string;
        full_name: string;
        password_hash: string;
        is_active: number;
        must_rotate_password: number;
      }>();

    // Generic error message so username existence is never leaked
    if (!user || !user.is_active || !(await verifyPassword(password, user.password_hash))) {
      return errorResponse('Invalid username or password.', 401, requestId, corsOrigin, 'INVALID_CREDENTIALS');
    }

    // Check optional Admin Staff 2FA (TOTP)
    try {
      const totpRow = await env.DB.prepare(
        `SELECT secret, is_enabled, backup_codes FROM admin_totp WHERE user_id = ? AND is_enabled = 1 LIMIT 1`
      )
        .bind(user.id)
        .first<{ secret: string; is_enabled: number; backup_codes: string | null }>();
      if (totpRow && totpRow.is_enabled) {
        const providedCode = cleanText(body.totpCode, 20);
        if (!providedCode) {
          const pendingToken = await signPending2faToken(user.id, getSessionSecret(env), 300);
          return jsonResponse(
            { ok: false, requires2FA: true, pendingToken },
            200,
            requestId,
            corsOrigin
          );
        }
        const totpOk = await verifyTotpCode(totpRow.secret, providedCode, 1, 30);
        if (!totpOk) {
          const backupRes = await verifyAndConsumeBackupCode(providedCode, totpRow.backup_codes);
          if (!backupRes.valid) {
            return errorResponse('Invalid authenticator code.', 401, requestId, corsOrigin, 'INVALID_TOTP');
          }
          await env.DB.prepare(`UPDATE admin_totp SET backup_codes = ? WHERE user_id = ?`)
            .bind(backupRes.remainingJson, user.id)
            .run();
        }
      }
    } catch {
      // Ignore if admin_totp table does not exist before migration 0017
    }

    const sess = await createServerSession(env, user.id, request);
    const { roles, permissions } = await loadUserRolesAndPermissions(env.DB, user.id);
    await writeAuditLog(env.DB, { id: user.id, email: user.username }, 'auth.login', 'session', sess.sessionId, {}, requestId);

    return jsonResponse(
      {
        ok: true,
        user: {
          id: user.id,
          email: user.email.endsWith('@internal.eissa-aly.local') ? '' : user.email,
          username: user.username,
          fullName: user.full_name,
          mustRotatePassword: Boolean(user.must_rotate_password),
          roles,
          permissions,
        },
        csrfToken: sess.csrfToken,
      },
      200,
      requestId,
      corsOrigin,
      { 'Set-Cookie': sess.cookie }
    );
  }

  if (path === '/api/v1/admin/logout' && method === 'POST') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (!(auth instanceof Response)) {
      await revokeSession(env.DB, auth.sessionId);
      await writeAuditLog(env.DB, auth, 'auth.logout', 'session', auth.sessionId, {}, requestId);
    }
    return jsonResponse(
      { ok: true },
      200,
      requestId,
      corsOrigin,
      { 'Set-Cookie': buildSessionCookie('', request, 0) }
    );
  }

  if (path === '/api/v1/admin/me' && method === 'GET') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    return jsonResponse(
      {
        user: {
          id: auth.id,
          email: auth.email.endsWith('@internal.eissa-aly.local') ? '' : auth.email,
          username: auth.username,
          fullName: auth.fullName,
          mustRotatePassword: auth.mustRotatePassword,
          roles: auth.roles,
          permissions: auth.permissions,
        },
        csrfToken: auth.csrfToken,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/change-password' && method === 'POST') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<{ currentPassword?: string; newPassword?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword || newPassword.length < 10 || newPassword.length > 128) {
      return errorResponse('Current password and a new password (10–128 chars) are required.', 400, requestId, corsOrigin);
    }
    if (currentPassword === newPassword) {
      return errorResponse('New password must be different from current password.', 400, requestId, corsOrigin);
    }
    const row = await env.DB.prepare(`SELECT password_hash FROM users WHERE id = ? LIMIT 1`)
      .bind(auth.id)
      .first<{ password_hash: string }>();
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
      return errorResponse('Current password is incorrect.', 403, requestId, corsOrigin, 'INVALID_CURRENT_PASSWORD');
    }
    const nextHash = await hashPassword(newPassword);
    await env.DB.prepare(
      `UPDATE users SET password_hash = ?, must_rotate_password = 0, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(nextHash, auth.id)
      .run();
    // Revoke ALL prior sessions and issue a fresh session
    await revokeAllUserSessions(env.DB, auth.id);
    const sess = await createServerSession(env, auth.id, request);
    await writeAuditLog(env.DB, auth, 'auth.password_changed', 'user', auth.id, {}, requestId);
    return jsonResponse(
      { ok: true, csrfToken: sess.csrfToken, mustRotatePassword: false },
      200,
      requestId,
      corsOrigin,
      { 'Set-Cookie': sess.cookie }
    );
  }

  if (path === '/api/v1/admin/update-profile' && method === 'POST') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<{ username?: string; fullName?: string; email?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const nextUsername = body.username !== undefined ? cleanText(body.username, 60).toLowerCase() : auth.username;
    if (!isValidUsername(nextUsername)) {
      return errorResponse('Username must be 3–40 characters (letters, numbers, ., _, -).', 400, requestId, corsOrigin);
    }
    const nextFullName = body.fullName !== undefined ? cleanText(body.fullName, 120) : auth.fullName;
    const rawEmail = body.email !== undefined ? cleanText(body.email, 160).toLowerCase() : auth.email;
    if (rawEmail && !rawEmail.endsWith('@internal.eissa-aly.local') && !isValidEmail(rawEmail)) {
      return errorResponse('Invalid optional email format.', 400, requestId, corsOrigin);
    }
    const storedEmail = rawEmail || `${nextUsername}@internal.eissa-aly.local`;
    try {
      await env.DB.prepare(
        `UPDATE users SET username = ?, full_name = ?, email = ?, updated_at = datetime('now') WHERE id = ?`
      )
        .bind(nextUsername, nextFullName, storedEmail, auth.id)
        .run();
      await writeAuditLog(env.DB, auth, 'auth.profile_updated', 'user', auth.id, { username: nextUsername }, requestId);
      return jsonResponse({ ok: true, username: nextUsername, fullName: nextFullName }, 200, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('Username or email is already taken.', 409, requestId, corsOrigin, 'DUPLICATE_USER');
      }
      throw err;
    }
  }

  // -------------------- PROTECTED ADMIN RBAC ROUTES --------------------

  if (path === '/api/v1/admin/dashboard' && method === 'GET') {
    const auth = await requirePermission(request, env, 'dashboard:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const [oStats, pStats, lowStock, recentOrders, rxCount, msgCount] = await env.DB.batch([
      env.DB.prepare(
        `SELECT COUNT(*) AS total_orders,
                COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_piastres ELSE 0 END), 0) AS total_revenue_piastres,
                COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_orders
         FROM orders`
      ),
      env.DB.prepare(
        `SELECT COUNT(*) AS total_products,
                COALESCE(SUM(CASE WHEN stock <= 5 AND product_type != 'prescription_lens' THEN 1 ELSE 0 END), 0) AS low_stock_count
         FROM products`
      ),
      env.DB.prepare(
        `SELECT p.id, p.name_en, p.name_ar, p.stock, p.price_piastres, b.name_en AS brand_name_en
         FROM products p JOIN brands b ON p.brand_id = b.id
         WHERE p.stock <= 5 AND p.product_type != 'prescription_lens'
         ORDER BY p.stock ASC LIMIT 10`
      ),
      env.DB.prepare(
        `SELECT o.id, o.order_number, o.customer_name, o.total_piastres, o.status,
                o.prescription_status, o.is_demo, o.created_at, p.payment_status, p.provider AS payment_method
         FROM orders o LEFT JOIN payments p ON p.order_id = o.id
         ORDER BY o.created_at DESC LIMIT 8`
      ),
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM orders WHERE prescription_status = 'pending_review'`),
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM contact_messages WHERE status = 'new'`),
    ]);

    const os = (oStats.results[0] || {}) as Record<string, number>;
    const ps = (pStats.results[0] || {}) as Record<string, number>;
    return jsonResponse(
      {
        currency: 'EGP',
        stats: {
          totalOrders: os.total_orders ?? 0,
          totalRevenuePiastres: os.total_revenue_piastres ?? 0,
          pendingOrders: os.pending_orders ?? 0,
          totalProducts: ps.total_products ?? 0,
          lowStockCount: ps.low_stock_count ?? 0,
          pendingPrescriptions: ((rxCount.results[0] || {}) as Record<string, number>).cnt ?? 0,
          newMessages: ((msgCount.results[0] || {}) as Record<string, number>).cnt ?? 0,
        },
        lowStockProducts: lowStock.results,
        recentOrders: recentOrders.results,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/cache/refresh' && method === 'POST') {
    const auth = await requirePermission(request, env, 'cache:refresh', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const snap = await rebuildCatalogSnapshot(env.DB, env.CATALOG_CACHE);
    await writeAuditLog(env.DB, auth, 'cache.refresh', 'kv', 'catalog:v2', { count: snap?.products.length ?? 0 }, requestId);
    return jsonResponse({ ok: Boolean(snap), count: snap?.products.length ?? 0 }, 200, requestId, corsOrigin);
  }

  // ADMIN PRODUCTS & IMAGES
  if (path === '/api/v1/admin/products' && method === 'GET') {
    const auth = await requirePermission(request, env, 'products:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const q = cleanText(url.searchParams.get('q'), 80);
    const limit = clampInt(url.searchParams.get('limit'), 35, 1, 50);
    const offset = clampInt(url.searchParams.get('offset'), 0, 0, 10000);
    const where: string[] = ['1=1'];
    const binds: unknown[] = [];
    if (q) {
      const pat = `%${escapeSqlLike(q)}%`;
      where.push(`(p.name_en LIKE ? ESCAPE '\\' OR p.name_ar LIKE ? ESCAPE '\\' OR b.name_en LIKE ? ESCAPE '\\')`);
      binds.push(pat, pat, pat);
    }
    const w = where.join(' AND ');
    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM products p JOIN brands b ON p.brand_id = b.id WHERE ${w}`
    )
      .bind(...binds)
      .first<{ total: number }>();
    const rows = await env.DB.prepare(
      `SELECT p.*, b.name_en AS brand_name_en, b.name_ar AS brand_name_ar, b.slug AS brand_slug,
              c.name_en AS category_name_en, c.name_ar AS category_name_ar
       FROM products p JOIN brands b ON p.brand_id = b.id JOIN categories c ON p.category_id = c.id
       WHERE ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`
    )
      .bind(...binds, limit, offset)
      .all();
    return jsonResponse({ products: rows.results.map(hydrateProduct), total: countRow?.total ?? 0 }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/products' && method === 'POST') {
    const auth = await requirePermission(request, env, 'products:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const nameEn = cleanText(body.name_en, 160);
    const nameAr = cleanText(body.name_ar, 160);
    const productType = cleanText(body.product_type, 40);
    const pricePiastres = safeInt(body.price_piastres, -1);
    const compareAtPiastres = body.compare_at_piastres ? safeInt(body.compare_at_piastres, 0) : null;
    const categoryId = safeInt(body.category_id, 0);
    const brandId = safeInt(body.brand_id, 0);
    const stock = Math.max(0, safeInt(body.stock, 0));

    if (!nameEn || !nameAr || !ALLOWED_PRODUCT_TYPES.has(productType) || pricePiastres < 0 || categoryId <= 0 || brandId <= 0) {
      return errorResponse('Missing or invalid product fields.', 400, requestId, corsOrigin);
    }

    const slug = `${slugify(nameEn) || 'product'}-${Math.floor(Math.random() * 900 + 100)}`;
    const imageUrl = sanitizeImageUrl(body.image_url) || '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg';
    const gender = body.gender === 'men' || body.gender === 'women' ? body.gender : 'unisex';
    const costPiastres = body.cost_piastres ? Math.max(0, safeInt(body.cost_piastres, 0)) : null;

    const ins = await env.DB.prepare(
      `INSERT INTO products (
         slug, sku, name_ar, name_en, description_ar, description_en, price_piastres, compare_at_piastres, cost_piastres,
         category_id, brand_id, image_url, product_type, frame_shape, frame_material, frame_color,
         frame_size, lens_color, gender, uv_protection, polarized, lens_type, stock,
         is_featured, is_new, is_bestseller, is_active, is_demo,
         seo_title_en, seo_title_ar, seo_description_en, seo_description_ar
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    )
      .bind(
        slug,
        cleanText(body.sku, 80),
        nameAr,
        nameEn,
        cleanText(body.description_ar, 1200),
        cleanText(body.description_en, 1200),
        pricePiastres,
        compareAtPiastres && compareAtPiastres > 0 ? compareAtPiastres : null,
        costPiastres,
        categoryId,
        brandId,
        imageUrl,
        productType,
        cleanText(body.frame_shape, 40),
        cleanText(body.frame_material, 40),
        cleanText(body.frame_color, 60),
        cleanText(body.frame_size, 40),
        cleanText(body.lens_color, 60),
        gender,
        cleanText(body.uv_protection, 60),
        body.polarized ? 1 : 0,
        cleanText(body.lens_type, 60),
        stock,
        body.is_featured ? 1 : 0,
        body.is_new ? 1 : 0,
        body.is_bestseller ? 1 : 0,
        body.is_active === false ? 0 : 1,
        cleanText(body.seo_title_en, 160),
        cleanText(body.seo_title_ar, 160),
        cleanText(body.seo_description_en, 320),
        cleanText(body.seo_description_ar, 320)
      )
      .run();

    const id = Number(ins.meta?.last_row_id ?? 0);
    await writeAuditLog(env.DB, auth, 'product.create', 'product', id, { nameEn, pricePiastres }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true, id, slug }, 201, requestId, corsOrigin);
  }

  const adminProdMatch = path.match(/^\/api\/v1\/admin\/products\/(\d+)$/);
  if (adminProdMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'products:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(adminProdMatch[1], 10);
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const existing = await env.DB.prepare(`SELECT id, image_url FROM products WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<{ id: number; image_url: string }>();
    if (!existing) return errorResponse('Product not found.', 404, requestId, corsOrigin);

    const nameEn = cleanText(body.name_en, 160);
    const nameAr = cleanText(body.name_ar, 160);
    const productType = cleanText(body.product_type, 40);
    const pricePiastres = safeInt(body.price_piastres, -1);
    const compareAtPiastres = body.compare_at_piastres ? safeInt(body.compare_at_piastres, 0) : null;
    const categoryId = safeInt(body.category_id, 0);
    const brandId = safeInt(body.brand_id, 0);
    const stock = Math.max(0, safeInt(body.stock, 0));
    if (!nameEn || !nameAr || !ALLOWED_PRODUCT_TYPES.has(productType) || pricePiastres < 0 || categoryId <= 0 || brandId <= 0) {
      return errorResponse('Invalid product fields.', 400, requestId, corsOrigin);
    }

    const imageUrl = sanitizeImageUrl(body.image_url) || existing.image_url;
    const gender = body.gender === 'men' || body.gender === 'women' ? body.gender : 'unisex';
    const costPiastres =
      body.cost_piastres !== undefined && body.cost_piastres !== null && body.cost_piastres !== ''
        ? Math.max(0, safeInt(body.cost_piastres, 0))
        : null;
    await env.DB.prepare(
      `UPDATE products SET
         sku = ?, name_ar = ?, name_en = ?, description_ar = ?, description_en = ?,
         price_piastres = ?, compare_at_piastres = ?, cost_piastres = ?, category_id = ?, brand_id = ?,
         image_url = ?, product_type = ?, frame_shape = ?, frame_material = ?,
         frame_color = ?, frame_size = ?, lens_color = ?, gender = ?, uv_protection = ?,
         polarized = ?, lens_type = ?, stock = ?, is_featured = ?, is_new = ?, is_bestseller = ?,
         seo_title_en = ?, seo_title_ar = ?, seo_description_en = ?, seo_description_ar = ?,
         is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        cleanText(body.sku, 80),
        nameAr,
        nameEn,
        cleanText(body.description_ar, 1200),
        cleanText(body.description_en, 1200),
        pricePiastres,
        compareAtPiastres && compareAtPiastres > 0 ? compareAtPiastres : null,
        costPiastres,
        categoryId,
        brandId,
        imageUrl,
        productType,
        cleanText(body.frame_shape, 40),
        cleanText(body.frame_material, 40),
        cleanText(body.frame_color, 60),
        cleanText(body.frame_size, 40),
        cleanText(body.lens_color, 60),
        gender,
        cleanText(body.uv_protection, 60),
        body.polarized ? 1 : 0,
        cleanText(body.lens_type, 60),
        stock,
        body.is_featured ? 1 : 0,
        body.is_new ? 1 : 0,
        body.is_bestseller ? 1 : 0,
        cleanText(body.seo_title_en, 160),
        cleanText(body.seo_title_ar, 160),
        cleanText(body.seo_description_en, 320),
        cleanText(body.seo_description_ar, 320),
        body.is_active === false ? 0 : 1,
        id
      )
      .run();

    await writeAuditLog(env.DB, auth, 'product.update', 'product', id, { nameEn, pricePiastres }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true, id }, 200, requestId, corsOrigin);
  }

  if (adminProdMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'products:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(adminProdMatch[1], 10);
    await env.DB.prepare(`DELETE FROM products WHERE id = ?`).bind(id).run();
    await writeAuditLog(env.DB, auth, 'product.delete', 'product', id, {}, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ADMIN BRANDS (EISSA ALY locked order #1, private_label)
  if (path === '/api/v1/admin/brands' && method === 'GET') {
    const auth = await requirePermission(request, env, 'products:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id) AS product_count
       FROM brands b
       ORDER BY CASE WHEN b.slug = 'eissa-aly' THEN 0 ELSE 1 END, b.display_order ASC, b.id ASC LIMIT 50`
    ).all();
    return jsonResponse(
      {
        brands: res.results.map((b) => ({
          ...b,
          is_active: Boolean(b.is_active),
          show_in_marquee: Boolean(b.show_in_marquee),
        })),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/brands' && method === 'POST') {
    const auth = await requirePermission(request, env, 'brands:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const nameEn = cleanText(body.name_en, 100);
    const nameAr = cleanText(body.name_ar, 100);
    if (!nameEn || !nameAr) return errorResponse('Arabic and English names required.', 400, requestId, corsOrigin);
    const slug = slugify(nameEn) || `brand-${Date.now()}`;
    const order = Math.max(2, safeInt(body.display_order, 20));
    try {
      const ins = await env.DB.prepare(
        `INSERT INTO brands (name_ar, name_en, slug, logo_url, description_ar, description_en, brand_type, is_active, show_in_marquee, display_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          nameAr,
          nameEn,
          slug,
          sanitizeImageUrl(body.logo_url),
          cleanText(body.description_ar, 600),
          cleanText(body.description_en, 600),
          body.brand_type === 'private_label' ? 'private_label' : 'international',
          body.is_active === false ? 0 : 1,
          body.show_in_marquee === false ? 0 : 1,
          order
        )
        .run();
      const id = Number(ins.meta?.last_row_id ?? 0);
      await writeAuditLog(env.DB, auth, 'brand.create', 'brand', id, { nameEn }, requestId);
      scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
      return jsonResponse({ ok: true, id, slug }, 201, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('A brand with this slug already exists.', 409, requestId, corsOrigin, 'DUPLICATE_BRAND');
      }
      throw err;
    }
  }

  const adminBrandMatch = path.match(/^\/api\/v1\/admin\/brands\/(\d+)$/);
  if (adminBrandMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'brands:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(adminBrandMatch[1], 10);
    const existing = await env.DB.prepare(`SELECT slug, logo_url FROM brands WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<{ slug: string; logo_url: string }>();
    if (!existing) return errorResponse('Brand not found.', 404, requestId, corsOrigin);
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const nameAr = cleanText(body.name_ar, 100);
    const nameEn = cleanText(body.name_en, 100);
    if (!nameAr || !nameEn) {
      return errorResponse('Arabic and English brand names are required.', 400, requestId, corsOrigin);
    }
    const logoUrl = body.logo_url !== undefined ? sanitizeImageUrl(body.logo_url) : existing.logo_url;
    const isEissa = existing.slug === 'eissa-aly';
    await env.DB.prepare(
      `UPDATE brands SET name_ar = ?, name_en = ?, logo_url = ?, description_ar = ?, description_en = ?,
                         brand_type = ?, is_active = ?, show_in_marquee = ?, display_order = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        nameAr,
        nameEn,
        logoUrl,
        cleanText(body.description_ar, 600),
        cleanText(body.description_en, 600),
        isEissa ? 'private_label' : body.brand_type === 'private_label' ? 'private_label' : 'international',
        isEissa ? 1 : body.is_active === false ? 0 : 1,
        isEissa ? 1 : body.show_in_marquee === false ? 0 : 1,
        isEissa ? 1 : Math.max(2, safeInt(body.display_order, 20)),
        id
      )
      .run();
    await writeAuditLog(env.DB, auth, 'brand.update', 'brand', id, { isEissa }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  if (adminBrandMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'brands:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(adminBrandMatch[1], 10);
    const existing = await env.DB.prepare(`SELECT slug, brand_type FROM brands WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<{ slug: string; brand_type: string }>();
    if (!existing) return errorResponse('Brand not found.', 404, requestId, corsOrigin);
    if (existing.slug === 'eissa-aly' || existing.brand_type === 'private_label') {
      return errorResponse('The EISSA ALY house brand cannot be deleted.', 400, requestId, corsOrigin);
    }
    const prodCount = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM products WHERE brand_id = ?`)
      .bind(id)
      .first<{ cnt: number }>();
    if ((prodCount?.cnt ?? 0) > 0) {
      return errorResponse('Cannot delete a brand that still has linked products. Deactivate it instead.', 409, requestId, corsOrigin);
    }
    await env.DB.prepare(`DELETE FROM brands WHERE id = ?`).bind(id).run();
    await writeAuditLog(env.DB, auth, 'brand.delete', 'brand', id, { slug: existing.slug }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ADMIN CATEGORIES
  if (path === '/api/v1/admin/categories' && method === 'GET') {
    const auth = await requirePermission(request, env, 'products:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
       FROM categories c ORDER BY c.display_order ASC, c.id ASC LIMIT 30`
    ).all();
    return jsonResponse({ categories: res.results }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/categories' && method === 'POST') {
    const auth = await requirePermission(request, env, 'categories:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const nameEn = cleanText(body.name_en, 100);
    const nameAr = cleanText(body.name_ar, 100);
    if (!nameEn || !nameAr) return errorResponse('Arabic and English names required.', 400, requestId, corsOrigin);
    const slug = slugify(nameEn) || `cat-${Date.now()}`;
    const parentId = body.parent_id ? safeInt(body.parent_id, 0) || null : null;
    try {
      const ins = await env.DB.prepare(
        `INSERT INTO categories (slug, name_ar, name_en, description_ar, description_en, display_order, parent_id, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          slug,
          nameAr,
          nameEn,
          cleanText(body.description_ar, 400),
          cleanText(body.description_en, 400),
          Math.max(1, safeInt(body.display_order, 10)),
          parentId,
          body.is_active === false ? 0 : 1
        )
        .run();
      const id = Number(ins.meta?.last_row_id ?? 0);
      await writeAuditLog(env.DB, auth, 'category.create', 'category', id, { nameEn }, requestId);
      scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
      return jsonResponse({ ok: true, id }, 201, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('A category with this slug already exists.', 409, requestId, corsOrigin, 'DUPLICATE_CATEGORY');
      }
      throw err;
    }
  }

  // ADMIN ORDERS & PAYMENTS
  if (path === '/api/v1/admin/orders' && method === 'GET') {
    const auth = await requirePermission(request, env, 'orders:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const status = cleanText(url.searchParams.get('status'), 30);
    const q = cleanText(url.searchParams.get('q'), 80);
    const limit = clampInt(url.searchParams.get('limit'), 30, 1, 50);
    const offset = clampInt(url.searchParams.get('offset'), 0, 0, 10000);
    const where: string[] = ['1=1'];
    const binds: unknown[] = [];
    if (status && ALLOWED_ORDER_STATUSES.has(status)) {
      where.push('o.status = ?');
      binds.push(status);
    }
    if (q) {
      const pat = `%${escapeSqlLike(q)}%`;
      where.push(`(o.order_number LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\' OR o.phone LIKE ? ESCAPE '\\')`);
      binds.push(pat, pat, pat);
    }
    const w = where.join(' AND ');
    const rows = await env.DB.prepare(
      `SELECT o.*, p.id AS payment_id, p.provider AS payment_method, p.payment_status, p.external_reference
       FROM orders o LEFT JOIN payments p ON p.order_id = o.id
       WHERE ${w} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
    )
      .bind(...binds, limit, offset)
      .all<Record<string, unknown>>();

    const canReadRx = auth.permissions.includes('orders:read_rx') || auth.roles.includes('owner');
    const orders = await Promise.all(
      rows.results.map(async (o) => {
        const itemsRes = await env.DB.prepare(`SELECT * FROM order_items WHERE order_id = ?`).bind(o.id).all();
        const walletMeta = parseWalletPaymentMeta(o.payment_method, o.external_reference, o.payment_status);
        return {
          ...o,
          payment_method: walletMeta.paymentMethod,
          walletTransferred: walletMeta.walletTransferred,
          walletReference: walletMeta.walletReference,
          address: safeJsonParse(String(o.address_json || '{}'), {}),
          items: itemsRes.results,
          // Mask private prescription JSON unless caller has orders:read_rx permission
          prescription: canReadRx && o.prescription_json ? safeJsonParse(String(o.prescription_json), null) : null,
          prescription_json: undefined,
        };
      })
    );
    return jsonResponse({ orders }, 200, requestId, corsOrigin);
  }

  const adminOrderStatusMatch = path.match(/^\/api\/v1\/admin\/orders\/(\d+)\/status$/);
  if (adminOrderStatusMatch && method === 'PATCH') {
    const auth = await requirePermission(request, env, 'orders:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(adminOrderStatusMatch[1], 10);
    const body = await readJsonBody<{ status?: string; payment_status?: string; prescription_status?: string; note?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    if (body.status !== undefined && !ALLOWED_ORDER_STATUSES.has(body.status)) {
      return errorResponse(`Invalid order status "${body.status}". Allowed: ${Array.from(ALLOWED_ORDER_STATUSES).join(', ')}`, 400, requestId, corsOrigin, 'INVALID_ORDER_STATUS');
    }
    if (body.payment_status !== undefined && !ALLOWED_PAYMENT_STATUSES.has(body.payment_status)) {
      return errorResponse(`Invalid payment status "${body.payment_status}". Allowed: ${Array.from(ALLOWED_PAYMENT_STATUSES).join(', ')}`, 400, requestId, corsOrigin, 'INVALID_PAYMENT_STATUS');
    }
    if (body.prescription_status !== undefined && !ALLOWED_RX_STATUSES.has(body.prescription_status)) {
      return errorResponse(`Invalid prescription status "${body.prescription_status}". Allowed: ${Array.from(ALLOWED_RX_STATUSES).join(', ')}`, 400, requestId, corsOrigin, 'INVALID_RX_STATUS');
    }

    const existing = await env.DB.prepare(`SELECT status, order_number, stock_restored FROM orders WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<{ status: string; order_number: string; stock_restored: number }>();
    if (!existing) return errorResponse('Order not found.', 404, requestId, corsOrigin);

    if (body.status) {
      await env.DB.batch([
        env.DB.prepare(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).bind(body.status, id),
        env.DB.prepare(
          `INSERT INTO order_status_history (order_id, from_status, to_status, note, actor_user_id, actor_email)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(id, existing.status, body.status, cleanText(body.note, 200), auth.id, auth.username),
      ]);

      // Restore product & variant stock ONCE when transitioning to 'cancelled'
      if (body.status === 'cancelled' && existing.status !== 'cancelled' && !existing.stock_restored) {
        const itemsRes = await env.DB.prepare(
          `SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?`
        )
          .bind(id)
          .all<{ product_id: number | null; variant_id: number | null; quantity: number }>();
        const restockStmts: D1PreparedStatement[] = [
          env.DB.prepare(`UPDATE orders SET stock_restored = 1 WHERE id = ?`).bind(id),
        ];
        for (const it of itemsRes.results) {
          if (it.product_id) {
            const pRow = await env.DB.prepare(`SELECT stock, product_type FROM products WHERE id = ? LIMIT 1`)
              .bind(it.product_id)
              .first<{ stock: number; product_type: string }>();
            if (pRow && pRow.product_type !== 'prescription_lens') {
              restockStmts.push(
                env.DB.prepare(`UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`)
                  .bind(it.quantity, it.product_id),
                env.DB.prepare(
                  `INSERT INTO inventory_movements (product_id, variant_id, delta, previous_stock, new_stock, reason, actor_user_id, actor_email)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
                ).bind(
                  it.product_id,
                  it.variant_id,
                  it.quantity,
                  pRow.stock,
                  pRow.stock + it.quantity,
                  `Cancelled order ${existing.order_number}`,
                  auth.id,
                  auth.username
                )
              );
            }
          }
          if (it.variant_id) {
            restockStmts.push(
              env.DB.prepare(`UPDATE product_variants SET stock = stock + ? WHERE id = ?`).bind(it.quantity, it.variant_id)
            );
          }
        }
        await env.DB.batch(restockStmts);
        scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
      }
    }
    if (body.payment_status) {
      await env.DB.prepare(`UPDATE payments SET payment_status = ?, updated_at = datetime('now') WHERE order_id = ?`)
        .bind(body.payment_status, id)
        .run();
    }
    if (body.prescription_status) {
      await env.DB.prepare(`UPDATE orders SET prescription_status = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(body.prescription_status, id)
        .run();
    }
    // Automatically promote customer to "trusted" after first paid payment or delivered order
    if (body.status === 'delivered' || body.payment_status === 'paid') {
      await markCustomerTrustedByOrder(env.DB, id);
    }
    await writeAuditLog(env.DB, auth, 'order.status_update', 'order', id, {
      status: body.status,
      payment_status: body.payment_status,
      prescription_status: body.prescription_status,
    }, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ADMIN INVENTORY
  if (path === '/api/v1/admin/stock/adjust' && method === 'POST') {
    const auth = await requirePermission(request, env, 'inventory:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<{ productId?: number; delta?: number; reason?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const productId = safeInt(body.productId, 0);
    const delta = safeInt(body.delta, 0);
    const reason = cleanText(body.reason, 200) || 'Manual adjustment';
    const prod = await env.DB.prepare(`SELECT id, stock FROM products WHERE id = ? LIMIT 1`)
      .bind(productId)
      .first<{ id: number; stock: number }>();
    if (!prod) return errorResponse('Product not found.', 404, requestId, corsOrigin);
    const newStock = Math.max(0, prod.stock + delta);
    await env.DB.batch([
      env.DB.prepare(`UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?`).bind(newStock, productId),
      env.DB.prepare(
        `INSERT INTO inventory_movements (product_id, delta, previous_stock, new_stock, reason, actor_user_id, actor_email)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(productId, newStock - prod.stock, prod.stock, newStock, reason, auth.id, auth.email),
    ]);
    await writeAuditLog(env.DB, auth, 'inventory.adjust', 'product', productId, { previous: prod.stock, next: newStock, reason }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true, newStock }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/inventory/logs' && method === 'GET') {
    const auth = await requirePermission(request, env, 'inventory:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT m.*, p.name_en, p.name_ar FROM inventory_movements m
       JOIN products p ON m.product_id = p.id
       ORDER BY m.created_at DESC, m.id DESC LIMIT 40`
    ).all();
    return jsonResponse({ logs: res.results }, 200, requestId, corsOrigin);
  }

  // ADMIN SHIPPING ZONES & RATES
  if (path === '/api/v1/admin/shipping' && method === 'GET') {
    const auth = await requirePermission(request, env, 'shipping:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT z.*, r.id AS rate_id, r.label_en, r.label_ar, r.fee_piastres,
              r.free_threshold_piastres, r.estimated_min_days, r.estimated_max_days, r.is_active AS rate_active
       FROM shipping_zones z LEFT JOIN shipping_rates r ON r.zone_id = z.id ORDER BY z.id ASC`
    ).all<Record<string, unknown>>();
    return jsonResponse(
      {
        zones: res.results.map((r) => ({
          ...r,
          countries: safeJsonParse<string[]>(String(r.countries_json || '[]'), []),
          is_active: Boolean(r.is_active),
        })),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  const adminShippingMatch = path.match(/^\/api\/v1\/admin\/shipping\/(\d+)$/);
  if (adminShippingMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'shipping:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const zoneId = parseInt(adminShippingMatch[1], 10);
    const body = await readJsonBody<{
      is_active?: boolean;
      countries?: string[];
      fee_piastres?: number;
      free_threshold_piastres?: number | null;
      estimated_min_days?: number;
      estimated_max_days?: number;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const countriesJson = Array.isArray(body.countries)
      ? JSON.stringify(body.countries.map((c) => cleanText(c, 4).toUpperCase()).filter(Boolean))
      : undefined;

    await env.DB.prepare(
      `UPDATE shipping_zones SET is_active = ? ${countriesJson ? ', countries_json = ?' : ''} WHERE id = ?`
    )
      .bind(...(countriesJson ? [body.is_active ? 1 : 0, countriesJson, zoneId] : [body.is_active ? 1 : 0, zoneId]))
      .run();

    if (typeof body.fee_piastres === 'number') {
      await env.DB.prepare(
        `UPDATE shipping_rates SET fee_piastres = ?, free_threshold_piastres = ?,
                                    estimated_min_days = ?, estimated_max_days = ?, is_active = ?
         WHERE zone_id = ?`
      )
        .bind(
          Math.max(0, safeInt(body.fee_piastres, 0)),
          body.free_threshold_piastres !== null && body.free_threshold_piastres !== undefined
            ? Math.max(0, safeInt(body.free_threshold_piastres, 0))
            : null,
          Math.max(1, safeInt(body.estimated_min_days, 2)),
          Math.max(1, safeInt(body.estimated_max_days, 5)),
          body.is_active ? 1 : 0,
          zoneId
        )
        .run();
    }
    await writeAuditLog(env.DB, auth, 'shipping.update', 'shipping_zone', zoneId, { isActive: body.is_active }, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ADMIN SITE SETTINGS (Contact/Social, Bank Instructions, Homepage Banners)
  if (path === '/api/v1/admin/settings' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(`SELECT key, value_json, updated_at FROM site_settings`).all<{
      key: string;
      value_json: string;
      updated_at: string;
    }>();
    const settings: Record<string, unknown> = {};
    for (const r of res.results) settings[r.key] = safeJsonParse(r.value_json, {});
    return jsonResponse({ settings }, 200, requestId, corsOrigin);
  }

  const settingMatch = path.match(/^\/api\/v1\/admin\/settings\/([a-z_]+)$/);
  if (settingMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const key = settingMatch[1];
    if (
      ![
        'store_info',
        'contact_social',
        'payment_config',
        'homepage_banner',
        'currency_config',
        'domain_config',
        'failover_config',
      ].includes(key)
    ) {
      return errorResponse('Unsupported settings key.', 400, requestId, corsOrigin);
    }
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const payload: Record<string, unknown> =
      key === 'store_info'
        ? {
            storeNameEn: cleanText(body.storeNameEn, 120),
            storeNameAr: cleanText(body.storeNameAr, 120),
            taglineEn: cleanText(body.taglineEn, 240),
            taglineAr: cleanText(body.taglineAr, 240),
            addressEn: cleanText(body.addressEn, 240),
            addressAr: cleanText(body.addressAr, 240),
            logoUrl: sanitizeImageUrl(body.logoUrl),
            faviconUrl: sanitizeImageUrl(body.faviconUrl),
          }
        : body;
    await env.DB.prepare(
      `INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
    )
      .bind(key, JSON.stringify(payload))
      .run();
    if (key === 'domain_config') {
      await syncAllowedOriginsToKV(env.CATALOG_CACHE, {
        ...DEFAULT_DOMAIN_CONFIG,
        ...(payload as Partial<DomainConfig>),
      });
    }
    await writeAuditLog(env.DB, auth, 'settings.update', 'site_setting', key, {}, requestId);
    return jsonResponse({ ok: true, value: payload }, 200, requestId, corsOrigin);
  }

  // ADMIN THEME SETTINGS (owner / manager via 'settings:write')
  if (path === '/api/v1/admin/theme' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    let theme: ThemeConfig = { ...DEFAULT_THEME_CONFIG };
    let updatedAt: string | null = null;
    let updatedBy: number | null = null;
    let updatedByName: string | null = null;

    try {
      const row = await env.DB.prepare(
        `SELECT t.config_json, t.updated_at, t.updated_by, u.full_name, u.username
         FROM theme_settings t
         LEFT JOIN users u ON u.id = t.updated_by
         WHERE t.id = 1
         LIMIT 1`
      ).first<{
        config_json: string;
        updated_at: string;
        updated_by: number | null;
        full_name: string | null;
        username: string | null;
      }>();
      if (row) {
        const parsed = safeJsonParse<unknown>(row.config_json, null);
        const checked = validateThemePayload(parsed);
        if (checked.ok) theme = checked.config;
        updatedAt = row.updated_at || null;
        updatedBy = typeof row.updated_by === 'number' ? row.updated_by : null;
        updatedByName = row.full_name || row.username || null;
      }
    } catch {
      // If migration 0005 has not been applied yet, safely return default theme
    }

    return jsonResponse({ theme, updatedAt, updatedBy, updatedByName }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/theme' && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const body = await readJsonBody<unknown>(request);
    if (!body) {
      return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin, 'INVALID_BODY');
    }

    const validated = validateThemePayload(body);
    if (!validated.ok) {
      return errorResponse(validated.error, 400, requestId, corsOrigin, 'INVALID_THEME');
    }

    const configJson = JSON.stringify(validated.config);
    await env.DB.prepare(
      `INSERT INTO theme_settings (id, config_json, updated_at, updated_by)
       VALUES (1, ?, datetime('now'), ?)
       ON CONFLICT(id) DO UPDATE SET
         config_json = excluded.config_json,
         updated_at = datetime('now'),
         updated_by = excluded.updated_by`
    )
      .bind(configJson, auth.id)
      .run();

    try {
      await env.CATALOG_CACHE.delete('theme:v1');
    } catch {
      // Non-fatal cache invalidation error
    }

    const savedRow = await env.DB.prepare(
      `SELECT updated_at FROM theme_settings WHERE id = 1 LIMIT 1`
    ).first<{ updated_at: string }>();
    const updatedAt = savedRow?.updated_at || new Date().toISOString();

    await writeAuditLog(
      env.DB,
      auth,
      'theme.update',
      'theme_settings',
      1,
      {
        name: validated.config.name,
        primary: validated.config.primary,
        secondary: validated.config.secondary,
        accent: validated.config.accent,
        glowIntensity: validated.config.glowIntensity,
        mode: validated.config.mode,
      },
      requestId
    );

    return jsonResponse(
      {
        ok: true,
        theme: validated.config,
        updatedAt,
        updatedBy: auth.id,
        updatedByName: auth.fullName || auth.username,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // ADMIN FONT MANAGER (owner / manager via 'settings:write')
  if (path === '/api/v1/admin/fonts' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    let fonts: FontConfig = { ...DEFAULT_FONT_CONFIG };
    let updatedAt: string | null = null;
    let updatedBy: number | null = null;
    let updatedByName: string | null = null;
    try {
      const row = await env.DB.prepare(
        `SELECT f.heading_font, f.body_font, f.arabic_font, f.google_fonts_url,
                f.updated_at, f.updated_by, u.full_name, u.username
         FROM font_settings f
         LEFT JOIN users u ON u.id = f.updated_by
         WHERE f.id = 1
         LIMIT 1`
      ).first<{
        heading_font: string;
        body_font: string;
        arabic_font: string;
        google_fonts_url: string;
        updated_at: string;
        updated_by: number | null;
        full_name: string | null;
        username: string | null;
      }>();
      if (row) {
        const checked = validateFontPayload({
          heading_font: row.heading_font,
          body_font: row.body_font,
          arabic_font: row.arabic_font,
          google_fonts_url: row.google_fonts_url || '',
        });
        if (checked.ok) fonts = checked.config;
        updatedAt = row.updated_at || null;
        updatedBy = typeof row.updated_by === 'number' ? row.updated_by : null;
        updatedByName = row.full_name || row.username || null;
      }
    } catch {
      // Safe defaults
    }
    return jsonResponse({ fonts, updatedAt, updatedBy, updatedByName }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/fonts' && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const body = await readJsonBody<unknown>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin, 'INVALID_BODY');

    const validated = validateFontPayload(body);
    if (!validated.ok) return errorResponse(validated.error, 400, requestId, corsOrigin, 'INVALID_FONTS');

    await env.DB.prepare(
      `INSERT INTO font_settings (id, heading_font, body_font, arabic_font, google_fonts_url, updated_at, updated_by)
       VALUES (1, ?, ?, ?, ?, datetime('now'), ?)
       ON CONFLICT(id) DO UPDATE SET
         heading_font = excluded.heading_font,
         body_font = excluded.body_font,
         arabic_font = excluded.arabic_font,
         google_fonts_url = excluded.google_fonts_url,
         updated_at = datetime('now'),
         updated_by = excluded.updated_by`
    )
      .bind(
        validated.config.heading_font,
        validated.config.body_font,
        validated.config.arabic_font,
        validated.config.google_fonts_url,
        auth.id
      )
      .run();

    try {
      await env.CATALOG_CACHE.delete('fonts:v1');
    } catch {
      // Non-fatal
    }

    const savedRow = await env.DB.prepare(`SELECT updated_at FROM font_settings WHERE id = 1 LIMIT 1`).first<{
      updated_at: string;
    }>();
    const updatedAt = savedRow?.updated_at || new Date().toISOString();

    await writeAuditLog(
      env.DB,
      auth,
      'fonts.update',
      'font_settings',
      1,
      {
        heading_font: validated.config.heading_font,
        body_font: validated.config.body_font,
        arabic_font: validated.config.arabic_font,
      },
      requestId
    );

    return jsonResponse(
      {
        ok: true,
        fonts: validated.config,
        updatedAt,
        updatedBy: auth.id,
        updatedByName: auth.fullName || auth.username,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // ADMIN HOMEPAGE MANAGER (owner / manager via 'settings:write')
  if (path === '/api/v1/admin/homepage' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    let config: HomepageConfig = cloneDefaultHomepageConfig();
    let updatedAt: string | null = null;
    let updatedBy: number | null = null;
    let updatedByName: string | null = null;
    try {
      const row = await env.DB.prepare(
        `SELECT h.config_json, h.updated_at, h.updated_by, u.full_name, u.username
         FROM homepage_settings h
         LEFT JOIN users u ON u.id = h.updated_by
         WHERE h.id = 1
         LIMIT 1`
      ).first<{
        config_json: string;
        updated_at: string | null;
        updated_by: number | null;
        full_name: string | null;
        username: string | null;
      }>();
      if (row) {
        const parsedRaw = JSON.parse(row.config_json) as unknown;
        const checked = validateHomepagePayload(parsedRaw);
        if (checked.ok) config = checked.config;
        updatedAt = row.updated_at || null;
        updatedBy = typeof row.updated_by === 'number' ? row.updated_by : null;
        updatedByName = row.full_name || row.username || null;
      }
    } catch {
      // Safe defaults
    }
    return jsonResponse({ config, updatedAt, updatedBy, updatedByName }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/homepage' && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const body = await readJsonBody<unknown>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin, 'INVALID_BODY');

    const validated = validateHomepagePayload(body);
    if (!validated.ok) return errorResponse(validated.error, 400, requestId, corsOrigin, 'INVALID_HOMEPAGE');

    await env.DB.prepare(
      `INSERT INTO homepage_settings (id, config_json, updated_at, updated_by)
       VALUES (1, ?, datetime('now'), ?)
       ON CONFLICT(id) DO UPDATE SET
         config_json = excluded.config_json,
         updated_at = datetime('now'),
         updated_by = excluded.updated_by`
    )
      .bind(JSON.stringify(validated.config), auth.id)
      .run();

    try {
      await env.CATALOG_CACHE.delete('homepage:v1');
    } catch {
      // Non-fatal
    }

    const savedRow = await env.DB.prepare(
      `SELECT updated_at FROM homepage_settings WHERE id = 1 LIMIT 1`
    ).first<{ updated_at: string }>();
    const updatedAt = savedRow?.updated_at || new Date().toISOString();

    await writeAuditLog(
      env.DB,
      auth,
      'homepage.update',
      'homepage_settings',
      1,
      {
        enabled_sections: validated.config.sections.filter((s) => s.enabled).map((s) => s.type),
        carousel_enabled: validated.config.carousel.enabled,
        slides_count: validated.config.carousel.slides.length,
      },
      requestId
    );

    return jsonResponse(
      {
        ok: true,
        config: validated.config,
        updatedAt,
        updatedBy: auth.id,
        updatedByName: auth.fullName || auth.username,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // ADMIN R2 MEDIA MANAGER (uses existing 'media:write' permission held by owner/manager/catalog_staff)
  if (path === '/api/v1/admin/media' && method === 'GET') {
    const auth = await requirePermission(request, env, 'media:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const folderFilter = cleanText(url.searchParams.get('folder'), 60);
    const searchQ = cleanText(url.searchParams.get('q'), 80);
    const limit = Math.min(Math.max(safeInt(url.searchParams.get('limit'), 40), 1), 100);
    const offset = Math.max(safeInt(url.searchParams.get('cursor'), 0), 0);

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (folderFilter) {
      conditions.push(`folder = ?`);
      params.push(folderFilter);
    }
    if (searchQ) {
      conditions.push(`original_name LIKE ? ESCAPE '\\'`);
      params.push(`%${escapeSqlLike(searchQ)}%`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    try {
      const rows = await env.DB.prepare(
        `SELECT id, r2_key, url, mime, size_bytes, original_name, folder, created_at
         FROM media_files
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`
      )
        .bind(...params, limit + 1, offset)
        .all<{
          id: string;
          r2_key: string;
          url: string;
          mime: string;
          size_bytes: number;
          original_name: string;
          folder: string;
          created_at: string;
        }>();

      const hasMore = rows.results.length > limit;
      const pageItems = rows.results.slice(0, limit).map((r) => ({
        id: r.id,
        url: r.url,
        key: r.r2_key,
        size: Number(r.size_bytes),
        mime: r.mime,
        original_name: r.original_name || '',
        folder: r.folder || '',
        created_at: r.created_at,
      }));

      const folderRows = await env.DB.prepare(
        `SELECT DISTINCT folder FROM media_files WHERE folder != '' ORDER BY folder ASC LIMIT 50`
      ).all<{ folder: string }>();

      return jsonResponse(
        {
          items: pageItems,
          nextCursor: hasMore ? String(offset + limit) : null,
          folders: folderRows.results.map((f) => f.folder),
        },
        200,
        requestId,
        corsOrigin
      );
    } catch {
      return jsonResponse({ items: [], nextCursor: null, folders: [] }, 200, requestId, corsOrigin);
    }
  }

  if (path === '/api/v1/admin/media/upload' && method === 'POST') {
    const auth = await requirePermission(request, env, 'media:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const formData = await request.formData().catch(() => null);
    if (!formData) return errorResponse('Multipart form data required.', 400, requestId, corsOrigin);

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return errorResponse('Missing image file field "file".', 400, requestId, corsOrigin);
    }

    const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
    if (fileEntry.size <= 0 || fileEntry.size > MAX_MEDIA_BYTES) {
      return errorResponse('Image size must be between 1 byte and 5 MB.', 400, requestId, corsOrigin);
    }

    const MIME_EXT_MAP: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/svg+xml': 'svg',
    };
    const declaredMime = (fileEntry.type || '').toLowerCase();
    const ext = MIME_EXT_MAP[declaredMime];
    if (!ext) {
      return errorResponse(
        'Unsupported image type. Allowed: JPEG, PNG, WebP, GIF, SVG.',
        400,
        requestId,
        corsOrigin
      );
    }

    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) {
      return errorResponse('Image size must be between 1 byte and 5 MB.', 400, requestId, corsOrigin);
    }

    // Verify file content (magic bytes for raster, script/event check for SVG)
    if (declaredMime === 'image/svg+xml') {
      const svgText = new TextDecoder().decode(bytes).trim();
      if (!svgText.toLowerCase().includes('<svg')) {
        return errorResponse('Invalid SVG content.', 400, requestId, corsOrigin);
      }
      if (/<\s*(script|foreignobject|iframe|object|embed)\b|javascript:|\bon[a-z]+\s*=/i.test(svgText)) {
        return errorResponse('SVG contains disallowed active content.', 400, requestId, corsOrigin);
      }
    } else if (declaredMime === 'image/gif') {
      const isGif =
        bytes.length >= 6 &&
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38;
      if (!isGif) {
        return errorResponse('Invalid GIF file signature.', 400, requestId, corsOrigin);
      }
    } else {
      const detected = sniffFileMagicBytes(bytes, false);
      if (!detected || detected.mimeType !== declaredMime) {
        return errorResponse('Image file content does not match declared MIME type.', 400, requestId, corsOrigin);
      }
    }

    const rawFolder = cleanText(formData.get('folder'), 40).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = crypto.randomUUID();
    const r2Key = `media/${id}.${ext}`;
    const publicUrl = `/api/v1/media/${id}.${ext}`;
    const originalName = cleanText(fileEntry.name, 160).replace(/[^\w.\-\s\u0600-\u06FF]/g, '');

    await env.MEDIA_BUCKET.put(r2Key, bytes, {
      httpMetadata: { contentType: declaredMime },
      customMetadata: { visibility: 'public', mediaId: id, folder: rawFolder },
    });

    await env.DB.prepare(
      `INSERT INTO media_files (id, r2_key, url, mime, size_bytes, original_name, folder, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, r2Key, publicUrl, declaredMime, bytes.byteLength, originalName, rawFolder, auth.id)
      .run();

    const productId = safeInt(formData.get('productId'), 0);
    if (productId > 0) {
      await env.DB.prepare(
        `INSERT INTO product_images (product_id, object_key, url, alt_en, alt_ar) VALUES (?, ?, ?, ?, ?)`
      )
        .bind(productId, r2Key, publicUrl, '', '')
        .run();
    }

    await writeAuditLog(
      env.DB,
      auth,
      'media.upload',
      'media_file',
      id,
      { r2Key, mime: declaredMime, size: bytes.byteLength, folder: rawFolder, productId: productId || undefined },
      requestId
    );

    return jsonResponse(
      {
        ok: true,
        id,
        url: publicUrl,
        publicUrl,
        key: r2Key,
        objectKey: r2Key,
        size: bytes.byteLength,
        sizeBytes: bytes.byteLength,
        mime: declaredMime,
        mimeType: declaredMime,
        original_name: originalName,
        folder: rawFolder,
        created_at: new Date().toISOString(),
      },
      201,
      requestId,
      corsOrigin
    );
  }

  const adminMediaDeleteMatch = path.match(/^\/api\/v1\/admin\/media\/([a-f0-9-]{8,64})$/i);
  if (adminMediaDeleteMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'media:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const mediaId = adminMediaDeleteMatch[1];
    const existing = await env.DB.prepare(
      `SELECT id, r2_key, original_name FROM media_files WHERE id = ? LIMIT 1`
    )
      .bind(mediaId)
      .first<{ id: string; r2_key: string; original_name: string }>();
    if (!existing) return errorResponse('Media file not found.', 404, requestId, corsOrigin);

    await env.MEDIA_BUCKET.delete(existing.r2_key).catch(() => {});
    await env.DB.prepare(`DELETE FROM media_files WHERE id = ?`).bind(mediaId).run();
    await writeAuditLog(
      env.DB,
      auth,
      'media.delete',
      'media_file',
      mediaId,
      { r2Key: existing.r2_key, originalName: existing.original_name },
      requestId
    );
    return jsonResponse({ ok: true, id: mediaId }, 200, requestId, corsOrigin);
  }

  // ADMIN DYNAMIC PAGES MANAGER (owner / manager via 'settings:write')
  if (path === '/api/v1/admin/pages' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    try {
      const res = await env.DB.prepare(
        `SELECT id, slug, title_ar, title_en, is_published, show_in_header, show_in_footer,
                display_order, created_at, updated_at
         FROM pages
         ORDER BY display_order ASC, id DESC`
      ).all<Record<string, unknown>>();
      return jsonResponse(
        {
          pages: res.results.map((r) => ({
            id: Number(r.id),
            slug: String(r.slug),
            title_ar: String(r.title_ar),
            title_en: String(r.title_en),
            is_published: Boolean(r.is_published),
            show_in_header: Boolean(r.show_in_header),
            show_in_footer: Boolean(r.show_in_footer),
            display_order: Number(r.display_order),
            created_at: String(r.created_at),
            updated_at: String(r.updated_at),
          })),
        },
        200,
        requestId,
        corsOrigin
      );
    } catch {
      return jsonResponse({ pages: [] }, 200, requestId, corsOrigin);
    }
  }

  const adminPageIdMatch = path.match(/^\/api\/v1\/admin\/pages\/(\d+)$/);
  if (adminPageIdMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const pageId = parseInt(adminPageIdMatch[1], 10);
    const row = await env.DB.prepare(`SELECT * FROM pages WHERE id = ? LIMIT 1`)
      .bind(pageId)
      .first<Record<string, unknown>>();
    if (!row) return errorResponse('Page not found.', 404, requestId, corsOrigin);
    const rawBlocks = safeJsonParse<unknown>(String(row.content_json || '[]'), []);
    return jsonResponse(
      {
        page: {
          id: Number(row.id),
          slug: String(row.slug),
          title_ar: String(row.title_ar),
          title_en: String(row.title_en),
          content_json: validateAndNormalizeBlocks(rawBlocks) || [],
          seo_title_ar: String(row.seo_title_ar || ''),
          seo_title_en: String(row.seo_title_en || ''),
          seo_description_ar: String(row.seo_description_ar || ''),
          seo_description_en: String(row.seo_description_en || ''),
          is_published: Boolean(row.is_published),
          show_in_header: Boolean(row.show_in_header),
          show_in_footer: Boolean(row.show_in_footer),
          display_order: Number(row.display_order),
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
          updated_by: row.updated_by !== null ? Number(row.updated_by) : null,
        },
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/pages' && method === 'POST') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const titleAr = cleanText(body.title_ar, 160);
    const titleEn = cleanText(body.title_en, 160);
    const slug = cleanText(body.slug, 80).toLowerCase();
    if (!titleAr || !titleEn) {
      return errorResponse('Both title_ar and title_en are required.', 400, requestId, corsOrigin);
    }
    if (!slug || !PAGE_SLUG_RE.test(slug)) {
      return errorResponse('Invalid slug. Use lowercase letters, numbers, and hyphens only.', 400, requestId, corsOrigin);
    }
    const blocks = validateAndNormalizeBlocks(body.content_json ?? []);
    if (!blocks) {
      return errorResponse('Invalid content_json blocks array.', 400, requestId, corsOrigin);
    }

    try {
      const result = await env.DB.prepare(
        `INSERT INTO pages (
           slug, title_ar, title_en, content_json,
           seo_title_ar, seo_title_en, seo_description_ar, seo_description_en,
           is_published, show_in_header, show_in_footer, display_order, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          slug,
          titleAr,
          titleEn,
          JSON.stringify(blocks),
          cleanText(body.seo_title_ar, 160),
          cleanText(body.seo_title_en, 160),
          cleanText(body.seo_description_ar, 320),
          cleanText(body.seo_description_en, 320),
          body.is_published ? 1 : 0,
          body.show_in_header ? 1 : 0,
          body.show_in_footer ? 1 : 0,
          safeInt(body.display_order, 100),
          auth.id
        )
        .run();
      const newId = Number(result.meta.last_row_id || 0);
      await writeAuditLog(
        env.DB,
        auth,
        'page.create',
        'page',
        newId,
        { slug, isPublished: Boolean(body.is_published) },
        requestId
      );
      return jsonResponse({ ok: true, id: newId, slug }, 201, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('A page with this slug already exists.', 409, requestId, corsOrigin, 'DUPLICATE_SLUG');
      }
      throw err;
    }
  }

  if (adminPageIdMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const pageId = parseInt(adminPageIdMatch[1], 10);
    const existing = await env.DB.prepare(`SELECT * FROM pages WHERE id = ? LIMIT 1`)
      .bind(pageId)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('Page not found.', 404, requestId, corsOrigin);

    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const slug = body.slug !== undefined ? cleanText(body.slug, 80).toLowerCase() : String(existing.slug);
    if (!slug || !PAGE_SLUG_RE.test(slug)) {
      return errorResponse('Invalid slug. Use lowercase letters, numbers, and hyphens only.', 400, requestId, corsOrigin);
    }
    const titleAr = body.title_ar !== undefined ? cleanText(body.title_ar, 160) : String(existing.title_ar);
    const titleEn = body.title_en !== undefined ? cleanText(body.title_en, 160) : String(existing.title_en);
    if (!titleAr || !titleEn) {
      return errorResponse('Both title_ar and title_en are required.', 400, requestId, corsOrigin);
    }

    let blocksJson = String(existing.content_json || '[]');
    if (body.content_json !== undefined) {
      const normalized = validateAndNormalizeBlocks(body.content_json);
      if (!normalized) {
        return errorResponse('Invalid content_json blocks array.', 400, requestId, corsOrigin);
      }
      blocksJson = JSON.stringify(normalized);
    }

    try {
      await env.DB.prepare(
        `UPDATE pages SET
           slug = ?, title_ar = ?, title_en = ?, content_json = ?,
           seo_title_ar = ?, seo_title_en = ?, seo_description_ar = ?, seo_description_en = ?,
           is_published = ?, show_in_header = ?, show_in_footer = ?, display_order = ?,
           updated_at = datetime('now'), updated_by = ?
         WHERE id = ?`
      )
        .bind(
          slug,
          titleAr,
          titleEn,
          blocksJson,
          body.seo_title_ar !== undefined ? cleanText(body.seo_title_ar, 160) : String(existing.seo_title_ar || ''),
          body.seo_title_en !== undefined ? cleanText(body.seo_title_en, 160) : String(existing.seo_title_en || ''),
          body.seo_description_ar !== undefined
            ? cleanText(body.seo_description_ar, 320)
            : String(existing.seo_description_ar || ''),
          body.seo_description_en !== undefined
            ? cleanText(body.seo_description_en, 320)
            : String(existing.seo_description_en || ''),
          body.is_published !== undefined ? (body.is_published ? 1 : 0) : Number(existing.is_published),
          body.show_in_header !== undefined ? (body.show_in_header ? 1 : 0) : Number(existing.show_in_header),
          body.show_in_footer !== undefined ? (body.show_in_footer ? 1 : 0) : Number(existing.show_in_footer),
          body.display_order !== undefined ? safeInt(body.display_order, 100) : Number(existing.display_order),
          auth.id,
          pageId
        )
        .run();

      await writeAuditLog(
        env.DB,
        auth,
        'page.update',
        'page',
        pageId,
        { slug, isPublished: body.is_published !== undefined ? Boolean(body.is_published) : Boolean(existing.is_published) },
        requestId
      );
      return jsonResponse({ ok: true, id: pageId, slug }, 200, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('A page with this slug already exists.', 409, requestId, corsOrigin, 'DUPLICATE_SLUG');
      }
      throw err;
    }
  }

  if (adminPageIdMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const pageId = parseInt(adminPageIdMatch[1], 10);
    const existing = await env.DB.prepare(`SELECT id, slug FROM pages WHERE id = ? LIMIT 1`)
      .bind(pageId)
      .first<{ id: number; slug: string }>();
    if (!existing) return errorResponse('Page not found.', 404, requestId, corsOrigin);

    await env.DB.prepare(`DELETE FROM pages WHERE id = ?`).bind(pageId).run();
    await writeAuditLog(env.DB, auth, 'page.delete', 'page', pageId, { slug: existing.slug }, requestId);
    return jsonResponse({ ok: true, id: pageId }, 200, requestId, corsOrigin);
  }

  // ADMIN CONTACT MESSAGES
  if (path === '/api/v1/admin/messages' && method === 'GET') {
    const auth = await requirePermission(request, env, 'messages:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT id, name, email, phone, subject, message, status, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 50`
    ).all();
    return jsonResponse({ messages: res.results }, 200, requestId, corsOrigin);
  }

  const msgMatch = path.match(/^\/api\/v1\/admin\/messages\/(\d+)$/);
  if (msgMatch && method === 'PATCH') {
    const auth = await requirePermission(request, env, 'messages:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<{ status?: string }>(request);
    if (!body || !['new', 'in_progress', 'resolved'].includes(body.status || '')) {
      return errorResponse('Invalid status.', 400, requestId, corsOrigin);
    }
    await env.DB.prepare(`UPDATE contact_messages SET status = ? WHERE id = ?`)
      .bind(body.status, parseInt(msgMatch[1], 10))
      .run();
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ADMIN STAFF MANAGEMENT & AUDIT LOG (OWNER ONLY)
  if (path === '/api/v1/admin/staff' && method === 'GET') {
    const auth = await requirePermission(request, env, 'staff:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT u.id, u.email, u.username, u.full_name, u.is_active, u.must_rotate_password, u.created_at,
              GROUP_CONCAT(DISTINCT r.name) AS legacy_roles_csv,
              GROUP_CONCAT(DISTINCT uer.role_name) AS ext_roles_csv
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       LEFT JOIN user_extended_roles uer ON uer.user_id = u.id
       GROUP BY u.id ORDER BY u.id ASC LIMIT 50`
    ).all<Record<string, unknown>>();
    return jsonResponse(
      {
        staff: res.results.map((u) => {
          const roleSet = new Set<string>([
            ...(u.legacy_roles_csv ? String(u.legacy_roles_csv).split(',') : []),
            ...(u.ext_roles_csv ? String(u.ext_roles_csv).split(',') : []),
          ]);
          const emailVal = String(u.email || '');
          return {
            id: u.id,
            email: emailVal.endsWith('@internal.eissa-aly.local') ? '' : emailVal,
            username: u.username,
            fullName: u.full_name,
            isActive: Boolean(u.is_active),
            mustRotatePassword: Boolean(u.must_rotate_password),
            roles: Array.from(roleSet),
            createdAt: u.created_at,
          };
        }),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/staff' && method === 'POST') {
    const auth = await requirePermission(request, env, 'staff:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJsonBody<{ email?: string; username?: string; fullName?: string; password?: string; role?: string; mustRotatePassword?: boolean }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const rawEmail = cleanText(body.email, 160).toLowerCase();
    const username = (cleanText(body.username, 60) || rawEmail.split('@')[0]).toLowerCase();
    const fullName = cleanText(body.fullName, 120);
    const role = cleanText(body.role, 30);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!isValidUsername(username) || !ALLOWED_ROLES.has(role) || password.length < 10) {
      return errorResponse('Valid username (3–40 chars), allowed role, and min 10-char password required.', 400, requestId, corsOrigin);
    }
    if (rawEmail && !isValidEmail(rawEmail)) {
      return errorResponse('Invalid optional email format.', 400, requestId, corsOrigin);
    }
    const storedEmail = rawEmail || `${username}@internal.eissa-aly.local`;
    const passwordHash = await hashPassword(password);
    let userId = 0;
    try {
      const ins = await env.DB.prepare(
        `INSERT INTO users (email, username, full_name, password_hash, is_active, must_rotate_password) VALUES (?, ?, ?, ?, 1, ?)`
      )
        .bind(storedEmail, username, fullName, passwordHash, body.mustRotatePassword ? 1 : 0)
        .run();
      userId = Number(ins.meta?.last_row_id ?? 0);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('Username or email already exists.', 409, requestId, corsOrigin, 'DUPLICATE_USER');
      }
      throw err;
    }
    await assignUserRole(env.DB, userId, role);
    await writeAuditLog(env.DB, auth, 'staff.create', 'user', userId, { username, role }, requestId);
    return jsonResponse({ ok: true, id: userId }, 201, requestId, corsOrigin);
  }

  const staffToggleMatch = path.match(/^\/api\/v1\/admin\/staff\/(\d+)$/);
  if (staffToggleMatch && method === 'PATCH') {
    const auth = await requirePermission(request, env, 'staff:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const targetId = parseInt(staffToggleMatch[1], 10);
    if (targetId === auth.id) {
      return errorResponse('Cannot disable your own active owner account.', 400, requestId, corsOrigin);
    }
    const body = await readJsonBody<{ isActive?: boolean; role?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    if (typeof body.isActive === 'boolean') {
      await env.DB.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(body.isActive ? 1 : 0, targetId)
        .run();
      if (!body.isActive) await revokeAllUserSessions(env.DB, targetId);
    }
    if (body.role) {
      if (!ALLOWED_ROLES.has(body.role)) {
        return errorResponse(`Invalid role: ${body.role}`, 400, requestId, corsOrigin);
      }
      await assignUserRole(env.DB, targetId, body.role);
    }
    await writeAuditLog(env.DB, auth, 'staff.update', 'user', targetId, { isActive: body.isActive, role: body.role }, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/audit-logs' && method === 'GET') {
    const auth = await requirePermission(request, env, 'audit:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT id, actor_user_id, actor_email, action, target_type, target_id, metadata_json, request_id, created_at
       FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 100`
    ).all();
    return jsonResponse({ logs: res.results }, 200, requestId, corsOrigin);
  }

  // Signed Rx download link generator for authorized staff
  const rxLinkMatch = path.match(/^\/api\/v1\/admin\/prescriptions\/([a-zA-Z0-9_-]+)\/link$/);
  if (rxLinkMatch && method === 'POST') {
    const auth = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const uploadId = rxLinkMatch[1];
    const token = await signPrescriptionAccessToken(uploadId, getSessionSecret(env), 600);
    await writeAuditLog(env.DB, auth, 'prescription.link_issued', 'prescription_upload', uploadId, {}, requestId);
    return jsonResponse({ url: `/api/v1/media/prescriptions/${uploadId}?token=${encodeURIComponent(token)}` }, 200, requestId, corsOrigin);
  }

  // Multi-channel OTP, Telegram/WhatsApp webhooks, Prescriptions CRUD, Customer Trust & Admin 2FA (TOTP)
  const rxResponse = await handlePrescriptionAndOtpRoutes(path, method, url, request, env, ctx, requestId, corsOrigin);
  if (rxResponse) return rxResponse;

  // Enterprise Admin Routes: Analytics, Categories Edit/Delete, Variants, Images, Promotions, Customers, Newsletter, Integrations, Excel, Backup/Restore
  const enterpriseResponse = await handleEnterpriseRoutes(path, method, url, request, env, ctx, requestId, corsOrigin);
  if (enterpriseResponse) return enterpriseResponse;

  return errorResponse('API endpoint not found.', 404, requestId, corsOrigin, 'NOT_FOUND');
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const requestId = makeRequestId();
    const url = new URL(request.url);
    const dynamicOrigins = url.pathname.startsWith('/api/')
      ? await readAllowedOriginsFromKV(env.CATALOG_CACHE)
      : [];
    const corsOrigin = getAllowedCorsOrigin(request, env, dynamicOrigins);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, ctx, requestId, corsOrigin);
      } catch (err) {
        console.error(`[${requestId}] Worker error:`, err instanceof Error ? err.message : 'unknown');
        return errorResponse('Internal server error.', 500, requestId, corsOrigin, 'INTERNAL_ERROR');
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
