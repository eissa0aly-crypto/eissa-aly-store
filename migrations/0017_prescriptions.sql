-- Migration 0017: Complete Prescription (Eye Rx), Multi-Channel OTP, Verification Sessions & Admin 2FA TOTP
-- Strictly ADDITIVE & IDEMPOTENT for tables, indexes, permissions, and default settings.
-- NOTE: In D1/SQLite, ALTER TABLE ADD COLUMN runs once via `wrangler d1 migrations apply`.
--       The local preview adapter (`server.ts`) also checks PRAGMA table_info before altering.

PRAGMA foreign_keys = ON;

-- 1. PRESCRIPTIONS TABLE (supports both glasses and contact lenses)
CREATE TABLE IF NOT EXISTS prescriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT NULL,
  prescription_type TEXT NOT NULL CHECK (prescription_type IN ('glasses', 'contacts')),

  -- Glasses fields stored as TEXT to preserve exact decimals (e.g. +1.25 / -0.75)
  od_sphere TEXT NULL,
  od_cylinder TEXT NULL,
  od_axis TEXT NULL,
  od_add TEXT NULL,
  od_pd TEXT NULL,
  os_sphere TEXT NULL,
  os_cylinder TEXT NULL,
  os_axis TEXT NULL,
  os_add TEXT NULL,
  os_pd TEXT NULL,
  ipd TEXT NULL,

  -- Contact lenses fields
  contact_lens_brand TEXT NULL,
  contact_lens_type TEXT NULL,
  contact_lens_base_curve TEXT NULL,
  contact_lens_diameter TEXT NULL,
  od_contact_power TEXT NULL,
  os_contact_power TEXT NULL,
  contact_lens_quantity TEXT NULL,
  contact_lens_usage TEXT NULL,
  contact_lens_expiry_date TEXT NULL,
  contact_lens_refill_qty TEXT NULL,

  -- Optional extra medical metadata (ALL nullable, never required)
  last_eye_exam_date TEXT NULL,
  doctor_name TEXT NULL,
  clinic_name TEXT NULL,
  doctor_notes TEXT NULL,

  prescription_image_url TEXT NULL,
  notes TEXT NULL,
  preferred_payment_method TEXT NULL,
  customer_trust_status TEXT NOT NULL DEFAULT 'new' CHECK (customer_trust_status IN ('trusted', 'new', 'blocked')),
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1, 2)),
  verification_channel TEXT NULL CHECK (verification_channel IS NULL OR verification_channel IN ('telegram', 'email', 'whatsapp', 'sms', 'session')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_prescriptions_phone ON prescriptions(customer_phone, is_active);
CREATE INDEX IF NOT EXISTS idx_prescriptions_email ON prescriptions(customer_email, is_active);
CREATE INDEX IF NOT EXISTS idx_prescriptions_user ON prescriptions(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_prescriptions_type ON prescriptions(prescription_type, is_active);
CREATE INDEX IF NOT EXISTS idx_prescriptions_trust ON prescriptions(customer_trust_status, is_active);
CREATE INDEX IF NOT EXISTS idx_prescriptions_created ON prescriptions(created_at DESC);

-- 2. OTP CODES TABLE (hashed codes only, never plaintext)
CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  identifier TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'prescription_verify',
  channel TEXT NOT NULL CHECK (channel IN ('telegram', 'email', 'whatsapp', 'sms')),
  expires_at TEXT NOT NULL,
  consumed_at TEXT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_otp_identifier_purpose ON otp_codes(identifier, purpose, channel, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON otp_codes(expires_at);

-- 3. VERIFICATION SESSIONS TABLE (links Telegram / WhatsApp / Email / SMS verification to Rx flow)
CREATE TABLE IF NOT EXISTS verification_sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NULL,
  phone TEXT NULL,
  email TEXT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('telegram', 'email', 'whatsapp', 'sms', 'session')),
  telegram_chat_id TEXT NULL,
  whatsapp_wa_id TEXT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT NULL,
  expires_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_vs_phone ON verification_sessions(phone, is_verified);
CREATE INDEX IF NOT EXISTS idx_vs_email ON verification_sessions(email, is_verified);
CREATE INDEX IF NOT EXISTS idx_vs_telegram ON verification_sessions(telegram_chat_id);
CREATE INDEX IF NOT EXISTS idx_vs_whatsapp ON verification_sessions(whatsapp_wa_id);

-- 4. ADMIN TOTP (Google Authenticator 2FA for staff accounts only)
CREATE TABLE IF NOT EXISTS admin_totp (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  secret TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 0,
  backup_codes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. DEFAULT OTP CHANNEL SETTINGS (no secret values stored here!)
INSERT OR IGNORE INTO site_settings (key, value_json)
VALUES ('otp_config', '{"telegram":true,"email":true,"whatsapp":true,"sms":true,"defaultChannel":"telegram"}');

-- 6. ENSURE `orders:read_rx` AND `customers:write` PERMISSIONS EXIST FOR OWNER
INSERT OR IGNORE INTO permissions (code, description) VALUES
  ('orders:read_rx', 'View restricted prescription data attached to orders and prescriptions'),
  ('customers:write', 'Update customer notes, trust status, and profile metadata');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.name = 'owner' AND p.code IN ('orders:read_rx', 'customers:write');

INSERT OR IGNORE INTO extended_role_permissions (role_name, permission_code)
VALUES
  ('owner', 'orders:read_rx'),
  ('owner', 'customers:write');

-- 7. ADDITIVE COLUMNS ON EXISTING TABLES
-- Note: server.ts skips these if already present via PRAGMA table_info, D1 executes 0017 once.
ALTER TABLE customers ADD COLUMN trust_status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE orders ADD COLUMN prescription_id INTEGER NULL;
