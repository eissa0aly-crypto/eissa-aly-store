import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  ClipboardList,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Glasses,
  History,
  Home,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Package,
  Palette,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  Truck,
  Type,
  Upload,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { Admin2faPanel } from '../components/admin/Admin2faPanel';
import { AdminBackupPanel } from '../components/admin/AdminBackupPanel';
import { AdminCustomersPanel } from '../components/admin/AdminCustomersPanel';
import { AdminDashboardCharts } from '../components/admin/AdminDashboardCharts';
import { AdminExcelPanel } from '../components/admin/AdminExcelPanel';
import { AdminHostingPanel } from '../components/admin/AdminHostingPanel';
import { AdminIntegrationsPanel } from '../components/admin/AdminIntegrationsPanel';
import { AdminPromotionsPanel } from '../components/admin/AdminPromotionsPanel';
import { AdminVariantsModal } from '../components/admin/AdminVariantsModal';
import { ThemeSettings } from '../admin/pages/ThemeSettings';
import { FontSettings } from '../admin/pages/FontSettings';
import { MediaManager } from '../admin/pages/MediaManager';
import { PagesManager } from '../admin/pages/PagesManager';
import { HomepageSettings } from '../admin/pages/HomepageSettings';
import { PrescriptionsManager } from '../admin/pages/PrescriptionsManager';
import { AutoCarousel, getProductImages } from '../components/AutoCarousel';
import { MediaPickerModal } from '../components/MediaPickerModal';
import { PrescriptionSummary } from '../components/PrescriptionSummary';
import { useStore } from '../context/StoreContext';
import { api, type ApiError } from '../services/api';
import type { PrescriptionRecord } from '../types/prescriptions';
import type { Brand, Category, OrderSummary, Product, RoleName, SiteSettings } from '../types/store';
import { formatEGP, parseEgpToPiastres, piastresToEgpInput } from '../utils/money';

type AdminTab =
  | 'overview'
  | 'products'
  | 'brands'
  | 'categories'
  | 'orders'
  | 'prescriptions'
  | 'inventory'
  | 'promotions'
  | 'customers'
  | 'shipping'
  | 'messages'
  | 'settings'
  | 'theme'
  | 'fonts'
  | 'media'
  | 'pages'
  | 'homepage'
  | 'integrations'
  | 'excel'
  | 'backups'
  | 'hosting'
  | 'staff'
  | 'audit';

const ALL_ROLES: RoleName[] = [
  'owner',
  'manager',
  'catalog_staff',
  'order_staff',
  'inventory_staff',
  'support_staff',
  'accountant',
];
const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'manual_review'];
const RX_STATUSES = ['not_required', 'pending_review', 'verified', 'clarification_needed'];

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
    refreshNavPages,
    toast,
    path,
    navigate,
  } = useStore();
  const isAr = locale === 'ar';
  const panelToast = useCallback(
    (msg: string, type?: 'success' | 'error' | 'info') => {
      toast(msg, type === 'info' ? 'neutral' : type);
    },
    [toast]
  );

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authNetworkError, setAuthNetworkError] = useState('');
  const [hasOwner, setHasOwner] = useState(true);
  const [bootstrapConfigured, setBootstrapConfigured] = useState(false);
  const [previewClaimAllowed, setPreviewClaimAllowed] = useState(false);

  // Login / Bootstrap form state (username + password ONLY; email optional)
  const [loginUsername, setLoginUsername] = useState('');
  const [password, setPassword] = useState('');
  const [bsSecret, setBsSecret] = useState('');
  const [bsUsername, setBsUsername] = useState('admin');
  const [bsEmail, setBsEmail] = useState('');
  const [bsFullName, setBsFullName] = useState('');
  const [bsPassword, setBsPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authFormError, setAuthFormError] = useState('');
  const [pending2faToken, setPending2faToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Account Security Modal (password rotation & username change)
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [secCurrentPw, setSecCurrentPw] = useState('');
  const [secNewPw, setSecNewPw] = useState('');
  const [secUsername, setSecUsername] = useState('');
  const [secFullName, setSecFullName] = useState('');
  const [secEmail, setSecEmail] = useState('');
  const [secBusy, setSecBusy] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>(() => {
    if (typeof window === 'undefined') return 'overview';
    const clean = window.location.pathname.replace(/\/+$/, '');
    if (clean === '/admin/theme') return 'theme';
    if (clean === '/admin/fonts') return 'fonts';
    if (clean === '/admin/media') return 'media';
    if (clean === '/admin/pages' || clean.startsWith('/admin/pages/')) return 'pages';
    if (clean === '/admin/homepage') return 'homepage';
    if (clean === '/admin/prescriptions') return 'prescriptions';
    return 'overview';
  });
  const [pagesEditTarget, setPagesEditTarget] = useState<number | 'new' | null>(() => {
    if (typeof window === 'undefined') return null;
    const clean = window.location.pathname.replace(/\/+$/, '');
    if (clean === '/admin/pages/new') return 'new';
    const m = clean.match(/^\/admin\/pages\/(\d+)$/);
    return m ? Number(m[1]) : null;
  });
  const [productMediaPickerOpen, setProductMediaPickerOpen] = useState(false);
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

  // Search / filters & modals
  const [productSearch, setProductSearch] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('');
  const [rxLinkMap, setRxLinkMap] = useState<Record<string, string>>({});
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<number | null>(null);
  const [confirmDeleteBrandId, setConfirmDeleteBrandId] = useState<number | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<number | null>(null);
  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);
  const [orderHistoryModal, setOrderHistoryModal] = useState<{
    orderNumber: string;
    history: Array<{ id: number; from_status: string; to_status: string; note: string; actor_email: string; created_at: string }>;
  } | null>(null);
  const [payRefDrafts, setPayRefDrafts] = useState<Record<number, string>>({});

  // Product modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pForm, setPForm] = useState({
    sku: '',
    name_en: '',
    name_ar: '',
    description_en: '',
    description_ar: '',
    price_egp: '',
    compare_at_egp: '',
    cost_egp: '',
    product_type: 'sunglasses',
    gender: 'unisex',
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
    is_featured: false,
    is_new: false,
    is_bestseller: false,
    is_active: true,
    seo_title_en: '',
    seo_title_ar: '',
    seo_description_en: '',
    seo_description_ar: '',
  });
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Brand / Category / Staff quick forms
  const [newBrand, setNewBrand] = useState({ name_en: '', name_ar: '', description_en: '', description_ar: '', display_order: '20' });
  const [newCat, setNewCat] = useState({ name_en: '', name_ar: '', description_en: '', description_ar: '', display_order: '10', parent_id: '' });
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [newStaff, setNewStaff] = useState({ username: '', email: '', fullName: '', password: '', role: 'catalog_staff' as RoleName });
  const [stockDelta, setStockDelta] = useState<Record<number, { delta: string; reason: string }>>({});

  // Verify session on mount — ONLY 401 clears session; network/500 shows Retry banner!
  const verifySession = useCallback(async () => {
    setCheckingAuth(true);
    setAuthNetworkError('');
    try {
      const status = await api.adminStatus();
      setHasOwner(status.hasOwner);
      setBootstrapConfigured(status.bootstrapConfigured);
      setPreviewClaimAllowed(Boolean(status.previewClaimAllowed));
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
    setSecUsername(adminUser.username || '');
    setSecFullName(adminUser.fullName || '');
    setSecEmail(adminUser.email || '');
    const candidates: Array<{ tab: AdminTab; perm: string }> = [
      { tab: 'overview', perm: 'dashboard:read' },
      { tab: 'products', perm: 'products:read' },
      { tab: 'orders', perm: 'orders:read' },
      { tab: 'inventory', perm: 'inventory:write' },
      { tab: 'promotions', perm: 'promotions:write' },
      { tab: 'customers', perm: 'customers:read' },
      { tab: 'messages', perm: 'messages:read' },
      { tab: 'shipping', perm: 'shipping:write' },
      { tab: 'settings', perm: 'settings:write' },
      { tab: 'theme', perm: 'settings:write' },
      { tab: 'fonts', perm: 'settings:write' },
      { tab: 'media', perm: 'media:write' },
      { tab: 'pages', perm: 'settings:write' },
      { tab: 'homepage', perm: 'settings:write' },
      { tab: 'integrations', perm: 'integrations:manage' },
      { tab: 'excel', perm: 'excel:export' },
      { tab: 'backups', perm: 'backup:manage' },
      { tab: 'hosting', perm: 'settings:write' },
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

  useEffect(() => {
    const clean = path.replace(/\/+$/, '');
    if (clean === '/admin/theme' && activeTab !== 'theme') {
      setActiveTab('theme');
    } else if (clean === '/admin/fonts' && activeTab !== 'fonts') {
      setActiveTab('fonts');
    } else if (clean === '/admin/media' && activeTab !== 'media') {
      setActiveTab('media');
    } else if (clean === '/admin/pages' || clean.startsWith('/admin/pages/')) {
      if (activeTab !== 'pages') setActiveTab('pages');
      if (clean === '/admin/pages/new') {
        setPagesEditTarget('new');
      } else {
        const m = clean.match(/^\/admin\/pages\/(\d+)$/);
        setPagesEditTarget(m ? Number(m[1]) : null);
      }
    } else if (clean === '/admin/homepage' && activeTab !== 'homepage') {
      setActiveTab('homepage');
    } else if (clean === '/admin/prescriptions' && activeTab !== 'prescriptions') {
      setActiveTab('prescriptions');
    }
  }, [path, activeTab]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthFormError('');
    setAuthSubmitting(true);
    try {
      if (pending2faToken) {
        const res = await api.admin2faLogin(pending2faToken, totpCode.trim());
        setAdminSession(res.user, res.csrfToken);
        setPending2faToken(null);
        setTotpCode('');
        setPassword('');
      } else {
        const res = await api.adminLogin(loginUsername.trim(), password);
        if (res.requires2FA && res.pendingToken) {
          setPending2faToken(res.pendingToken);
          setTotpCode('');
          return;
        }
        if (res.user && res.csrfToken) {
          setAdminSession(res.user, res.csrfToken);
          setPassword('');
        }
      }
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
        bootstrapSecret: bootstrapConfigured ? bsSecret.trim() : undefined,
        username: bsUsername.trim(),
        email: bsEmail.trim() || undefined,
        fullName: bsFullName.trim(),
        password: bsPassword,
      });
      setHasOwner(true);
      setPreviewClaimAllowed(false);
      setAdminSession(res.user, res.csrfToken);
      setBsSecret('');
      setBsPassword('');
      toast(isAr ? 'تم إنشاء حساب المالك بنجاح.' : 'Owner account created.', 'success');
    } catch (err) {
      setAuthFormError(err instanceof Error ? err.message : 'Bootstrap failed');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecBusy(true);
    try {
      const res = await api.adminChangePassword(
        { currentPassword: secCurrentPw, newPassword: secNewPw },
        csrfToken
      );
      setSecCurrentPw('');
      setSecNewPw('');
      if (adminUser) {
        setAdminSession({ ...adminUser, mustRotatePassword: false }, res.csrfToken);
      }
      toast(isAr ? 'تم تغيير كلمة المرور وإلغاء الجلسات القديمة.' : 'Password rotated and prior sessions revoked.', 'success');
      setSecurityModalOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Password change failed', 'error');
    } finally {
      setSecBusy(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecBusy(true);
    try {
      const res = await api.adminUpdateProfile(
        { username: secUsername.trim(), fullName: secFullName.trim(), email: secEmail.trim() },
        csrfToken
      );
      if (adminUser) {
        setAdminSession(
          { ...adminUser, username: res.username, fullName: res.fullName, email: secEmail.trim() },
          csrfToken
        );
      }
      toast(isAr ? 'تم تحديث بيانات الحساب.' : 'Account profile updated.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSecBusy(false);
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
      sku: '',
      name_en: '',
      name_ar: '',
      description_en: '',
      description_ar: '',
      price_egp: '2500',
      compare_at_egp: '',
      cost_egp: '',
      product_type: 'sunglasses',
      gender: 'unisex',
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
      is_featured: false,
      is_new: false,
      is_bestseller: false,
      is_active: true,
      seo_title_en: '',
      seo_title_ar: '',
      seo_description_en: '',
      seo_description_ar: '',
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setPForm({
      sku: p.sku || '',
      name_en: p.name_en,
      name_ar: p.name_ar,
      description_en: p.description_en || '',
      description_ar: p.description_ar || '',
      price_egp: piastresToEgpInput(p.price_piastres),
      compare_at_egp: piastresToEgpInput(p.compare_at_piastres),
      cost_egp: piastresToEgpInput(p.cost_piastres ?? null),
      product_type: p.product_type,
      gender: p.gender || 'unisex',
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
      is_featured: Boolean(p.is_featured),
      is_new: Boolean(p.is_new),
      is_bestseller: Boolean(p.is_bestseller),
      is_active: Boolean(p.is_active),
      seo_title_en: p.seo_title_en || '',
      seo_title_ar: p.seo_title_ar || '',
      seo_description_en: p.seo_description_en || '',
      seo_description_ar: p.seo_description_ar || '',
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      sku: pForm.sku.trim(),
      name_en: pForm.name_en,
      name_ar: pForm.name_ar,
      description_en: pForm.description_en,
      description_ar: pForm.description_ar,
      price_piastres: parseEgpToPiastres(pForm.price_egp),
      compare_at_piastres: pForm.compare_at_egp.trim() ? parseEgpToPiastres(pForm.compare_at_egp) : null,
      cost_piastres: pForm.cost_egp.trim() ? parseEgpToPiastres(pForm.cost_egp) : null,
      product_type: pForm.product_type,
      gender: pForm.gender,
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
      is_featured: pForm.is_featured,
      is_new: pForm.is_new,
      is_bestseller: pForm.is_bestseller,
      is_active: pForm.is_active,
      seo_title_en: pForm.seo_title_en,
      seo_title_ar: pForm.seo_title_ar,
      seo_description_en: pForm.seo_description_en,
      seo_description_ar: pForm.seo_description_ar,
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

          {!hasOwner && !bootstrapConfigured && !previewClaimAllowed ? (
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
          ) : !hasOwner && (bootstrapConfigured || previewClaimAllowed) ? (
            <form onSubmit={handleBootstrap} className="mt-4 space-y-3.5">
              <h1 className="font-display text-3xl text-[#141412]">{t.admin.setupTitle}</h1>
              <p className="text-xs leading-relaxed text-[#5E5952]">{t.admin.setupDesc}</p>
              {previewClaimAllowed && !bootstrapConfigured && (
                <div className="rounded-lg border border-[#D8C9AB] bg-[#FBF8F1] p-3 text-[11px] leading-relaxed text-[#5C4C2E]">
                  {isAr
                    ? 'إعداد لمرة واحدة في بيئة المعاينة فقط: اختر اسم المستخدم وكلمة مرور قوية (10+ أحرف). يُقفل هذا النموذج نهائياً بعد إنشاء المالك. في الإنتاج على Cloudflare Workers يظل BOOTSTRAP_SECRET إلزامياً.'
                    : 'One-time preview setup only: choose your username and a strong password (10+ chars). This form permanently locks after creation. Production Cloudflare Workers still requires BOOTSTRAP_SECRET.'}
                </div>
              )}
              {bootstrapConfigured && (
                <input
                  required
                  type="password"
                  placeholder={t.admin.bootstrapSecret}
                  value={bsSecret}
                  onChange={(e) => setBsSecret(e.target.value)}
                  className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
                />
              )}
              <input
                required
                type="text"
                placeholder={isAr ? 'اسم المستخدم (مقترح: admin)' : 'Username (suggested: admin)'}
                value={bsUsername}
                onChange={(e) => setBsUsername(e.target.value)}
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
                type="email"
                placeholder={isAr ? 'البريد الإلكتروني (اختياري)' : 'Email (optional)'}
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
              <h1 className="font-display text-3xl text-[#141412]">
                {pending2faToken
                  ? isAr
                    ? 'التحقق بخطوتين (2FA)'
                    : 'Two-Factor Verification'
                  : t.admin.loginTitle}
              </h1>
              {pending2faToken ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#5E5952]">
                    {isAr
                      ? 'أدخل رمز Google Authenticator (6 أرقام) أو رمز استرداد'
                      : 'Enter 6-digit Authenticator code or backup code'}
                  </label>
                  <input
                    required
                    dir="ltr"
                    autoFocus
                    placeholder="123456"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-center font-mono text-base tracking-widest"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5E5952]">{t.admin.username}</label>
                    <input
                      required
                      autoComplete="username"
                      placeholder="admin"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#5E5952]">{t.admin.password}</label>
                    <input
                      required
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-md border border-[#E2DDD5] bg-[#F7F5F2] px-3 py-2.5 text-sm"
                    />
                  </div>
                </>
              )}
              {authFormError && <p className="text-xs text-[#8B3A2E]">{authFormError}</p>}
              <div className="flex gap-2">
                {pending2faToken && (
                  <button
                    type="button"
                    onClick={() => {
                      setPending2faToken(null);
                      setTotpCode('');
                      setAuthFormError('');
                    }}
                    className="rounded-md border border-[#E2DDD5] px-4 py-3 text-sm font-medium text-[#5E5952]"
                  >
                    {isAr ? 'رجوع' : 'Back'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="flex-1 rounded-md bg-[#141412] py-3 text-sm font-medium text-[#FFFFFF] disabled:opacity-50"
                >
                  {pending2faToken ? (isAr ? 'تأكيد الدخول' : 'Verify & Sign In') : t.admin.signIn}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const allNavItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    perm: string;
    group?: 'settings' | 'content';
  }> = [
    { id: 'overview', label: t.admin.overview, icon: LayoutDashboard, perm: 'dashboard:read' },
    { id: 'products', label: t.admin.products, icon: Package, perm: 'products:read' },
    { id: 'brands', label: t.admin.brands, icon: Tag, perm: 'products:read' },
    { id: 'categories', label: t.admin.categories, icon: FolderTree, perm: 'products:read' },
    { id: 'orders', label: t.admin.orders, icon: ClipboardList, perm: 'orders:read' },
    { id: 'prescriptions', label: isAr ? 'كشوف النظارات' : 'Prescriptions', icon: Glasses, perm: 'orders:read_rx' },
    { id: 'inventory', label: t.admin.inventory, icon: Boxes, perm: 'inventory:write' },
    { id: 'promotions', label: isAr ? 'الكوبونات' : 'Promotions', icon: Percent, perm: 'promotions:write' },
    { id: 'customers', label: isAr ? 'العملاء' : 'Customers', icon: Users, perm: 'customers:read' },
    { id: 'shipping', label: t.admin.shipping, icon: Truck, perm: 'shipping:write' },
    { id: 'messages', label: t.admin.messages, icon: Mail, perm: 'messages:read' },
    { id: 'settings', label: t.admin.settings, icon: Settings, perm: 'settings:write', group: 'settings' },
    { id: 'theme', label: isAr ? 'المظهر والألوان' : 'Theme & Colors', icon: Palette, perm: 'settings:write', group: 'settings' },
    { id: 'fonts', label: isAr ? 'الخطوط' : 'Fonts', icon: Type, perm: 'settings:write', group: 'settings' },
    { id: 'media', label: isAr ? 'مدير الوسائط' : 'Media Manager', icon: ImageIcon, perm: 'media:write', group: 'content' },
    { id: 'pages', label: isAr ? 'الصفحات' : 'Pages', icon: FileText, perm: 'settings:write', group: 'content' },
    { id: 'homepage', label: isAr ? 'الصفحة الرئيسية' : 'Homepage', icon: Home, perm: 'settings:write', group: 'content' },
    { id: 'integrations', label: isAr ? 'التكاملات و API' : 'Integrations & Keys', icon: KeyRound, perm: 'integrations:manage' },
    { id: 'excel', label: isAr ? 'Excel / CSV' : 'Excel / CSV', icon: FileSpreadsheet, perm: 'excel:export' },
    { id: 'backups', label: isAr ? 'النسخ الاحتياطي' : 'Backups', icon: DatabaseBackup, perm: 'backup:manage' },
    { id: 'hosting', label: isAr ? 'الاستضافة والتحويل' : 'Hosting & Failover', icon: Server, perm: 'settings:write' },
    { id: 'staff', label: t.admin.staff, icon: Users, perm: 'staff:manage' },
    { id: 'audit', label: t.admin.audit, icon: ScrollText, perm: 'audit:read' },
  ];
  const navItems = allNavItems.filter((item) => hasPermission(item.perm));

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      {adminUser.mustRotatePassword && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#8B3A2E] bg-[#FBF1EF] px-4 py-3 text-xs text-[#8B3A2E]">
          <span>
            {isAr
              ? 'مطلوب أمنياً: يجب تغيير كلمة المرور الافتراضية لحسابك فوراً.'
              : 'Security requirement: You must rotate your initial password immediately.'}
          </span>
          <button
            type="button"
            onClick={() => setSecurityModalOpen(true)}
            className="rounded bg-[#8B3A2E] px-3 py-1.5 font-semibold text-[#FFFFFF]"
          >
            {isAr ? 'تغيير كلمة المرور' : 'Change Password'}
          </button>
        </div>
      )}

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
            {adminUser.fullName || adminUser.username} (@{adminUser.username}) · {adminUser.roles.join(', ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSecurityModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE6]"
          >
            <UserCircle2 className="h-3.5 w-3.5" />
            <span>{isAr ? 'أمان الحساب' : 'Account Security'}</span>
          </button>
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
          {navItems.map((item, idx) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const prevGroup = idx > 0 ? (navItems[idx - 1] as { group?: string }).group : undefined;
            const currGroup = (item as { group?: string }).group;
            const showGroupHeading = currGroup && currGroup !== prevGroup;
            return (
              <div key={item.id} className={showGroupHeading ? 'w-full lg:mt-2' : 'w-auto lg:w-full'}>
                {showGroupHeading && (
                  <p className="hidden px-3.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8A8275] lg:block">
                    {currGroup === 'settings'
                      ? isAr
                        ? 'الإعدادات'
                        : 'Settings'
                      : isAr
                      ? 'المحتوى'
                      : 'Content'}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    const clean = path.replace(/\/+$/, '');
                    if (item.id === 'theme') {
                      navigate('/admin/theme');
                    } else if (item.id === 'fonts') {
                      navigate('/admin/fonts');
                    } else if (item.id === 'media') {
                      navigate('/admin/media');
                    } else if (item.id === 'pages') {
                      setPagesEditTarget(null);
                      navigate('/admin/pages');
                    } else if (item.id === 'homepage') {
                      navigate('/admin/homepage');
                    } else if (
                      clean === '/admin/theme' ||
                      clean === '/admin/fonts' ||
                      clean === '/admin/media' ||
                      clean === '/admin/homepage' ||
                      clean === '/admin/pages' ||
                      clean.startsWith('/admin/pages/')
                    ) {
                      navigate('/admin');
                    }
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3.5 py-2.5 text-start text-xs font-medium transition-colors ${
                    active ? 'bg-[#141412] text-[#FFFFFF]' : 'text-[#4A4640] hover:bg-[#EFECE6]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              </div>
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

              <AdminDashboardCharts locale={locale} />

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
                            <AutoCarousel
                              images={getProductImages(p)}
                              interval={3000}
                              alt={locale === 'ar' ? p.name_ar : p.name_en}
                              className="h-9 w-12 shrink-0 rounded bg-[#EFECE6]"
                              imgClassName="object-cover"
                            />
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
                                onClick={() => setVariantModalProduct(p)}
                                className="inline-flex items-center gap-1 rounded border border-[#D8C9AB] bg-[#FBF8F1] px-2.5 py-1 text-[#5C4C2E] hover:bg-[#F3EBD8]"
                                title={isAr ? 'الخيارات والصور' : 'Variants & Images'}
                              >
                                <Layers className="h-3 w-3" />
                                <span>{isAr ? 'خيارات' : 'Variants'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="rounded border border-[#E2DDD5] px-2.5 py-1 hover:bg-[#EFECE6]"
                              >
                                {isAr ? 'تعديل' : 'Edit'}
                              </button>
                              {confirmDeleteProdId === p.id ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await api.adminDeleteProduct(p.id, csrfToken);
                                      setConfirmDeleteProdId(null);
                                      toast(isAr ? 'تم حذف المنتج.' : 'Product deleted.', 'success');
                                      await loadTabData('products');
                                    } catch (err) {
                                      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
                                    }
                                  }}
                                  className="rounded bg-[#8B3A2E] px-2 py-1 text-[#FFFFFF]"
                                >
                                  {isAr ? 'تأكيد' : 'Confirm'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteProdId(p.id)}
                                  className="rounded border border-[#E2DDD5] px-2 py-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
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
                                try {
                                  await api.adminUpdateBrand(b.id, { ...b, show_in_marquee: e.target.checked }, csrfToken);
                                  await loadTabData('brands');
                                  await refreshCatalogMeta();
                                } catch (err) {
                                  toast(err instanceof Error ? err.message : 'Update failed', 'error');
                                }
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
                                try {
                                  await api.adminUpdateBrand(b.id, { ...b, is_active: e.target.checked }, csrfToken);
                                  await loadTabData('brands');
                                  await refreshCatalogMeta();
                                } catch (err) {
                                  toast(err instanceof Error ? err.message : 'Update failed', 'error');
                                }
                              }}
                              className="accent-[#141412]"
                            />
                          </td>
                          <td className="px-4 py-3 text-end">
                            {isEissa ? (
                              <span className="text-[11px] font-semibold text-[#8D7242]">Locked #1</span>
                            ) : (
                              hasPermission('brands:write') &&
                              (b.product_count ?? 0) === 0 &&
                              (confirmDeleteBrandId === b.id ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await api.adminDeleteBrand(b.id, csrfToken);
                                      setConfirmDeleteBrandId(null);
                                      toast(isAr ? 'تم حذف الماركة.' : 'Brand deleted.', 'success');
                                      await loadTabData('brands');
                                      await refreshCatalogMeta();
                                    } catch (err) {
                                      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
                                    }
                                  }}
                                  className="rounded bg-[#8B3A2E] px-2 py-1 text-[11px] text-[#FFFFFF]"
                                >
                                  {isAr ? 'تأكيد' : 'Confirm'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBrandId(b.id)}
                                  className="text-[#8B3A2E] hover:underline"
                                >
                                  {t.admin.delete}
                                </button>
                              ))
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
                    try {
                      const payload = {
                        name_en: newCat.name_en,
                        name_ar: newCat.name_ar,
                        description_en: newCat.description_en,
                        description_ar: newCat.description_ar,
                        display_order: Math.max(1, parseInt(newCat.display_order, 10) || 10),
                        parent_id: newCat.parent_id ? parseInt(newCat.parent_id, 10) : null,
                        is_active: true,
                      };
                      if (editingCat) {
                        await api.adminUpdateCategory(editingCat.id, payload, csrfToken);
                        toast(isAr ? 'تم تحديث القسم.' : 'Category updated.', 'success');
                      } else {
                        await api.adminCreateCategory(payload, csrfToken);
                        toast(isAr ? 'تم إضافة القسم.' : 'Category created.', 'success');
                      }
                      setEditingCat(null);
                      setNewCat({ name_en: '', name_ar: '', description_en: '', description_ar: '', display_order: '10', parent_id: '' });
                      await loadTabData('categories');
                      await refreshCatalogMeta();
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Save failed', 'error');
                    }
                  }}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-6"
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
                  <select
                    value={newCat.parent_id}
                    onChange={(e) => setNewCat({ ...newCat, parent_id: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                  >
                    <option value="">{isAr ? 'قسم رئيسي' : 'Top-level'}</option>
                    {categories
                      .filter((c) => c.id !== editingCat?.id)
                      .map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {isAr ? c.name_ar : c.name_en}
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    placeholder="Order"
                    value={newCat.display_order}
                    onChange={(e) => setNewCat({ ...newCat, display_order: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs tabular-nums"
                  />
                  <input
                    placeholder="Description (EN)"
                    value={newCat.description_en}
                    onChange={(e) => setNewCat({ ...newCat, description_en: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs sm:col-span-3"
                  />
                  <input
                    placeholder="الوصف (AR)"
                    value={newCat.description_ar}
                    onChange={(e) => setNewCat({ ...newCat, description_ar: e.target.value })}
                    className="rounded border border-[#E2DDD5] px-3 py-2 text-xs sm:col-span-3"
                  />
                  <button type="submit" className="rounded bg-[#141412] px-4 py-2 text-xs font-medium text-[#FFFFFF]">
                    {editingCat ? (isAr ? 'تحديث' : 'Update') : t.admin.addCategory}
                  </button>
                  {editingCat && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCat(null);
                        setNewCat({ name_en: '', name_ar: '', description_en: '', description_ar: '', display_order: '10', parent_id: '' });
                      }}
                      className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                    >
                      {t.admin.cancel}
                    </button>
                  )}
                </form>
              )}
              <div className="overflow-x-auto rounded-xl border border-[#E2DDD5] bg-[#FFFFFF]">
                <table className="w-full text-xs">
                  <thead className="border-b border-[#E2DDD5] bg-[#F7F5F2] text-[#5E5952]">
                    <tr>
                      <th className="px-4 py-3 text-start">Order</th>
                      <th className="px-4 py-3 text-start">Slug</th>
                      <th className="px-4 py-3 text-start">EN</th>
                      <th className="px-4 py-3 text-start">AR</th>
                      <th className="px-4 py-3 text-end">Products</th>
                      <th className="px-4 py-3 text-end">{t.admin.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {categories.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-3 tabular-nums">{c.display_order}</td>
                        <td className="px-4 py-3 font-mono">{c.slug}</td>
                        <td className="px-4 py-3 font-medium">{c.name_en}</td>
                        <td className="px-4 py-3">{c.name_ar}</td>
                        <td className="px-4 py-3 text-end tabular-nums">{c.product_count ?? 0}</td>
                        <td className="px-4 py-3 text-end">
                          {hasPermission('categories:write') && (
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCat(c);
                                  setNewCat({
                                    name_en: c.name_en,
                                    name_ar: c.name_ar,
                                    description_en: c.description_en || '',
                                    description_ar: c.description_ar || '',
                                    display_order: String(c.display_order || 10),
                                    parent_id: c.parent_id ? String(c.parent_id) : '',
                                  });
                                }}
                                className="rounded border border-[#E2DDD5] px-2.5 py-1 hover:bg-[#EFECE6]"
                              >
                                {isAr ? 'تعديل' : 'Edit'}
                              </button>
                              {confirmDeleteCatId === c.id ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await api.adminDeleteCategory(c.id, csrfToken);
                                      setConfirmDeleteCatId(null);
                                      toast(isAr ? 'تم حذف القسم.' : 'Category deleted.', 'success');
                                      await loadTabData('categories');
                                      await refreshCatalogMeta();
                                    } catch (err) {
                                      toast(err instanceof Error ? err.message : 'Delete failed', 'error');
                                    }
                                  }}
                                  className="rounded bg-[#8B3A2E] px-2 py-1 text-[#FFFFFF]"
                                >
                                  {isAr ? 'تأكيد' : 'Confirm'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCatId(c.id)}
                                  className="rounded border border-[#E2DDD5] p-1 text-[#8B3A2E] hover:bg-[#FBF1EF]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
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

          {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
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
                {hasPermission('excel:export') && (
                  <a
                    href={api.adminExcelExportUrl('orders', 'csv')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs font-medium hover:bg-[#EFECE6]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
                  </a>
                )}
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
                          {o.address && (o.address.city || o.address.address) && (
                            <p className="mt-0.5 text-[11px] text-[#7D766D]">
                              {[o.address.city, o.address.address, o.address.postalCode].filter(Boolean).join(', ')}
                            </p>
                          )}
                          {o.notes && (
                            <p className="mt-0.5 text-[11px] italic text-[#5E5952]">Note: {o.notes}</p>
                          )}
                          <p className="mt-1 flex flex-wrap items-center gap-2 font-semibold tabular-nums text-[#141412]">
                            <span>
                              {formatEGP(o.total_piastres ?? 0, locale)} (
                              {o.payment_method === 'wallet'
                                ? isAr
                                  ? 'محفظة إلكترونية'
                                  : 'Mobile Wallet'
                                : o.payment_method}
                              )
                            </span>
                            {o.payment_method === 'wallet' && (o.walletTransferred || o.payment_status === 'paid') && (
                              <span className="rounded-full bg-[#EAF5EE] px-2 py-0.5 text-[11px] font-semibold text-[#1E6B3B]">
                                {o.payment_status === 'paid'
                                  ? isAr
                                    ? 'تم التحويل (مؤكد)'
                                    : 'Transferred (Verified)'
                                  : isAr
                                  ? 'تم التحويل'
                                  : 'Transferred'}
                              </span>
                            )}
                            {o.payment_method === 'wallet' && o.walletReference && (
                              <span dir="ltr" className="font-mono text-[11px] font-normal text-[#5E5952]">
                                Ref: {o.walletReference}
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {hasPermission('orders:write') && o.id && (
                            <>
                              <select
                                aria-label="Order status"
                                value={o.status}
                                onChange={async (e) => {
                                  try {
                                    await api.adminUpdateOrderStatus(o.id!, { status: e.target.value }, csrfToken);
                                    toast(isAr ? 'تم تحديث حالة الطلب.' : 'Order status updated.', 'success');
                                    await loadTabData('orders');
                                  } catch (err) {
                                    toast(err instanceof Error ? err.message : 'Update failed', 'error');
                                  }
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
                                  try {
                                    await api.adminUpdateOrderStatus(o.id!, { payment_status: e.target.value }, csrfToken);
                                    toast(isAr ? 'تم تحديث حالة الدفع.' : 'Payment status updated.', 'success');
                                    await loadTabData('orders');
                                  } catch (err) {
                                    toast(err instanceof Error ? err.message : 'Update failed', 'error');
                                  }
                                }}
                                className="rounded border border-[#E2DDD5] px-2.5 py-1.5"
                              >
                                {PAYMENT_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {o.payment_method === 'wallet'
                                      ? s === 'paid'
                                        ? isAr
                                          ? 'تم التحويل (مؤكد)'
                                          : 'Pay: Transferred (Paid)'
                                        : s === 'manual_review'
                                        ? isAr
                                          ? 'تم التحويل - قيد المراجعة'
                                          : 'Pay: Transferred (Review)'
                                        : s === 'pending'
                                        ? isAr
                                          ? 'بانتظار التحويل'
                                          : 'Pay: Awaiting Transfer'
                                        : `Pay: ${s}`
                                      : `Pay: ${s}`}
                                  </option>
                                ))}
                              </select>
                              <select
                                aria-label="Rx status"
                                value={String(o.prescription_status || 'not_required')}
                                onChange={async (e) => {
                                  try {
                                    await api.adminUpdateOrderStatus(
                                      o.id!,
                                      { prescription_status: e.target.value },
                                      csrfToken
                                    );
                                    toast(isAr ? 'تم تحديث حالة الوصفة.' : 'Rx status updated.', 'success');
                                    await loadTabData('orders');
                                  } catch (err) {
                                    toast(err instanceof Error ? err.message : 'Update failed', 'error');
                                  }
                                }}
                                className="rounded border border-[#E2DDD5] px-2.5 py-1.5"
                              >
                                {RX_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    Rx: {s}
                                  </option>
                                ))}
                              </select>
                            </>
                          )}
                          {o.id && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.adminGetOrderHistory(o.id!);
                                  setOrderHistoryModal({ orderNumber: String(o.order_number || o.id), history: res.history });
                                } catch (err) {
                                  toast(err instanceof Error ? err.message : 'Failed to load history', 'error');
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#E2DDD5] px-2.5 py-1.5 hover:bg-[#EFECE6]"
                            >
                              <History className="h-3.5 w-3.5" />
                              <span>{isAr ? 'السجل' : 'History'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1 rounded border border-[#E2DDD5] px-2.5 py-1.5 hover:bg-[#EFECE6]"
                            title={isAr ? 'طباعة' : 'Print'}
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {o.items && o.items.length > 0 && (
                        <ul className="mt-3 divide-y divide-[#EFECE6] rounded border border-[#EFECE6] bg-[#F7F5F2] px-3 py-1 text-[11px]">
                          {o.items.map((it, idx) => (
                            <li key={idx} className="flex justify-between py-1.5">
                              <span>
                                {isAr ? it.product_name_ar || it.nameAr : it.product_name_en || it.nameEn} × {it.quantity}
                                {(it.variant_label || it.variantLabel) ? ` (${it.variant_label || it.variantLabel})` : ''}
                              </span>
                              <span className="tabular-nums font-medium">
                                {formatEGP(it.line_total_piastres ?? it.lineTotalPiastres ?? 0, locale)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {hasPermission('payments:write') && o.id && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <input
                            value={payRefDrafts[o.id] || ''}
                            onChange={(e) => setPayRefDrafts((p) => ({ ...p, [o.id!]: e.target.value }))}
                            placeholder={isAr ? 'مرجع التحويل / الدفع الخارجي' : 'External Payment Reference'}
                            className="rounded border border-[#E2DDD5] bg-[#F7F5F2] px-2.5 py-1 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await api.adminUpdatePayment(
                                  o.id!,
                                  { external_reference: payRefDrafts[o.id!] || '' },
                                  csrfToken
                                );
                                toast(isAr ? 'تم حفظ مرجع الدفع.' : 'Payment reference saved.', 'success');
                              } catch (err) {
                                toast(err instanceof Error ? err.message : 'Save failed', 'error');
                              }
                            }}
                            className="rounded border border-[#141412] px-2.5 py-1 text-[11px] font-medium"
                          >
                            {isAr ? 'حفظ المرجع' : 'Save Ref'}
                          </button>
                        </div>
                      )}

                      {rxObj && hasPermission('orders:read_rx') && (
                        <div className="mt-3 rounded border border-[#D8C9AB] bg-[#FBF8F1] p-3 text-[11px] text-[#5C4C2E]">
                          <p className="mb-1.5 font-semibold">{isAr ? 'بيانات كشف النظارة (وصول مقيد)' : 'Rx Data (Restricted Access)'}</p>
                          <PrescriptionSummary
                            rx={rxObj as Partial<PrescriptionRecord> & Record<string, unknown>}
                            locale={locale}
                          />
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
                                    try {
                                      const res = await api.adminIssueRxLink(rxUploadId, csrfToken);
                                      setRxLinkMap((prev) => ({ ...prev, [rxUploadId]: res.url }));
                                    } catch (err) {
                                      toast(err instanceof Error ? err.message : 'Failed to issue link', 'error');
                                    }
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
              <div className="flex flex-wrap items-center gap-3">
                <input
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  placeholder={isAr ? 'بحث في المخزون...' : 'Filter inventory...'}
                  className="rounded-md border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 text-xs"
                />
                <label className="flex items-center gap-2 text-xs text-[#4A4640]">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(e) => setLowStockOnly(e.target.checked)}
                    className="accent-[#141412]"
                  />
                  <span>{isAr ? 'مخزون منخفض فقط (≤ 5)' : 'Low stock only (≤ 5)'}</span>
                </label>
              </div>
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
                    {products
                      .filter((p) => {
                        if (lowStockOnly && p.stock > 5) return false;
                        if (!inventorySearch.trim()) return true;
                        const q = inventorySearch.toLowerCase();
                        return p.name_en.toLowerCase().includes(q) || p.name_ar.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
                      })
                      .map((p) => {
                        const entry = stockDelta[p.id] || { delta: '', reason: '' };
                        return (
                          <tr key={p.id}>
                            <td className="px-4 py-2.5 font-medium">
                              {locale === 'ar' ? p.name_ar : p.name_en}
                              {p.sku && <span className="ms-2 font-mono text-[10px] text-[#7D766D]">{p.sku}</span>}
                            </td>
                            <td className={`px-4 py-2.5 text-end tabular-nums font-semibold ${p.stock <= 5 ? 'text-[#8B3A2E]' : ''}`}>
                              {p.stock}
                            </td>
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
                                  try {
                                    await api.adminAdjustStock(
                                      { productId: p.id, delta: d, reason: entry.reason || 'Manual adjustment' },
                                      csrfToken
                                    );
                                    setStockDelta((prev) => ({ ...prev, [p.id]: { delta: '', reason: '' } }));
                                    toast(isAr ? 'تم تعديل المخزون.' : 'Stock adjusted.', 'success');
                                    await loadTabData('inventory');
                                  } catch (err) {
                                    toast(err instanceof Error ? err.message : 'Stock adjustment failed', 'error');
                                  }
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

          {activeTab === 'prescriptions' && hasPermission('orders:read_rx') && (
            <PrescriptionsManager
              locale={locale}
              csrfToken={csrfToken}
              canEdit={hasPermission('orders:write')}
              canManageOtpSettings={hasPermission('settings:write')}
              toast={panelToast}
            />
          )}

          {activeTab === 'promotions' && hasPermission('promotions:write') && (
            <AdminPromotionsPanel locale={locale} csrfToken={csrfToken} toast={panelToast} />
          )}

          {activeTab === 'customers' && hasPermission('customers:read') && (
            <AdminCustomersPanel
              locale={locale}
              csrfToken={csrfToken}
              canManageNewsletter={hasPermission('newsletter:manage')}
              toast={panelToast}
            />
          )}

          {activeTab === 'theme' && hasPermission('settings:write') && (
            <ThemeSettings
              locale={locale}
              csrfToken={csrfToken}
              toast={panelToast}
              storeInfo={adminSettings.store_info}
              onBrandingSaved={refreshSettings}
            />
          )}

          {activeTab === 'fonts' && hasPermission('settings:write') && (
            <FontSettings locale={locale} csrfToken={csrfToken} onToast={toast} />
          )}

          {activeTab === 'media' && hasPermission('media:write') && (
            <MediaManager locale={locale} csrfToken={csrfToken} onToast={toast} />
          )}

          {activeTab === 'pages' && hasPermission('settings:write') && (
            <PagesManager
              locale={locale}
              csrfToken={csrfToken}
              onToast={toast}
              onChanged={refreshNavPages}
              initialEditId={pagesEditTarget}
              onRouteChange={(subpath) => navigate(subpath)}
            />
          )}

          {activeTab === 'homepage' && hasPermission('settings:write') && (
            <HomepageSettings locale={locale} csrfToken={csrfToken} onToast={toast} />
          )}

          {activeTab === 'integrations' && hasPermission('integrations:manage') && (
            <AdminIntegrationsPanel locale={locale} csrfToken={csrfToken} toast={panelToast} />
          )}

          {activeTab === 'excel' && hasPermission('excel:export') && (
            <AdminExcelPanel
              locale={locale}
              csrfToken={csrfToken}
              canImport={hasPermission('excel:import')}
              toast={panelToast}
            />
          )}

          {activeTab === 'backups' && hasPermission('backup:manage') && (
            <AdminBackupPanel
              locale={locale}
              csrfToken={csrfToken}
              isOwner={adminUser.roles.includes('owner')}
              toast={panelToast}
            />
          )}

          {activeTab === 'hosting' && hasPermission('settings:write') && (
            <AdminHostingPanel locale={locale} csrfToken={csrfToken} toast={panelToast} />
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
                title={isAr ? 'بيانات المتجر والشعار (Store Info)' : 'Store Info & Branding'}
                data={(adminSettings.store_info || {}) as Record<string, unknown>}
                fields={[
                  'storeNameEn',
                  'storeNameAr',
                  'taglineEn',
                  'taglineAr',
                  'addressEn',
                  'addressAr',
                  'logoUrl',
                  'faviconUrl',
                ]}
                onSave={(val) => handleSaveSettingKey('store_info', val)}
              />
              <SettingsEditor
                title="Contact & Social Links"
                data={(adminSettings.contact_social || {}) as Record<string, unknown>}
                fields={['email', 'phone', 'whatsapp', 'instagram', 'facebook', 'hoursEn', 'hoursAr']}
                onSave={(val) => handleSaveSettingKey('contact_social', val)}
              />
              <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 text-xs space-y-3">
                <h2 className="font-display text-xl text-[#141412]">
                  {isAr ? 'تفعيل طرق الدفع' : 'Payment Method Toggles'}
                </h2>
                <div className="flex flex-wrap gap-6">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={adminSettings.payment_config?.codEnabled !== false}
                      onChange={async (e) => {
                        const next = { ...adminSettings.payment_config, codEnabled: e.target.checked };
                        setAdminSettings((s) => ({ ...s, payment_config: next }));
                        await handleSaveSettingKey('payment_config', next as Record<string, unknown>);
                      }}
                      className="accent-[#141412]"
                    />
                    <span>{isAr ? 'الدفع عند الاستلام (COD)' : 'Cash on Delivery (COD)'}</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={adminSettings.payment_config?.walletEnabled !== false}
                      onChange={async (e) => {
                        const next = { ...adminSettings.payment_config, walletEnabled: e.target.checked };
                        setAdminSettings((s) => ({ ...s, payment_config: next }));
                        await handleSaveSettingKey('payment_config', next as Record<string, unknown>);
                      }}
                      className="accent-[#141412]"
                    />
                    <span>{isAr ? 'المحفظة الإلكترونية (01287556215)' : 'Mobile Wallet (01287556215)'}</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={adminSettings.payment_config?.bankTransferEnabled !== false}
                      onChange={async (e) => {
                        const next = { ...adminSettings.payment_config, bankTransferEnabled: e.target.checked };
                        setAdminSettings((s) => ({ ...s, payment_config: next }));
                        await handleSaveSettingKey('payment_config', next as Record<string, unknown>);
                      }}
                      className="accent-[#141412]"
                    />
                    <span>{isAr ? 'التحويل البنكي' : 'Bank Transfer'}</span>
                  </label>
                </div>
              </div>
              <SettingsEditor
                title={isAr ? 'إعدادات المحفظة والتحويل البنكي' : 'Wallet & Bank Transfer Instructions'}
                data={{
                  walletNumber: '01287556215',
                  ...(adminSettings.payment_config || {}),
                } as Record<string, unknown>}
                fields={[
                  'walletNumber',
                  'walletInstructionsAr',
                  'walletInstructionsEn',
                  'bankName',
                  'accountName',
                  'iban',
                  'instructionsEn',
                  'instructionsAr',
                ]}
                onSave={(val) =>
                  handleSaveSettingKey('payment_config', {
                    codEnabled: adminSettings.payment_config?.codEnabled !== false,
                    walletEnabled: adminSettings.payment_config?.walletEnabled !== false,
                    bankTransferEnabled: adminSettings.payment_config?.bankTransferEnabled !== false,
                    paymobEnabled: Boolean(adminSettings.payment_config?.paymobEnabled),
                    ...val,
                  })
                }
              />
              <div className="rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-5 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={adminSettings.homepage_banner?.enabled !== false}
                    onChange={async (e) => {
                      const next = { ...adminSettings.homepage_banner, enabled: e.target.checked };
                      setAdminSettings((s) => ({ ...s, homepage_banner: next }));
                      await handleSaveSettingKey('homepage_banner', next as Record<string, unknown>);
                    }}
                    className="accent-[#141412]"
                  />
                  <span className="font-medium">{isAr ? 'إظهار شريط الإعلانات العلوي' : 'Show Homepage Announcement Banner'}</span>
                </label>
              </div>
              <SettingsEditor
                title="Homepage Announcement Banner"
                data={(adminSettings.homepage_banner || {}) as Record<string, unknown>}
                fields={['textEn', 'textAr']}
                onSave={(val) =>
                  handleSaveSettingKey('homepage_banner', {
                    enabled: adminSettings.homepage_banner?.enabled !== false,
                    ...val,
                  })
                }
              />
              <SettingsEditor
                title={isAr ? 'إعدادات العملة (Currency Config)' : 'Currency Configuration'}
                data={(adminSettings.currency_config || { base: 'EGP' }) as Record<string, unknown>}
                fields={[
                  'base',
                  'indicativeUsdRate',
                  'indicativeEurRate',
                  'indicativeSarRate',
                  'disclaimerEn',
                  'disclaimerAr',
                ]}
                onSave={(val) =>
                  handleSaveSettingKey('currency_config', {
                    ...adminSettings.currency_config,
                    ...val,
                    indicativeUsdRate: Number(val.indicativeUsdRate) || adminSettings.currency_config?.indicativeUsdRate || 0.02,
                    indicativeEurRate: Number(val.indicativeEurRate) || adminSettings.currency_config?.indicativeEurRate || 0.019,
                    indicativeSarRate: Number(val.indicativeSarRate) || adminSettings.currency_config?.indicativeSarRate || 0.075,
                  })
                }
              />
              <SettingsEditor
                title={isAr ? 'إعدادات النطاق (Domain Config)' : 'Domain Configuration'}
                data={(adminSettings.domain_config || {}) as Record<string, unknown>}
                fields={['primaryUrl', 'apiBaseUrl']}
                onSave={(val) =>
                  handleSaveSettingKey('domain_config', {
                    ...adminSettings.domain_config,
                    ...val,
                  })
                }
              />
            </div>
          )}

          {activeTab === 'staff' && (
            <div className="space-y-5">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.adminCreateStaff(
                      {
                        username: newStaff.username.trim(),
                        email: newStaff.email.trim() || undefined,
                        fullName: newStaff.fullName.trim(),
                        password: newStaff.password,
                        role: newStaff.role,
                      },
                      csrfToken
                    );
                    setNewStaff({ username: '', email: '', fullName: '', password: '', role: 'catalog_staff' });
                    toast(isAr ? 'تم إنشاء حساب الموظف.' : 'Staff member created.', 'success');
                    loadTabData('staff');
                  } catch (err) {
                    toast(err instanceof Error ? err.message : 'Failed', 'error');
                  }
                }}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2DDD5] bg-[#FFFFFF] p-4 sm:grid-cols-6"
              >
                <input
                  required
                  placeholder={isAr ? 'اسم المستخدم' : 'Username'}
                  value={newStaff.username}
                  onChange={(e) => setNewStaff({ ...newStaff, username: e.target.value })}
                  className="rounded border border-[#E2DDD5] px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  placeholder={isAr ? 'البريد (اختياري)' : 'Email (optional)'}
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
                      <th className="px-4 py-3 text-start">Username / Email</th>
                      <th className="px-4 py-3 text-start">Role</th>
                      <th className="px-4 py-3 text-end">Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {staffList.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3 font-medium">{s.fullName || s.username}</td>
                        <td className="px-4 py-3 text-[#5E5952]">
                          @{s.username}{s.email ? ` · ${s.email}` : ''}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            disabled={s.id === adminUser.id}
                            value={s.roles[0] || 'support_staff'}
                            onChange={async (e) => {
                              try {
                                await api.adminUpdateStaff(s.id, { role: e.target.value }, csrfToken);
                                toast(isAr ? 'تم تحديث الصلاحية.' : 'Role updated.', 'success');
                                await loadTabData('staff');
                              } catch (err) {
                                toast(err instanceof Error ? err.message : 'Update failed', 'error');
                              }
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
                              try {
                                await api.adminUpdateStaff(s.id, { isActive: e.target.checked }, csrfToken);
                                await loadTabData('staff');
                              } catch (err) {
                                toast(err instanceof Error ? err.message : 'Update failed', 'error');
                              }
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
                {hasPermission('media:write') && (
                  <button
                    type="button"
                    onClick={() => setProductMediaPickerOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded border border-[#8D7242] bg-[#FFFFFF] px-3 py-2 font-medium text-[#8D7242] hover:bg-[#FAF7F0]"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>{isAr ? 'اختر من المكتبة' : 'Choose from Media'}</span>
                  </button>
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#141412] bg-[#FFFFFF] px-3 py-2 font-medium hover:bg-[#EFECE6]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingPhoto ? '...' : t.admin.uploadImage}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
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
              <input
                placeholder="SKU (e.g. EA-SUN-001)"
                value={pForm.sku}
                onChange={(e) => setPForm({ ...pForm, sku: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 font-mono"
              />
              <input
                type="text"
                placeholder="Cost Price (EGP)"
                value={pForm.cost_egp}
                onChange={(e) => setPForm({ ...pForm, cost_egp: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2 tabular-nums"
              />
              <select
                value={pForm.gender}
                onChange={(e) => setPForm({ ...pForm, gender: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              >
                <option value="unisex">unisex</option>
                <option value="men">men</option>
                <option value="women">women</option>
              </select>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={pForm.is_featured} onChange={(e) => setPForm({ ...pForm, is_featured: e.target.checked })} className="accent-[#141412]" />
                  <span>Featured</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={pForm.is_new} onChange={(e) => setPForm({ ...pForm, is_new: e.target.checked })} className="accent-[#141412]" />
                  <span>New</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={pForm.is_bestseller} onChange={(e) => setPForm({ ...pForm, is_bestseller: e.target.checked })} className="accent-[#141412]" />
                  <span>Bestseller</span>
                </label>
              </div>
              <input
                placeholder="SEO Title (EN)"
                value={pForm.seo_title_en}
                onChange={(e) => setPForm({ ...pForm, seo_title_en: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              />
              <input
                placeholder="عنوان SEO (AR)"
                value={pForm.seo_title_ar}
                onChange={(e) => setPForm({ ...pForm, seo_title_ar: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              />
              <input
                placeholder="SEO Description (EN)"
                value={pForm.seo_description_en}
                onChange={(e) => setPForm({ ...pForm, seo_description_en: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
              />
              <input
                placeholder="وصف SEO (AR)"
                value={pForm.seo_description_ar}
                onChange={(e) => setPForm({ ...pForm, seo_description_ar: e.target.value })}
                className="rounded border border-[#E2DDD5] bg-[#FFFFFF] px-3 py-2"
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

      {/* Variants & Images Modal */}
      {variantModalProduct && (
        <AdminVariantsModal
          product={variantModalProduct}
          locale={locale}
          csrfToken={csrfToken}
          onClose={() => setVariantModalProduct(null)}
          onUpdated={() => loadTabData('products')}
          toast={panelToast}
        />
      )}

      <MediaPickerModal
        open={productMediaPickerOpen}
        onClose={() => setProductMediaPickerOpen(false)}
        onSelect={(item) => {
          setPForm((prev) => ({ ...prev, image_url: item.url }));
          toast(isAr ? 'تم اختيار الصورة.' : 'Image selected from Media Library.', 'success');
        }}
        csrfToken={csrfToken}
        defaultFolder="products"
        locale={locale}
      />

      {/* Order Status History Modal */}
      {orderHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141412]/50 p-4">
          <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-xl bg-[#FFFFFF] p-6 text-xs">
            <div className="flex items-center justify-between border-b border-[#E2DDD5] pb-3">
              <h3 className="font-display text-xl">
                {isAr ? 'سجل حالة الطلب' : 'Order Status History'}: {orderHistoryModal.orderNumber}
              </h3>
              <button type="button" onClick={() => setOrderHistoryModal(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {orderHistoryModal.history.length === 0 ? (
              <p className="py-6 text-center text-[#7D766D]">{isAr ? 'لا توجد تغييرات مسجلة.' : 'No transitions logged yet.'}</p>
            ) : (
              <ul className="mt-3 divide-y divide-[#EFECE6]">
                {orderHistoryModal.history.map((h) => (
                  <li key={h.id} className="py-2.5">
                    <p className="font-medium text-[#141412]">
                      {h.from_status || '—'} → <span className="text-[#8D7242]">{h.to_status}</span>
                    </p>
                    {h.note && <p className="text-[#5E5952]">{h.note}</p>}
                    <p className="text-[10px] text-[#7D766D]">
                      {h.actor_email} · {h.created_at}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Account Security Modal (Username/Profile + Password Rotation) */}
      {securityModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141412]/50 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-[#F7F5F2] p-6 text-xs space-y-5">
            <div className="flex items-center justify-between border-b border-[#E2DDD5] pb-3">
              <h3 className="font-display text-2xl">{isAr ? 'أمان الحساب' : 'Account Security'}</h3>
              <button type="button" onClick={() => setSecurityModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3 rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4">
              <h4 className="font-semibold text-[#141412]">{isAr ? 'تغيير كلمة المرور' : 'Change Password'}</h4>
              <input
                required
                type="password"
                autoComplete="current-password"
                placeholder={isAr ? 'كلمة المرور الحالية' : 'Current Password'}
                value={secCurrentPw}
                onChange={(e) => setSecCurrentPw(e.target.value)}
                className="w-full rounded border border-[#E2DDD5] px-3 py-2"
              />
              <input
                required
                type="password"
                minLength={10}
                autoComplete="new-password"
                placeholder={isAr ? 'كلمة المرور الجديدة (10+ أحرف)' : 'New Password (10+ chars)'}
                value={secNewPw}
                onChange={(e) => setSecNewPw(e.target.value)}
                className="w-full rounded border border-[#E2DDD5] px-3 py-2"
              />
              <button type="submit" disabled={secBusy} className="w-full rounded bg-[#141412] py-2 font-medium text-[#FFFFFF] disabled:opacity-50">
                {isAr ? 'تحديث كلمة المرور وإلغاء الجلسات السابقة' : 'Rotate Password & Revoke Old Sessions'}
              </button>
            </form>

            <form onSubmit={handleUpdateProfile} className="space-y-3 rounded-lg border border-[#E2DDD5] bg-[#FFFFFF] p-4">
              <h4 className="font-semibold text-[#141412]">{isAr ? 'تحديث اسم المستخدم والبيانات' : 'Update Username & Profile'}</h4>
              <input
                required
                placeholder={isAr ? 'اسم المستخدم' : 'Username'}
                value={secUsername}
                onChange={(e) => setSecUsername(e.target.value)}
                className="w-full rounded border border-[#E2DDD5] px-3 py-2"
              />
              <input
                placeholder={isAr ? 'الاسم الكامل' : 'Full Name'}
                value={secFullName}
                onChange={(e) => setSecFullName(e.target.value)}
                className="w-full rounded border border-[#E2DDD5] px-3 py-2"
              />
              <input
                type="email"
                placeholder={isAr ? 'البريد الإلكتروني (اختياري)' : 'Email (optional)'}
                value={secEmail}
                onChange={(e) => setSecEmail(e.target.value)}
                className="w-full rounded border border-[#E2DDD5] px-3 py-2"
              />
              <button type="submit" disabled={secBusy} className="w-full rounded border border-[#141412] py-2 font-medium text-[#141412] hover:bg-[#EFECE6] disabled:opacity-50">
                {isAr ? 'حفظ البيانات' : 'Save Profile'}
              </button>
            </form>

            <Admin2faPanel locale={locale} csrfToken={csrfToken} toast={panelToast} />
          </div>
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
