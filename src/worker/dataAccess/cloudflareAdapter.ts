import type { Env } from '../types';
import type { DataBackendAdapter, DataLayerCapability } from './types';

// Concrete Cloudflare Workers adapter wrapping D1 (SQLite), KV (Catalog Cache), and R2 (Media & Private Rx).
// Non-Cloudflare platforms (Netlify / Vercel) do NOT have native access to these bindings.
// Any future synced backend (e.g. Postgres via Hyperdrive/Neon/Supabase or Turso LibSQL) can implement DataBackendAdapter.

export function createCloudflareDataAdapter(env: Env): DataBackendAdapter {
  return {
    providerKey: 'cloudflare_d1_kv_r2',
    supportsTransactionalWrites: true,

    products: {
      async listActive(limit = 50) {
        const res = await env.DB.prepare(
          `SELECT id, slug, name_en, name_ar, price_piastres, stock, is_active
           FROM products WHERE is_active = 1 ORDER BY id ASC LIMIT ?`
        )
          .bind(Math.max(1, Math.min(200, limit)))
          .all<Record<string, unknown>>();
        return res.results;
      },
      async getBySlug(slug: string) {
        return env.DB.prepare(
          `SELECT id, slug, name_en, name_ar, price_piastres, stock, is_active
           FROM products WHERE slug = ? LIMIT 1`
        )
          .bind(slug)
          .first<Record<string, unknown>>();
      },
    },

    variants: {
      async listByProductId(productId: number) {
        const res = await env.DB.prepare(
          `SELECT id, product_id, sku, color, size, price_piastres, stock, is_active
           FROM product_variants WHERE product_id = ? ORDER BY id ASC`
        )
          .bind(productId)
          .all<Record<string, unknown>>();
        return res.results;
      },
    },

    customers: {
      async findByEmailOrPhone(email: string, phone: string) {
        return env.DB.prepare(
          `SELECT id, full_name, email, phone, total_orders, total_spent_piastres
           FROM customers WHERE (email != '' AND email = ?) OR (phone != '' AND phone = ?) LIMIT 1`
        )
          .bind(email, phone)
          .first<Record<string, unknown>>();
      },
    },

    orders: {
      async recordOperation(params) {
        try {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO operation_journal
              (idempotency_key, entity_type, operation, platform_key, entity_ref, payload_hash, sync_state)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              params.idempotencyKey,
              params.entityType,
              params.operation,
              params.platformKey,
              params.entityRef || '',
              params.payloadHash || '',
              params.syncState || 'committed'
            )
            .run();
          return { inserted: true };
        } catch {
          return { inserted: false };
        }
      },
      async listRecent(limit = 30) {
        try {
          const res = await env.DB.prepare(
            `SELECT id, idempotency_key, entity_type, operation, platform_key, entity_ref, sync_state, created_at, synced_at
             FROM operation_journal ORDER BY id DESC LIMIT ?`
          )
            .bind(Math.max(1, Math.min(100, limit)))
            .all<Record<string, unknown>>();
          return res.results;
        } catch {
          return [];
        }
      },
    },

    inventory: {
      async getProductStock(productId: number) {
        const row = await env.DB.prepare(`SELECT stock FROM products WHERE id = ? LIMIT 1`)
          .bind(productId)
          .first<{ stock: number }>();
        return row ? Number(row.stock) : null;
      },
      async getVariantStock(variantId: number) {
        const row = await env.DB.prepare(`SELECT stock FROM product_variants WHERE id = ? LIMIT 1`)
          .bind(variantId)
          .first<{ stock: number }>();
        return row ? Number(row.stock) : null;
      },
    },

    coupons: {
      async findActiveByCode(code: string) {
        return env.DB.prepare(
          `SELECT id, code, discount_type, discount_value, min_order_piastres, max_uses, used_count, is_active, starts_at, ends_at
           FROM promotions WHERE UPPER(code) = UPPER(?) AND is_active = 1 LIMIT 1`
        )
          .bind(code)
          .first<Record<string, unknown>>();
      },
    },

    images: {
      async readObject(key: string) {
        const obj = await env.MEDIA_BUCKET.get(key);
        return obj ? obj.arrayBuffer() : null;
      },
      async exists(key: string) {
        const obj = await env.MEDIA_BUCKET.get(key);
        return obj !== null;
      },
    },

    prescriptions: {
      async readObject(key: string) {
        const obj = await env.MEDIA_BUCKET.get(key);
        return obj ? obj.arrayBuffer() : null;
      },
      async exists(key: string) {
        const obj = await env.MEDIA_BUCKET.get(key);
        return obj !== null;
      },
    },

    async probeHealth() {
      let db: 'ok' | 'down' = 'down';
      let kv: 'ok' | 'down' = 'down';
      let storage: 'ok' | 'down' = 'down';
      let productsReadable = false;
      const errors: string[] = [];

      try {
        const row = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1`).first<{ cnt: number }>();
        db = 'ok';
        productsReadable = typeof row?.cnt === 'number';
      } catch (e) {
        errors.push(`db:${e instanceof Error ? e.message : 'error'}`);
      }

      try {
        await env.CATALOG_CACHE.get('catalog:snapshot:v2', 'text');
        kv = 'ok';
      } catch (e) {
        errors.push(`kv:${e instanceof Error ? e.message : 'error'}`);
      }

      try {
        // Lightweight non-mutating check against a sentinel key (null is expected and confirms R2 binding works)
        await env.MEDIA_BUCKET.get('__health_probe__');
        storage = 'ok';
      } catch (e) {
        errors.push(`r2:${e instanceof Error ? e.message : 'error'}`);
      }

      return {
        db,
        kv,
        storage,
        productsReadable,
        error: errors.length > 0 ? errors.join('; ') : undefined,
      };
    },
  };
}

export const DATA_LAYER_COMPATIBILITY_MATRIX: DataLayerCapability[] = [
  {
    domain: 'products',
    labelEn: 'Products & Catalog',
    labelAr: 'المنتجات والكتالوج',
    cloudflareBackend: 'D1 + KV Snapshot (v2)',
    externalPlatformSupport: 'api_proxy_only',
    syncMode: 'native_primary',
    conflictStrategy: 'primary_authoritative',
    recoveryPolicyEn: 'Rebuilds KV snapshot from D1 on write/recovery.',
    recoveryPolicyAr: 'إعادة بناء نسخة KV تلقائياً من D1 عند التعديل أو التعافي.',
  },
  {
    domain: 'variants',
    labelEn: 'Product Variants',
    labelAr: 'المتغيرات (الألوان/المقاسات)',
    cloudflareBackend: 'D1 (product_variants)',
    externalPlatformSupport: 'requires_synced_db',
    syncMode: 'native_primary',
    conflictStrategy: 'last_write_wins',
    recoveryPolicyEn: 'Primary D1 authoritative; sync by SKU & updated_at when external DB is added.',
    recoveryPolicyAr: 'D1 هو المصدر المعتمد؛ عند إضافة قاعدة خارجية تتم المزامنة عبر SKU.',
  },
  {
    domain: 'customers',
    labelEn: 'Customers & Accounts',
    labelAr: 'العملاء والبيانات',
    cloudflareBackend: 'D1 (customers)',
    externalPlatformSupport: 'requires_synced_db',
    syncMode: 'native_primary',
    conflictStrategy: 'last_write_wins',
    recoveryPolicyEn: 'Requires explicit opt-in & encryption before syncing PII to any standby host.',
    recoveryPolicyAr: 'تتطلب موافقة صريحة وتشفير قبل مزامنة بيانات العملاء لأي منصة بديلة.',
  },
  {
    domain: 'orders',
    labelEn: 'Orders & Checkout',
    labelAr: 'الطلبات وإتمام الشراء',
    cloudflareBackend: 'D1 + Idempotency-Key + operation_journal',
    externalPlatformSupport: 'requires_synced_db',
    syncMode: 'native_primary',
    conflictStrategy: 'append_only_idempotent',
    recoveryPolicyEn: 'Append-only keyed by Idempotency-Key to block duplicate or lost orders during switchover.',
    recoveryPolicyAr: 'إضافة فقط باستخدام Idempotency-Key لمنع فقدان الطلبات أو تكرارها عند التحويل.',
  },
  {
    domain: 'inventory',
    labelEn: 'Inventory & Stock',
    labelAr: 'المخزون والكميات',
    cloudflareBackend: 'D1 Atomic Conditional UPDATE',
    externalPlatformSupport: 'requires_synced_db',
    syncMode: 'native_primary',
    conflictStrategy: 'server_atomic_reject_on_shortage',
    recoveryPolicyEn: 'Disabled on static/read-only standbys to eliminate overselling & split-brain stock.',
    recoveryPolicyAr: 'معطّل على النسخ الثابتة لمنع البيع الزائد وتضارب المخزون.',
  },
  {
    domain: 'coupons',
    labelEn: 'Promotions & Coupons',
    labelAr: 'العروض والكوبونات',
    cloudflareBackend: 'D1 (promotions + redemptions)',
    externalPlatformSupport: 'requires_synced_db',
    syncMode: 'native_primary',
    conflictStrategy: 'server_atomic_reject_on_shortage',
    recoveryPolicyEn: 'Server-validated on primary; standby frontend cannot redeem independently.',
    recoveryPolicyAr: 'تُتحقق على السيرفر الأساسي فقط؛ النسخ الثابتة لا تخصم الكوبونات بمفردها.',
  },
  {
    domain: 'images',
    labelEn: 'Product Images',
    labelAr: 'صور المنتجات',
    cloudflareBackend: 'R2 (MEDIA_BUCKET)',
    externalPlatformSupport: 'requires_object_storage',
    syncMode: 'native_primary',
    conflictStrategy: 'primary_authoritative',
    recoveryPolicyEn: 'Mirror via S3-compatible bucket or CDN origin before enabling independent image serving.',
    recoveryPolicyAr: 'تحتاج مرآة متوافقة مع S3 أو CDN قبل التشغيل المستقل عن R2.',
  },
  {
    domain: 'prescriptions',
    labelEn: 'Medical Prescriptions (Private)',
    labelAr: 'الوصفات الطبية (خاصة)',
    cloudflareBackend: 'R2 Private Prefix + Signed Token',
    externalPlatformSupport: 'requires_object_storage',
    syncMode: 'native_primary',
    conflictStrategy: 'primary_authoritative',
    recoveryPolicyEn: 'NEVER replicated to public static hosts. Encrypted private storage only.',
    recoveryPolicyAr: 'لا تُنسخ أبداً للمنصات العامة الثابتة؛ تبقى في تخزين خاص مشفّر فقط.',
  },
];
