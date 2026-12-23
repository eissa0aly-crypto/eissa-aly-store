-- Additive idempotent migration:
-- 1. Guarantee all 28 RBAC permissions exist by code (independent of integer ID order).
--    Fixes databases where 0002_enterprise_upgrade.sql ran before seed.sql and claimed IDs 1..9,
--    causing seed.sql's INSERT OR IGNORE (with explicit IDs) to drop core permissions.
-- 2. Grant ALL permissions to the 'owner' role in both role_permissions and extended_role_permissions.
-- 3. Backfill standard role permission sets using permission codes.
-- 4. Seed default store_info branding config if absent.

INSERT OR IGNORE INTO permissions (code, description) VALUES
('dashboard:read', 'View admin overview KPIs'),
('products:read', 'List and inspect products'),
('products:write', 'Create, update, and delete products/variants'),
('brands:write', 'Create, update, reorder, and delete brands'),
('categories:write', 'Create, update, and delete categories'),
('inventory:write', 'Adjust stock levels and view inventory movements'),
('media:write', 'Upload and manage product images and R2 media'),
('orders:read', 'List and view orders'),
('orders:write', 'Update order statuses and payment verification'),
('orders:read_rx', 'Access private customer prescription records and files'),
('customers:read', 'View customer contact profiles'),
('customers:write', 'Update customer notes and profile metadata'),
('shipping:write', 'Configure shipping zones, destinations, and rates'),
('promotions:write', 'Create and edit discount promotions'),
('settings:write', 'Manage banners, branding, theme, fonts, pages, homepage, contact/social links, and payment/domain configs'),
('messages:read', 'View customer contact messages'),
('messages:write', 'Update contact inquiry status'),
('staff:manage', 'Create, disable, and assign roles to staff accounts'),
('audit:read', 'Inspect immutable admin audit log'),
('cache:refresh', 'Trigger KV catalog snapshot refresh'),
('integrations:manage', 'Manage encrypted external API keys and test connections'),
('excel:import', 'Import XLSX/CSV spreadsheets into catalog and store data'),
('excel:export', 'Export XLSX/CSV spreadsheets from store data'),
('backup:manage', 'Create, verify, and download store backups'),
('backup:restore', 'Restore store data from verified backups (owner only)'),
('reports:read', 'View financial and sales analytics reports'),
('payments:write', 'Update payment status and external references'),
('newsletter:manage', 'View and manage newsletter subscribers');

-- Ensure owner role exists and holds EVERY permission in both tables
INSERT OR IGNORE INTO roles (name, description_en, description_ar) VALUES
('owner', 'Full system ownership including staff, audit, integrations, and backup restore.', 'ملكية كاملة للنظام تشمل الموظفين وسجل التدقيق والتكاملات واستعادة النسخ الاحتياطية.'),
('manager', 'Manage catalog, orders, inventory, promotions, settings, and exports.', 'إدارة الكتالوج والطلبات والمخزون والكوبونات والإعدادات والتصدير.'),
('catalog_staff', 'Manage products, brands, categories, variants, and media.', 'إدارة المنتجات والماركات والأقسام والمتغيرات والوسائط.'),
('order_staff', 'Manage orders, payment verification, and fulfillment customer details.', 'إدارة الطلبات ومراجعة الدفع وتفاصيل تجهيز الشحنات.'),
('inventory_staff', 'Manage stock levels, variant inventory, low-stock alerts, and movements.', 'إدارة المخزون والمتغيرات وتنبيهات النفاد وسجل الحركات.'),
('support_staff', 'Respond to contact inquiries and perform limited order lookups.', 'الرد على الرسائل واستعلامات الطلبات المحدودة.'),
('accountant', 'View financial reports, orders, payments, customers, and export spreadsheets.', 'عرض التقارير المالية والطلبات والمدفوعات والعملاء والتصدير.');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'owner';

INSERT OR IGNORE INTO extended_role_permissions (role_name, permission_code)
SELECT 'owner', code FROM permissions;

-- Ensure manager has all permissions except owner-exclusive controls
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'manager'
  AND p.code NOT IN ('staff:manage', 'audit:read', 'integrations:manage', 'backup:restore');

INSERT OR IGNORE INTO extended_role_permissions (role_name, permission_code)
SELECT 'manager', code FROM permissions
WHERE code NOT IN ('staff:manage', 'audit:read', 'integrations:manage', 'backup:restore');

-- Ensure catalog_staff core permissions by code
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'dashboard:read', 'products:read', 'products:write', 'brands:write',
  'categories:write', 'media:write', 'inventory:write', 'excel:export', 'cache:refresh'
)
WHERE r.name = 'catalog_staff';

-- Ensure order_staff core permissions by code
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'dashboard:read', 'orders:read', 'orders:write', 'orders:read_rx', 'customers:read', 'payments:write'
)
WHERE r.name = 'order_staff';

-- Ensure inventory_staff core permissions by code
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'dashboard:read', 'products:read', 'inventory:write', 'excel:export', 'cache:refresh'
)
WHERE r.name = 'inventory_staff';

-- Ensure support_staff core permissions by code
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'dashboard:read', 'orders:read', 'messages:read', 'messages:write', 'customers:read', 'newsletter:manage'
)
WHERE r.name = 'support_staff';

-- Ensure accountant core permissions by code
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'dashboard:read', 'reports:read', 'orders:read', 'payments:write', 'customers:read', 'excel:export'
)
WHERE r.name = 'accountant';

-- Seed default store_info branding settings (logo, favicon, bilingual store name/tagline/address)
INSERT OR IGNORE INTO site_settings (key, value_json)
VALUES (
  'store_info',
  '{"storeNameEn":"EISSA ALY","storeNameAr":"عيسي علي","taglineEn":"See Your Style. Define Your Vision.","taglineAr":"شوف ستايلك.. وحدد رؤيتك.","addressEn":"Cairo, Egypt","addressAr":"القاهرة، مصر","logoUrl":"","faviconUrl":""}'
);
