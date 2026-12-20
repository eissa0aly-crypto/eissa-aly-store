# Database Schema & Migrations — Cloudflare D1 (SQLite)

All migrations are **strictly additive**. Zero `DROP TABLE`, `DROP DATABASE`, `RESET`, or `TRUNCATE` statements are used.

## Migration Files
1. **`migrations/0001_initial.sql`** (existing base schema)
   - `roles`, `permissions`, `role_permissions`, `users`, `user_roles`, `sessions`
   - `brands`, `categories`, `products`, `product_variants`, `product_images`
   - `customers`, `orders`, `order_items`, `order_status_history`, `payments`
   - `prescription_upload_metadata`, `inventory_movements`, `promotions`, `promotion_redemptions`
   - `shipping_zones`, `shipping_rates`, `site_settings`, `contact_messages`, `newsletter_subscribers`, `audit_logs`
2. **`migrations/0002_enterprise_upgrade.sql`** (additive tables & 7-role RBAC)
   - `extended_roles` (all 7 roles: `owner`, `manager`, `catalog_staff`, `order_staff`, `inventory_staff`, `support_staff`, `accountant`)
   - `user_extended_roles`
   - `extended_role_permissions` (adds `customers:write`, `integrations:manage`, `excel:import`, `excel:export`, `backup:manage`, `backup:restore`, `reports:read`, `payments:write`, `newsletter:manage`)
   - `integration_settings` (6 default slots, zero plaintext keys)
   - `import_jobs` (Excel/CSV import audit trail)
   - `backup_records` (R2 backup metadata & SHA-256 checksums)
3. **`migrations/0003_additive_columns.sql`** (additive columns & indexes)
   - `products`: `sku`, `cost_piastres`, `seo_title_en`, `seo_title_ar`, `seo_description_en`, `seo_description_ar`
   - `product_variants`: `is_active`
   - `categories`: `parent_id`, `is_active`
   - `customers`: `notes`
   - `orders`: `idempotency_key`, `stock_restored` (+ unique partial index `idx_orders_idempotency`)
   - `promotions`: `max_uses_per_customer`, `applies_to_type`, `applies_to_ids_json`

## Accounting Convention
All monetary columns (`price_piastres`, `compare_at_piastres`, `cost_piastres`, `subtotal_piastres`, `shipping_piastres`, `discount_piastres`, `total_piastres`, `fee_piastres`, `free_threshold_piastres`, `min_subtotal_piastres`) are stored as **integers in EGP piastres** (`1 EGP = 100 piastres`).

## Compatibility Notes
- `roles` in `0001_initial.sql` has a 5-role `CHECK` constraint; `0002_enterprise_upgrade.sql` avoids rebuilding `roles` by introducing `extended_roles` and merging permissions in `src/worker/auth.ts`.
- `users.email` is `NOT NULL UNIQUE`; when an account is created with username only, an internal placeholder `<username>@internal.eissa-aly.local` is stored and hidden in API responses.
- `server.ts` applies `0003` columns idempotently by checking `PRAGMA table_info(...)` on startup.
