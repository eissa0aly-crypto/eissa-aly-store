import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  ClipboardList,
  FolderTree,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Package,
  Plus,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  Truck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { api, type ApiError } from '../services/api';
import type { Brand, Category, OrderSummary, Product, RoleName, SiteSettings } from '../types/store';
import { formatEGP, parseEgpToPiastres, piastresToEgpInput } from '../utils/money';

type AdminTab =
  | 'overview'
  | 'products'
  | 'brands'
  | 'categories'
  | 'orders'
  | 'inventory'
  | 'shipping'
  | 'messages'
  | 'settings'
  | 'staff'
  | 'audit';

const ALL_ROLES: RoleName[] = ['owner', 'manager', 'catalog_staff', 'order_staff', 'support_staff'];
const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'awaiting_rx', 'shipped', 'delivered', 'cancelled'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'manual_review'];
const RX_STATUSES = ['not_required', 'pending_review', 'approved', 'rejected'];

export function AdminPage() {
  const {
    locale,
    t,
    adminUser,
    csrfToken,
    setAdminSession,
    hasPermission,
    refreshCatalogMeta,
    refreshSettings,
    toast,
  } = useStore();

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authNetworkError, setAuthNetworkError] = useState('');
  const [hasOwner, setHasOwner] = useState(true);
  const [bootstrapConfigured, setBootstrapConfigured] = useState(false);

  // Login / Bootstrap form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [bsSecret, setBsSecret] = useState('');
  const [bsEmail, setBsEmail] = useState('');
  const [bsFullName, setBsFullName] = useState('');
  const [bsPassword, setBsPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authFormError, setAuthFormError] = useState('');

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [stats, setStats] = useState({
    totalOrders: 0,
    totalRevenuePiastres: 0,
    pendingOrders: 0,
    totalProducts: 0,
    lowStockCount: 0,
    pendingPrescriptions: 0,
    newMessages: 0,
  });
  const [lowStock, setLowStock] = useState<
    Array<{ id: number; name_en: string; name_ar: string; stock: number; price_piastres: number; brand_name_en: string }>
  >([]);
  const [recentOrders, setRecentOrders] = useState<OrderSummary[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [invLogs, setInvLogs] = useState<
    Array<{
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
    }>
  >([]);
  const [shippingZones, setShippingZones] = useState<
    Array<{
      id: number;
      code: string;
      name_en: string;
      name_ar: string;
      countries: string[];
      is_active: boolean;
      fee_piastres: number;
      free_threshold_piastres: number | null;
      estimated_min_days: number;
      estimated_max_days: number;
    }>
  >([]);
  const [messages, setMessages] = useState<
    Array<{
      id: number;
      name: string;
      email: string;
      phone: string;
      subject: string;
      message: string;
      status: 'new' | 'in_progress' | 'resolved';
      created_at: string;
    }>
  >([]);
  const [adminSettings, setAdminSettings] = useState<SiteSettings>({});
  const [staffList, setStaffList] = useState<
    Array<{ id: number; email: string; username: string; fullName: string; isActive: boolean; roles: string[]; createdAt: string }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: number; actor_email: string; action: string; target_type: string; target_id: string; metadata_json: string; created_at: string }>
  >([]);

  // Search / filters
  const [productSearch, setProductSearch] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('');
  const [rxLinkMap, setRxLinkMap] = useState<Record<string, string>>({});

  // Product modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pForm, setPForm] = useState({
    name_en: '',
    name_ar: '',
    description_en: '',
    description_ar: '',
    price_egp: '',
    compare_at_egp: '',
    product_type: 'sunglasses',
    brand_id: 1,
    category_id: 1,
    image_url: '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg',
    frame_shape: 'square',
    frame_material: 'acetate',
    frame_color: 'Black',
    frame_size: '52-20-145',
    lens_color: 'Smoke',
    uv_protection: 'UV400',
    polarized: false,
    lens_type: '',
    stock: '10',
    is_active: true,
  });
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Brand / Category / Staff quick forms
  const [newBrand, setNewBrand] = useState({ name_en: '', name_ar: '', description_en: '', description_ar: '', display_order: '20' });
  const [newCat, setNewCat] = useState({ name_en: '', name_ar: '', description_en: '', description_ar: '' });
  const [newStaff, setNewStaff] = useState({ email: '', fullName: '', password: '', role: 'catalog_staff' as RoleName });
  const [stockDelta, setStockDelta] = useState<Record<number, { delta: string; reason: string }>>({});

  // Verify session on mount — ONLY 401 clears session; network/500 shows Retry banner!
  const verifySession = useCallback(async () => {
    setCheckingAuth(true);
    setAuthNetworkError('');
    try {
      const status = await api.adminStatus();
      setHasOwner(status.hasOwner);
      setBootstrapConfigured(status.bootstrapConfigured);
    } catch {
      // Proceed to check me or show network error below
    }
    try {
      const me = await api.adminMe();
      setAdminSession(me.user, me.csrfToken);
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 401) {
        setAdminSession(null, null);
      } else {
        setAuthNetworkError(apiErr.message || t.admin.authErrorBanner);
      }
    } finally {
      setCheckingAuth(false);
    }
  }, [setAdminSession, t.admin.authErrorBanner]);

  useEffect(() => {
    verifySession();
  }, [verifySession]);

  const loadTabData = useCallback(
    async (tab: AdminTab) => {
      if (!adminUser) return;
      try {
        if (tab === 'overview' && hasPermission('dashboard:read')) {
          const res = await api.adminDashboard();
          setStats(res.stats);
          setLowStock(res.lowStockProducts);
          setRecentOrders(res.recentOrders);
        } else if (tab === 'products' && hasPermission('products:read')) {
          const [pRes, bRes, cRes] = await Promise.all([
            api.adminGetProducts(productSearch),
            api.adminGetBrands(),
            api.adminGetCategories(),
          ]);
          setProducts(pRes.products);
          setBrands(bRes.brands);
          setCategories(cRes.categories);
        } else if (tab === 'brands' && hasPermission('products:read')) {
          const bRes = await api.adminGetBrands();
          setBrands(bRes.brands);
        } else if (tab === 'categories' && hasPermission('products:read')) {
          const cRes = await api.adminGetCategories();
          setCategories(cRes.categories);
        } else if (tab === 'orders' && hasPermission('orders:read')) {
          const oRes = await api.adminGetOrders(orderStatusFilter, orderSearch);
          setOrders(oRes.orders);
        } else if (tab === 'inventory' && hasPermission('inventory:write')) {
          const [pRes, lRes] = await Promise.all([api.adminGetProducts(''), api.adminInventoryLogs()]);
          setProducts(pRes.products);
          setInvLogs(lRes.logs);
        } else if (tab === 'shipping' && hasPermission('shipping:write')) {
          const sRes = await api.adminGetShipping();
          setShippingZones(sRes.zones);
        } else if (tab === 'messages' && hasPermission('messages:read')) {
          const mRes = await api.adminGetMessages();
          setMessages(mRes.messages);
        } else if (tab === 'settings' && hasPermission('settings:write')) {
          const sRes = await api.adminGetSettings();
          setAdminSettings(sRes.settings || {});
        } else if (tab === 'staff' && hasPermission('staff:manage')) {
          const stRes = await api.adminGetStaff();
          setStaffList(stRes.staff);
        } else if (tab === 'audit' && hasPermission('audit:read')) {
          const aRes = await api.adminGetAuditLogs();
          setAuditLogs(aRes.logs);
        }
      } catch (err) {
        const apiErr = err as ApiError;
        if (apiErr.status === 401) {
          setAdminSession(null, null);
        } else {
          toast(apiErr.message || 'Failed to load data.', 'error');
        }
      }
    },
    [adminUser, hasPermission, productSearch, orderStatusFilter, orderSearch, setAdminSession, toast]
  );

  // Pick first permitted tab after login
  useEffect(() => {
    if (!adminUser) return;
    const candidates: Array<{ tab: AdminTab; perm: string }> = [
      { tab: 'overview', perm: 'dashboard:read' },
      { tab: 'products', perm: 'products:read' },
      { tab: 'orders', perm: 'orders:read' },
      { tab: 'messages', perm: 'messages:read' },
      { tab: 'inventory', perm: 'inventory:write' },
      { tab: 'shipping', perm: 'shipping:write' },
      { tab: 'settings', perm: 'settings:write' },
      { tab: 'staff', perm: 'staff:manage' },
      { tab: 'audit', perm: 'audit:read' },
    ];
    const allowed = candidates.filter((c) => hasPermission(c.perm)).map((c) => c.tab);
    if (allowed.length > 0 && !allowed.includes(activeTab)) {
      setActiveTab(allowed[0]);
    } else {
      loadTabData(activeTab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminUser]);

  useEffect(() => {
    if (adminUser) loadTabData(activeTab);
  }, [adminUser, activeTab, loadTabData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthSubmitting(true);
    try {
      const res = await api.adminLogin(identifier.trim(), password);
      setAdminSession(res.user, res.csrfToken);
      setPassword('');
    } catch (err) {
      setAuthFormError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthSubmitting(true);
    try {
      const res = await api.adminBootstrap({
        bootstrapSecret: bsSecret.trim(),
        email: bsEmail.trim(),
        fullName: bsFullName.trim(),
        password: bsPassword,
      });
      setHasOwner(true);
      setAdminSession(res.user, res.csrfToken);
      setBsSecret('');
      setBsPassword('');
      toast('Owner account created.', 'success');
    } catch (err) {
      setAuthFormError(err instanceof Error ? err.message : 'Bootstrap failed');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.adminLogout(csrfToken);
    } catch {
      // Clear local session regardless
    }
    setAdminSession(null, null);
    verifySession();
  };

  const openNewProduct = () => {
    setEditingProduct(null);
    setPForm({
      name_en: '',
      name_ar: '',
      description_en: '',
      description_ar: '',
      price_egp: '2500',
      compare_at_egp: '',
      product_type: 'sunglasses',
      brand_id: brands[0]?.id || 1,
      category_id: categories[0]?.id || 1,
      image_url: '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg',
      frame_shape: 'square',
      frame_material: 'acetate',
      frame_color: 'Black',
      frame_size: '52-20-145',
      lens_color: 'Smoke',
      uv_protection: 'UV400',
      polarized: false,
      lens_type: '',
      stock: '10',
      is_active: true,
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setPForm({
      name_en: p.name_en,
      name_ar: p.name_ar,
      description_en: p.description_en || '',
      description_ar: p.description_ar || '',
      price_egp: piastresToEgpInput(p.price_piastres),
      compare_at_egp: piastresToEgpInput(p.compare_at_piastres),
      product_type: p.product_type,
      brand_id: p.brand_id,
      category_id: p.category_id,
      image_url: p.image_url,
      frame_shape: p.frame_shape || '',
      frame_material: p.frame_material || '',
      frame_color: p.frame_color || '',
      frame_size: p.frame_size || '',
      lens_color: p.lens_color || '',
      uv_protection: p.uv_protection || '',
      polarized: Boolean(p.polarized),
      lens_type: p.lens_type || '',
      stock: String(p.stock),
      is_active: Boolean(p.is_active),
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name_en: pForm.name_en,
      name_ar: pForm.name_ar,
      description_en: pForm.description_en,
      description_ar: pForm.description_ar,
      price_piastres: parseEgpToPiastres(pForm.price_egp),
      compare_at_piastres: pForm.compare_at_egp.trim() ? parseEgpToPiastres(pForm.compare_at_egp) : null,
      product_type: pForm.product_type,
      brand_id: Number(pForm.brand_id),
      category_id: Number(pForm.category_id),
      image_url: pForm.image_url,
      frame_shape: pForm.frame_shape,
      frame_material: pForm.frame_material,
      frame_color: pForm.frame_color,
      frame_size: pForm.frame_size,
      lens_color: pForm.lens_color,
      uv_protection: pForm.uv_protection,
      polarized: pForm.polarized,
      lens_type: pForm.lens_type,
      stock: Math.max(0, parseInt(pForm.stock, 10) || 0),
      is_active: pForm.is_active,
    };
    try {
      if (editingProduct) {
        await api.adminUpdateProduct(editingProduct.id, payload, csrfToken);
      } else {
        await api.adminCreateProduct(payload, csrfToken);
      }
      setProductModalOpen(false);
      toast(t.admin.save, 'success');
      await loadTabData('products');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const res = await api.adminUploadMedia(file, csrfToken, editingProduct?.id);
      if (res.publicUrl) {
        setPForm((prev) => ({ ...prev, image_url: res.publicUrl! }));
        toast('Photo uploaded to R2 storage.', 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload rejected.', 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveSettingKey = async (key: keyof SiteSettings, value: Record<string, unknown>) => {
    try {
      await api.adminUpdateSetting(key, value, csrfToken);
      toast(t.admin.save, 'success');
      await refreshSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  if (checkingAuth) {
    return (
      <div className="mx-auto max-w-md px-4 py-28 text-center text-sm text-[#5E5952]">
        <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#8D7242]" />
      </div>
    );
  }

  // Recoverable error state (network / 500) — never falsely logs user out!
  if (!adminUser && authNetworkError) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24">
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-8 text-center">
          <AlertCircle className="mx-auto h-9 w-9 text-[#8B3A2E]" />
          <h1 className="font-display mt-3 text-3xl text-[#141412]">{t.admin.title}</h1>
          <p className="mt-2 text-sm text-[#5E5952]">{t.admin.authErrorBanner}</p>
          <p className="mt-1 text-xs text-[#8B3A2E]">{authNetworkError}</p>
          <button
            type="button"
            onClick={verifySession}
            className="mt-6 rounded-md bg-[#141412] px-6 py-2.5 text-sm font-medium text-[#FFFFFF]"
          >
            {t.admin.retryAuth}
          </button>
        </div>
      </div>
    );
  }

  // Unauthenticated view: Login OR secret-protected Bootstrap OR CLI-provisioning guide
  if (!adminUser) {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#8D7242]">
            <Lock className="h-4 w-4" />
            <span>{t.brand.name}</span>
          </div>

          {!hasOwner && !bootstrapConfigured ? (
            <div className="mt-4 space-y-3 text-sm text-[#4A4640]">
              <h1 className="font-display text-3xl text-[#141412]">{t.admin.setupDisabledTitle}</h1>
              <p className="text-xs leading-relaxed">{t.admin.setupDisabledDesc}</p>
              <div className="rounded-lg bg-[#F7F5F2] p-3 font-mono text-[11px] text-[#141412]">
                BOOTSTRAP_SECRET="your-random-secret"
              </div>
              <button
                type="button"
                onClick={verifySession}
                className="w-full rounded-md border border-[#141412] py-2.5 text-xs font-medium"
              >
                {t.admin.retryAuth}
              </button>
            </div>
          ) : !hasOwner && bootstrapConfigured ? (
            <form onSubmit={handleBootstrap} className="mt-4 space-y-3.5">
              <h1 className="font-display text-3xl text-[#141412]">{t.admin.setupTitle}</h1>
              <p className="text-xs leading-relaxed text-[#5E5952]">{t.admin.setupDesc}</p>
              <input
                required
                type="password"
                placeholder={t.admin.bootstrapSecret}
                value={bsSecret}
                onChange={(e) => setBsSecret(e.target.value)}
                className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
              />
              <input
                required
                type="text"
                placeholder={t.admin.fullName}
                value={bsFullName}
                onChange={(e) => setBsFullName(e.target.value)}
                className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
              />
              <input
                required
                type="email"
                placeholder={t.admin.email}
                value={bsEmail}
                onChange={(e) => setBsEmail(e.target.value)}
                className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
              />
              <input
                required
                type="password"
                minLength={10}
                placeholder={t.admin.password}
                value={bsPassword}
                onChange={(e) => setBsPassword(e.target.value)}
                className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
              />
              {authFormError && <p className="text-xs text-[#8B3A2E]">{authFormError}</p>}
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full rounded-md bg-[#141412] py-3 text-sm font-medium text-[#FFFFFF] disabled:opacity-50"
              >
                {t.admin.createAdmin}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="mt-4 space-y-4">
              <h1 className="font-display text-3xl text-[#141412]">{t.admin.loginTitle}</h1>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5E5952]">{t.admin.username}</label>
                <input
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#5E5952]">{t.admin.password}</label>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
                />
              </div>
              {authFormError && <p className="text-xs text-[#8B3A2E]">{authFormError}</p>}
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full rounded-md bg-[#141412] py-3 text-sm font-medium text-[#FFFFFF] disabled:opacity-50"
              >
                {t.admin.signIn}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const allNavItems: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; perm: string }> = [
    { id: 'overview', label: t.admin.overview, icon: LayoutDashboard, perm: 'dashboard:read' },
    { id: 'products', label: t.admin.products, icon: Package, perm: 'products:read' },
    { id: 'brands', label: t.admin.brands, icon: Tag, perm: 'products:read' },
    { id: 'categories', label: t.admin.categories, icon: FolderTree, perm: 'products:read' },
    { id: 'orders', label: t.admin.orders, icon: ClipboardList, perm: 'orders:read' },
    { id: 'inventory', label: t.admin.inventory, icon: Boxes, perm: 'inventory:write' },
    { id: 'shipping', label: t.admin.shipping, icon: Truck, perm: 'shipping:write' },
    { id: 'messages', label: t.admin.messages, icon: Mail, perm: 'messages:read' },
    { id: 'settings', label: t.admin.settings, icon: Settings, perm: 'settings:write' },
    { id: 'staff', label: t.admin.staff, icon: Users, perm: 'staff:manage' },
    { id: 'audit', label: t.admin.audit, icon: ScrollText, perm: 'audit:read' },
  ];
  const navItems = allNavItems.filter((item) => hasPermission(item.perm));

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      {authNetworkError && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-[#D8C9AB] bg-[#FBF8F1] px-4 py-2.5 text-xs text-[#5C4C2E]">
          <span>{authNetworkError}</span>
          <button type="button" onClick={verifySession} className="font-semibold underline">
            {t.admin.retryAuth}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2DDD5] pb-5">
        <div>
          <h1 className="font-display text-3xl font-medium text-[#141412]">{t.admin.title}</h1>
          <p className="mt-1 text-xs text-[#5E5952]">
            {adminUser.fullName || adminUser.email} · {adminUser.roles.join(', ')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasPermission('cache:refresh') && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.adminRefreshCache(csrfToken);
                  toast(`${t.admin.cacheRefreshed} (${res.count})`, 'success');
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Cache refresh failed', 'error');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE6]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t.admin.refreshCache}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>{t.admin.logout}</span>
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[220px_1fr]">
        <aside className="flex flex-wrap gap-1 lg:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 rounded-md px-3.5 py-2.5 text-start text-xs font-medium transition-colors ${
                  active ? 'bg-[#141412] text-[#FFFFFF]' : 'text-[#4A4640] hover:bg-[#EFECE6]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </aside>

        <section className="min-w-0">
          {activeTab === 'overview' && (
            <div className="space-y-8">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {[
                  { label: t.admin.totalRevenue, value: formatEGP(stats.totalRevenuePiastres, locale) },
                  { label: t.admin.totalOrders, value: String(stats.totalOrders) },
                  { label: t.admin.pendingOrders, value: String(stats.pendingOrders) },
                  { label: t.admin.totalProducts, value: String(stats.totalProducts) },
                  { label: t.admin.lowStock, value: String(stats.lowStockCount) },
                  { label: t.admin.pendingRx, value: String(stats.pendingPrescriptions) },
                  { label: t.admin.newMessages, value: String(stats.newMessages) },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4">
                    <p className="text-[11px] font-medium text-[#5E5952]">{kpi.label}</p>
                    <p className="mt-1.5 text-xl font-semibold tabular-nums text-[#141412]">{kpi.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
                  <h2 className="font-display text-2xl">{t.admin.recentOrders}</h2>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="border-b border-[#E2DDD5] text-[#5E5952]">
                        <tr>
                          <th className="py-2 text-start">#</th>
                          <th className="py-2 text-start">{t.checkout.fullName}</th>
                          <th className="py-2 text-start">{t.admin.status}</th>
                          <th className="py-2 text-start">{t.admin.paymentStatus}</th>
                          <th className="py-2 text-end">{t.cart.total}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE6]">
                        {recentOrders.map((o) => (
                          <tr key={o.id}>
                            <td className="py-2.5 font-mono text-[11px]">
                              {o.order_number}
                              {Boolean(o.is_demo) && <span className="ms-1 text-[10px] text-[#8D7242]">[DEMO]</span>}
                            </td>
                            <td className="py-2.5">{o.customer_name}</td>
                            <td className="py-2.5 capitalize">{o.status}</td>
                            <td className="py-2.5 capitalize">{o.payment_status}</td>
                            <td className="py-2.5 text-end font-semibold tabular-nums">
                              {formatEGP(o.total_piastres ?? 0, locale)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
                  <h2 className="font-display text-2xl">{t.admin.lowStock}</h2>
                  <ul className="mt-4 divide-y divide-[#EFECE6] text-xs">
                    {lowStock.map((p) => (
                      <li key={p.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <p className="font-medium text-[#141412]">{locale === 'ar' ? p.name_ar : p.name_en}</p>
                          <p className="text-[#5E5952]">{p.brand_name_en}</p>
                        </div>
                        <span className="font-semibold tabular-nums text-[#8B3A2E]">{p.stock} left</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'products' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder={t.catalog.searchPlaceholder}
                  className="w-full max-w-xs rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs"
                />
                {hasPermission('products:write') && (
                  <button
                    type="button"
                    onClick={openNewProduct}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.admin.addProduct}</span>
                  </button>
                )}
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                    <tr>
                      <th className="px-4 py-3 text-start">{t.admin.products}</th>
                      <th className="px-4 py-3 text-start">{t.catalog.brand}</th>
                      <th className="px-4 py-3 text-end">{t.admin.price}</th>
                      <th className="px-4 py-3 text-end">{t.admin.stock}</th>
                      <th className="px-4 py-3 text-end">{t.admin.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {products.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <img src={p.image_url} alt="" className="h-9 w-12 rounded object-cover bg-[#EFECE6]" />
                            <span className="font-medium text-[#141412]">{locale === 'ar' ? p.name_ar : p.name_en}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#5E5952]">{p.brand_name_en}</td>
                        <td className="px-4 py-3 text-end tabular-nums font-semibold">
                          {formatEGP(p.price_piastres, locale)}
                        </td>
                        <td className="px-4 py-3 text-end tabular-nums">{p.stock}</td>
                        <td className="px-4 py-3 text-end">
                          {hasPermission('products:write') && (
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="rounded border border-[#E2DDD5] px-2.5 py-1 hover:bg-[#EFECE6]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.adminDeleteProduct(p.id, csrfToken);
                                  loadTabData('products');
                                }}
                                className="rounded border border-[#E2DDD5] px-2 py-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'brands' && (
            <div className="space-y-5">
              <p className="flex items-center gap-2 rounded-lg border border-[#D8C9AB] bg-[#FBF8F1] p-3 text-xs text-[#5C4C2E]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#8D7242]" />
                <span>{t.admin.marqueeOrderNote}</span>
              </p>

              {hasPermission('brands:write') && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.adminCreateBrand(
                        { ...newBrand, display_order: parseInt(newBrand.display_order, 10) || 20 },
                        csrfToken
                      );
                      setNewBrand({ name_en: '', name_ar: '', description_en: '', description_ar: '', display_order: '20' });
                      await loadTabData('brands');
                      await refreshCatalogMeta();
                      toast(t.admin.save, 'success');
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Failed', 'error');
                    }
                  }}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-5"
                >
                  <input
                    required
                    placeholder="Brand Name (EN)"
                    value={newBrand.name_en}
                    onChange={(e) => setNewBrand({ ...newBrand, name_en: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                  />
                  <input
                    required
                    placeholder="اسم الماركة (AR)"
                    value={newBrand.name_ar}
                    onChange={(e) => setNewBrand({ ...newBrand, name_ar: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Description (EN)"
                    value={newBrand.description_en}
                    onChange={(e) => setNewBrand({ ...newBrand, description_en: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min={2}
                    placeholder="Order"
                    value={newBrand.display_order}
                    onChange={(e) => setNewBrand({ ...newBrand, display_order: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs tabular-nums"
                  />
                  <button type="submit" className="rounded bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]">
                    {t.admin.addBrand}
                  </button>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                    <tr>
                      <th className="px-4 py-3 text-start">Order</th>
                      <th className="px-4 py-3 text-start">{t.catalog.brand}</th>
                      <th className="px-4 py-3 text-start">Type</th>
                      <th className="px-4 py-3 text-center">Marquee</th>
                      <th className="px-4 py-3 text-center">Active</th>
                      <th className="px-4 py-3 text-end">{t.admin.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {brands.map((b) => {
                      const isEissa = b.slug === 'eissa-aly';
                      return (
                        <tr key={b.id}>
                          <td className="px-4 py-3 tabular-nums font-semibold">{b.display_order}</td>
                          <td className="px-4 py-3 font-medium">
                            {b.name_en} <span className="text-[#5E5952]">({b.name_ar})</span>
                          </td>
                          <td className="px-4 py-3 text-[#5E5952]">{b.brand_type}</td>
                          <td className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              disabled={isEissa || !hasPermission('brands:write')}
                              checked={b.show_in_marquee}
                              onChange={async (e) => {
                                await api.adminUpdateBrand(b.id, { ...b, show_in_marquee: e.target.checked }, csrfToken);
                                await loadTabData('brands');
                                await refreshCatalogMeta();
                              }}
                              className="accent-[#141412]"
                            />
                          </td>
                          <td className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              disabled={isEissa || !hasPermission('brands:write')}
                              checked={b.is_active}
                              onChange={async (e) => {
                                await api.adminUpdateBrand(b.id, { ...b, is_active: e.target.checked }, csrfToken);
                                await loadTabData('brands');
                                await refreshCatalogMeta();
                              }}
                              className="accent-[#141412]"
                            />
                          </td>
                          <td className="px-4 py-3 text-end">
                            {isEissa ? (
                              <span className="text-[11px] font-semibold text-[#8D7242]">Locked #1</span>
                            ) : (
                              hasPermission('brands:write') &&
                              (b.product_count ?? 0) === 0 && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await api.adminDeleteBrand(b.id, csrfToken);
                                    await loadTabData('brands');
                                    await refreshCatalogMeta();
                                  }}
                                  className="text-[#8B3A2E] hover:underline"
                                >
                                  {t.admin.delete}
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'categories' && (
            <div className="space-y-4">
              {hasPermission('categories:write') && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await api.adminCreateCategory(newCat, csrfToken);
                    setNewCat({ name_en: '', name_ar: '', description_en: '', description_ar: '' });
                    await loadTabData('categories');
                    await refreshCatalogMeta();
                  }}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-3"
                >
                  <input
                    required
                    placeholder="Category Name (EN)"
                    value={newCat.name_en}
                    onChange={(e) => setNewCat({ ...newCat, name_en: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                  />
                  <input
                    required
                    placeholder="اسم الفئة (AR)"
                    value={newCat.name_ar}
                    onChange={(e) => setNewCat({ ...newCat, name_ar: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                  />
                  <button type="submit" className="rounded bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]">
                    {t.admin.addCategory}
                  </button>
                </form>
              )}
              <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                    <tr>
                      <th className="px-4 py-3 text-start">Slug</th>
                      <th className="px-4 py-3 text-start">EN</th>
                      <th className="px-4 py-3 text-start">AR</th>
                      <th className="px-4 py-3 text-end">Products</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {categories.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-3 font-mono">{c.slug}</td>
                        <td className="px-4 py-3 font-medium">{c.name_en}</td>
                        <td className="px-4 py-3">{c.name_ar}</td>
                        <td className="px-4 py-3 text-end tabular-nums">{c.product_count ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <input
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Order #, Name, Phone..."
                  className="rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs"
                />
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs"
                >
                  <option value="">All Statuses</option>
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-3">
                {orders.map((o) => {
                  const rxObj = (o.prescription || null) as Record<string, unknown> | null;
                  const rxUploadId = typeof rxObj?.uploadId === 'string' ? rxObj.uploadId : '';
                  return (
                    <div key={o.id} className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="font-mono font-semibold text-[#141412]">
                            {o.order_number}{' '}
                            {Boolean(o.is_demo) && <span className="text-[#8D7242]">[DEMO]</span>}
                          </p>
                          <p className="mt-0.5 text-[#4A4640]">
                            {o.customer_name} · {o.phone} · {o.country_code}
                          </p>
                          <p className="mt-1 font-semibold tabular-nums text-[#141412]">
                            {formatEGP(o.total_piastres ?? 0, locale)} ({o.payment_method})
                          </p>
                        </div>

                        {hasPermission('orders:write') && o.id && (
                          <div className="flex flex-wrap gap-2">
                            <select
                              aria-label="Order status"
                              value={o.status}
                              onChange={async (e) => {
                                await api.adminUpdateOrderStatus(o.id!, { status: e.target.value }, csrfToken);
                                loadTabData('orders');
                              }}
                              className="rounded border border-[#E2DDD5] px-2.5 py-1.5"
                            >
                              {ORDER_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  Order: {s}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Payment status"
                              value={String(o.payment_status || 'pending')}
                              onChange={async (e) => {
                                await api.adminUpdateOrderStatus(o.id!, { payment_status: e.target.value }, csrfToken);
                                loadTabData('orders');
                              }}
                              className="rounded border border-[#E2DDD5] px-2.5 py-1.5"
                            >
                              {PAYMENT_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  Pay: {s}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Rx status"
                              value={String(o.prescription_status || 'not_required')}
                              onChange={async (e) => {
                                await api.adminUpdateOrderStatus(
                                  o.id!,
                                  { prescription_status: e.target.value },
                                  csrfToken
                                );
                                loadTabData('orders');
                              }}
                              className="rounded border border-[#E2DDD5] px-2.5 py-1.5"
                            >
                              {RX_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  Rx: {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {rxObj && hasPermission('orders:read_rx') && (
                        <div className="mt-3 rounded border border-[#D8C9AB] bg-[#FBF8F1] p-3 text-[11px] text-[#5C4C2E]">
                          <p className="font-semibold">Rx Data (Restricted Access)</p>
                          <p className="mt-1 tabular-nums">
                            {JSON.stringify(rxObj)}
                          </p>
                          {rxUploadId && (
                            <div className="mt-2">
                              {rxLinkMap[rxUploadId] ? (
                                <a
                                  href={rxLinkMap[rxUploadId]}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold underline"
                                >
                                  Open Signed Prescription File (10 min expiry)
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await api.adminIssueRxLink(rxUploadId, csrfToken);
                                    setRxLinkMap((prev) => ({ ...prev, [rxUploadId]: res.url }));
                                  }}
                                  className="font-semibold underline"
                                >
                                  Issue Signed Download Link
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'inventory' && (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                    <tr>
                      <th className="px-4 py-3 text-start">{t.admin.products}</th>
                      <th className="px-4 py-3 text-end">{t.admin.stock}</th>
                      <th className="px-4 py-3 text-start">Delta / {t.admin.reason}</th>
                      <th className="px-4 py-3 text-end">{t.admin.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {products.slice(0, 20).map((p) => {
                      const entry = stockDelta[p.id] || { delta: '', reason: '' };
                      return (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-medium">{locale === 'ar' ? p.name_ar : p.name_en}</td>
                          <td className="px-4 py-2.5 text-end tabular-nums font-semibold">{p.stock}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex gap-2">
                              <input
                                type="number"
                                placeholder="+/-"
                                value={entry.delta}
                                onChange={(e) =>
                                  setStockDelta((prev) => ({ ...prev, [p.id]: { ...entry, delta: e.target.value } }))
                                }
                                className="w-20 rounded border border-[#E2DDD5] px-2 py-1 tabular-nums"
                              />
                              <input
                                placeholder={t.admin.reason}
                                value={entry.reason}
                                onChange={(e) =>
                                  setStockDelta((prev) => ({ ...prev, [p.id]: { ...entry, reason: e.target.value } }))
                                }
                                className="flex-1 rounded border border-[#E2DDD5] px-2 py-1"
                              />
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-end">
                            <button
                              type="button"
                              onClick={async () => {
                                const d = parseInt(entry.delta, 10);
                                if (!d) return;
                                await api.adminAdjustStock(
                                  { productId: p.id, delta: d, reason: entry.reason || 'Manual adjustment' },
                                  csrfToken
                                );
                                setStockDelta((prev) => ({ ...prev, [p.id]: { delta: '', reason: '' } }));
                                loadTabData('inventory');
                              }}
                              className="rounded bg-[#141412] px-3 py-1 text-[#FFFFFF]"
                            >
                              {t.admin.adjustStock}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5">
                <h2 className="font-display text-xl">Inventory Movements</h2>
                <ul className="mt-3 divide-y divide-[#EFECE6] text-xs">
                  {invLogs.map((l) => (
                    <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span>
                        <strong>{l.name_en}</strong>: {l.previous_stock} → {l.new_stock} ({l.delta >= 0 ? `+${l.delta}` : l.delta}) — {l.reason}
                      </span>
                      <span className="text-[#5E5952]">{l.actor_email}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'shipping' && (
            <div className="space-y-4">
              {shippingZones.map((z) => (
                <ShippingZoneCard
                  key={z.id}
                  zone={z}
                  onSave={async (payload) => {
                    await api.adminUpdateShipping(z.id, payload, csrfToken);
                    toast(t.admin.save, 'success');
                    loadTabData('shipping');
                  }}
                />
              ))}
            </div>
          )}

          {activeTab === 'messages' && (
            <div className="space-y-3">
              {messages.length === 0 ? (
                <p className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-8 text-center text-sm text-[#5E5952]">
                  No contact messages yet.
                </p>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#141412]">{m.name} {m.subject ? `— ${m.subject}` : ''}</p>
                        <p className="text-[#5E5952]">{m.email} {m.phone ? `· ${m.phone}` : ''}</p>
                      </div>
                      {hasPermission('messages:write') && (
                        <select
                          value={m.status}
                          onChange={async (e) => {
                            await api.adminUpdateMessageStatus(
                              m.id,
                              e.target.value as 'new' | 'in_progress' | 'resolved',
                              csrfToken
                            );
                            loadTabData('messages');
                          }}
                          className="rounded border border-[#E2DDD5] px-2.5 py-1"
                        >
                          <option value="new">new</option>
                          <option value="in_progress">in_progress</option>
                          <option value="resolved">resolved</option>
                        </select>
                      )}
                    </div>
                    <p className="mt-3 whitespace-pre-line text-[#4A4640]">{m.message}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-6">
              <SettingsEditor
                title="Contact & Social Links"
                data={(adminSettings.contact_social || {}) as Record<string, unknown>}
                fields={['email', 'phone', 'whatsapp', 'instagram', 'facebook', 'hoursEn', 'hoursAr']}
                onSave={(val) => handleSaveSettingKey('contact_social', val)}
              />
              <SettingsEditor
                title="Bank Transfer Instructions"
                data={(adminSettings.payment_config || {}) as Record<string, unknown>}
                fields={['bankName', 'accountName', 'iban', 'instructionsEn', 'instructionsAr']}
                onSave={(val) =>
                  handleSaveSettingKey('payment_config', {
                    ...adminSettings.payment_config,
                    ...val,
                    codEnabled: true,
                    bankTransferEnabled: true,
                    paymobEnabled: false,
                  })
                }
              />
              <SettingsEditor
                title="Homepage Announcement Banner"
                data={(adminSettings.homepage_banner || {}) as Record<string, unknown>}
                fields={['textEn', 'textAr']}
                onSave={(val) => handleSaveSettingKey('homepage_banner', { enabled: true, ...val })}
              />
            </div>
          )}

          {activeTab === 'staff' && (
            <div className="space-y-5">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.adminCreateStaff(newStaff, csrfToken);
                    setNewStaff({ email: '', fullName: '', password: '', role: 'catalog_staff' });
                    toast('Staff member created.', 'success');
                    loadTabData('staff');
                  } catch (err) {
                    toast(err instanceof Error ? err.message : 'Failed', 'error');
                  }
                }}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-5"
              >
                <input
                  required
                  type="email"
                  placeholder="Email"
                  value={newStaff.email}
                  onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                  className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Full Name"
                  value={newStaff.fullName}
                  onChange={(e) => setNewStaff({ ...newStaff, fullName: e.target.value })}
                  className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                />
                <input
                  required
                  type="password"
                  minLength={10}
                  placeholder="Password (10+ chars)"
                  value={newStaff.password}
                  onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                  className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                />
                <select
                  value={newStaff.role}
                  onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value as RoleName })}
                  className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <button type="submit" className="rounded bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]">
                  {t.admin.addStaff}
                </button>
              </form>

              <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                    <tr>
                      <th className="px-4 py-3 text-start">Name</th>
                      <th className="px-4 py-3 text-start">Email</th>
                      <th className="px-4 py-3 text-start">Role</th>
                      <th className="px-4 py-3 text-end">Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {staffList.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3 font-medium">{s.fullName || s.username}</td>
                        <td className="px-4 py-3 text-[#5E5952]">{s.email}</td>
                        <td className="px-4 py-3">
                          <select
                            disabled={s.id === adminUser.id}
                            value={s.roles[0] || 'support_staff'}
                            onChange={async (e) => {
                              await api.adminUpdateStaff(s.id, { role: e.target.value }, csrfToken);
                              loadTabData('staff');
                            }}
                            className="rounded border border-[#E2DDD5] px-2 py-1"
                          >
                            {ALL_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3 text-end">
                          <input
                            type="checkbox"
                            disabled={s.id === adminUser.id}
                            checked={s.isActive}
                            onChange={async (e) => {
                              await api.adminUpdateStaff(s.id, { isActive: e.target.checked }, csrfToken);
                              loadTabData('staff');
                            }}
                            className="accent-[#141412]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
              <table className="w-full text-xs">
                <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                  <tr>
                    <th className="px-4 py-3 text-start">Time</th>
                    <th className="px-4 py-3 text-start">Actor</th>
                    <th className="px-4 py-3 text-start">Action</th>
                    <th className="px-4 py-3 text-start">Target</th>
                    <th className="px-4 py-3 text-start">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE6]">
                  {auditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-[#5E5952]">{l.created_at}</td>
                      <td className="px-4 py-2.5">{l.actor_email}</td>
                      <td className="px-4 py-2.5 font-mono">{l.action}</td>
                      <td className="px-4 py-2.5">
                        {l.target_type} #{l.target_id}
                      </td>
                      <td className="px-4 py-2.5 max-w-xs truncate font-mono text-[11px] text-[#5E5952]">
                        {l.metadata_json}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Product Create/Edit Modal with R2 Photo Upload */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141412]/50 p-4">
          <form
            onSubmit={handleSaveProduct}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-[#F7F5F2]"
          >
            <div className="flex items-center justify-between border-b border-[#E2DDD5] bg-[#FFFFFF] px-6 py-4">
              <h2 className="font-display text-2xl">
                {editingProduct ? t.admin.editProduct : t.admin.addProduct}
              </h2>
              <button type="button" onClick={() => setProductModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-6 text-xs sm:grid-cols-2">
              <input
                required
                placeholder="Name (EN)"
                value={pForm.name_en}
                onChange={(e) => setPForm({ ...pForm, name_en: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              />
              <input
                required
                placeholder="الاسم (AR)"
                value={pForm.name_ar}
                onChange={(e) => setPForm({ ...pForm, name_ar: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              />
              <input
                required
                type="text"
                placeholder="Price (EGP, e.g. 2850)"
                value={pForm.price_egp}
                onChange={(e) => setPForm({ ...pForm, price_egp: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 tabular-nums"
              />
              <input
                type="text"
                placeholder="Compare at Price (EGP)"
                value={pForm.compare_at_egp}
                onChange={(e) => setPForm({ ...pForm, compare_at_egp: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 tabular-nums"
              />
              <select
                value={pForm.product_type}
                onChange={(e) => setPForm({ ...pForm, product_type: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              >
                <option value="sunglasses">sunglasses</option>
                <option value="optical_frame">optical_frame</option>
                <option value="contact_lens">contact_lens</option>
                <option value="prescription_lens">prescription_lens</option>
                <option value="accessory">accessory</option>
              </select>
              <input
                type="number"
                min={0}
                placeholder="Stock"
                value={pForm.stock}
                onChange={(e) => setPForm({ ...pForm, stock: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 tabular-nums"
              />
              <select
                value={pForm.brand_id}
                onChange={(e) => setPForm({ ...pForm, brand_id: Number(e.target.value) })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_en}
                  </option>
                ))}
              </select>
              <select
                value={pForm.category_id}
                onChange={(e) => setPForm({ ...pForm, category_id: Number(e.target.value) })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_en}
                  </option>
                ))}
              </select>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                <input
                  placeholder="Image URL"
                  value={pForm.image_url}
                  onChange={(e) => setPForm({ ...pForm, image_url: e.target.value })}
                  className="flex-1 rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#141412] bg-[#FFFFFF] px-3 py-2 font-medium hover:bg-[#EFECE6]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingPhoto ? '...' : t.admin.uploadImage}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingPhoto}
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  />
                </label>
              </div>

              <textarea
                rows={2}
                placeholder="Description (EN)"
                value={pForm.description_en}
                onChange={(e) => setPForm({ ...pForm, description_en: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 sm:col-span-2"
              />
              <textarea
                rows={2}
                placeholder="الوصف (AR)"
                value={pForm.description_ar}
                onChange={(e) => setPForm({ ...pForm, description_ar: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 sm:col-span-2"
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pForm.polarized}
                  onChange={(e) => setPForm({ ...pForm, polarized: e.target.checked })}
                  className="accent-[#141412]"
                />
                <span>Polarized</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pForm.is_active}
                  onChange={(e) => setPForm({ ...pForm, is_active: e.target.checked })}
                  className="accent-[#141412]"
                />
                <span>Active</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E2DDD5] bg-[#FFFFFF] px-6 py-4">
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded border border-[#E2DDD5] px-4 py-2 text-xs"
              >
                {t.admin.cancel}
              </button>
              <button type="submit" className="rounded bg-[#141412] px-5 py-2 text-xs font-medium text-[#FFFFFF]">
                {t.admin.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function ShippingZoneCard({
  zone,
  onSave,
}: {
  zone: {
    id: number;
    code: string;
    name_en: string;
    name_ar: string;
    countries: string[];
    is_active: boolean;
    fee_piastres: number;
    free_threshold_piastres: number | null;
    estimated_min_days: number;
    estimated_max_days: number;
  };
  onSave: (payload: {
    is_active: boolean;
    countries: string[];
    fee_piastres: number;
    free_threshold_piastres: number | null;
    estimated_min_days: number;
    estimated_max_days: number;
  }) => Promise<void>;
}) {
  const [active, setActive] = useState(zone.is_active);
  const [countriesStr, setCountriesStr] = useState(zone.countries.join(', '));
  const [feeEgp, setFeeEgp] = useState(piastresToEgpInput(zone.fee_piastres));
  const [freeEgp, setFreeEgp] = useState(piastresToEgpInput(zone.free_threshold_piastres));
  const [minDays, setMinDays] = useState(String(zone.estimated_min_days));
  const [maxDays, setMaxDays] = useState(String(zone.estimated_max_days));

  return (
    <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-semibold text-[#141412]">
            {zone.name_en} ({zone.name_ar})
          </p>
          <p className="font-mono text-[11px] text-[#5E5952]">{zone.code}</p>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-[#141412]" />
          <span>Active</span>
        </label>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-5">
        <input
          value={countriesStr}
          onChange={(e) => setCountriesStr(e.target.value)}
          placeholder="EG, AE, SA"
          className="rounded border border-[#E2DDD5] px-2.5 py-1.5 sm:col-span-2"
        />
        <input
          value={feeEgp}
          onChange={(e) => setFeeEgp(e.target.value)}
          placeholder="Fee (EGP)"
          className="rounded border border-[#E2DDD5] px-2.5 py-1.5 tabular-nums"
        />
        <input
          value={freeEgp}
          onChange={(e) => setFreeEgp(e.target.value)}
          placeholder="Free >= EGP"
          className="rounded border border-[#E2DDD5] px-2.5 py-1.5 tabular-nums"
        />
        <div className="flex gap-1.5">
          <input
            type="number"
            min={1}
            value={minDays}
            onChange={(e) => setMinDays(e.target.value)}
            className="w-1/2 rounded border border-[#E2DDD5] px-2 py-1.5 tabular-nums"
          />
          <input
            type="number"
            min={1}
            value={maxDays}
            onChange={(e) => setMaxDays(e.target.value)}
            className="w-1/2 rounded border border-[#E2DDD5] px-2 py-1.5 tabular-nums"
          />
        </div>
      </div>
      <button
        type="button"
        onClick={() =>
          onSave({
            is_active: active,
            countries: countriesStr
              .split(',')
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean),
            fee_piastres: parseEgpToPiastres(feeEgp),
            free_threshold_piastres: freeEgp.trim() ? parseEgpToPiastres(freeEgp) : null,
            estimated_min_days: Math.max(1, parseInt(minDays, 10) || 1),
            estimated_max_days: Math.max(1, parseInt(maxDays, 10) || 5),
          })
        }
        className="mt-3 rounded bg-[#141412] px-4 py-1.5 text-[#FFFFFF]"
      >
        Save Zone
      </button>
    </div>
  );
}

function SettingsEditor({
  title,
  data,
  fields,
  onSave,
}: {
  title: string;
  data: Record<string, unknown>;
  fields: string[];
  onSave: (val: Record<string, unknown>) => Promise<void>;
}) {
  const [form, setForm] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const f of fields) out[f] = String(data[f] ?? '');
    return out;
  });

  useEffect(() => {
    const out: Record<string, string> = {};
    for (const f of fields) out[f] = String(data[f] ?? '');
    setForm(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(data)]);

  return (
    <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 text-xs">
      <h2 className="font-display text-xl text-[#141412]">{title}</h2>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f}>
            <label className="mb-1 block text-[11px] font-medium text-[#5E5952]">{f}</label>
            <input
              value={form[f] || ''}
              onChange={(e) => setForm((prev) => ({ ...prev, [f]: e.target.value }))}
              className="w-full rounded border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2"
            />
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onSave(form)}
        className="mt-4 rounded bg-[#141412] px-5 py-2 text-[#FFFFFF]"
      >
        Save
      </button>
    </div>
  );
}
