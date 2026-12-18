import type { CatalogSnapshot, CatalogSnapshotItem, D1Database, ExecutionContext, KVNamespace } from './types';

export const CATALOG_CACHE_KEY = 'catalog:v2';
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 7;

let refreshInFlight: Promise<CatalogSnapshot | null> | null = null;

interface RawProductRow {
  id: number;
  slug: string;
  name_en: string;
  name_ar: string;
  brand_en: string;
  brand_ar: string;
  brand_type: 'private_label' | 'international';
  category_en: string;
  category_ar: string;
  product_type: string;
  price_piastres: number;
  compare_at_piastres: number | null;
  stock: number;
  frame_shape: string;
  frame_material: string;
  gender: string;
  polarized: number;
  uv_protection: string;
  image_url: string;
}

/**
 * Strictly reads catalog snapshot from KV ONLY.
 * Chat endpoint MUST NEVER fall back to scanning D1.
 */
export async function readCatalogSnapshotFromKV(kv: KVNamespace): Promise<CatalogSnapshot | null> {
  try {
    const raw = await kv.get(CATALOG_CACHE_KEY, 'text');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CatalogSnapshot;
    if (!parsed || parsed.version !== 'v2' || !Array.isArray(parsed.products)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function rebuildCatalogSnapshot(db: D1Database, kv: KVNamespace): Promise<CatalogSnapshot | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const [brandsRes, catsRes, productsRes] = await db.batch([
        db.prepare(
          `SELECT slug, name_en, name_ar, brand_type
           FROM brands WHERE is_active = 1
           ORDER BY CASE WHEN slug = 'eissa-aly' THEN 0 ELSE 1 END, display_order ASC, id ASC
           LIMIT 50`
        ),
        db.prepare(
          `SELECT slug, name_en, name_ar FROM categories ORDER BY display_order ASC, id ASC LIMIT 25`
        ),
        db.prepare(
          `SELECT p.id, p.slug, p.name_en, p.name_ar, p.product_type, p.price_piastres, p.compare_at_piastres,
                  p.stock, p.frame_shape, p.frame_material, p.gender, p.polarized, p.uv_protection, p.image_url,
                  b.name_en AS brand_en, b.name_ar AS brand_ar, b.brand_type AS brand_type,
                  c.name_en AS category_en, c.name_ar AS category_ar
           FROM products p
           JOIN brands b ON p.brand_id = b.id
           JOIN categories c ON p.category_id = c.id
           WHERE p.is_active = 1
           ORDER BY CASE WHEN b.slug = 'eissa-aly' THEN 0 ELSE 1 END, p.popularity DESC, p.id DESC
           LIMIT 150`
        ),
      ]);

      const products: CatalogSnapshotItem[] = (productsRes.results as unknown as RawProductRow[]).map((r) => ({
        id: r.id,
        slug: r.slug,
        name_en: r.name_en,
        name_ar: r.name_ar,
        brand_en: r.brand_en,
        brand_ar: r.brand_ar,
        brand_type: r.brand_type,
        category_en: r.category_en,
        category_ar: r.category_ar,
        type: r.product_type,
        price_piastres: r.price_piastres,
        compare_at_piastres: r.compare_at_piastres ?? null,
        stock: r.stock,
        shape: r.frame_shape || '',
        material: r.frame_material || '',
        gender: r.gender || 'unisex',
        polarized: Boolean(r.polarized),
        uv: r.uv_protection || '',
        image_url: r.image_url || '',
      }));

      const snapshot: CatalogSnapshot = {
        version: 'v2',
        currency: 'EGP',
        updated_at: new Date().toISOString(),
        brands: brandsRes.results as unknown as CatalogSnapshot['brands'],
        categories: catsRes.results as unknown as CatalogSnapshot['categories'],
        products,
      };

      await kv.put(CATALOG_CACHE_KEY, JSON.stringify(snapshot), { expirationTtl: CACHE_TTL_SECONDS });
      return snapshot;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export function scheduleCatalogRefresh(db: D1Database, kv: KVNamespace, ctx: ExecutionContext): void {
  ctx.waitUntil(rebuildCatalogSnapshot(db, kv));
}
