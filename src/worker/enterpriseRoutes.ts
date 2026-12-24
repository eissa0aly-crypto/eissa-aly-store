import { requirePermission, writeAuditLog } from './auth';
import {
  applySafeMergeRestore,
  createStoreBackup,
  loadAndVerifyBackup,
  previewBackupRestore,
} from './backup';
import { scheduleCatalogRefresh } from './catalogCache';
import { baseSecurityHeaders, DEFAULT_PRIMARY_ORIGIN, errorResponse, jsonResponse } from './config';
import { createCloudflareDataAdapter, DATA_LAYER_COMPATIBILITY_MATRIX } from './dataAccess/cloudflareAdapter';
import { markCustomerTrustedByOrder } from './prescriptions';
import {
  isBlockedHost,
  loadDomainConfig,
  loadFailoverConfig,
  logFailoverEvent,
  normalizeHttpsOrigin,
  probePlatformHealth,
  recordProbeAndEvaluateFailover,
  saveFailoverConfig,
  syncAllowedOriginsToKV,
  type HostingPlatformRow,
} from './hosting';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  egpStringToPiastres,
  ENTITY_COLUMNS,
  isExcelEntity,
  parseCsvText,
  parseXlsxBuffer,
  piastresToEgpString,
  type ExcelEntity,
} from './excel';
import { getIntegrationAdapter, syncIntegrationCacheToKV, type IntegrationCategory, type IntegrationRow } from './integrations';
import { decryptSecretValue, encryptSecretValue, isMasterKeyConfigured } from './secrets';
import type { Env, ExecutionContext } from './types';
import {
  ALLOWED_PAYMENT_STATUSES,
  ALLOWED_PRODUCT_TYPES,
  cleanText,
  escapeSqlLike,
  isUniqueConstraintError,
  safeInt,
  safeJsonParse,
  sanitizeImageUrl,
  slugify,
} from './validation';

const ALLOWED_CATEGORIES = new Set<IntegrationCategory>(['ai', 'payment', 'shipping', 'sms', 'email', 'other']);
const RESERVED_SECRET_NAMES = /^(MASTER_ENCRYPTION_KEY|SESSION_JWT_SECRET|BOOTSTRAP_SECRET)$/i;

async function readJson<T = Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    const text = await request.text();
    if (text.length > 512 * 1024) return null;
    if (!text.trim()) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function fetchExportRows(env: Env, entity: ExcelEntity): Promise<Array<Record<string, unknown>>> {
  switch (entity) {
    case 'products': {
      const res = await env.DB.prepare(
        `SELECT p.sku, p.name_en, p.name_ar, p.product_type, b.slug AS brand_slug, c.slug AS category_slug,
                p.price_piastres, p.compare_at_piastres, p.cost_piastres, p.stock,
                p.frame_shape, p.frame_material, p.frame_color, p.frame_size, p.lens_color,
                p.gender, p.uv_protection, p.polarized, p.is_active
         FROM products p
         JOIN brands b ON p.brand_id = b.id
         JOIN categories c ON p.category_id = c.id
         ORDER BY p.id ASC`
      ).all<Record<string, unknown>>();
      return res.results.map((r) => ({
        sku: r.sku || '',
        name_en: r.name_en,
        name_ar: r.name_ar,
        product_type: r.product_type,
        brand_slug: r.brand_slug,
        category_slug: r.category_slug,
        price_egp: piastresToEgpString(r.price_piastres),
        compare_at_egp: r.compare_at_piastres ? piastresToEgpString(r.compare_at_piastres) : '',
        cost_egp: r.cost_piastres ? piastresToEgpString(r.cost_piastres) : '',
        stock: r.stock,
        frame_shape: r.frame_shape || '',
        frame_material: r.frame_material || '',
        frame_color: r.frame_color || '',
        frame_size: r.frame_size || '',
        lens_color: r.lens_color || '',
        gender: r.gender || 'unisex',
        uv_protection: r.uv_protection || '',
        polarized: r.polarized ? '1' : '0',
        is_active: r.is_active ? '1' : '0',
      }));
    }
    case 'variants': {
      const res = await env.DB.prepare(
        `SELECT v.sku, p.slug AS product_slug, v.color, v.size, v.lens_option, v.price_piastres, v.stock, v.is_active
         FROM product_variants v
         JOIN products p ON v.product_id = p.id
         ORDER BY v.id ASC`
      ).all<Record<string, unknown>>();
      return res.results.map((r) => ({
        sku: r.sku,
        product_slug: r.product_slug,
        color: r.color || '',
        size: r.size || '',
        lens_option: r.lens_option || '',
        price_egp: piastresToEgpString(r.price_piastres),
        stock: r.stock,
        is_active: r.is_active === 0 ? '0' : '1',
      }));
    }
    case 'inventory': {
      const res = await env.DB.prepare(
        `SELECT sku, slug AS product_slug, stock FROM products ORDER BY id ASC`
      ).all<Record<string, unknown>>();
      return res.results;
    }
    case 'brands': {
      const res = await env.DB.prepare(
        `SELECT slug, name_en, name_ar, brand_type, is_active, show_in_marquee, display_order
         FROM brands ORDER BY CASE WHEN slug = 'eissa-aly' THEN 0 ELSE 1 END, display_order ASC`
      ).all<Record<string, unknown>>();
      return res.results;
    }
    case 'categories': {
      const res = await env.DB.prepare(
        `SELECT slug, name_en, name_ar, description_en, description_ar, display_order, is_active
         FROM categories ORDER BY display_order ASC`
      ).all<Record<string, unknown>>();
      return res.results;
    }
    case 'customers': {
      const res = await env.DB.prepare(
        `SELECT full_name, phone, email, notes FROM customers ORDER BY id DESC`
      ).all<Record<string, unknown>>();
      return res.results;
    }
    case 'orders': {
      // NEVER exports private prescription JSON or passwords
      const res = await env.DB.prepare(
        `SELECT o.order_number, o.customer_name, o.phone, o.country_code, o.status,
                p.provider AS payment_method, p.payment_status, o.prescription_status,
                o.subtotal_piastres, o.shipping_piastres, o.discount_piastres, o.total_piastres,
                o.coupon_code, o.created_at
         FROM orders o LEFT JOIN payments p ON p.order_id = o.id
         ORDER BY o.created_at DESC`
      ).all<Record<string, unknown>>();
      return res.results.map((r) => ({
        order_number: r.order_number,
        customer_name: r.customer_name,
        phone: r.phone,
        country_code: r.country_code,
        status: r.status,
        payment_method: r.payment_method || '',
        payment_status: r.payment_status || '',
        prescription_status: r.prescription_status || '',
        subtotal_egp: piastresToEgpString(r.subtotal_piastres),
        shipping_egp: piastresToEgpString(r.shipping_piastres),
        discount_egp: piastresToEgpString(r.discount_piastres),
        total_egp: piastresToEgpString(r.total_piastres),
        coupon_code: r.coupon_code || '',
        created_at: r.created_at,
      }));
    }
    case 'coupons': {
      const res = await env.DB.prepare(
        `SELECT code, title_en, title_ar, discount_type, discount_value, min_subtotal_piastres,
                max_uses, max_uses_per_customer, starts_at, ends_at, is_active
         FROM promotions ORDER BY id DESC`
      ).all<Record<string, unknown>>();
      return res.results.map((r) => ({
        code: r.code,
        title_en: r.title_en || '',
        title_ar: r.title_ar || '',
        discount_type: r.discount_type,
        discount_value: r.discount_type === 'fixed_piastres' ? piastresToEgpString(r.discount_value) : r.discount_value,
        min_subtotal_egp: piastresToEgpString(r.min_subtotal_piastres),
        max_uses: r.max_uses ?? '',
        max_uses_per_customer: r.max_uses_per_customer ?? '',
        starts_at: r.starts_at || '',
        ends_at: r.ends_at || '',
        is_active: r.is_active ? '1' : '0',
      }));
    }
    case 'shipping': {
      const res = await env.DB.prepare(
        `SELECT z.code, z.name_en, z.name_ar, z.countries_json, z.is_active,
                r.fee_piastres, r.free_threshold_piastres, r.estimated_min_days, r.estimated_max_days
         FROM shipping_zones z LEFT JOIN shipping_rates r ON r.zone_id = z.id ORDER BY z.id ASC`
      ).all<Record<string, unknown>>();
      return res.results.map((r) => ({
        code: r.code,
        name_en: r.name_en,
        name_ar: r.name_ar,
        countries: safeJsonParse<string[]>(String(r.countries_json || '[]'), []).join(';'),
        fee_egp: piastresToEgpString(r.fee_piastres ?? 0),
        free_threshold_egp:
          r.free_threshold_piastres !== null && r.free_threshold_piastres !== undefined
            ? piastresToEgpString(r.free_threshold_piastres)
            : '',
        estimated_min_days: r.estimated_min_days ?? 2,
        estimated_max_days: r.estimated_max_days ?? 5,
        is_active: r.is_active ? '1' : '0',
      }));
    }
  }
}

interface RowValidationResult {
  rowNumber: number;
  valid: boolean;
  action: 'insert' | 'update' | 'skip';
  error?: string;
  data: Record<string, string>;
}

async function validateImportRows(
  env: Env,
  entity: ExcelEntity,
  rows: Array<Record<string, string>>
): Promise<RowValidationResult[]> {
  const results: RowValidationResult[] = [];
  const seenSkus = new Set<string>();

  if (entity === 'products' || entity === 'variants' || entity === 'inventory') {
    const brands = new Set(
      (await env.DB.prepare(`SELECT slug FROM brands`).all<{ slug: string }>()).results.map((b) => b.slug.toLowerCase())
    );
    const cats = new Set(
      (await env.DB.prepare(`SELECT slug FROM categories`).all<{ slug: string }>()).results.map((c) => c.slug.toLowerCase())
    );
    const prodSlugs = new Set(
      (await env.DB.prepare(`SELECT slug FROM products`).all<{ slug: string }>()).results.map((p) => p.slug.toLowerCase())
    );
    const existingProdSkus = new Set(
      (await env.DB.prepare(`SELECT sku FROM products WHERE sku IS NOT NULL AND sku != ''`).all<{ sku: string }>()).results.map(
        (p) => p.sku.toLowerCase()
      )
    );
    const existingVarSkus = new Set(
      (await env.DB.prepare(`SELECT sku FROM product_variants`).all<{ sku: string }>()).results.map((v) => v.sku.toLowerCase())
    );

    rows.forEach((r, idx) => {
      const rowNum = idx + 2;
      if (entity === 'products') {
        const sku = (r.sku || '').trim();
        if (sku && seenSkus.has(sku.toLowerCase())) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Duplicate SKU in file: ${sku}`, data: r });
          return;
        }
        if (sku) seenSkus.add(sku.toLowerCase());
        if (!r.name_en || !r.name_ar) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'name_en and name_ar are required.', data: r });
          return;
        }
        if (r.product_type && !ALLOWED_PRODUCT_TYPES.has(r.product_type)) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Invalid product_type: ${r.product_type}`, data: r });
          return;
        }
        if (r.brand_slug && !brands.has(r.brand_slug.toLowerCase())) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Unknown brand_slug: ${r.brand_slug}`, data: r });
          return;
        }
        if (r.category_slug && !cats.has(r.category_slug.toLowerCase())) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Unknown category_slug: ${r.category_slug}`, data: r });
          return;
        }
        if (r.price_egp && egpStringToPiastres(r.price_egp) === null) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Invalid price_egp: ${r.price_egp}`, data: r });
          return;
        }
        const isUpdate = sku ? existingProdSkus.has(sku.toLowerCase()) : false;
        results.push({ rowNumber: rowNum, valid: true, action: isUpdate ? 'update' : 'insert', data: r });
        return;
      }

      if (entity === 'variants') {
        const sku = (r.sku || '').trim();
        if (!sku) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'SKU is required.', data: r });
          return;
        }
        if (seenSkus.has(sku.toLowerCase())) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Duplicate SKU in file: ${sku}`, data: r });
          return;
        }
        seenSkus.add(sku.toLowerCase());
        const isUpdate = existingVarSkus.has(sku.toLowerCase());
        if (!isUpdate && (!r.product_slug || !prodSlugs.has(r.product_slug.toLowerCase()))) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Unknown product_slug: ${r.product_slug}`, data: r });
          return;
        }
        if (r.price_egp && egpStringToPiastres(r.price_egp) === null) {
          results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Invalid price_egp: ${r.price_egp}`, data: r });
          return;
        }
        results.push({ rowNumber: rowNum, valid: true, action: isUpdate ? 'update' : 'insert', data: r });
        return;
      }

      // inventory
      const sku = (r.sku || '').trim();
      const slug = (r.product_slug || '').trim();
      const stockNum = safeInt(r.stock, -1);
      if (stockNum < 0) {
        results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'stock must be a non-negative integer.', data: r });
        return;
      }
      const matched =
        (sku && (existingProdSkus.has(sku.toLowerCase()) || existingVarSkus.has(sku.toLowerCase()))) ||
        (slug && prodSlugs.has(slug.toLowerCase()));
      if (!matched) {
        results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'No matching product/variant found.', data: r });
        return;
      }
      results.push({ rowNumber: rowNum, valid: true, action: 'update', data: r });
    });
    return results;
  }

  // Generic validation for brands, categories, customers, coupons, shipping
  rows.forEach((r, idx) => {
    const rowNum = idx + 2;
    if (entity === 'brands' || entity === 'categories') {
      if (!r.name_en || !r.name_ar) {
        results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'name_en and name_ar required.', data: r });
        return;
      }
      results.push({ rowNumber: rowNum, valid: true, action: r.slug ? 'update' : 'insert', data: r });
      return;
    }
    if (entity === 'customers') {
      if (!r.full_name || !r.phone) {
        results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'full_name and phone required.', data: r });
        return;
      }
      results.push({ rowNumber: rowNum, valid: true, action: 'insert', data: r });
      return;
    }
    if (entity === 'coupons') {
      if (!r.code || !r.discount_value) {
        results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'code and discount_value required.', data: r });
        return;
      }
      results.push({ rowNumber: rowNum, valid: true, action: 'update', data: r });
      return;
    }
    if (entity === 'shipping') {
      if (!r.code) {
        results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: 'zone code required.', data: r });
        return;
      }
      results.push({ rowNumber: rowNum, valid: true, action: 'update', data: r });
      return;
    }
    results.push({ rowNumber: rowNum, valid: false, action: 'skip', error: `Import not supported for ${entity}.`, data: r });
  });
  return results;
}

export async function handleEnterpriseRoutes(
  path: string,
  method: string,
  url: URL,
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  requestId: string,
  corsOrigin: string | null
): Promise<Response | null> {
  // -------------------- 1. ENHANCED ANALYTICS DASHBOARD --------------------
  if (path === '/api/v1/admin/dashboard/analytics' && method === 'GET') {
    const auth = await requirePermission(request, env, 'dashboard:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const [daily, weekly, monthly, topProducts, orderBreakdown, custCount] = await env.DB.batch([
      env.DB.prepare(
        `SELECT strftime('%Y-%m-%d', created_at) AS period,
                COUNT(*) AS orders_count,
                COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_piastres ELSE 0 END), 0) AS revenue_piastres
         FROM orders
         WHERE created_at >= datetime('now', '-14 days')
         GROUP BY period ORDER BY period ASC`
      ),
      env.DB.prepare(
        `SELECT strftime('%Y-W%W', created_at) AS period,
                COUNT(*) AS orders_count,
                COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_piastres ELSE 0 END), 0) AS revenue_piastres
         FROM orders
         WHERE created_at >= datetime('now', '-84 days')
         GROUP BY period ORDER BY period ASC`
      ),
      env.DB.prepare(
        `SELECT strftime('%Y-%m', created_at) AS period,
                COUNT(*) AS orders_count,
                COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_piastres ELSE 0 END), 0) AS revenue_piastres
         FROM orders
         WHERE created_at >= datetime('now', '-365 days')
         GROUP BY period ORDER BY period ASC`
      ),
      env.DB.prepare(
        `SELECT oi.product_id, oi.product_name_en, oi.product_name_ar,
                SUM(oi.quantity) AS units_sold,
                SUM(oi.line_total_piastres) AS revenue_piastres
         FROM order_items oi
         JOIN orders o ON oi.order_id = o.id
         WHERE o.status != 'cancelled'
         GROUP BY oi.product_id, oi.product_name_en, oi.product_name_ar
         ORDER BY units_sold DESC LIMIT 8`
      ),
      env.DB.prepare(
        `SELECT status, COUNT(*) AS count FROM orders GROUP BY status`
      ),
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM customers`),
    ]);

    return jsonResponse(
      {
        currency: 'EGP',
        daily: daily.results,
        weekly: weekly.results,
        monthly: monthly.results,
        topProducts: topProducts.results,
        orderBreakdown: orderBreakdown.results,
        totalCustomers: ((custCount.results[0] || {}) as Record<string, number>).cnt ?? 0,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // -------------------- 2. CATEGORIES EDIT / DELETE --------------------
  const catMatch = path.match(/^\/api\/v1\/admin\/categories\/(\d+)$/);
  if (catMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'categories:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(catMatch[1], 10);
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const nameEn = cleanText(body.name_en, 100);
    const nameAr = cleanText(body.name_ar, 100);
    if (!nameEn || !nameAr) return errorResponse('Arabic and English names required.', 400, requestId, corsOrigin);

    const parentId = body.parent_id ? safeInt(body.parent_id, 0) || null : null;
    if (parentId === id) return errorResponse('Category cannot be its own parent.', 400, requestId, corsOrigin);

    const upd = await env.DB.prepare(
      `UPDATE categories SET name_ar = ?, name_en = ?, description_ar = ?, description_en = ?,
                             display_order = ?, parent_id = ?, is_active = ?
       WHERE id = ?`
    )
      .bind(
        nameAr,
        nameEn,
        cleanText(body.description_ar, 400),
        cleanText(body.description_en, 400),
        Math.max(1, safeInt(body.display_order, 10)),
        parentId,
        body.is_active === false ? 0 : 1,
        id
      )
      .run();
    if ((upd.meta?.changes ?? 0) === 0) return errorResponse('Category not found.', 404, requestId, corsOrigin);
    await writeAuditLog(env.DB, auth, 'category.update', 'category', id, { nameEn }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  if (catMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'categories:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(catMatch[1], 10);
    const cnt = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?`)
      .bind(id)
      .first<{ cnt: number }>();
    if ((cnt?.cnt ?? 0) > 0) {
      return errorResponse('Cannot delete category with linked products. Deactivate it instead.', 409, requestId, corsOrigin);
    }
    await env.DB.prepare(`DELETE FROM categories WHERE id = ?`).bind(id).run();
    await writeAuditLog(env.DB, auth, 'category.delete', 'category', id, {}, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // -------------------- 3. PRODUCT VARIANTS & IMAGES --------------------
  const prodVarMatch = path.match(/^\/api\/v1\/admin\/products\/(\d+)\/variants$/);
  if (prodVarMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'products:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const productId = parseInt(prodVarMatch[1], 10);
    const res = await env.DB.prepare(
      `SELECT id, product_id, sku, color, size, lens_option, price_piastres, stock, attributes_json, is_active
       FROM product_variants WHERE product_id = ? ORDER BY id ASC`
    )
      .bind(productId)
      .all<Record<string, unknown>>();
    return jsonResponse(
      {
        variants: res.results.map((v) => ({
          ...v,
          is_active: v.is_active === 0 ? false : true,
          attributes: safeJsonParse(String(v.attributes_json || '{}'), {}),
        })),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/variants' && method === 'POST') {
    const auth = await requirePermission(request, env, 'products:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const productId = safeInt(body.product_id, 0);
    const sku = cleanText(body.sku, 80);
    const pricePiastres = safeInt(body.price_piastres, -1);
    const stock = Math.max(0, safeInt(body.stock, 0));
    if (productId <= 0 || !sku || pricePiastres < 0) {
      return errorResponse('product_id, sku, and valid price_piastres are required.', 400, requestId, corsOrigin);
    }
    try {
      const attrs = body.attributes && typeof body.attributes === 'object' ? JSON.stringify(body.attributes) : '{}';
      const ins = await env.DB.prepare(
        `INSERT INTO product_variants (product_id, sku, color, size, lens_option, price_piastres, stock, attributes_json, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          productId,
          sku,
          cleanText(body.color, 60),
          cleanText(body.size, 60),
          cleanText(body.lens_option, 80),
          pricePiastres,
          stock,
          attrs,
          body.is_active === false ? 0 : 1
        )
        .run();
      await writeAuditLog(env.DB, auth, 'variant.create', 'product_variant', Number(ins.meta?.last_row_id ?? 0), { sku, productId }, requestId);
      return jsonResponse({ ok: true, id: Number(ins.meta?.last_row_id ?? 0) }, 201, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('Variant SKU already exists.', 409, requestId, corsOrigin, 'DUPLICATE_SKU');
      }
      throw err;
    }
  }

  const varMatch = path.match(/^\/api\/v1\/admin\/variants\/(\d+)$/);
  if (varMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'products:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(varMatch[1], 10);
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const existing = await env.DB.prepare(`SELECT * FROM product_variants WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('Variant not found.', 404, requestId, corsOrigin);

    const pricePiastres =
      body.price_piastres !== undefined ? safeInt(body.price_piastres, -1) : Number(existing.price_piastres);
    const stock = body.stock !== undefined ? Math.max(0, safeInt(body.stock, 0)) : Number(existing.stock);
    if (pricePiastres < 0) return errorResponse('Invalid price_piastres.', 400, requestId, corsOrigin);

    try {
      await env.DB.prepare(
        `UPDATE product_variants SET sku = ?, color = ?, size = ?, lens_option = ?, price_piastres = ?, stock = ?, attributes_json = ?, is_active = ?
         WHERE id = ?`
      )
        .bind(
          cleanText(body.sku, 80) || String(existing.sku),
          body.color !== undefined ? cleanText(body.color, 60) : String(existing.color || ''),
          body.size !== undefined ? cleanText(body.size, 60) : String(existing.size || ''),
          body.lens_option !== undefined ? cleanText(body.lens_option, 80) : String(existing.lens_option || ''),
          pricePiastres,
          stock,
          body.attributes && typeof body.attributes === 'object' ? JSON.stringify(body.attributes) : String(existing.attributes_json || '{}'),
          body.is_active === undefined ? Number(existing.is_active ?? 1) : body.is_active ? 1 : 0,
          id
        )
        .run();
      await writeAuditLog(env.DB, auth, 'variant.update', 'product_variant', id, { stock, pricePiastres }, requestId);
      return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('Variant SKU already exists.', 409, requestId, corsOrigin, 'DUPLICATE_SKU');
      }
      throw err;
    }
  }

  if (varMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'products:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(varMatch[1], 10);
    await env.DB.prepare(`DELETE FROM product_variants WHERE id = ?`).bind(id).run();
    await writeAuditLog(env.DB, auth, 'variant.delete', 'product_variant', id, {}, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  const prodImgListMatch = path.match(/^\/api\/v1\/admin\/products\/(\d+)\/images$/);
  if (prodImgListMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'products:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const productId = parseInt(prodImgListMatch[1], 10);
    const res = await env.DB.prepare(
      `SELECT id, product_id, object_key, url, alt_en, alt_ar, sort_order, created_at
       FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC`
    )
      .bind(productId)
      .all();
    return jsonResponse({ images: res.results }, 200, requestId, corsOrigin);
  }

  if (prodImgListMatch && method === 'POST') {
    const auth = await requirePermission(request, env, 'media:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const productId = parseInt(prodImgListMatch[1], 10);
    const body = await readJson<{ url?: string; alt_en?: string; alt_ar?: string; sort_order?: number; setPrimary?: boolean }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const safeUrl = sanitizeImageUrl(body.url);
    if (!safeUrl) return errorResponse('Valid image URL required.', 400, requestId, corsOrigin);
    const ins = await env.DB.prepare(
      `INSERT INTO product_images (product_id, object_key, url, alt_en, alt_ar, sort_order) VALUES (?, '', ?, ?, ?, ?)`
    )
      .bind(productId, safeUrl, cleanText(body.alt_en, 160), cleanText(body.alt_ar, 160), safeInt(body.sort_order, 10))
      .run();
    if (body.setPrimary) {
      await env.DB.prepare(`UPDATE products SET image_url = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(safeUrl, productId)
        .run();
    }
    return jsonResponse({ ok: true, id: Number(ins.meta?.last_row_id ?? 0) }, 201, requestId, corsOrigin);
  }

  const imgItemMatch = path.match(/^\/api\/v1\/admin\/product-images\/(\d+)$/);
  if (imgItemMatch && method === 'PATCH') {
    const auth = await requirePermission(request, env, 'media:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const imgId = parseInt(imgItemMatch[1], 10);
    const body = await readJson<{ sort_order?: number; setPrimary?: boolean; alt_en?: string; alt_ar?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const img = await env.DB.prepare(`SELECT id, product_id, url FROM product_images WHERE id = ? LIMIT 1`)
      .bind(imgId)
      .first<{ id: number; product_id: number; url: string }>();
    if (!img) return errorResponse('Image not found.', 404, requestId, corsOrigin);

    if (body.sort_order !== undefined) {
      await env.DB.prepare(`UPDATE product_images SET sort_order = ? WHERE id = ?`)
        .bind(safeInt(body.sort_order, 0), imgId)
        .run();
    }
    if (body.setPrimary) {
      await env.DB.batch([
        env.DB.prepare(`UPDATE product_images SET sort_order = sort_order + 1 WHERE product_id = ?`).bind(img.product_id),
        env.DB.prepare(`UPDATE product_images SET sort_order = 0 WHERE id = ?`).bind(imgId),
        env.DB.prepare(`UPDATE products SET image_url = ?, updated_at = datetime('now') WHERE id = ?`).bind(img.url, img.product_id),
      ]);
      scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
    }
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  if (imgItemMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'media:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const imgId = parseInt(imgItemMatch[1], 10);
    const img = await env.DB.prepare(`SELECT id, object_key, url FROM product_images WHERE id = ? LIMIT 1`)
      .bind(imgId)
      .first<{ id: number; object_key: string; url: string }>();
    if (!img) return errorResponse('Image not found.', 404, requestId, corsOrigin);

    await env.DB.prepare(`DELETE FROM product_images WHERE id = ?`).bind(imgId).run();
    if (img.object_key && img.object_key.startsWith('public/')) {
      const stillUsed = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM product_images WHERE object_key = ?`
      )
        .bind(img.object_key)
        .first<{ cnt: number }>();
      if ((stillUsed?.cnt ?? 0) === 0) {
        await env.MEDIA_BUCKET.delete(img.object_key).catch(() => {});
      }
    }
    await writeAuditLog(env.DB, auth, 'media.delete', 'product_image', imgId, { objectKey: img.object_key }, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // -------------------- 4. ORDER HISTORY & PAYMENT REFERENCE --------------------
  const orderHistMatch = path.match(/^\/api\/v1\/admin\/orders\/(\d+)\/history$/);
  if (orderHistMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'orders:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const orderId = parseInt(orderHistMatch[1], 10);
    const res = await env.DB.prepare(
      `SELECT id, from_status, to_status, note, actor_email, created_at
       FROM order_status_history WHERE order_id = ? ORDER BY created_at DESC, id DESC`
    )
      .bind(orderId)
      .all();
    return jsonResponse({ history: res.results }, 200, requestId, corsOrigin);
  }

  const payRefMatch = path.match(/^\/api\/v1\/admin\/payments\/(\d+)$/);
  if (payRefMatch && method === 'PATCH') {
    const auth = await requirePermission(request, env, 'payments:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const orderId = parseInt(payRefMatch[1], 10);
    const body = await readJson<{ payment_status?: string; external_reference?: string; instructions_note?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    if (body.payment_status && !ALLOWED_PAYMENT_STATUSES.has(body.payment_status)) {
      return errorResponse(`Invalid payment_status: ${body.payment_status}`, 400, requestId, corsOrigin);
    }
    const existing = await env.DB.prepare(`SELECT id, payment_status, external_reference, instructions_note FROM payments WHERE order_id = ? LIMIT 1`)
      .bind(orderId)
      .first<{ id: number; payment_status: string; external_reference: string; instructions_note: string }>();
    if (!existing) return errorResponse('Payment record not found.', 404, requestId, corsOrigin);

    await env.DB.prepare(
      `UPDATE payments SET payment_status = ?, external_reference = ?, instructions_note = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        body.payment_status || existing.payment_status,
        body.external_reference !== undefined ? cleanText(body.external_reference, 120) : existing.external_reference,
        body.instructions_note !== undefined ? cleanText(body.instructions_note, 400) : existing.instructions_note,
        existing.id
      )
      .run();
    if (body.payment_status === 'paid') {
      await markCustomerTrustedByOrder(env.DB, orderId);
    }
    await writeAuditLog(env.DB, auth, 'payment.update', 'payment', existing.id, {
      orderId,
      payment_status: body.payment_status,
    }, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // -------------------- 5. PROMOTIONS / COUPONS CRUD --------------------
  if (path === '/api/v1/admin/promotions' && method === 'GET') {
    const auth = await requirePermission(request, env, 'promotions:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(`SELECT * FROM promotions ORDER BY id DESC LIMIT 100`).all<Record<string, unknown>>();
    return jsonResponse(
      {
        promotions: res.results.map((p) => ({
          ...p,
          is_active: Boolean(p.is_active),
          applies_to_ids: safeJsonParse(String(p.applies_to_ids_json || '[]'), []),
        })),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/promotions' && method === 'POST') {
    const auth = await requirePermission(request, env, 'promotions:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const code = cleanText(body.code, 40).toUpperCase();
    const discountType = body.discount_type === 'fixed_piastres' ? 'fixed_piastres' : 'percent';
    const discountValue = safeInt(body.discount_value, 0);
    if (!code || discountValue <= 0) {
      return errorResponse('Valid code and positive discount_value required.', 400, requestId, corsOrigin);
    }
    if (discountType === 'percent' && discountValue > 80) {
      return errorResponse('Percent discount cannot exceed 80%.', 400, requestId, corsOrigin);
    }
    try {
      const ins = await env.DB.prepare(
        `INSERT INTO promotions (code, title_en, title_ar, discount_type, discount_value, min_subtotal_piastres, max_uses, max_uses_per_customer, starts_at, ends_at, applies_to_type, applies_to_ids_json, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          code,
          cleanText(body.title_en, 120),
          cleanText(body.title_ar, 120),
          discountType,
          discountValue,
          Math.max(0, safeInt(body.min_subtotal_piastres, 0)),
          body.max_uses ? safeInt(body.max_uses, 0) : null,
          body.max_uses_per_customer ? safeInt(body.max_uses_per_customer, 0) : null,
          cleanText(body.starts_at, 40) || null,
          cleanText(body.ends_at, 40) || null,
          cleanText(body.applies_to_type, 20) || 'all',
          JSON.stringify(Array.isArray(body.applies_to_ids) ? body.applies_to_ids : []),
          body.is_active === false ? 0 : 1
        )
        .run();
      await writeAuditLog(env.DB, auth, 'promotion.create', 'promotion', Number(ins.meta?.last_row_id ?? 0), { code }, requestId);
      return jsonResponse({ ok: true, id: Number(ins.meta?.last_row_id ?? 0) }, 201, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('Coupon code already exists.', 409, requestId, corsOrigin, 'DUPLICATE_CODE');
      }
      throw err;
    }
  }

  const promoMatch = path.match(/^\/api\/v1\/admin\/promotions\/(\d+)$/);
  if (promoMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'promotions:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(promoMatch[1], 10);
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const discountType = body.discount_type === 'fixed_piastres' ? 'fixed_piastres' : 'percent';
    const discountValue = safeInt(body.discount_value, 0);
    if (discountValue <= 0 || (discountType === 'percent' && discountValue > 80)) {
      return errorResponse('Invalid discount value.', 400, requestId, corsOrigin);
    }
    await env.DB.prepare(
      `UPDATE promotions SET title_en = ?, title_ar = ?, discount_type = ?, discount_value = ?,
                             min_subtotal_piastres = ?, max_uses = ?, max_uses_per_customer = ?,
                             starts_at = ?, ends_at = ?, applies_to_type = ?, applies_to_ids_json = ?, is_active = ?
       WHERE id = ?`
    )
      .bind(
        cleanText(body.title_en, 120),
        cleanText(body.title_ar, 120),
        discountType,
        discountValue,
        Math.max(0, safeInt(body.min_subtotal_piastres, 0)),
        body.max_uses ? safeInt(body.max_uses, 0) : null,
        body.max_uses_per_customer ? safeInt(body.max_uses_per_customer, 0) : null,
        cleanText(body.starts_at, 40) || null,
        cleanText(body.ends_at, 40) || null,
        cleanText(body.applies_to_type, 20) || 'all',
        JSON.stringify(Array.isArray(body.applies_to_ids) ? body.applies_to_ids : []),
        body.is_active === false ? 0 : 1,
        id
      )
      .run();
    await writeAuditLog(env.DB, auth, 'promotion.update', 'promotion', id, {}, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  if (promoMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'promotions:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(promoMatch[1], 10);
    await env.DB.prepare(`DELETE FROM promotions WHERE id = ?`).bind(id).run();
    await writeAuditLog(env.DB, auth, 'promotion.delete', 'promotion', id, {}, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // -------------------- 6. CUSTOMERS & NEWSLETTER --------------------
  if (path === '/api/v1/admin/customers' && method === 'GET') {
    const auth = await requirePermission(request, env, 'customers:read', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const q = cleanText(url.searchParams.get('q'), 80);
    const binds: unknown[] = [];
    let where = '1=1';
    if (q) {
      const pat = `%${escapeSqlLike(q)}%`;
      where = `(c.full_name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\')`;
      binds.push(pat, pat, pat);
    }
    const res = await env.DB.prepare(
      `SELECT c.id, c.full_name, c.phone, c.email, c.notes,
              COALESCE(c.trust_status, 'new') AS trust_status, c.created_at,
              COUNT(o.id) AS orders_count,
              COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total_piastres ELSE 0 END), 0) AS total_spent_piastres
       FROM customers c
       LEFT JOIN orders o ON o.customer_id = c.id
       WHERE ${where}
       GROUP BY c.id
       ORDER BY c.id DESC LIMIT 100`
    )
      .bind(...binds)
      .all();
    return jsonResponse({ customers: res.results }, 200, requestId, corsOrigin);
  }

  const custMatch = path.match(/^\/api\/v1\/admin\/customers\/(\d+)$/);
  if (custMatch && method === 'PATCH') {
    const auth = await requirePermission(request, env, 'customers:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const id = parseInt(custMatch[1], 10);
    const body = await readJson<{ notes?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    await env.DB.prepare(`UPDATE customers SET notes = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(cleanText(body.notes, 1000), id)
      .run();
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/newsletter' && method === 'GET') {
    const auth = await requirePermission(request, env, 'newsletter:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT id, email, locale, created_at FROM newsletter_subscribers ORDER BY created_at DESC LIMIT 200`
    ).all();
    return jsonResponse({ subscribers: res.results }, 200, requestId, corsOrigin);
  }

  const newsDelMatch = path.match(/^\/api\/v1\/admin\/newsletter\/(\d+)$/);
  if (newsDelMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'newsletter:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    await env.DB.prepare(`DELETE FROM newsletter_subscribers WHERE id = ?`).bind(parseInt(newsDelMatch[1], 10)).run();
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // -------------------- 7. ENCRYPTED INTEGRATIONS & API KEYS (OWNER ONLY) --------------------
  if (path === '/api/v1/admin/integrations' && method === 'GET') {
    const auth = await requirePermission(request, env, 'integrations:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT id, provider, display_name, category, is_enabled, key_hint, config_json,
              status, last_test_at, last_test_message, updated_at, created_at
       FROM integration_settings ORDER BY id ASC`
    ).all<IntegrationRow>();
    // SECURITY: NEVER selects or returns ciphertext_b64, iv_b64, or plaintext API keys!
    return jsonResponse(
      {
        masterKeyConfigured: isMasterKeyConfigured(env),
        integrations: res.results.map((r) => ({
          id: r.id,
          provider: r.provider,
          displayName: r.display_name,
          category: r.category,
          isEnabled: Boolean(r.is_enabled),
          hasKey: Boolean(r.key_hint),
          keyHint: r.key_hint,
          config: safeJsonParse<Record<string, unknown>>(r.config_json, {}),
          status: r.status,
          lastTestAt: r.last_test_at,
          lastTestMessage: r.last_test_message,
          updatedAt: r.updated_at,
        })),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/integrations' && method === 'POST') {
    const auth = await requirePermission(request, env, 'integrations:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<{
      provider?: string;
      displayName?: string;
      category?: string;
      apiKey?: string;
      isEnabled?: boolean;
      config?: Record<string, unknown>;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const rawProvider = cleanText(body.provider, 50).trim();
    if (RESERVED_SECRET_NAMES.test(rawProvider) || RESERVED_SECRET_NAMES.test(rawProvider.replace(/-/g, '_'))) {
      return errorResponse('Platform core secrets cannot be managed via the Admin UI.', 403, requestId, corsOrigin);
    }
    const provider = slugify(rawProvider).replace(/-/g, '_');
    const displayName = cleanText(body.displayName, 100);
    if (!provider || !displayName) {
      return errorResponse('provider and displayName are required.', 400, requestId, corsOrigin);
    }
    if (RESERVED_SECRET_NAMES.test(provider)) {
      return errorResponse('Platform core secrets cannot be managed via the Admin UI.', 403, requestId, corsOrigin);
    }
    const category = ALLOWED_CATEGORIES.has(body.category as IntegrationCategory)
      ? (body.category as IntegrationCategory)
      : 'other';

    let ciphertextB64 = '';
    let ivB64 = '';
    let keyHint = '';
    let status = 'unconfigured';
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      try {
        const enc = await encryptSecretValue(body.apiKey.trim(), env);
        ciphertextB64 = enc.ciphertextB64;
        ivB64 = enc.ivB64;
        keyHint = enc.keyHint;
        status = body.isEnabled ? 'configured' : 'disabled';
      } catch (err) {
        return errorResponse(err instanceof Error ? err.message : 'Encryption failed.', 503, requestId, corsOrigin, 'MASTER_KEY_MISSING');
      }
    }

    try {
      const ins = await env.DB.prepare(
        `INSERT INTO integration_settings (provider, display_name, category, is_enabled, ciphertext_b64, iv_b64, key_hint, config_json, status, updated_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          provider,
          displayName,
          category,
          body.isEnabled ? 1 : 0,
          ciphertextB64,
          ivB64,
          keyHint,
          JSON.stringify(body.config && typeof body.config === 'object' ? body.config : {}),
          status,
          auth.id
        )
        .run();
      await writeAuditLog(env.DB, auth, 'integration.create', 'integration', provider, { category, hasKey: Boolean(keyHint) }, requestId);
      return jsonResponse({ ok: true, id: Number(ins.meta?.last_row_id ?? 0), provider }, 201, requestId, corsOrigin);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return errorResponse('An integration with this provider key already exists.', 409, requestId, corsOrigin);
      }
      throw err;
    }
  }

  const intMatch = path.match(/^\/api\/v1\/admin\/integrations\/([a-z0-9_-]+)$/);
  if (intMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'integrations:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const provider = intMatch[1];
    if (RESERVED_SECRET_NAMES.test(provider)) {
      return errorResponse('Platform core secrets cannot be modified via the Admin UI.', 403, requestId, corsOrigin);
    }
    const existing = await env.DB.prepare(`SELECT * FROM integration_settings WHERE provider = ? LIMIT 1`)
      .bind(provider)
      .first<IntegrationRow>();
    if (!existing) return errorResponse('Integration not found.', 404, requestId, corsOrigin);

    const body = await readJson<{
      displayName?: string;
      apiKey?: string;
      isEnabled?: boolean;
      config?: Record<string, unknown>;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    let ciphertextB64 = existing.ciphertext_b64;
    let ivB64 = existing.iv_b64;
    let keyHint = existing.key_hint;
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      try {
        const enc = await encryptSecretValue(body.apiKey.trim(), env);
        ciphertextB64 = enc.ciphertextB64;
        ivB64 = enc.ivB64;
        keyHint = enc.keyHint;
      } catch (err) {
        return errorResponse(err instanceof Error ? err.message : 'Encryption failed.', 503, requestId, corsOrigin, 'MASTER_KEY_MISSING');
      }
    }

    const isEnabled = body.isEnabled !== undefined ? (body.isEnabled ? 1 : 0) : existing.is_enabled;
    const status = !keyHint ? 'unconfigured' : isEnabled ? (existing.status === 'connected' ? 'connected' : 'configured') : 'disabled';

    await env.DB.prepare(
      `UPDATE integration_settings
       SET display_name = ?, is_enabled = ?, ciphertext_b64 = ?, iv_b64 = ?, key_hint = ?,
           config_json = ?, status = ?, updated_by_user_id = ?, updated_at = datetime('now')
       WHERE provider = ?`
    )
      .bind(
        body.displayName ? cleanText(body.displayName, 100) : existing.display_name,
        isEnabled,
        ciphertextB64,
        ivB64,
        keyHint,
        body.config && typeof body.config === 'object' ? JSON.stringify(body.config) : existing.config_json,
        status,
        auth.id,
        provider
      )
      .run();

    if (provider === 'groq') {
      await syncIntegrationCacheToKV(env.CATALOG_CACHE, 'groq', {
        ciphertext_b64: ciphertextB64,
        iv_b64: ivB64,
        is_enabled: isEnabled,
        config_json: body.config && typeof body.config === 'object' ? JSON.stringify(body.config) : existing.config_json,
      });
    }

    await writeAuditLog(env.DB, auth, 'integration.update', 'integration', provider, {
      isEnabled: Boolean(isEnabled),
      keyRotated: Boolean(body.apiKey && body.apiKey.trim()),
    }, requestId);
    return jsonResponse({ ok: true, keyHint, status }, 200, requestId, corsOrigin);
  }

  if (intMatch && method === 'DELETE') {
    const auth = await requirePermission(request, env, 'integrations:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const provider = intMatch[1];
    // Clear key and disable instead of destroying default slots
    await env.DB.prepare(
      `UPDATE integration_settings
       SET ciphertext_b64 = '', iv_b64 = '', key_hint = '', is_enabled = 0, status = 'unconfigured',
           last_test_message = 'Key deleted', updated_by_user_id = ?, updated_at = datetime('now')
       WHERE provider = ?`
    )
      .bind(auth.id, provider)
      .run();
    if (provider === 'groq') {
      await syncIntegrationCacheToKV(env.CATALOG_CACHE, 'groq', null);
    }
    await writeAuditLog(env.DB, auth, 'integration.key_deleted', 'integration', provider, {}, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  const intTestMatch = path.match(/^\/api\/v1\/admin\/integrations\/([a-z0-9_-]+)\/test$/);
  if (intTestMatch && method === 'POST') {
    const auth = await requirePermission(request, env, 'integrations:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const provider = intTestMatch[1];
    const row = await env.DB.prepare(`SELECT * FROM integration_settings WHERE provider = ? LIMIT 1`)
      .bind(provider)
      .first<IntegrationRow>();
    if (!row) return errorResponse('Integration not found.', 404, requestId, corsOrigin);
    if (!row.ciphertext_b64 || !row.iv_b64) {
      return errorResponse('No encrypted API key is stored for this provider.', 400, requestId, corsOrigin);
    }
    const plaintextKey = await decryptSecretValue(row.ciphertext_b64, row.iv_b64, env);
    if (!plaintextKey) {
      return errorResponse('Failed to decrypt API key. Verify MASTER_ENCRYPTION_KEY.', 500, requestId, corsOrigin);
    }
    const adapter = getIntegrationAdapter(provider);
    const result = await adapter.testConnection(plaintextKey, safeJsonParse<Record<string, unknown>>(row.config_json, {}));
    await env.DB.prepare(
      `UPDATE integration_settings
       SET status = ?, last_test_at = datetime('now'), last_test_message = ?, updated_at = datetime('now')
       WHERE provider = ?`
    )
      .bind(result.status, result.message, provider)
      .run();
    await writeAuditLog(env.DB, auth, 'integration.test', 'integration', provider, { ok: result.ok }, requestId);
    return jsonResponse(result, 200, requestId, corsOrigin);
  }

  // -------------------- 8. EXCEL (.xlsx & .csv) IMPORT / EXPORT --------------------
  const excelTplMatch = path.match(/^\/api\/v1\/admin\/excel\/template\/([a-z]+)$/);
  if (excelTplMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'excel:export', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const entity = excelTplMatch[1];
    if (!isExcelEntity(entity)) return errorResponse('Unsupported Excel entity.', 400, requestId, corsOrigin);
    const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx';
    const headers = ENTITY_COLUMNS[entity];
    const buf =
      format === 'csv' ? buildCsvBuffer(headers, []) : buildXlsxBuffer(`template_${entity}`, headers, []);
    return new Response(buf as unknown as BodyInit, {
      status: 200,
      headers: {
        ...baseSecurityHeaders(requestId, corsOrigin),
        'Content-Type':
          format === 'csv'
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="eissa-aly-${entity}-template.${format}"`,
      },
    });
  }

  const excelExpMatch = path.match(/^\/api\/v1\/admin\/excel\/export\/([a-z]+)$/);
  if (excelExpMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'excel:export', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const entity = excelExpMatch[1];
    if (!isExcelEntity(entity)) return errorResponse('Unsupported Excel entity.', 400, requestId, corsOrigin);
    const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx';
    const headers = ENTITY_COLUMNS[entity];
    const rows = await fetchExportRows(env, entity);
    const buf =
      format === 'csv' ? buildCsvBuffer(headers, rows) : buildXlsxBuffer(entity, headers, rows);
    await writeAuditLog(env.DB, auth, 'excel.export', entity, format, { rows: rows.length }, requestId);
    return new Response(buf as unknown as BodyInit, {
      status: 200,
      headers: {
        ...baseSecurityHeaders(requestId, corsOrigin),
        'Content-Type':
          format === 'csv'
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="eissa-aly-${entity}.${format}"`,
      },
    });
  }

  if (path === '/api/v1/admin/excel/jobs' && method === 'GET') {
    const auth = await requirePermission(request, env, 'excel:export', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT id, entity_type, filename, format, total_rows, inserted_rows, updated_rows, failed_rows,
              status, errors_json, actor_email, created_at
       FROM import_jobs ORDER BY created_at DESC LIMIT 30`
    ).all<Record<string, unknown>>();
    return jsonResponse(
      {
        jobs: res.results.map((j) => ({
          ...j,
          errors: safeJsonParse(String(j.errors_json || '[]'), []),
        })),
      },
      200,
      requestId,
      corsOrigin
    );
  }

  const excelImpMatch = path.match(/^\/api\/v1\/admin\/excel\/(preview|import)\/([a-z]+)$/);
  if (excelImpMatch && method === 'POST') {
    const mode = excelImpMatch[1];
    const entity = excelImpMatch[2];
    const auth = await requirePermission(request, env, 'excel:import', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    if (!isExcelEntity(entity)) return errorResponse('Unsupported Excel entity.', 400, requestId, corsOrigin);
    if (entity === 'orders') {
      return errorResponse('Orders are export-only for audit integrity.', 400, requestId, corsOrigin);
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) return errorResponse('Multipart form data with file required.', 400, requestId, corsOrigin);
    const file = formData.get('file');
    if (!(file instanceof File)) return errorResponse('Spreadsheet file (.xlsx or .csv) required.', 400, requestId, corsOrigin);
    if (file.size > 4 * 1024 * 1024) return errorResponse('Spreadsheet file exceeds 4 MB limit.', 400, requestId, corsOrigin);

    const filename = cleanText(file.name, 120);
    const lowerName = filename.toLowerCase();
    const isXlsx = lowerName.endsWith('.xlsx');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let parsed: { headers: string[]; rows: Array<Record<string, string>> };
    try {
      parsed = isXlsx ? parseXlsxBuffer(bytes) : parseCsvText(new TextDecoder().decode(bytes));
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : 'Failed to parse spreadsheet.', 400, requestId, corsOrigin);
    }

    if (parsed.rows.length > 500) {
      return errorResponse('Maximum 500 rows per import batch to stay safely within Workers CPU limits.', 400, requestId, corsOrigin);
    }

    const validated = await validateImportRows(env, entity, parsed.rows);
    const errorRows = validated.filter((v) => !v.valid).map((v) => ({ row: v.rowNumber, error: v.error }));

    if (mode === 'preview') {
      return jsonResponse(
        {
          ok: true,
          entity,
          format: isXlsx ? 'xlsx' : 'csv',
          headers: parsed.headers,
          totalRows: validated.length,
          validRows: validated.filter((v) => v.valid).length,
          insertCount: validated.filter((v) => v.valid && v.action === 'insert').length,
          updateCount: validated.filter((v) => v.valid && v.action === 'update').length,
          errorCount: errorRows.length,
          errors: errorRows.slice(0, 50),
          previewRows: validated.slice(0, 25),
        },
        200,
        requestId,
        corsOrigin
      );
    }

    // Apply batch import (non-destructive upsert by SKU / slug / code)
    let inserted = 0;
    let updated = 0;
    const validItems = validated.filter((v) => v.valid);

    for (const item of validItems) {
      const r = item.data;
      try {
        if (entity === 'products') {
          const brandRow = r.brand_slug
            ? await env.DB.prepare(`SELECT id FROM brands WHERE LOWER(slug) = LOWER(?) LIMIT 1`)
                .bind(r.brand_slug)
                .first<{ id: number }>()
            : await env.DB.prepare(`SELECT id FROM brands WHERE slug = 'eissa-aly' LIMIT 1`).first<{ id: number }>();
          const catRow = r.category_slug
            ? await env.DB.prepare(`SELECT id FROM categories WHERE LOWER(slug) = LOWER(?) LIMIT 1`)
                .bind(r.category_slug)
                .first<{ id: number }>()
            : await env.DB.prepare(`SELECT id FROM categories ORDER BY id ASC LIMIT 1`).first<{ id: number }>();
          if (!brandRow || !catRow) continue;

          if (item.action === 'update' && r.sku) {
            // Partial update ONLY for provided fields (never wipes existing columns!)
            const existing = await env.DB.prepare(`SELECT * FROM products WHERE LOWER(sku) = LOWER(?) LIMIT 1`)
              .bind(r.sku)
              .first<Record<string, unknown>>();
            if (existing) {
              const pPiastres = r.price_egp ? egpStringToPiastres(r.price_egp) : Number(existing.price_piastres);
              await env.DB.prepare(
                `UPDATE products SET name_en = ?, name_ar = ?, price_piastres = ?, stock = ?, is_active = ?, updated_at = datetime('now')
                 WHERE id = ?`
              )
                .bind(
                  r.name_en || String(existing.name_en),
                  r.name_ar || String(existing.name_ar),
                  pPiastres ?? Number(existing.price_piastres),
                  r.stock !== undefined && r.stock !== '' ? Math.max(0, safeInt(r.stock, 0)) : Number(existing.stock),
                  r.is_active !== undefined && r.is_active !== '' ? (r.is_active === '0' ? 0 : 1) : Number(existing.is_active),
                  existing.id
                )
                .run();
              updated++;
            }
          } else {
            const pPiastres = egpStringToPiastres(r.price_egp || '0') ?? 0;
            const compP = r.compare_at_egp ? egpStringToPiastres(r.compare_at_egp) : null;
            const costP = r.cost_egp ? egpStringToPiastres(r.cost_egp) : null;
            const slug = `${slugify(r.name_en) || 'product'}-${Math.floor(Math.random() * 9000 + 1000)}`;
            await env.DB.prepare(
              `INSERT INTO products (slug, sku, name_en, name_ar, price_piastres, compare_at_piastres, cost_piastres, category_id, brand_id, product_type, frame_shape, frame_material, frame_color, frame_size, lens_color, gender, uv_protection, polarized, stock, is_active, is_demo)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
            )
              .bind(
                slug,
                r.sku || '',
                r.name_en,
                r.name_ar,
                pPiastres,
                compP,
                costP,
                catRow.id,
                brandRow.id,
                ALLOWED_PRODUCT_TYPES.has(r.product_type) ? r.product_type : 'sunglasses',
                r.frame_shape || '',
                r.frame_material || '',
                r.frame_color || '',
                r.frame_size || '',
                r.lens_color || '',
                r.gender === 'men' || r.gender === 'women' ? r.gender : 'unisex',
                r.uv_protection || '',
                r.polarized === '1' ? 1 : 0,
                Math.max(0, safeInt(r.stock, 0)),
                r.is_active === '0' ? 0 : 1
              )
              .run();
            inserted++;
          }
        } else if (entity === 'variants') {
          if (item.action === 'update') {
            const pPiastres = r.price_egp ? egpStringToPiastres(r.price_egp) : null;
            await env.DB.prepare(
              `UPDATE product_variants SET color = COALESCE(NULLIF(?, ''), color), size = COALESCE(NULLIF(?, ''), size),
               stock = ?, price_piastres = COALESCE(?, price_piastres) WHERE LOWER(sku) = LOWER(?)`
            )
              .bind(r.color || '', r.size || '', Math.max(0, safeInt(r.stock, 0)), pPiastres, r.sku)
              .run();
            updated++;
          } else {
            const prod = await env.DB.prepare(`SELECT id, price_piastres FROM products WHERE LOWER(slug) = LOWER(?) LIMIT 1`)
              .bind(r.product_slug)
              .first<{ id: number; price_piastres: number }>();
            if (!prod) continue;
            const pPiastres = r.price_egp ? egpStringToPiastres(r.price_egp) ?? prod.price_piastres : prod.price_piastres;
            await env.DB.prepare(
              `INSERT INTO product_variants (product_id, sku, color, size, lens_option, price_piastres, stock, is_active)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(prod.id, r.sku, r.color || '', r.size || '', r.lens_option || '', pPiastres, Math.max(0, safeInt(r.stock, 0)), r.is_active === '0' ? 0 : 1)
              .run();
            inserted++;
          }
        } else if (entity === 'inventory') {
          const newStock = Math.max(0, safeInt(r.stock, 0));
          const varRow = r.sku
            ? await env.DB.prepare(`SELECT id, product_id, stock FROM product_variants WHERE LOWER(sku) = LOWER(?) LIMIT 1`)
                .bind(r.sku)
                .first<{ id: number; product_id: number; stock: number }>()
            : null;
          if (varRow) {
            await env.DB.batch([
              env.DB.prepare(`UPDATE product_variants SET stock = ? WHERE id = ?`).bind(newStock, varRow.id),
              env.DB.prepare(
                `INSERT INTO inventory_movements (product_id, variant_id, delta, previous_stock, new_stock, reason, actor_user_id, actor_email)
                 VALUES (?, ?, ?, ?, ?, 'Excel import', ?, ?)`
              ).bind(varRow.product_id, varRow.id, newStock - varRow.stock, varRow.stock, newStock, auth.id, auth.email),
            ]);
            updated++;
          } else {
            const pRow = await env.DB.prepare(
              `SELECT id, stock FROM products WHERE (sku != '' AND LOWER(sku) = LOWER(?)) OR LOWER(slug) = LOWER(?) LIMIT 1`
            )
              .bind(r.sku || '', r.product_slug || '')
              .first<{ id: number; stock: number }>();
            if (pRow) {
              await env.DB.batch([
                env.DB.prepare(`UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?`).bind(newStock, pRow.id),
                env.DB.prepare(
                  `INSERT INTO inventory_movements (product_id, delta, previous_stock, new_stock, reason, actor_user_id, actor_email)
                   VALUES (?, ?, ?, ?, 'Excel import', ?, ?)`
                ).bind(pRow.id, newStock - pRow.stock, pRow.stock, newStock, auth.id, auth.email),
              ]);
              updated++;
            }
          }
        } else if (entity === 'brands') {
          const slug = (r.slug || slugify(r.name_en)).toLowerCase();
          if (slug === 'eissa-aly') {
            await env.DB.prepare(`UPDATE brands SET name_en = ?, name_ar = ? WHERE slug = 'eissa-aly'`)
              .bind(r.name_en, r.name_ar)
              .run();
            updated++;
          } else {
            await env.DB.prepare(
              `INSERT INTO brands (slug, name_en, name_ar, brand_type, is_active, show_in_marquee, display_order)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(slug) DO UPDATE SET name_en = excluded.name_en, name_ar = excluded.name_ar, is_active = excluded.is_active`
            )
              .bind(slug, r.name_en, r.name_ar, r.brand_type === 'private_label' ? 'private_label' : 'international', r.is_active === '0' ? 0 : 1, r.show_in_marquee === '0' ? 0 : 1, Math.max(2, safeInt(r.display_order, 20)))
              .run();
            inserted++;
          }
        } else if (entity === 'categories') {
          const slug = (r.slug || slugify(r.name_en)).toLowerCase();
          await env.DB.prepare(
            `INSERT INTO categories (slug, name_en, name_ar, description_en, description_ar, display_order, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(slug) DO UPDATE SET name_en = excluded.name_en, name_ar = excluded.name_ar, is_active = excluded.is_active`
          )
            .bind(slug, r.name_en, r.name_ar, r.description_en || '', r.description_ar || '', Math.max(1, safeInt(r.display_order, 10)), r.is_active === '0' ? 0 : 1)
            .run();
          updated++;
        } else if (entity === 'customers') {
          await env.DB.prepare(`INSERT INTO customers (full_name, phone, email, notes) VALUES (?, ?, ?, ?)`)
            .bind(r.full_name, r.phone, r.email || '', r.notes || '')
            .run();
          inserted++;
        } else if (entity === 'coupons') {
          const dType = r.discount_type === 'fixed_piastres' ? 'fixed_piastres' : 'percent';
          const dVal =
            dType === 'fixed_piastres' ? egpStringToPiastres(r.discount_value) ?? 0 : safeInt(r.discount_value, 0);
          if (dVal <= 0) continue;
          await env.DB.prepare(
            `INSERT INTO promotions (code, title_en, title_ar, discount_type, discount_value, min_subtotal_piastres, max_uses, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(code) DO UPDATE SET title_en = excluded.title_en, title_ar = excluded.title_ar,
             discount_type = excluded.discount_type, discount_value = excluded.discount_value, is_active = excluded.is_active`
          )
            .bind(r.code.toUpperCase(), r.title_en || '', r.title_ar || '', dType, dVal, egpStringToPiastres(r.min_subtotal_egp || '0') ?? 0, r.max_uses ? safeInt(r.max_uses, 0) : null, r.is_active === '0' ? 0 : 1)
            .run();
          updated++;
        } else if (entity === 'shipping') {
          const z = await env.DB.prepare(`SELECT id FROM shipping_zones WHERE UPPER(code) = UPPER(?) LIMIT 1`)
            .bind(r.code)
            .first<{ id: number }>();
          if (z) {
            const feeP = r.fee_egp ? egpStringToPiastres(r.fee_egp) ?? 0 : 0;
            const thrP = r.free_threshold_egp ? egpStringToPiastres(r.free_threshold_egp) : null;
            await env.DB.prepare(`UPDATE shipping_rates SET fee_piastres = ?, free_threshold_piastres = ? WHERE zone_id = ?`)
              .bind(feeP, thrP, z.id)
              .run();
            updated++;
          }
        }
      } catch (err) {
        errorRows.push({ row: item.rowNumber, error: err instanceof Error ? err.message : 'Write failed' });
      }
    }

    const jobStatus = errorRows.length === 0 ? 'completed' : inserted + updated > 0 ? 'partial' : 'failed';
    await env.DB.prepare(
      `INSERT INTO import_jobs (entity_type, filename, format, total_rows, inserted_rows, updated_rows, failed_rows, status, errors_json, actor_user_id, actor_email)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        entity,
        filename,
        isXlsx ? 'xlsx' : 'csv',
        validated.length,
        inserted,
        updated,
        errorRows.length,
        jobStatus,
        JSON.stringify(errorRows.slice(0, 50)),
        auth.id,
        auth.email
      )
      .run();

    await writeAuditLog(env.DB, auth, 'excel.import', entity, filename, { inserted, updated, failed: errorRows.length }, requestId);
    scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);

    return jsonResponse(
      { ok: true, status: jobStatus, totalRows: validated.length, inserted, updated, failed: errorRows.length, errors: errorRows },
      200,
      requestId,
      corsOrigin
    );
  }

  // -------------------- 9. BACKUP & RESTORE (R2 + SHA-256 CHECKSUM) --------------------
  if (path === '/api/v1/admin/backups' && method === 'GET') {
    const auth = await requirePermission(request, env, 'backup:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(
      `SELECT id, schema_version, backup_type, size_bytes, row_count, checksum_sha256, status, notes, created_by_email, created_at
       FROM backup_records ORDER BY created_at DESC LIMIT 40`
    ).all();
    return jsonResponse({ backups: res.results }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/backups' && method === 'POST') {
    const auth = await requirePermission(request, env, 'backup:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<{ notes?: string }>(request);
    const created = await createStoreBackup({
      db: env.DB,
      bucket: env.MEDIA_BUCKET,
      backupType: 'manual',
      notes: cleanText(body?.notes, 200),
      actorUserId: auth.id,
      actorEmail: auth.email,
    });
    await writeAuditLog(env.DB, auth, 'backup.create', 'backup', created.id, { rowCount: created.rowCount, sizeBytes: created.sizeBytes }, requestId);
    return jsonResponse({ ok: true, backup: created }, 201, requestId, corsOrigin);
  }

  const backupDlMatch = path.match(/^\/api\/v1\/admin\/backups\/([a-zA-Z0-9_-]+)\/download$/);
  if (backupDlMatch && method === 'GET') {
    const auth = await requirePermission(request, env, 'backup:manage', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const backupId = backupDlMatch[1];
    const rec = await env.DB.prepare(`SELECT r2_key FROM backup_records WHERE id = ? LIMIT 1`)
      .bind(backupId)
      .first<{ r2_key: string }>();
    if (!rec) return errorResponse('Backup not found.', 404, requestId, corsOrigin);
    const obj = await env.MEDIA_BUCKET.get(rec.r2_key);
    if (!obj) return errorResponse('Backup archive missing in R2.', 404, requestId, corsOrigin);
    await writeAuditLog(env.DB, auth, 'backup.download', 'backup', backupId, {}, requestId);
    return new Response(await obj.arrayBuffer(), {
      status: 200,
      headers: {
        ...baseSecurityHeaders(requestId, corsOrigin),
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${backupId}.json"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  const backupActionMatch = path.match(/^\/api\/v1\/admin\/backups\/([a-zA-Z0-9_-]+)\/(verify|restore-preview|restore)$/);
  if (backupActionMatch && method === 'POST') {
    const backupId = backupActionMatch[1];
    const action = backupActionMatch[2];
    const requiredPerm = action === 'restore' ? 'backup:restore' : 'backup:manage';
    const auth = await requirePermission(request, env, requiredPerm, requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    if (action === 'restore' && !auth.roles.includes('owner')) {
      return errorResponse('Only the store owner can execute backup restores.', 403, requestId, corsOrigin, 'OWNER_ONLY');
    }

    try {
      const { archive, checksumValid } = await loadAndVerifyBackup(env.DB, env.MEDIA_BUCKET, backupId);
      if (action === 'verify') {
        await env.DB.prepare(`UPDATE backup_records SET status = ? WHERE id = ?`)
          .bind(checksumValid ? 'verified' : 'corrupted', backupId)
          .run();
        return jsonResponse({ ok: checksumValid, checksumValid, schemaVersion: archive.schemaVersion }, 200, requestId, corsOrigin);
      }
      if (action === 'restore-preview') {
        return jsonResponse({ ok: true, checksumValid, preview: previewBackupRestore(archive) }, 200, requestId, corsOrigin);
      }

      // action === 'restore'
      if (!checksumValid) {
        return errorResponse('Backup checksum verification failed. Restore aborted.', 400, requestId, corsOrigin, 'CHECKSUM_FAILED');
      }
      const body = await readJson<{ confirmPhrase?: string }>(request);
      if (body?.confirmPhrase !== 'RESTORE') {
        return errorResponse('Type RESTORE to confirm restoring this backup.', 400, requestId, corsOrigin, 'CONFIRMATION_REQUIRED');
      }

      // Create automatic pre-restore safety backup before applying merge restore
      const safetyBackup = await createStoreBackup({
        db: env.DB,
        bucket: env.MEDIA_BUCKET,
        backupType: 'pre_restore',
        notes: `Safety snapshot before restoring ${backupId}`,
        actorUserId: auth.id,
        actorEmail: auth.email,
      });

      const applied = await applySafeMergeRestore({ db: env.DB, archive });
      scheduleCatalogRefresh(env.DB, env.CATALOG_CACHE, ctx);
      await writeAuditLog(env.DB, auth, 'backup.restore', 'backup', backupId, {
        restoredRows: applied.restoredRows,
        safetyBackupId: safetyBackup.id,
      }, requestId);

      return jsonResponse(
        {
          ok: true,
          restoredRows: applied.restoredRows,
          skippedTables: applied.skippedTables,
          safetyBackupId: safetyBackup.id,
        },
        200,
        requestId,
        corsOrigin
      );
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : 'Backup operation failed.', 400, requestId, corsOrigin);
    }
  }

  // -------------------- 10. HOSTING & FAILOVER CONTROL CENTER --------------------
  if (path === '/api/v1/admin/hosting/status' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const [domainConfig, failoverConfig, platformsRes, eventsRes, journalRes] = await Promise.all([
      loadDomainConfig(env.DB),
      loadFailoverConfig(env.DB),
      env.DB.prepare(`SELECT * FROM hosting_platforms ORDER BY CASE WHEN role = 'primary' THEN 0 ELSE 1 END, id ASC`).all<HostingPlatformRow>(),
      env.DB.prepare(`SELECT * FROM failover_events ORDER BY id DESC LIMIT 40`).all<Record<string, unknown>>(),
      createCloudflareDataAdapter(env).orders.listRecent(25),
    ]);
    return jsonResponse(
      {
        defaultPrimaryUrl: DEFAULT_PRIMARY_ORIGIN,
        domainConfig,
        failoverConfig,
        platforms: platformsRes.results.map((p) => ({
          id: p.id,
          platformKey: p.platform_key,
          displayName: p.display_name,
          provider: p.provider,
          role: p.role,
          mode: p.mode,
          baseUrl: p.base_url,
          apiBaseUrl: p.api_base_url,
          healthPath: p.health_path,
          isEnabled: Boolean(p.is_enabled),
          compatibilityStatus: p.compatibility_status,
          lastDeployStatus: p.last_deploy_status,
          lastDeployAt: p.last_deploy_at,
          lastDeployRef: p.last_deploy_ref,
          lastDeployUrl: p.last_deploy_url,
          lastCheckAt: p.last_check_at,
          lastResponseMs: p.last_response_ms,
          lastHealthStatus: p.last_health_status,
          apiStatus: p.api_status,
          dbStatus: p.db_status,
          storageStatus: p.storage_status,
          syncStatus: p.sync_status,
          consecutiveFailures: p.consecutive_failures,
          consecutiveSuccesses: p.consecutive_successes,
          outageStartedAt: p.outage_started_at,
          freeTierLimitsEn: p.free_tier_limits_en,
          freeTierLimitsAr: p.free_tier_limits_ar,
          notesEn: p.notes_en,
          notesAr: p.notes_ar,
          updatedAt: p.updated_at,
        })),
        events: eventsRes.results,
        journal: journalRes,
        dataCompatibilityMatrix: DATA_LAYER_COMPATIBILITY_MATRIX,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/hosting/domain-config' && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<{
      primaryUrl?: string;
      apiBaseUrl?: string;
      allowedOrigins?: string[];
      futureCustomDomains?: string[];
      customDomainPurchased?: boolean;
      pagesUrl?: string;
      netlifyUrl?: string;
      vercelUrl?: string;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const existing = await loadDomainConfig(env.DB);
    const primaryUrl = body.primaryUrl !== undefined ? normalizeHttpsOrigin(body.primaryUrl) : existing.primaryUrl;
    if (!primaryUrl) {
      return errorResponse('primaryUrl must be a valid public HTTPS origin (e.g. https://eissa-aly-store.eissa0aly.workers.dev).', 400, requestId, corsOrigin);
    }
    const apiBaseUrl = body.apiBaseUrl !== undefined ? normalizeHttpsOrigin(body.apiBaseUrl) : existing.apiBaseUrl;
    if (!apiBaseUrl) {
      return errorResponse('apiBaseUrl must be a valid public HTTPS origin.', 400, requestId, corsOrigin);
    }

    const pagesUrl = body.pagesUrl !== undefined ? (body.pagesUrl.trim() ? normalizeHttpsOrigin(body.pagesUrl) : '') : existing.pagesUrl;
    const netlifyUrl = body.netlifyUrl !== undefined ? (body.netlifyUrl.trim() ? normalizeHttpsOrigin(body.netlifyUrl) : '') : existing.netlifyUrl;
    const vercelUrl = body.vercelUrl !== undefined ? (body.vercelUrl.trim() ? normalizeHttpsOrigin(body.vercelUrl) : '') : existing.vercelUrl;
    if (pagesUrl === null || netlifyUrl === null || vercelUrl === null) {
      return errorResponse('Standby platform URLs must be valid public HTTPS origins or empty.', 400, requestId, corsOrigin);
    }

    const allowedOrigins = Array.isArray(body.allowedOrigins)
      ? Array.from(
          new Set(
            body.allowedOrigins
              .map((o) => normalizeHttpsOrigin(o))
              .filter((o): o is string => Boolean(o))
          )
        )
      : existing.allowedOrigins;

    const futureCustomDomains = Array.isArray(body.futureCustomDomains)
      ? body.futureCustomDomains
          .map((d) => cleanText(String(d || ''), 120).toLowerCase().replace(/^https?:\/\//, '').split('/')[0])
          .filter((d) => Boolean(d) && /^[a-z0-9.-]+$/.test(d) && !isBlockedHost(d))
          .slice(0, 10)
      : existing.futureCustomDomains;

    const nextConfig = {
      primaryUrl,
      apiBaseUrl,
      allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : [primaryUrl],
      futureCustomDomains,
      customDomainPurchased: Boolean(body.customDomainPurchased ?? existing.customDomainPurchased),
      pagesUrl,
      netlifyUrl,
      vercelUrl,
    };

    await env.DB.prepare(
      `INSERT INTO site_settings (key, value_json, updated_at) VALUES ('domain_config', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
    )
      .bind(JSON.stringify(nextConfig))
      .run();

    await syncAllowedOriginsToKV(env.CATALOG_CACHE, nextConfig);
    await logFailoverEvent(env.DB, {
      eventType: 'config_updated',
      toPlatform: 'cloudflare_workers',
      reason: `Central domain configuration updated (primary: ${primaryUrl}).`,
      actor: auth.email,
    });
    await writeAuditLog(env.DB, auth, 'hosting.domain_config_update', 'site_setting', 'domain_config', { primaryUrl, apiBaseUrl }, requestId);
    return jsonResponse({ ok: true, domainConfig: nextConfig }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/hosting/failover-config' && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const existing = await loadFailoverConfig(env.DB);
    const nextConfig = {
      ...existing,
      checkRetries: Math.max(1, Math.min(5, safeInt(body.checkRetries, existing.checkRetries))),
      timeoutMs: Math.max(1000, Math.min(15000, safeInt(body.timeoutMs, existing.timeoutMs))),
      checkIntervalSeconds: Math.max(30, Math.min(3600, safeInt(body.checkIntervalSeconds, existing.checkIntervalSeconds))),
      maxOutageBeforeFailoverSeconds: Math.max(
        30,
        Math.min(3600, safeInt(body.maxOutageBeforeFailoverSeconds, existing.maxOutageBeforeFailoverSeconds))
      ),
      stabilityPeriodBeforeRecoverySeconds: Math.max(
        30,
        Math.min(3600, safeInt(body.stabilityPeriodBeforeRecoverySeconds, existing.stabilityPeriodBeforeRecoverySeconds))
      ),
      autoFailoverEnabled:
        typeof body.autoFailoverEnabled === 'boolean' ? body.autoFailoverEnabled : existing.autoFailoverEnabled,
    };
    await saveFailoverConfig(env.DB, nextConfig);
    await logFailoverEvent(env.DB, {
      eventType: 'config_updated',
      reason: `Failover thresholds updated (retries=${nextConfig.checkRetries}, timeout=${nextConfig.timeoutMs}ms, auto=${nextConfig.autoFailoverEnabled}).`,
      actor: auth.email,
    });
    await writeAuditLog(env.DB, auth, 'hosting.failover_config_update', 'site_setting', 'failover_config', {
      autoFailoverEnabled: nextConfig.autoFailoverEnabled,
    }, requestId);
    return jsonResponse({ ok: true, failoverConfig: nextConfig }, 200, requestId, corsOrigin);
  }

  const hostPlatMatch = path.match(/^\/api\/v1\/admin\/hosting\/platforms\/([a-z0-9_-]+)$/);
  if (hostPlatMatch && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const key = hostPlatMatch[1];
    const existing = await env.DB.prepare(`SELECT * FROM hosting_platforms WHERE platform_key = ? LIMIT 1`)
      .bind(key)
      .first<HostingPlatformRow>();
    if (!existing) return errorResponse('Hosting platform not found.', 404, requestId, corsOrigin);

    const body = await readJson<{
      isEnabled?: boolean;
      baseUrl?: string;
      apiBaseUrl?: string;
      lastDeployStatus?: string;
      lastDeployRef?: string;
      lastDeployUrl?: string;
      notesEn?: string;
      notesAr?: string;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    if (existing.role === 'primary' && body.isEnabled === false) {
      return errorResponse('Cannot disable the primary hosting platform.', 400, requestId, corsOrigin);
    }

    const baseUrl =
      body.baseUrl !== undefined
        ? body.baseUrl.trim()
          ? normalizeHttpsOrigin(body.baseUrl)
          : ''
        : existing.base_url;
    if (baseUrl === null) {
      return errorResponse('baseUrl must be a valid public HTTPS origin.', 400, requestId, corsOrigin);
    }
    const apiBaseUrl =
      body.apiBaseUrl !== undefined
        ? body.apiBaseUrl.trim()
          ? normalizeHttpsOrigin(body.apiBaseUrl)
          : ''
        : existing.api_base_url;
    if (apiBaseUrl === null) {
      return errorResponse('apiBaseUrl must be a valid public HTTPS origin.', 400, requestId, corsOrigin);
    }

    const deployUrl =
      body.lastDeployUrl !== undefined
        ? body.lastDeployUrl.trim()
          ? sanitizeImageUrl(body.lastDeployUrl)
          : ''
        : existing.last_deploy_url;

    const allowedDeployStatuses = new Set(['success', 'failed', 'pending', 'not_deployed']);
    const nextDeployStatus =
      body.lastDeployStatus && allowedDeployStatuses.has(body.lastDeployStatus)
        ? body.lastDeployStatus
        : existing.last_deploy_status;

    await env.DB.prepare(
      `UPDATE hosting_platforms
       SET is_enabled = ?, base_url = ?, api_base_url = ?,
           last_deploy_status = ?, last_deploy_ref = ?, last_deploy_url = ?,
           notes_en = ?, notes_ar = ?, updated_at = datetime('now')
       WHERE platform_key = ?`
    )
      .bind(
        body.isEnabled !== undefined ? (body.isEnabled ? 1 : 0) : existing.is_enabled,
        baseUrl,
        apiBaseUrl,
        nextDeployStatus,
        body.lastDeployRef !== undefined ? cleanText(body.lastDeployRef, 80) : existing.last_deploy_ref,
        deployUrl,
        body.notesEn !== undefined ? cleanText(body.notesEn, 400) : existing.notes_en,
        body.notesAr !== undefined ? cleanText(body.notesAr, 400) : existing.notes_ar,
        key
      )
      .run();

    await writeAuditLog(env.DB, auth, 'hosting.platform_update', 'hosting_platform', key, { isEnabled: body.isEnabled, baseUrl }, requestId);
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  const hostCheckMatch = path.match(/^\/api\/v1\/admin\/hosting\/platforms\/([a-z0-9_-]+)\/check$/);
  if (hostCheckMatch && method === 'POST') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const key = hostCheckMatch[1];
    const platform = await env.DB.prepare(`SELECT * FROM hosting_platforms WHERE platform_key = ? LIMIT 1`)
      .bind(key)
      .first<HostingPlatformRow>();
    if (!platform) return errorResponse('Hosting platform not found.', 404, requestId, corsOrigin);

    const [domainConfig, failoverConfig] = await Promise.all([
      loadDomainConfig(env.DB),
      loadFailoverConfig(env.DB),
    ]);

    const outcome = await probePlatformHealth(platform, env, domainConfig, failoverConfig, {
      isSelfPrimary: platform.platform_key === 'cloudflare_workers',
    });
    const transition = await recordProbeAndEvaluateFailover({
      db: env.DB,
      platform,
      outcome,
      failoverConfig,
      actor: auth.email,
    });
    await logFailoverEvent(env.DB, {
      eventType: 'health_check',
      toPlatform: platform.platform_key,
      reason: outcome.message,
      details: { ok: outcome.ok, responseMs: outcome.responseMs, status: outcome.healthStatus },
      actor: auth.email,
    });
    return jsonResponse({ ok: outcome.ok, outcome, transition }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/hosting/check-all' && method === 'POST') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const [domainConfig, failoverConfig, platformsRes] = await Promise.all([
      loadDomainConfig(env.DB),
      loadFailoverConfig(env.DB),
      env.DB.prepare(`SELECT * FROM hosting_platforms ORDER BY CASE WHEN role = 'primary' THEN 0 ELSE 1 END, id ASC`).all<HostingPlatformRow>(),
    ]);
    const results: Array<{ platformKey: string; outcome: unknown; transition: unknown }> = [];
    for (const p of platformsRes.results) {
      if (!p.is_enabled && p.role !== 'primary') continue;
      const latestFailover = await loadFailoverConfig(env.DB);
      const outcome = await probePlatformHealth(p, env, domainConfig, latestFailover, {
        isSelfPrimary: p.platform_key === 'cloudflare_workers',
      });
      const transition = await recordProbeAndEvaluateFailover({
        db: env.DB,
        platform: p,
        outcome,
        failoverConfig: latestFailover,
        actor: auth.email,
      });
      results.push({ platformKey: p.platform_key, outcome, transition });
    }
    return jsonResponse({ ok: true, checked: results.length, results }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/hosting/test-order-dryrun' && method === 'POST') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const adapter = createCloudflareDataAdapter(env);
    const activeProducts = await adapter.products.listActive(1);
    const sample = activeProducts[0];
    if (!sample) {
      return jsonResponse({ ok: false, message: 'No active products available for synthetic dry-run.' }, 200, requestId, corsOrigin);
    }
    const stock = await adapter.inventory.getProductStock(Number(sample.id));
    const dryRunKey = `dryrun-${Date.now()}`;
    await logFailoverEvent(env.DB, {
      eventType: 'dryrun_test',
      toPlatform: 'cloudflare_workers',
      reason: `Safe synthetic order dry-run passed on product #${sample.id} (${sample.slug}); zero rows mutated.`,
      details: { dryRunKey, stockChecked: stock, pricePiastres: sample.price_piastres },
      actor: auth.email,
    });
    return jsonResponse(
      {
        ok: true,
        dryRunOnly: true,
        realOrderCreated: false,
        stockMutated: false,
        sampleProduct: {
          id: sample.id,
          slug: sample.slug,
          name_en: sample.name_en,
          price_piastres: sample.price_piastres,
          stock,
        },
        idempotencyCheck: 'ready',
        message: 'Safe synthetic order check succeeded (read-only; no order created, no stock decremented).',
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/hosting/events' && method === 'GET') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const res = await env.DB.prepare(`SELECT * FROM failover_events ORDER BY id DESC LIMIT 100`).all();
    return jsonResponse({ events: res.results }, 200, requestId, corsOrigin);
  }

  return null;
}
