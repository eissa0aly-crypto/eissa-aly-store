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

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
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
  getSettings: () => apiFetch<{ settings: SiteSettings }>('/api/v1/settings'),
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

  createOrder: (payload: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; order: OrderSummary }>('/api/v1/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupOrder: (orderNumber: string, phone: string) =>
    apiFetch<{ order: OrderSummary }>(
      `/api/v1/orders/${encodeURIComponent(orderNumber)}?phone=${encodeURIComponent(phone)}`
    ),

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
    apiFetch<{ hasOwner: boolean; bootstrapConfigured: boolean }>('/api/v1/admin/status'),

  adminBootstrap: (payload: {
    bootstrapSecret: string;
    email: string;
    username?: string;
    fullName: string;
    password: string;
  }) =>
    apiFetch<{ ok: boolean; user: AdminUser; csrfToken: string }>('/api/v1/admin/bootstrap', {
      method: 'POST',
      headers: { 'X-Bootstrap-Secret': payload.bootstrapSecret },
      body: JSON.stringify(payload),
    }),

  adminLogin: (identifier: string, password: string) =>
    apiFetch<{ ok: boolean; user: AdminUser; csrfToken: string }>('/api/v1/admin/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),

  adminLogout: (csrfToken?: string | null) =>
    apiFetch<{ ok: boolean }>(
      '/api/v1/admin/logout',
      { method: 'POST', headers: { 'X-Requested-With': 'EissaAlyAdmin' } },
      csrfToken
    ),

  adminMe: () => apiFetch<{ user: AdminUser; csrfToken: string }>('/api/v1/admin/me'),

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

  adminUploadMedia: (file: File, csrfToken: string | null, productId?: number) => {
    const fd = new FormData();
    fd.append('file', file);
    if (productId) fd.append('productId', String(productId));
    return apiFetch<{ ok: boolean; objectKey: string; publicUrl?: string; mimeType: string; sizeBytes: number }>(
      '/api/v1/admin/media/upload',
      { method: 'POST', body: fd },
      csrfToken
    );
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
    payload: { email: string; username?: string; fullName: string; password: string; role: string },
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
};
