export interface D1ResultMeta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

export interface D1ExecResult<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1ResultMeta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(columnName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1ExecResult<T>>;
  run<T = Record<string, unknown>>(): Promise<D1ExecResult<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1ExecResult<T>[]>;
}

export interface KVNamespace {
  get(key: string, type?: 'text'): Promise<string | null>;
  get<T = unknown>(key: string, type: 'json'): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface R2ObjectBody {
  body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
  size: number;
}

export interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface Env {
  DB: D1Database;
  CATALOG_CACHE: KVNamespace;
  MEDIA_BUCKET: R2Bucket;
  ASSETS?: AssetsBinding;
  AI?: WorkersAiBinding;
  GROQ_KEYS?: string;
  BOOTSTRAP_SECRET?: string;
  SESSION_JWT_SECRET?: string;
  MASTER_ENCRYPTION_KEY?: string;
  ALLOWED_ORIGINS?: string;
  ENVIRONMENT?: string;
  APP_URL?: string;
  PAYMOB_API_KEY?: string;
  PAYMOB_HMAC_SECRET?: string;
  // Multi-channel OTP & Verification (all optional)
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  MAILJET_API_KEY?: string;
  MAILJET_SECRET?: string;
  MAILJET_FROM_EMAIL?: string;
  MAILJET_FROM_NAME?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_BUSINESS_NUMBER?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  TEXTBEE_API_KEY?: string;
  TEXTBEE_DEVICE_ID?: string;
  ADMIN_2FA_ENABLED?: string;
}

export type RoleName =
  | 'owner'
  | 'manager'
  | 'catalog_staff'
  | 'order_staff'
  | 'inventory_staff'
  | 'support_staff'
  | 'accountant';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'manual_review';

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface AuthUser {
  id: number;
  email: string;
  username: string;
  fullName: string;
  mustRotatePassword: boolean;
  roles: RoleName[];
  permissions: string[];
  sessionId: string;
  csrfToken: string;
  authSource: 'cookie' | 'bearer';
}

export interface CatalogSnapshotItem {
  id: number;
  slug: string;
  name_en: string;
  name_ar: string;
  brand_en: string;
  brand_ar: string;
  brand_type: 'private_label' | 'international';
  category_en: string;
  category_ar: string;
  type: string;
  price_piastres: number;
  compare_at_piastres: number | null;
  stock: number;
  shape: string;
  material: string;
  gender: string;
  polarized: boolean;
  uv: string;
  image_url: string;
}

export interface CatalogSnapshot {
  version: 'v2';
  currency: 'EGP';
  updated_at: string;
  brands: Array<{
    slug: string;
    name_en: string;
    name_ar: string;
    brand_type: 'private_label' | 'international';
  }>;
  categories: Array<{
    slug: string;
    name_en: string;
    name_ar: string;
  }>;
  products: CatalogSnapshotItem[];
}
