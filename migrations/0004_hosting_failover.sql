-- EISSA ALY Optical Platform — Migration 0004: Multi-Platform Hosting, Failover Control Center & Idempotent Operation Journal
-- Strictly additive migration (NO DROP TABLE, NO TRUNCATE, NO RESET).

-- 1. Registry of hosting platforms & standby targets (NO secrets or API tokens stored here)
CREATE TABLE IF NOT EXISTS hosting_platforms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('cloudflare_workers', 'cloudflare_pages', 'netlify', 'vercel', 'custom')),
  role TEXT NOT NULL DEFAULT 'standby' CHECK (role IN ('primary', 'standby')),
  mode TEXT NOT NULL DEFAULT 'static_readonly' CHECK (mode IN ('full_stack', 'static_readonly', 'api_proxy')),
  base_url TEXT NOT NULL DEFAULT '',
  api_base_url TEXT NOT NULL DEFAULT '',
  health_path TEXT NOT NULL DEFAULT '/api/v1/health/deep',
  is_enabled INTEGER NOT NULL DEFAULT 0,
  compatibility_status TEXT NOT NULL DEFAULT 'partial' CHECK (compatibility_status IN ('full', 'partial', 'frontend_only', 'incompatible')),
  last_deploy_status TEXT NOT NULL DEFAULT 'not_deployed' CHECK (last_deploy_status IN ('success', 'failed', 'pending', 'not_deployed')),
  last_deploy_at TEXT,
  last_deploy_ref TEXT NOT NULL DEFAULT '',
  last_deploy_url TEXT NOT NULL DEFAULT '',
  last_check_at TEXT,
  last_response_ms INTEGER,
  last_health_status TEXT NOT NULL DEFAULT 'unknown' CHECK (last_health_status IN ('healthy', 'degraded', 'down', 'unknown')),
  api_status TEXT NOT NULL DEFAULT 'unknown' CHECK (api_status IN ('ok', 'degraded', 'down', 'not_available', 'unknown')),
  db_status TEXT NOT NULL DEFAULT 'unknown' CHECK (db_status IN ('ok', 'readonly', 'down', 'not_available', 'unknown')),
  storage_status TEXT NOT NULL DEFAULT 'unknown' CHECK (storage_status IN ('ok', 'readonly', 'down', 'not_available', 'unknown')),
  sync_status TEXT NOT NULL DEFAULT 'not_configured' CHECK (sync_status IN ('synced', 'lagging', 'unsynced', 'not_configured', 'primary')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  consecutive_successes INTEGER NOT NULL DEFAULT 0,
  outage_started_at TEXT,
  free_tier_limits_en TEXT NOT NULL DEFAULT '',
  free_tier_limits_ar TEXT NOT NULL DEFAULT '',
  notes_en TEXT NOT NULL DEFAULT '',
  notes_ar TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed the 4 evaluated hosting platforms (zero tokens/secrets, zero fabricated deployments)
INSERT OR IGNORE INTO hosting_platforms (
  platform_key, display_name, provider, role, mode, base_url, api_base_url, health_path,
  is_enabled, compatibility_status, last_deploy_status, api_status, db_status, storage_status, sync_status,
  free_tier_limits_en, free_tier_limits_ar, notes_en, notes_ar
) VALUES
(
  'cloudflare_workers',
  'Cloudflare Workers (Primary)',
  'cloudflare_workers',
  'primary',
  'full_stack',
  'https://eissa-aly-store.eissa0aly.workers.dev',
  'https://eissa-aly-store.eissa0aly.workers.dev',
  '/api/v1/health/deep',
  1,
  'full',
  'not_deployed',
  'unknown',
  'unknown',
  'unknown',
  'primary',
  '100k req/day, 10ms CPU (free), D1 5M reads/day & 100k writes/day, KV 100k reads/day & 1k writes/day, R2 10GB storage',
  '100 ألف طلب/يوم، D1 حتى 5 مليون قراءة و100 ألف كتابة/يوم، KV حتى 100 ألف قراءة وألف كتابة/يوم، R2 حتى 10GB',
  'Primary full-stack platform running React SPA Assets + Worker API + D1 + KV + R2.',
  'المنصة الأساسية المتكاملة: واجهة React + Worker API + قاعدة D1 + كاش KV + تخزين R2.'
),
(
  'cloudflare_pages',
  'Cloudflare Pages (Standby Frontend)',
  'cloudflare_pages',
  'standby',
  'static_readonly',
  '',
  'https://eissa-aly-store.eissa0aly.workers.dev',
  '/',
  0,
  'frontend_only',
  'not_deployed',
  'not_available',
  'not_available',
  'not_available',
  'not_configured',
  'Unlimited static bandwidth, 500 builds/month (Pages Functions share Workers quota; D1/KV/R2 require separate Pages bindings)',
  'باندويث ثابت غير محدود، 500 عملية بناء/شهر (الدوال تشارك حصة Workers وربط D1/R2 يحتاج إعداداً منفصلاً)',
  'Static frontend standby. Calls primary Workers API when healthy; cannot process orders independently without Workers API or synced DB.',
  'واجهة احتياطية ثابتة. تعتمد على API المنصة الأساسية ولا تنفذ الطلبات وحدها دون قاعدة بيانات متزامنة.'
),
(
  'netlify_free',
  'Netlify Free (Standby Frontend)',
  'netlify',
  'standby',
  'static_readonly',
  '',
  'https://eissa-aly-store.eissa0aly.workers.dev',
  '/',
  0,
  'frontend_only',
  'not_deployed',
  'not_available',
  'not_available',
  'not_available',
  'not_configured',
  '100GB bandwidth/month, 300 build minutes/month. No native Cloudflare D1/KV/R2 bindings.',
  '100GB باندويث/شهر، 300 دقيقة بناء/شهر. لا تدعم bindings الخاصة بـ D1/KV/R2 مباشرة.',
  'Static/Read-only standby frontend. Full transactional failover requires a synced external DB adapter.',
  'واجهة احتياطية ثابتة للعرض فقط. التحويل الكامل للطلبات يتطلب قاعدة بيانات خارجية متزامنة.'
),
(
  'vercel_hobby',
  'Vercel Hobby (Standby Frontend — Non-Commercial Terms)',
  'vercel',
  'standby',
  'static_readonly',
  '',
  'https://eissa-aly-store.eissa0aly.workers.dev',
  '/',
  0,
  'frontend_only',
  'not_deployed',
  'not_available',
  'not_available',
  'not_available',
  'not_configured',
  '100GB bandwidth/month. Hobby plan restricts commercial use per Vercel Terms — verify eligibility or use Pro before commercial launch.',
  '100GB باندويث/شهر. خطة Hobby تمنع الاستخدام التجاري وفق شروط Vercel — راجع الشروط أو استخدم Pro قبل الإطلاق التجاري.',
  'Static/Read-only standby config only. Not recommended for commercial production on Hobby tier.',
  'إعداد واجهة ثابتة مبدئي فقط. لا يُنصح بالاعتماد عليها تجارياً ضمن خطة Hobby.'
);

-- 2. Failover, outage, recovery, and manual check event log
CREATE TABLE IF NOT EXISTS failover_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL CHECK (event_type IN ('outage_detected', 'transient_glitch', 'failover_triggered', 'failover_blocked_readonly', 'recovery_detected', 'recovered_to_primary', 'health_check', 'config_updated', 'dryrun_test', 'alert')),
  from_platform TEXT NOT NULL DEFAULT '',
  to_platform TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  downtime_started_at TEXT,
  recovered_at TEXT,
  duration_seconds INTEGER,
  details_json TEXT NOT NULL DEFAULT '{}',
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_failover_events_created_at ON failover_events(created_at DESC);

-- 3. Reliable idempotent operation journal (prevents lost/duplicate orders across failovers)
CREATE TABLE IF NOT EXISTS operation_journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('order', 'inventory', 'customer', 'payment', 'coupon', 'prescription', 'sync')),
  operation TEXT NOT NULL,
  platform_key TEXT NOT NULL DEFAULT 'cloudflare_workers',
  entity_ref TEXT NOT NULL DEFAULT '',
  payload_hash TEXT NOT NULL DEFAULT '',
  sync_state TEXT NOT NULL DEFAULT 'committed' CHECK (sync_state IN ('committed', 'pending_sync', 'synced', 'conflict', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_operation_journal_sync_state ON operation_journal(sync_state, created_at DESC);

-- 4. Default centralized domain & failover settings (non-secret JSON inside existing site_settings table)
INSERT OR IGNORE INTO site_settings (key, value_json, updated_at)
VALUES (
  'domain_config',
  '{"primaryUrl":"https://eissa-aly-store.eissa0aly.workers.dev","apiBaseUrl":"https://eissa-aly-store.eissa0aly.workers.dev","allowedOrigins":["https://eissa-aly-store.eissa0aly.workers.dev"],"futureCustomDomains":["eissaaly.com","www.eissaaly.com"],"customDomainPurchased":false,"pagesUrl":"","netlifyUrl":"","vercelUrl":""}',
  datetime('now')
);

INSERT OR IGNORE INTO site_settings (key, value_json, updated_at)
VALUES (
  'failover_config',
  '{"checkRetries":3,"timeoutMs":5000,"checkIntervalSeconds":60,"maxOutageBeforeFailoverSeconds":180,"stabilityPeriodBeforeRecoverySeconds":300,"autoFailoverEnabled":false,"activePlatformKey":"cloudflare_workers","lastAlertMessage":"","lastAlertAt":""}',
  datetime('now')
);
