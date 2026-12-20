# EISSA ALY (عيسى علي) — Bilingual Optical E-Commerce Platform

A full-stack Arabic/English (RTL/LTR) optical e-commerce platform built with **React 19, TypeScript, Vite, Tailwind CSS v4**, and a **Cloudflare Workers** backend using **D1 (SQLite)**, **KV**, and **R2**.

> **Important Distinction:** `server.ts` is a **local preview adapter** using `node:sqlite`, in-memory KV, and `.local/r2/`. It is meant strictly for local previewing inside the workspace and does **not** prove Cloudflare Workers production parity. Use `wrangler dev --local` for local Cloudflare simulation.

## Key Features
- **Bilingual Storefront (AR/EN, RTL/LTR):** Eyewear catalog (sunglasses, optical frames, contact lenses, prescription lenses, accessories), dynamic shipping rates from API, coupon validation, prescription upload consent, and payment method toggles.
- **Brand Ordering Rule:** `EISSA ALY` (`eissa-aly`) is locked as position #1 in brands, marquee, and featured listings.
- **Integer EGP Piastres Accounting:** All prices, discounts, shipping fees, and totals are stored and calculated in integer piastres (`1 EGP = 100 piastres`) on the server.
- **Enterprise Admin Panel (16 RBAC Modules):**
  - Username + Password authentication (email optional) with forced password rotation and session revocation.
  - 7-role RBAC (`owner`, `manager`, `catalog_staff`, `order_staff`, `inventory_staff`, `support_staff`, `accountant`).
  - Analytics charts (daily/weekly/monthly revenue & orders, top products, order breakdown).
  - Full CRUD for products, variants, gallery images, brands, categories, promotions/coupons, customers, newsletter, shipping zones, staff, and site settings.
  - Encrypted **Integrations & API Keys** vault (AES-256-GCM via `MASTER_ENCRYPTION_KEY`).
  - Workers-compatible **Excel (`.xlsx`) & CSV** import/export with Arabic UTF-8 support, dry-run validation, and formula-injection neutralization.
  - **Backup & Safe Merge Restore** stored privately in R2 with SHA-256 checksums.

## Quick Start
```bash
npm install
npm run dev          # Local preview adapter (Express + node:sqlite + Vite)
npm run dev:wrangler # Local Cloudflare Workers/D1/KV/R2 simulation
npm run lint         # TypeScript check (tsc --noEmit)
npm test             # Automated Vitest suite
npm run build        # Production Vite build
```

## Documentation Index
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Cloudflare setup, secrets, migrations, GitHub Actions
- [SECURITY.md](./SECURITY.md) — Auth, RBAC, encryption, CSRF, R2 protections
- [TESTING.md](./TESTING.md) — Running unit, API, and security tests
- [DATABASE.md](./DATABASE.md) — D1 schema and additive migrations
- [ADMIN_GUIDE.md](./ADMIN_GUIDE.md) — Admin bootstrap, login, password rotation, and roles
- [EXCEL_GUIDE.md](./EXCEL_GUIDE.md) — `.xlsx` / `.csv` templates, validation, import/export
- [BACKUP_GUIDE.md](./BACKUP_GUIDE.md) — R2 backup creation, SHA-256 verify, merge restore
- [INTEGRATIONS_GUIDE.md](./INTEGRATIONS_GUIDE.md) — Encrypted third-party API key management
- [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) — Current implementation status and remaining Cloudflare steps
