export type Locale = 'en' | 'ar';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'manual_review';

export type RoleName =
  | 'owner'
  | 'manager'
  | 'catalog_staff'
  | 'order_staff'
  | 'inventory_staff'
  | 'support_staff'
  | 'accountant';

export interface AdminUser {
  id: number;
  email: string;
  username: string;
  fullName: string;
  roles: RoleName[];
  permissions: string[];
  mustRotatePassword?: boolean;
}

export interface SiteSettings {
  store_info?: {
    storeNameEn?: string;
    storeNameAr?: string;
    taglineEn?: string;
    taglineAr?: string;
    addressEn?: string;
    addressAr?: string;
    logoUrl?: string;
    faviconUrl?: string;
  };
  contact_social?: {
    email?: string;
    phone?: string;
    whatsapp?: string;
    facebook?: string;
    instagram?: string;
    hoursEn?: string;
    hoursAr?: string;
  };
  payment_config?: {
    codEnabled?: boolean;
    bankTransferEnabled?: boolean;
    walletEnabled?: boolean;
    walletNumber?: string;
    walletInstructionsEn?: string;
    walletInstructionsAr?: string;
    paymobEnabled?: boolean;
    bankName?: string;
    accountName?: string;
    iban?: string;
    instructionsEn?: string;
    instructionsAr?: string;
  };
  homepage_banner?: {
    enabled?: boolean;
    textEn?: string;
    textAr?: string;
  };
  currency_config?: {
    base?: 'EGP';
    indicativeUsdRate?: number;
    indicativeEurRate?: number;
    indicativeSarRate?: number;
    disclaimerEn?: string;
    disclaimerAr?: string;
  };
  domain_config?: {
    primaryUrl?: string;
    apiBaseUrl?: string;
    allowedOrigins?: string[];
    customDomainPurchased?: boolean;
  };
}

export interface ShippingOption {
  zoneId: number;
  code: string;
  nameEn: string;
  nameAr: string;
  countries: string[];
  labelEn: string;
  labelAr: string;
  feePiastres: number;
  freeThresholdPiastres: number | null;
  estimatedMinDays: number;
  estimatedMaxDays: number;
  restrictionNoteEn: string;
  restrictionNoteAr: string;
}

export interface Brand {
  id: number;
  name_ar: string;
  name_en: string;
  slug: string;
  logo_url: string;
  description_ar: string;
  description_en: string;
  brand_type: 'private_label' | 'international';
  is_active: boolean;
  show_in_marquee: boolean;
  display_order: number;
  product_count?: number;
}

export interface Category {
  id: number;
  slug: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  image_url: string;
  display_order: number;
  parent_id?: number | null;
  is_active?: boolean;
  product_count?: number;
}

export interface ProductImage {
  id: number;
  product_id?: number;
  object_key?: string;
  url: string;
  alt_en: string;
  alt_ar: string;
  sort_order: number;
  created_at?: string;
}

export interface Product {
  id: number;
  slug: string;
  sku?: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  price_piastres: number;
  compare_at_piastres: number | null;
  cost_piastres?: number | null;
  category_id: number;
  brand_id: number;
  image_url: string;
  product_type: 'sunglasses' | 'optical_frame' | 'contact_lens' | 'prescription_lens' | 'accessory';
  frame_shape: string;
  frame_material: string;
  frame_color: string;
  frame_size: string;
  lens_color: string;
  gender: 'men' | 'women' | 'unisex';
  uv_protection: string;
  polarized: boolean;
  lens_type: string;
  specs?: Record<string, unknown>;
  stock: number;
  is_featured: boolean;
  is_new: boolean;
  is_bestseller: boolean;
  popularity: number;
  is_active: boolean;
  is_demo?: boolean;
  seo_title_en?: string;
  seo_title_ar?: string;
  seo_description_en?: string;
  seo_description_ar?: string;
  brand_name_en?: string;
  brand_name_ar?: string;
  brand_slug?: string;
  brand_type?: 'private_label' | 'international';
  brand_description_en?: string;
  brand_description_ar?: string;
  category_name_en?: string;
  category_name_ar?: string;
  category_slug?: string;
}

export interface ProductVariant {
  id: number;
  product_id: number;
  sku: string;
  color: string;
  size: string;
  lens_option?: string;
  price_piastres: number;
  stock: number;
  is_active?: boolean;
  attributes?: Record<string, unknown>;
}

export interface PrescriptionConfig {
  lensProductId?: number;
  lensType: 'single_vision' | 'blue_light' | 'anti_reflective' | 'photochromic' | 'progressive';
  lensTypeLabel: string;
  materialIndex: string;
  coatings: string[];
  usage: string;
  method: 'manual' | 'upload' | 'later';
  uploadedFileName?: string;
  uploadId?: string;
  consent?: boolean;
  od: { sph: string; cyl: string; axis: string; add: string };
  os: { sph: string; cyl: string; axis: string; add: string };
  pd: string;
  extraFeePiastres: number;
}

export interface CartItem {
  key: string;
  productId: number;
  variantId: number | null;
  slug: string;
  nameEn: string;
  nameAr: string;
  brandEn: string;
  brandAr: string;
  imageUrl: string;
  unitPricePiastres: number;
  quantity: number;
  variantLabel: string;
  maxStock: number;
  productType: Product['product_type'];
  prescription?: PrescriptionConfig | null;
}

export interface OrderSummary {
  id?: number;
  orderNumber?: string;
  order_number?: string;
  customerName?: string;
  customer_name?: string;
  phone?: string;
  email?: string;
  countryCode?: string;
  country_code?: string;
  currency?: string;
  subtotalPiastres?: number;
  subtotal_piastres?: number;
  shippingPiastres?: number;
  shipping_piastres?: number;
  discountPiastres?: number;
  discount_piastres?: number;
  totalPiastres?: number;
  total_piastres?: number;
  couponCode?: string;
  coupon_code?: string;
  paymentMethod?: string;
  payment_method?: string;
  paymentStatus?: PaymentStatus | string;
  payment_status?: PaymentStatus | string;
  paymentInstructions?: string;
  walletTransferred?: boolean;
  walletReference?: string;
  external_reference?: string;
  status: string;
  prescriptionStatus?: string;
  prescription_status?: string;
  isDemo?: boolean;
  is_demo?: number | boolean;
  items?: Array<{
    productId?: number;
    product_id?: number;
    nameEn?: string;
    nameAr?: string;
    product_name_en?: string;
    product_name_ar?: string;
    quantity: number;
    unitPricePiastres?: number;
    unit_price_piastres?: number;
    lineTotalPiastres?: number;
    line_total_piastres?: number;
    variantLabel?: string;
    variant_label?: string;
  }>;
  address?: { countryCode?: string; city?: string; address?: string; postalCode?: string };
  prescription?: Record<string, unknown> | null;
  notes?: string;
  createdAt?: string;
  created_at?: string;
}

export interface PaginationInfo {
  total: number;
  limit: number;
  offset: number;
  page: number;
  hasMore: boolean;
}
