-- Migration 0003: Additive Enterprise Columns for Products, Variants, Categories, Orders, Customers & Promotions
-- Strictly additive ALTER TABLE statements (safe to execute once after 0002_enterprise_upgrade.sql).
-- Never drops or truncates existing data.

ALTER TABLE products ADD COLUMN sku TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN cost_piastres INTEGER;
ALTER TABLE products ADD COLUMN seo_title_en TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN seo_title_ar TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN seo_description_en TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN seo_description_ar TEXT DEFAULT '';

ALTER TABLE product_variants ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;

ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL;
ALTER TABLE categories ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;

ALTER TABLE customers ADD COLUMN notes TEXT NOT NULL DEFAULT '';

ALTER TABLE orders ADD COLUMN idempotency_key TEXT;
ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0;

ALTER TABLE promotions ADD COLUMN max_uses_per_customer INTEGER;
ALTER TABLE promotions ADD COLUMN applies_to_type TEXT NOT NULL DEFAULT 'all';
ALTER TABLE promotions ADD COLUMN applies_to_ids_json TEXT NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key != '';
