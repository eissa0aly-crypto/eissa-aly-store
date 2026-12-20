-- Migration 0002: Enterprise Upgrade for EISSA ALY (عيسى علي) Optical Platform
-- Strictly ADDITIVE migration: NO DROP TABLE, NO TRUNCATE, NO destructive data changes.
-- Preserves all existing tables, foreign keys, and integer EGP piastres accounting.

PRAGMA foreign_keys = ON;

-- 1. EXTENDED 7-ROLE RBAC (avoids rebuilding/dropping `roles` table)
-- Keeps existing 5 roles in `roles` & `user_roles` intact while supporting:
-- owner, manager, catalog_staff, order_staff, inventory_staff, support_staff, accountant
CREATE TABLE IF NOT EXISTS extended_roles (
  name TEXT PRIMARY KEY CHECK (name IN (
    'owner',
    'manager',
    'catalog_staff',
    'order_staff',
    'inventory_staff',
    'support_staff',
    'accountant'
  )),
  description_en TEXT NOT NULL DEFAULT '',
  description_ar TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS user_extended_roles (
  user_id INTEGER NOT NULL,
  role_name TEXT NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, role_name),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_name) REFERENCES extended_roles(name) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS extended_role_permissions (
  role_name TEXT NOT NULL,
  permission_code TEXT NOT NULL,
  PRIMARY KEY (role_name, permission_code),
  FOREIGN KEY (role_name) REFERENCES extended_roles(name) ON DELETE CASCADE
);

INSERT OR IGNORE INTO extended_roles (name, description_en, description_ar) VALUES
('owner', 'Full system access including staff, integrations, and backup/restore.', 'صلاحيات كاملة تشمل الموظفين والتكاملات والنسخ الاحتياطي.'),
('manager', 'Manage catalog, orders, customers, promotions, shipping, Excel, and reports.', 'إدارة الكتالوج والطلبات والعملاء والكوبونات والشحن وإكسل والتقارير.'),
('catalog_staff', 'Manage products, variants, categories, brands, and media.', 'إدارة المنتجات والمتغيرات والتصنيفات والعلامات والصور.'),
('order_staff', 'Manage orders, fulfillment, and authorized prescription review.', 'إدارة الطلبات والتجهيز ومراجعة الوصفات الطبية.'),
('inventory_staff', 'Manage stock levels, variant inventory, low-stock alerts, and movements.', 'إدارة المخزون والمتغيرات وتنبيهات النفاد وسجل الحركات.'),
('support_staff', 'Respond to contact inquiries and perform limited order lookups.', 'الرد على الرسائل واستعلامات الطلبات المحدودة.'),
('accountant', 'View financial reports, orders, payments, customers, and export spreadsheets.', 'عرض التقارير المالية والطلبات والمدفوعات والعملاء والتصدير.');

INSERT OR IGNORE INTO permissions (code, description) VALUES
('customers:write', 'Update customer notes and profile metadata'),
('integrations:manage', 'Manage encrypted external API keys and test connections'),
('excel:import', 'Import XLSX/CSV spreadsheets into catalog and store data'),
('excel:export', 'Export XLSX/CSV spreadsheets from store data'),
('backup:manage', 'Create, verify, and download store backups'),
('backup:restore', 'Restore store data from verified backups (owner only)'),
('reports:read', 'View financial and sales analytics reports'),
('payments:write', 'Update payment status and external references'),
('newsletter:manage', 'View and manage newsletter subscribers');

-- Seed extended_role_permissions
INSERT OR IGNORE INTO extended_role_permissions (role_name, permission_code)
SELECT 'owner', code FROM permissions;

INSERT OR IGNORE INTO extended_role_permissions (role_name, permission_code)
SELECT 'manager', code FROM permissions
WHERE code NOT IN ('staff:manage', 'audit:read', 'integrations:manage', 'backup:restore');

INSERT OR IGNORE INTO extended_role_permissions (role_name, permission_code) VALUES
('catalog_staff', 'dashboard:read'),
('catalog_staff', 'products:read'),
('catalog_staff', 'products:write'),
('catalog_staff', 'brands:write'),
('catalog_staff', 'categories:write'),
('catalog_staff', 'media:write'),
('catalog_staff', 'inventory:write'),
('catalog_staff', 'excel:export'),
('catalog_staff', 'cache:refresh'),
('order_staff', 'dashboard:read'),
('order_staff', 'orders:read'),
('order_staff', 'orders:write'),
('order_staff', 'orders:read_rx'),
('order_staff', 'customers:read'),
('order_staff', 'payments:write'),
('inventory_staff', 'dashboard:read'),
('inventory_staff', 'products:read'),
('inventory_staff', 'inventory:write'),
('inventory_staff', 'excel:export'),
('inventory_staff', 'cache:refresh'),
('support_staff', 'dashboard:read'),
('support_staff', 'orders:read'),
('support_staff', 'messages:read'),
('support_staff', 'messages:write'),
('support_staff', 'customers:read'),
('support_staff', 'newsletter:manage'),
('accountant', 'dashboard:read'),
('accountant', 'reports:read'),
('accountant', 'orders:read'),
('accountant', 'payments:write'),
('accountant', 'customers:read'),
('accountant', 'excel:export');

-- Also keep legacy role_permissions updated for owner/manager (safe before or after seed.sql)
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.name = 'owner';

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.name = 'manager'
  AND p.code NOT IN ('staff:manage', 'audit:read', 'integrations:manage', 'backup:restore');

-- 2. ENCRYPTED EXTERNAL INTEGRATIONS & API KEYS (AES-256-GCM via MASTER_ENCRYPTION_KEY)
CREATE TABLE IF NOT EXISTS integration_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('ai', 'payment', 'shipping', 'sms', 'email', 'other')),
  is_enabled INTEGER NOT NULL DEFAULT 0,
  ciphertext_b64 TEXT NOT NULL DEFAULT '',
  iv_b64 TEXT NOT NULL DEFAULT '',
  key_hint TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('unconfigured', 'configured', 'connected', 'error', 'disabled')),
  last_test_at TEXT,
  last_test_message TEXT NOT NULL DEFAULT '',
  updated_by_user_id INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Seed default integration provider slots (NO real keys!)
INSERT OR IGNORE INTO integration_settings (provider, display_name, category, is_enabled, status, config_json) VALUES
('groq', 'Groq AI', 'ai', 0, 'unconfigured', '{"model":"llama-3.1-8b-instant","endpoint":"https://api.groq.com/openai/v1/chat/completions"}'),
('gemini', 'Google Gemini AI', 'ai', 0, 'unconfigured', '{"model":"gemini-2.5-flash"}'),
('paymob', 'Paymob Payment Gateway', 'payment', 0, 'unconfigured', '{"integrationId":"","iframeId":"","currency":"EGP"}'),
('shipping_api', 'Shipping Carrier API', 'shipping', 0, 'unconfigured', '{"baseUrl":"","carrierName":""}'),
('sms', 'SMS Notification Provider', 'sms', 0, 'unconfigured', '{"senderId":"","baseUrl":""}'),
('email', 'Email / Transactional Provider', 'email', 0, 'unconfigured', '{"fromAddress":"","baseUrl":""}');

-- 3. EXCEL / CSV IMPORT JOBS LOG
CREATE TABLE IF NOT EXISTS import_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'csv' CHECK (format IN ('csv', 'xlsx')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  inserted_rows INTEGER NOT NULL DEFAULT 0,
  updated_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('preview', 'completed', 'partial', 'failed')),
  errors_json TEXT NOT NULL DEFAULT '[]',
  actor_user_id INTEGER,
  actor_email TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 4. BACKUP & RESTORE REGISTRY (actual backup archives stored privately in R2)
CREATE TABLE IF NOT EXISTS backup_records (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  schema_version TEXT NOT NULL DEFAULT '0002',
  backup_type TEXT NOT NULL DEFAULT 'manual' CHECK (backup_type IN ('manual', 'pre_restore', 'scheduled')),
  size_bytes INTEGER NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'failed', 'verified', 'corrupted')),
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id INTEGER,
  created_by_email TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 5. ADDITIVE INDEXES
CREATE INDEX IF NOT EXISTS idx_integration_provider ON integration_settings(provider);
CREATE INDEX IF NOT EXISTS idx_import_jobs_created ON import_jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backup_records_created ON backup_records(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_promo_redemptions_phone ON promotion_redemptions(promotion_id, customer_phone);
CREATE INDEX IF NOT EXISTS idx_user_ext_roles_user ON user_extended_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_ext_role_perms_role ON extended_role_permissions(role_name);
