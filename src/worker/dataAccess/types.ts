// Backend-agnostic Data Access & Storage Abstraction Layer.
// Isolates domain operations (Products, Variants, Customers, Orders, Inventory, Coupons, Images, Prescriptions)
// so an external synced database backend (e.g. Postgres/Turso/Supabase) can be plugged in later
// without rewriting API handlers or storefront logic.

export type DataDomain =
  | 'products'
  | 'variants'
  | 'customers'
  | 'orders'
  | 'inventory'
  | 'coupons'
  | 'images'
  | 'prescriptions';

export type ConflictStrategy =
  | 'primary_authoritative'
  | 'last_write_wins'
  | 'append_only_idempotent'
  | 'server_atomic_reject_on_shortage';

export type SyncMode = 'native_primary' | 'kv_cached_readonly' | 'external_synced' | 'unavailable';

export interface DataLayerCapability {
  domain: DataDomain;
  labelEn: string;
  labelAr: string;
  cloudflareBackend: string;
  externalPlatformSupport: 'api_proxy_only' | 'requires_synced_db' | 'requires_object_storage';
  syncMode: SyncMode;
  conflictStrategy: ConflictStrategy;
  recoveryPolicyEn: string;
  recoveryPolicyAr: string;
}

export interface ProductReadAdapter {
  listActive(limit?: number): Promise<Array<Record<string, unknown>>>;
  getBySlug(slug: string): Promise<Record<string, unknown> | null>;
}

export interface VariantReadAdapter {
  listByProductId(productId: number): Promise<Array<Record<string, unknown>>>;
}

export interface CustomerReadAdapter {
  findByEmailOrPhone(email: string, phone: string): Promise<Record<string, unknown> | null>;
}

export interface OrderJournalAdapter {
  recordOperation(params: {
    idempotencyKey: string;
    entityType: 'order' | 'inventory' | 'customer' | 'payment' | 'coupon' | 'prescription' | 'sync';
    operation: string;
    platformKey: string;
    entityRef?: string;
    payloadHash?: string;
    syncState?: 'committed' | 'pending_sync' | 'synced' | 'conflict' | 'failed';
  }): Promise<{ inserted: boolean }>;
  listRecent(limit?: number): Promise<Array<Record<string, unknown>>>;
}

export interface InventoryReadAdapter {
  getProductStock(productId: number): Promise<number | null>;
  getVariantStock(variantId: number): Promise<number | null>;
}

export interface CouponReadAdapter {
  findActiveByCode(code: string): Promise<Record<string, unknown> | null>;
}

export interface MediaStorageAdapter {
  readObject(key: string): Promise<ArrayBuffer | null>;
  exists(key: string): Promise<boolean>;
}

export interface DataBackendAdapter {
  readonly providerKey: 'cloudflare_d1_kv_r2' | 'readonly_snapshot' | 'external_adapter';
  readonly supportsTransactionalWrites: boolean;
  readonly products: ProductReadAdapter;
  readonly variants: VariantReadAdapter;
  readonly customers: CustomerReadAdapter;
  readonly orders: OrderJournalAdapter;
  readonly inventory: InventoryReadAdapter;
  readonly coupons: CouponReadAdapter;
  readonly images: MediaStorageAdapter;
  readonly prescriptions: MediaStorageAdapter;
  probeHealth(): Promise<{
    db: 'ok' | 'readonly' | 'down' | 'not_available';
    kv: 'ok' | 'down' | 'not_available';
    storage: 'ok' | 'readonly' | 'down' | 'not_available';
    productsReadable: boolean;
    error?: string;
  }>;
}
