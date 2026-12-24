import type {
  AdminUser,
  Brand,
  Category,
  OrderSummary,
  PaginationInfo,
  Product,
  ProductImage,
  ProductVariant,
  ShippingOption,
  SiteSettings,
} from '../types/store';
import { resolveApiUrl } from '../config/runtime';
import type { ThemeApiResponse, ThemeConfig } from '../theme/ThemeConfig';
import type { FontApiResponse, FontConfig } from '../theme/fontEngine';
import type { DynamicPageRecord, DynamicPageSummary, MediaFileItem, PageBlock } from '../types/cms';
import type { HomepageApiResponse, HomepageConfig } from '../types/homepage';
import type {
  AdminOtpChannelsResponse,
  OtpChannel,
  OtpChannelSettings,
  PrescriptionDraft,
  PrescriptionExtractResponse,
  PrescriptionRecord,
  PublicOtpChannelsResponse,
  TrustStatus,
} from '../types/prescriptions';

export interface ProductQueryParams {
  q?: string;
  type?: string;
  category?: string;
  brand?: string;
  gender?: string;
  shape?: string;
  material?: string;
  lensType?: string;
  polarized?: boolean;
  inStock?: boolean;
  new?: boolean;
  bestseller?: boolean;
  sale?: boolean;
  minPricePiastres?: number;
  maxPricePiastres?: number;
  sort?: string;
  limit?: number;
  offset?: number;
}

function buildQuery(params: ProductQueryParams): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    qs.set(k, v === true ? '1' : String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export interface ApiError extends Error {
  status?: number;
  code?: string;
}

async function apiFetch<T>(
  url: string,
  init?: RequestInit,
  csrfToken?: string | null
): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
    headers['X-Requested-With'] = 'EissaAlyAdmin';
  }

  const targetUrl = resolveApiUrl(url);
  let res: Response;
  try {
    res = await fetch(targetUrl, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch {
    const isCrossOrigin = /^https?:\/\//i.test(targetUrl);
    const err = new Error(
      isCrossOrigin
        ? `Unable to reach API server at ${new URL(targetUrl).origin}. Check that the backend Worker is deployed and allows this origin in CORS.`
        : `Network error reaching ${targetUrl}. Please check that the server is running and retry.`
    ) as ApiError;
    err.status = 0;
    err.code = 'NETWORK_ERROR';
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const payload = data as { error?: string; code?: string };
    const err = new Error(payload.error || `Request failed (${res.status})`) as ApiError;
    err.status = res.status;
    err.code = payload.code;
    throw err;
  }
  return data as T;
}

export const api = {
  // Public Storefront (v1)
  getSettings: () => apiFetch<{ settings: SiteSettings }>('/api/v1/settings', { cache: 'no-store' }),
  getShippingOptions: (country?: string) =>
    apiFetch<{ options?: ShippingOption[]; option?: ShippingOption; currency: string }>(
      `/api/v1/shipping/options${country ? `?country=${encodeURIComponent(country)}` : ''}`
    ),
  getBrands: (marqueeOnly = false) =>
    apiFetch<{ brands: Brand[] }>(`/api/v1/brands${marqueeOnly ? '?marquee=1' : ''}`),
  getCategories: () => apiFetch<{ categories: Category[] }>('/api/v1/categories'),
  getProducts: (params: ProductQueryParams = {}) =>
    apiFetch<{ currency: string; products: Product[]; pagination: PaginationInfo }>(
      `/api/v1/products${buildQuery(params)}`
    ),
  searchProducts: (params: ProductQueryParams) =>
    apiFetch<{ currency: string; products: Product[]; pagination: PaginationInfo }>(
      `/api/v1/products/search${buildQuery(params)}`
    ),
  getProductDetail: (idOrSlug: string | number) =>
    apiFetch<{
      currency: string;
      product: Product;
      images: ProductImage[];
      variants: ProductVariant[];
      related: Product[];
    }>(`/api/v1/products/${encodeURIComponent(String(idOrSlug))}`),

  uploadPrescription: (file: File, consent: boolean, phone?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('consent', consent ? 'true' : 'false');
    if (phone) fd.append('phone', phone);
    return apiFetch<{ ok: boolean; uploadId: string; mimeType: string; sizeBytes: number }>(
      '/api/v1/prescriptions/upload',
      { method: 'POST', body: fd }
    );
  },

  submitContactMessage: (payload: {
    name: string;
    email?: string;
    phone?: string;
    subject?: string;
    message: string;
  }) =>
    apiFetch<{ ok: boolean; id: number }>('/api/v1/contact', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  subscribeNewsletter: (email: string, locale: 'en' | 'ar') =>
    apiFetch<{ ok: boolean }>('/api/v1/newsletter', {
      method: 'POST',
      body: JSON.stringify({ email, locale }),
    }),

  validateCoupon: (code: string, subtotalPiastres: number) =>
    apiFetch<{
      valid: boolean;
      code: string;
      discountType: 'percent' | 'fixed_piastres';
      discountValue: number;
      discountPiastres: number;
    }>('/api/v1/orders/validate-coupon', {
      method: 'POST',
      body: JSON.stringify({ code, subtotalPiastres }),
    }),

  createOrder: (payload: Record<string, unknown>, idempotencyKey?: string) =>
    apiFetch<{ ok: boolean; order: OrderSummary; replayed?: boolean }>('/api/v1/orders', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    }),

  lookupOrder: (orderNumber: string, phone: string) =>
    apiFetch<{ order: OrderSummary }>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}?phone=${encodeURIComponent(phone)}`
    ),

  confirmWalletTransfer: (orderNumber: string, phone: string, walletReference?: string) =>
    apiFetch<{
      ok: boolean;
      paymentStatus: string;
      walletTransferred: boolean;
      walletReference: string;
    }>(`/api/v1/orders/${encodeURIComponent(orderNumber)}/wallet-transfer`, {
      method: 'POST',
      body: JSON.stringify({ phone, walletReference }),
    }),

  sendChat: (payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    lang: 'en' | 'ar';
  }) =>
    apiFetch<{
      reply: string;
      language: 'en' | 'ar';
      configured: boolean;
      errorCode?: string;
      recommendedProducts: Array<{
        id: number;
        slug: string;
        name_en: string;
        name_ar: string;
        brand_en: string;
        brand_ar: string;
        price_piastres: number;
        image_url: string;
        stock: number;
      }>;
    }>('/api/v1/chat', { method: 'POST', body: JSON.stringify(payload) }),

  // Admin Auth & RBAC (v1, cookie session + CSRF header)
  adminStatus: () =>
    apiFetch<{ hasOwner: boolean; bootstrapConfigured: boolean; previewClaimAllowed?: boolean }>('/api/v1/admin/status'),

  adminBootstrap: (payload: {
    bootstrapSecret?: string;
    username: string;
    email?: string;
    fullName: string;
    password: string;
    mustRotatePassword?: boolean;
  }) => {
    const headers: Record<string, string> = {};
    if (payload.bootstrapSecret && payload.bootstrapSecret.trim()) {
      headers['X-Bootstrap-Secret'] = payload.bootstrapSecret.trim();
    }
    return apiFetch<{ ok: boolean; user: AdminUser; csrfToken: string }>('/api/v1/admin/bootstrap', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  },

  adminLogin: (username: string, password: string, totpCode?: string) =>
    apiFetch<{
      ok: boolean;
      requires2FA?: boolean;
      pendingToken?: string;
      user?: AdminUser;
      csrfToken?: string;
    }>('/api/v1/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, ...(totpCode ? { totpCode } : {}) }),
    }),

  admin2faLogin: (pendingToken: string, code: string) =>
    apiFetch<{ ok: boolean; user: AdminUser; csrfToken: string }>('/api/v1/admin/2fa/login', {
      method: 'POST',
      body: JSON.stringify({ pendingToken, code }),
    }),

  adminLogout: (csrfToken?: string | null) =>
    apiFetch<{ ok: boolean }>(
      '/api/v1/admin/logout',
      { method: 'POST', headers: { 'X-Requested-With': 'EissaAlyAdmin' } },
      csrfToken
    ),

  adminMe: () => apiFetch<{ user: AdminUser; csrfToken: string }>('/api/v1/admin/me'),

  adminChangePassword: (
    payload: { currentPassword: string; newPassword: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; csrfToken: string }>(
      '/api/v1/admin/change-password',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminUpdateProfile: (
    payload: { username?: string; fullName?: string; email?: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; username: string; fullName: string }>(
      '/api/v1/admin/update-profile',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminDashboard: () =>
    apiFetch<{
      currency: string;
      stats: {
        totalOrders: number;
        totalRevenuePiastres: number;
        pendingOrders: number;
        totalProducts: number;
        lowStockCount: number;
        pendingPrescriptions: number;
        newMessages: number;
      };
      lowStockProducts: Array<{
        id: number;
        name_en: string;
        name_ar: string;
        stock: number;
        price_piastres: number;
        brand_name_en: string;
      }>;
      recentOrders: OrderSummary[];
    }>('/api/v1/admin/dashboard'),

  adminRefreshCache: (csrfToken: string | null) =>
    apiFetch<{ ok: boolean; count: number }>(
      '/api/v1/admin/cache/refresh',
      { method: 'POST' },
      csrfToken
    ),

  adminGetProducts: (q = '', offset = 0) =>
    apiFetch<{ products: Product[]; total: number }>(
      `/api/v1/admin/products?q=${encodeURIComponent(q)}&limit=50&offset=${offset}`
    ),

  adminCreateProduct: (payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number; slug: string }>(
      '/api/v1/admin/products',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminUpdateProduct: (id: number, payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/products/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminDeleteProduct: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/products/${id}`,
      { method: 'DELETE' },
      csrfToken
    ),

  adminUploadMedia: (file: File, csrfToken: string | null, productId?: number, folder?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (productId) fd.append('productId', String(productId));
    if (folder && folder.trim()) fd.append('folder', folder.trim());
    return apiFetch<
      MediaFileItem & {
        ok?: boolean;
        objectKey?: string;
        publicUrl?: string;
        mimeType?: string;
        sizeBytes?: number;
      }
    >('/api/v1/admin/media/upload', { method: 'POST', body: fd }, csrfToken);
  },

  adminGetBrands: () => apiFetch<{ brands: Brand[] }>('/api/v1/admin/brands'),
  adminCreateBrand: (payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(
      '/api/v1/admin/brands',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdateBrand: (id: number, payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/brands/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeleteBrand: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/brands/${id}`,
      { method: 'DELETE' },
      csrfToken
    ),

  adminGetCategories: () => apiFetch<{ categories: Category[] }>('/api/v1/admin/categories'),
  adminCreateCategory: (payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(
      '/api/v1/admin/categories',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminGetOrders: (status = '', q = '') =>
    apiFetch<{ orders: OrderSummary[] }>(
      `/api/v1/admin/orders?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}&limit=40`
    ),

  adminUpdateOrderStatus: (
    id: number,
    payload: { status?: string; payment_status?: string; prescription_status?: string; note?: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/orders/${id}/status`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminIssueRxLink: (uploadId: string, csrfToken: string | null) =>
    apiFetch<{ url: string }>(
      `/api/v1/admin/prescriptions/${encodeURIComponent(uploadId)}/link`,
      { method: 'POST' },
      csrfToken
    ),

  adminAdjustStock: (
    payload: { productId: number; delta: number; reason: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; newStock: number }>(
      '/api/v1/admin/stock/adjust',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminInventoryLogs: () =>
    apiFetch<{
      logs: Array<{
        id: number;
        product_id: number;
        name_en: string;
        name_ar: string;
        delta: number;
        previous_stock: number;
        new_stock: number;
        reason: string;
        actor_email: string;
        created_at: string;
      }>;
    }>('/api/v1/admin/inventory/logs'),

  adminGetShipping: () =>
    apiFetch<{
      zones: Array<{
        id: number;
        code: string;
        name_en: string;
        name_ar: string;
        countries: string[];
        is_active: boolean;
        restriction_note_en: string;
        restriction_note_ar: string;
        fee_piastres: number;
        free_threshold_piastres: number | null;
        estimated_min_days: number;
        estimated_max_days: number;
      }>;
    }>('/api/v1/admin/shipping'),

  adminUpdateShipping: (
    zoneId: number,
    payload: {
      is_active: boolean;
      countries?: string[];
      fee_piastres: number;
      free_threshold_piastres: number | null;
      estimated_min_days: number;
      estimated_max_days: number;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/shipping/${zoneId}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminGetSettings: () => apiFetch<{ settings: SiteSettings }>('/api/v1/admin/settings'),
  adminUpdateSetting: (key: keyof SiteSettings, value: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/settings/${key}`,
      { method: 'PUT', body: JSON.stringify(value) },
      csrfToken
    ),

  adminGetMessages: () =>
    apiFetch<{
      messages: Array<{
        id: number;
        name: string;
        email: string;
        phone: string;
        subject: string;
        message: string;
        status: 'new' | 'in_progress' | 'resolved';
        created_at: string;
      }>;
    }>('/api/v1/admin/messages'),

  adminUpdateMessageStatus: (id: number, status: 'new' | 'in_progress' | 'resolved', csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/messages/${id}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      csrfToken
    ),

  adminGetStaff: () =>
    apiFetch<{
      staff: Array<{
        id: number;
        email: string;
        username: string;
        fullName: string;
        isActive: boolean;
        roles: string[];
        createdAt: string;
      }>;
    }>('/api/v1/admin/staff'),

  adminCreateStaff: (
    payload: { username: string; email?: string; fullName: string; password: string; role: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; id: number }>(
      '/api/v1/admin/staff',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminUpdateStaff: (
    id: number,
    payload: { isActive?: boolean; role?: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/staff/${id}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminGetAuditLogs: () =>
    apiFetch<{
      logs: Array<{
        id: number;
        actor_email: string;
        action: string;
        target_type: string;
        target_id: string;
        metadata_json: string;
        request_id: string;
        created_at: string;
      }>;
    }>('/api/v1/admin/audit-logs'),

  // Enterprise Analytics
  adminDashboardAnalytics: () =>
    apiFetch<{
      currency: string;
      daily: Array<{ period: string; orders_count: number; revenue_piastres: number }>;
      weekly: Array<{ period: string; orders_count: number; revenue_piastres: number }>;
      monthly: Array<{ period: string; orders_count: number; revenue_piastres: number }>;
      topProducts: Array<{
        product_id: number;
        product_name_en: string;
        product_name_ar: string;
        units_sold: number;
        revenue_piastres: number;
      }>;
      orderBreakdown: Array<{ status: string; count: number }>;
      totalCustomers: number;
    }>('/api/v1/admin/dashboard/analytics'),

  // Categories Edit / Delete
  adminUpdateCategory: (id: number, payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/categories/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeleteCategory: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/categories/${id}`,
      { method: 'DELETE' },
      csrfToken
    ),

  // Product Variants & Images
  adminGetVariants: (productId: number) =>
    apiFetch<{ variants: ProductVariant[] }>(`/api/v1/admin/products/${productId}/variants`),
  adminCreateVariant: (payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(
      '/api/v1/admin/variants',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdateVariant: (id: number, payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/variants/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeleteVariant: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/variants/${id}`,
      { method: 'DELETE' },
      csrfToken
    ),
  adminGetProductImages: (productId: number) =>
    apiFetch<{ images: ProductImage[] }>(`/api/v1/admin/products/${productId}/images`),
  adminAddProductImage: (productId: number, payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(
      `/api/v1/admin/products/${productId}/images`,
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminPatchProductImage: (
    imageId: number,
    payload: { sort_order?: number; setPrimary?: boolean; alt_en?: string; alt_ar?: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/product-images/${imageId}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeleteProductImage: (imageId: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/product-images/${imageId}`,
      { method: 'DELETE' },
      csrfToken
    ),

  // Order History & Payment Reference
  adminGetOrderHistory: (orderId: number) =>
    apiFetch<{
      history: Array<{
        id: number;
        from_status: string;
        to_status: string;
        note: string;
        actor_email: string;
        created_at: string;
      }>;
    }>(`/api/v1/admin/orders/${orderId}/history`),
  adminUpdatePayment: (
    orderId: number,
    payload: { payment_status?: string; external_reference?: string; instructions_note?: string },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/payments/${orderId}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      csrfToken
    ),

  // Promotions / Coupons CRUD
  adminGetPromotions: () =>
    apiFetch<{
      promotions: Array<{
        id: number;
        code: string;
        title_en: string;
        title_ar: string;
        discount_type: 'percent' | 'fixed_piastres';
        discount_value: number;
        min_subtotal_piastres: number;
        max_uses: number | null;
        used_count: number;
        max_uses_per_customer: number | null;
        starts_at: string | null;
        ends_at: string | null;
        is_active: boolean;
      }>;
    }>('/api/v1/admin/promotions'),
  adminCreatePromotion: (payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(
      '/api/v1/admin/promotions',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdatePromotion: (id: number, payload: Record<string, unknown>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/promotions/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeletePromotion: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/promotions/${id}`,
      { method: 'DELETE' },
      csrfToken
    ),

  // Customers & Newsletter
  adminGetCustomers: (q = '') =>
    apiFetch<{
      customers: Array<{
        id: number;
        full_name: string;
        phone: string;
        email: string;
        notes: string;
        orders_count: number;
        total_spent_piastres: number;
        created_at: string;
      }>;
    }>(`/api/v1/admin/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminUpdateCustomerNotes: (id: number, notes: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/customers/${id}`,
      { method: 'PATCH', body: JSON.stringify({ notes }) },
      csrfToken
    ),
  adminGetNewsletter: () =>
    apiFetch<{
      subscribers: Array<{ id: number; email: string; locale: string; created_at: string }>;
    }>('/api/v1/admin/newsletter'),
  adminDeleteSubscriber: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/newsletter/${id}`,
      { method: 'DELETE' },
      csrfToken
    ),

  // Encrypted Integrations & API Keys (Owner / integrations:manage)
  adminGetIntegrations: () =>
    apiFetch<{
      masterKeyConfigured: boolean;
      integrations: Array<{
        id: number;
        provider: string;
        displayName: string;
        category: string;
        isEnabled: boolean;
        hasKey: boolean;
        keyHint: string;
        config: Record<string, unknown>;
        status: string;
        lastTestAt: string | null;
        lastTestMessage: string;
        updatedAt: string;
      }>;
    }>('/api/v1/admin/integrations'),
  adminCreateIntegration: (
    payload: {
      provider: string;
      displayName: string;
      category: string;
      apiKey?: string;
      isEnabled?: boolean;
      config?: Record<string, unknown>;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; id: number; provider: string }>(
      '/api/v1/admin/integrations',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdateIntegration: (
    provider: string,
    payload: {
      displayName?: string;
      apiKey?: string;
      isEnabled?: boolean;
      config?: Record<string, unknown>;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; keyHint: string; status: string }>(
      `/api/v1/admin/integrations/${encodeURIComponent(provider)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeleteIntegration: (provider: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/integrations/${encodeURIComponent(provider)}`,
      { method: 'DELETE' },
      csrfToken
    ),
  adminTestIntegration: (provider: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; status: string; message: string }>(
      `/api/v1/admin/integrations/${encodeURIComponent(provider)}/test`,
      { method: 'POST' },
      csrfToken
    ),

  // Excel (.xlsx / .csv) Import & Export
  adminGetExcelJobs: () =>
    apiFetch<{
      jobs: Array<{
        id: number;
        entity_type: string;
        filename: string;
        format: string;
        total_rows: number;
        inserted_rows: number;
        updated_rows: number;
        failed_rows: number;
        status: string;
        errors: Array<{ row: number; error: string }>;
        actor_email: string;
        created_at: string;
      }>;
    }>('/api/v1/admin/excel/jobs'),
  adminExcelPreview: (entity: string, file: File, csrfToken: string | null) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<{
      ok: boolean;
      entity: string;
      format: string;
      headers: string[];
      totalRows: number;
      validRows: number;
      insertCount: number;
      updateCount: number;
      errorCount: number;
      errors: Array<{ row: number; error: string }>;
      previewRows: Array<{
        rowNumber: number;
        valid: boolean;
        action: string;
        error?: string;
        data: Record<string, string>;
      }>;
    }>(`/api/v1/admin/excel/preview/${encodeURIComponent(entity)}`, { method: 'POST', body: fd }, csrfToken);
  },
  adminExcelImport: (entity: string, file: File, csrfToken: string | null) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<{
      ok: boolean;
      status: string;
      totalRows: number;
      inserted: number;
      updated: number;
      failed: number;
      errors: Array<{ row: number; error: string }>;
    }>(`/api/v1/admin/excel/import/${encodeURIComponent(entity)}`, { method: 'POST', body: fd }, csrfToken);
  },
  adminExcelTemplateUrl: (entity: string, format: 'xlsx' | 'csv') =>
    resolveApiUrl(`/api/v1/admin/excel/template/${encodeURIComponent(entity)}?format=${format}`),
  adminExcelExportUrl: (entity: string, format: 'xlsx' | 'csv') =>
    resolveApiUrl(`/api/v1/admin/excel/export/${encodeURIComponent(entity)}?format=${format}`),

  // Backup & Restore
  adminGetBackups: () =>
    apiFetch<{
      backups: Array<{
        id: string;
        schema_version: string;
        backup_type: string;
        size_bytes: number;
        row_count: number;
        checksum_sha256: string;
        status: string;
        notes: string;
        created_by_email: string;
        created_at: string;
      }>;
    }>('/api/v1/admin/backups'),
  adminCreateBackup: (notes: string, csrfToken: string | null) =>
    apiFetch<{
      ok: boolean;
      backup: {
        id: string;
        schemaVersion: string;
        sizeBytes: number;
        rowCount: number;
        checksumSha256: string;
      };
    }>('/api/v1/admin/backups', { method: 'POST', body: JSON.stringify({ notes }) }, csrfToken),
  adminBackupDownloadUrl: (backupId: string) =>
    resolveApiUrl(`/api/v1/admin/backups/${encodeURIComponent(backupId)}/download`),
  adminVerifyBackup: (backupId: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; checksumValid: boolean; schemaVersion: string }>(
      `/api/v1/admin/backups/${encodeURIComponent(backupId)}/verify`,
      { method: 'POST' },
      csrfToken
    ),
  adminRestorePreview: (backupId: string, csrfToken: string | null) =>
    apiFetch<{
      ok: boolean;
      checksumValid: boolean;
      preview: {
        schemaVersion: string;
        createdAt: string;
        tables: Array<{ table: string; rowCount: number }>;
        totalRows: number;
      };
    }>(`/api/v1/admin/backups/${encodeURIComponent(backupId)}/restore-preview`, { method: 'POST' }, csrfToken),
  adminRestoreBackup: (backupId: string, confirmPhrase: string, csrfToken: string | null) =>
    apiFetch<{
      ok: boolean;
      restoredRows: number;
      skippedTables: string[];
      safetyBackupId: string;
    }>(
      `/api/v1/admin/backups/${encodeURIComponent(backupId)}/restore`,
      { method: 'POST', body: JSON.stringify({ confirmPhrase }) },
      csrfToken
    ),

  // Hosting & Failover Control Center
  adminGetHostingStatus: () =>
    apiFetch<{
      defaultPrimaryUrl: string;
      domainConfig: {
        primaryUrl: string;
        apiBaseUrl: string;
        allowedOrigins: string[];
        futureCustomDomains: string[];
        customDomainPurchased: boolean;
        pagesUrl: string;
        netlifyUrl: string;
        vercelUrl: string;
      };
      failoverConfig: {
        checkRetries: number;
        timeoutMs: number;
        checkIntervalSeconds: number;
        maxOutageBeforeFailoverSeconds: number;
        stabilityPeriodBeforeRecoverySeconds: number;
        autoFailoverEnabled: boolean;
        activePlatformKey: string;
        lastAlertMessage: string;
        lastAlertAt: string;
      };
      platforms: Array<{
        id: number;
        platformKey: string;
        displayName: string;
        provider: string;
        role: 'primary' | 'standby';
        mode: 'full_stack' | 'static_readonly' | 'api_proxy';
        baseUrl: string;
        apiBaseUrl: string;
        healthPath: string;
        isEnabled: boolean;
        compatibilityStatus: string;
        lastDeployStatus: string;
        lastDeployAt: string | null;
        lastDeployRef: string;
        lastDeployUrl: string;
        lastCheckAt: string | null;
        lastResponseMs: number | null;
        lastHealthStatus: string;
        apiStatus: string;
        dbStatus: string;
        storageStatus: string;
        syncStatus: string;
        consecutiveFailures: number;
        consecutiveSuccesses: number;
        outageStartedAt: string | null;
        freeTierLimitsEn: string;
        freeTierLimitsAr: string;
        notesEn: string;
        notesAr: string;
        updatedAt: string;
      }>;
      events: Array<{
        id: number;
        event_type: string;
        from_platform: string;
        to_platform: string;
        reason: string;
        downtime_started_at: string | null;
        recovered_at: string | null;
        duration_seconds: number | null;
        actor: string;
        created_at: string;
      }>;
      journal: Array<{
        id: number;
        idempotency_key: string;
        entity_type: string;
        operation: string;
        platform_key: string;
        entity_ref: string;
        sync_state: string;
        created_at: string;
      }>;
      dataCompatibilityMatrix: Array<{
        domain: string;
        labelEn: string;
        labelAr: string;
        cloudflareBackend: string;
        externalPlatformSupport: string;
        syncMode: string;
        conflictStrategy: string;
        recoveryPolicyEn: string;
        recoveryPolicyAr: string;
      }>;
    }>('/api/v1/admin/hosting/status'),
  adminUpdateDomainConfig: (
    payload: {
      primaryUrl?: string;
      apiBaseUrl?: string;
      allowedOrigins?: string[];
      futureCustomDomains?: string[];
      customDomainPurchased?: boolean;
      pagesUrl?: string;
      netlifyUrl?: string;
      vercelUrl?: string;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; domainConfig: Record<string, unknown> }>(
      '/api/v1/admin/hosting/domain-config',
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdateFailoverConfig: (
    payload: {
      checkRetries?: number;
      timeoutMs?: number;
      checkIntervalSeconds?: number;
      maxOutageBeforeFailoverSeconds?: number;
      stabilityPeriodBeforeRecoverySeconds?: number;
      autoFailoverEnabled?: boolean;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; failoverConfig: Record<string, unknown> }>(
      '/api/v1/admin/hosting/failover-config',
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdateHostingPlatform: (
    platformKey: string,
    payload: {
      isEnabled?: boolean;
      baseUrl?: string;
      apiBaseUrl?: string;
      lastDeployStatus?: string;
      lastDeployRef?: string;
      lastDeployUrl?: string;
      notesEn?: string;
      notesAr?: string;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean }>(
      `/api/v1/admin/hosting/platforms/${encodeURIComponent(platformKey)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminCheckHostingPlatform: (platformKey: string, csrfToken: string | null) =>
    apiFetch<{
      ok: boolean;
      outcome: { healthStatus: string; responseMs: number; message: string; apiStatus: string; dbStatus: string; storageStatus: string };
      transition: { action: string; activePlatformKey: string; alertMessage: string };
    }>(`/api/v1/admin/hosting/platforms/${encodeURIComponent(platformKey)}/check`, { method: 'POST' }, csrfToken),
  adminCheckAllHostingPlatforms: (csrfToken: string | null) =>
    apiFetch<{ ok: boolean; checked: number }>('/api/v1/admin/hosting/check-all', { method: 'POST' }, csrfToken),
  adminRunHostingOrderDryRun: (csrfToken: string | null) =>
    apiFetch<{
      ok: boolean;
      dryRunOnly: boolean;
      realOrderCreated: boolean;
      stockMutated: boolean;
      message: string;
      sampleProduct?: { id: number; slug: string; name_en: string; price_piastres: number; stock: number };
    }>('/api/v1/admin/hosting/test-order-dryrun', { method: 'POST' }, csrfToken),

  // Storefront Theme (public GET, admin GET/PUT protected by settings:write)
  getTheme: () => apiFetch<ThemeApiResponse>('/api/v1/theme', { cache: 'no-store' }),
  adminGetTheme: () => apiFetch<ThemeApiResponse>('/api/v1/admin/theme', { cache: 'no-store' }),
  adminUpdateTheme: (config: ThemeConfig, csrfToken: string | null) =>
    apiFetch<{ ok: boolean } & ThemeApiResponse>(
      '/api/v1/admin/theme',
      { method: 'PUT', body: JSON.stringify(config) },
      csrfToken
    ),

  // Font Manager (public GET, admin GET/PUT protected by settings:write)
  getFonts: () => apiFetch<FontApiResponse>('/api/v1/fonts', { cache: 'no-store' }),
  adminGetFonts: () => apiFetch<FontApiResponse>('/api/v1/admin/fonts', { cache: 'no-store' }),
  adminUpdateFonts: (config: FontConfig, csrfToken: string | null) =>
    apiFetch<{ ok: boolean } & FontApiResponse>(
      '/api/v1/admin/fonts',
      { method: 'PUT', body: JSON.stringify(config) },
      csrfToken
    ),

  // Homepage Manager (public GET, admin GET/PUT protected by settings:write)
  getHomepage: () => apiFetch<HomepageApiResponse>('/api/v1/homepage', { cache: 'no-store' }),
  adminGetHomepage: () => apiFetch<HomepageApiResponse>('/api/v1/admin/homepage', { cache: 'no-store' }),
  adminUpdateHomepage: (config: HomepageConfig, csrfToken: string | null) =>
    apiFetch<{ ok: boolean } & HomepageApiResponse>(
      '/api/v1/admin/homepage',
      { method: 'PUT', body: JSON.stringify(config) },
      csrfToken
    ),

  // R2 Media Manager (protected by media:write)
  adminListMedia: (params?: { folder?: string; q?: string; cursor?: string | null; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.folder) qs.set('folder', params.folder);
    if (params?.q) qs.set('q', params.q);
    if (params?.cursor) qs.set('cursor', params.cursor);
    if (params?.limit) qs.set('limit', String(params.limit));
    const qStr = qs.toString();
    return apiFetch<{ items: MediaFileItem[]; nextCursor: string | null; folders: string[] }>(
      `/api/v1/admin/media${qStr ? `?${qStr}` : ''}`
    );
  },
  adminDeleteMedia: (id: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: string }>(
      `/api/v1/admin/media/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      csrfToken
    ),

  // Dynamic Pages Manager (public GET, admin CRUD protected by settings:write)
  getPages: () => apiFetch<{ pages: DynamicPageSummary[] }>('/api/v1/pages'),
  getPageBySlug: (slug: string) =>
    apiFetch<{ page: DynamicPageRecord }>(`/api/v1/pages/${encodeURIComponent(slug)}`),
  adminGetPages: () => apiFetch<{ pages: DynamicPageRecord[] }>('/api/v1/admin/pages'),
  adminGetPage: (id: number) => apiFetch<{ page: DynamicPageRecord }>(`/api/v1/admin/pages/${id}`),
  adminCreatePage: (
    payload: {
      slug: string;
      title_ar: string;
      title_en: string;
      content_json: PageBlock[];
      seo_title_ar?: string;
      seo_title_en?: string;
      seo_description_ar?: string;
      seo_description_en?: string;
      is_published?: boolean;
      show_in_header?: boolean;
      show_in_footer?: boolean;
      display_order?: number;
    },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; id: number; slug: string }>(
      '/api/v1/admin/pages',
      { method: 'POST', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminUpdatePage: (
    id: number,
    payload: Partial<{
      slug: string;
      title_ar: string;
      title_en: string;
      content_json: PageBlock[];
      seo_title_ar: string;
      seo_title_en: string;
      seo_description_ar: string;
      seo_description_en: string;
      is_published: boolean;
      show_in_header: boolean;
      show_in_footer: boolean;
      display_order: number;
    }>,
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; id: number; slug: string }>(
      `/api/v1/admin/pages/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),
  adminDeletePage: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(`/api/v1/admin/pages/${id}`, { method: 'DELETE' }, csrfToken),

  // Prescriptions & Multi-Channel OTP (customer + admin)
  getPrescriptionChannels: () =>
    apiFetch<PublicOtpChannelsResponse>('/api/v1/prescriptions/channels', { cache: 'no-store' }),

  requestOtp: (payload: { channel: OtpChannel; phone?: string; email?: string; purpose?: string }) =>
    apiFetch<{
      ok: boolean;
      channel: OtpChannel;
      sessionId?: string;
      deepLink?: string;
      botUsername?: string;
      code?: string;
      waLink?: string;
      email?: string;
      phone?: string;
      expiresAt?: string;
      availableChannels?: OtpChannel[];
    }>('/api/v1/prescriptions/otp/request', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyEmailOtp: (email: string, code: string, purpose = 'prescription_verify') =>
    apiFetch<{
      ok: boolean;
      sessionId: string;
      verificationToken: string;
      channel: 'email';
      email: string;
      trustStatus: TrustStatus;
    }>('/api/v1/prescriptions/otp/email/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code, purpose }),
    }),

  verifySmsOtp: (phone: string, code: string) =>
    apiFetch<{
      ok: boolean;
      sessionId: string;
      verificationToken: string;
      channel: 'sms';
      phone: string;
      trustStatus: TrustStatus;
    }>('/api/v1/prescriptions/otp/sms/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, code }),
    }),

  pollVerificationSession: (sessionId: string) =>
    apiFetch<{
      verified: boolean;
      expired?: boolean;
      channel?: string;
      phone?: string | null;
      email?: string | null;
      trustStatus?: TrustStatus;
      verificationToken?: string;
    }>(`/api/v1/prescriptions/session-status/${encodeURIComponent(sessionId)}`, { cache: 'no-store' }),

  listMyPrescriptions: (rxToken: string) =>
    apiFetch<{ prescriptions: PrescriptionRecord[]; trustStatus?: TrustStatus }>('/api/v1/prescriptions', {
      headers: { 'X-Rx-Token': rxToken },
      cache: 'no-store',
    }),

  createPrescription: (payload: PrescriptionDraft, rxToken?: string | null, csrfToken?: string | null) =>
    apiFetch<{ ok: boolean; id: number; prescription: PrescriptionRecord }>(
      '/api/v1/prescriptions',
      {
        method: 'POST',
        headers: rxToken ? { 'X-Rx-Token': rxToken } : undefined,
        body: JSON.stringify({ ...payload, verificationToken: rxToken || undefined }),
      },
      csrfToken
    ),

  updatePrescription: (id: number, payload: Partial<PrescriptionDraft>, rxToken?: string | null, csrfToken?: string | null) =>
    apiFetch<{ ok: boolean; prescription: PrescriptionRecord }>(
      `/api/v1/prescriptions/${id}`,
      {
        method: 'PUT',
        headers: rxToken ? { 'X-Rx-Token': rxToken } : undefined,
        body: JSON.stringify(payload),
      },
      csrfToken
    ),

  deletePrescription: (id: number, rxToken?: string | null, csrfToken?: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(
      `/api/v1/prescriptions/${id}`,
      {
        method: 'DELETE',
        headers: rxToken ? { 'X-Rx-Token': rxToken } : undefined,
      },
      csrfToken
    ),

  uploadPrescriptionImage: (id: number, file: File, rxToken?: string | null, csrfToken?: string | null) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<{
      ok: boolean;
      uploadId: string;
      prescription_image_url: string;
      prescription_image_signed_url?: string;
      signedUrl: string;
    }>(
      `/api/v1/prescriptions/${id}/image`,
      {
        method: 'POST',
        headers: rxToken ? { 'X-Rx-Token': rxToken } : undefined,
        body: fd,
      },
      csrfToken
    );
  },

  getPrescriptionImageUrl: (id: number, rxToken?: string | null, csrfToken?: string | null) =>
    apiFetch<{
      ok: boolean;
      uploadId: string;
      prescription_image_url: string;
      prescription_image_signed_url: string;
      expiresIn: number;
    }>(
      `/api/v1/prescriptions/${id}/image-url`,
      {
        headers: rxToken ? { 'X-Rx-Token': rxToken } : undefined,
        cache: 'no-store',
      },
      csrfToken
    ),

  extractPrescriptionFromImage: (
    payload: {
      uploadId?: string;
      prescriptionId?: number;
      imageBase64?: string;
      mimeType?: string;
      lang?: 'ar' | 'en';
    },
    rxToken?: string | null,
    csrfToken?: string | null
  ) =>
    apiFetch<PrescriptionExtractResponse>(
      '/api/v1/prescriptions/extract',
      {
        method: 'POST',
        headers: rxToken ? { 'X-Rx-Token': rxToken } : undefined,
        body: JSON.stringify(payload),
      },
      csrfToken
    ),

  // Admin Prescriptions & OTP Config & Customer Trust
  adminGetPrescriptions: (params?: {
    type?: string;
    trust_status?: string;
    channel?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set('type', params.type);
    if (params?.trust_status) qs.set('trust_status', params.trust_status);
    if (params?.channel) qs.set('channel', params.channel);
    if (params?.q) qs.set('q', params.q);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const qStr = qs.toString();
    return apiFetch<{ prescriptions: PrescriptionRecord[]; total: number; limit: number; offset: number }>(
      `/api/v1/admin/prescriptions${qStr ? `?${qStr}` : ''}`,
      { cache: 'no-store' }
    );
  },

  adminUpdatePrescription: (
    id: number,
    payload: Partial<PrescriptionDraft> & { customer_trust_status?: TrustStatus },
    csrfToken: string | null
  ) =>
    apiFetch<{ ok: boolean; prescription: PrescriptionRecord }>(
      `/api/v1/admin/prescriptions/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      csrfToken
    ),

  adminDeletePrescription: (id: number, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number }>(`/api/v1/admin/prescriptions/${id}`, { method: 'DELETE' }, csrfToken),

  adminUpdateCustomerTrust: (customerId: number, status: TrustStatus, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; id: number; status: TrustStatus }>(
      `/api/v1/admin/customers/${customerId}/trust`,
      { method: 'PUT', body: JSON.stringify({ status }) },
      csrfToken
    ),

  adminGetOtpChannels: () =>
    apiFetch<AdminOtpChannelsResponse>('/api/v1/admin/otp-channels', { cache: 'no-store' }),

  adminUpdateOtpChannels: (settings: Partial<OtpChannelSettings>, csrfToken: string | null) =>
    apiFetch<{ ok: boolean } & AdminOtpChannelsResponse>(
      '/api/v1/admin/otp-channels',
      { method: 'PUT', body: JSON.stringify(settings) },
      csrfToken
    ),

  // Admin Staff 2FA (TOTP)
  admin2faStatus: () =>
    apiFetch<{ enabled: boolean; backupCodesRemaining: number; globalEnabled: boolean }>('/api/v1/admin/2fa/status', {
      cache: 'no-store',
    }),
  admin2faSetup: (csrfToken: string | null) =>
    apiFetch<{ ok: boolean; secret: string; otpauthUri: string }>(
      '/api/v1/admin/2fa/setup',
      { method: 'POST' },
      csrfToken
    ),
  admin2faVerify: (code: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; enabled: boolean; backupCodes: string[] }>(
      '/api/v1/admin/2fa/verify',
      { method: 'POST', body: JSON.stringify({ code }) },
      csrfToken
    ),
  admin2faDisable: (code: string, csrfToken: string | null) =>
    apiFetch<{ ok: boolean; enabled: boolean }>(
      '/api/v1/admin/2fa/disable',
      { method: 'POST', body: JSON.stringify({ code }) },
      csrfToken
    ),
};
