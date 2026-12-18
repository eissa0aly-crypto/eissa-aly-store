# EISSA ALY (عيسي علي) — Bilingual Optical E-Commerce Platform

A production-oriented bilingual (**Arabic RTL / English LTR**) optical storefront and RBAC admin console built for **Cloudflare Workers**, **Cloudflare D1**, **Cloudflare KV**, and **Cloudflare R2**, with optional server-side **Groq** shopping concierge grounded strictly in a KV catalog snapshot.

> **Base Currency**: **EGP** (Egyptian Pound), stored and calculated strictly in integer **piastres** (`100 = 1.00 EGP`) with zero floating-point financial arithmetic.
>
> **Brand Ordering Guarantee**: **EISSA ALY (عيسي علي)** is locked as `private_label` and Display Order `#1` in every API query, brand directory, and homepage marquee. International brands are configurable retail inventory; no official authorization or affiliation is implied.

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (Cormorant Garamond, Plus Jakarta Sans, IBM Plex Sans Arabic)
- **Backend**: Cloudflare Workers (`src/worker/index.ts`) with versioned `/api/v1/*` routes (`/api/*` aliases supported)
- **Database**: Cloudflare D1 (SQLite) managed solely via `migrations/0001_initial.sql` + idempotent `seed.sql`
- **Cache**: Cloudflare KV (`catalog:v2` snapshot for AI concierge — zero D1 reads in chat)
- **Object Storage**: Cloudflare R2 (`MEDIA_BUCKET`) with magic-byte sniffing, public product image delivery, and private signed prescription downloads
- **Payments**: Cash on Delivery & Manual Bank Transfer active; documented Paymob placeholder adapter (`src/worker/payments/provider.ts`) — never collects card/CVV details
- **AI Concierge**: Server-side Groq API with 12s timeout, key cooldowns, daily quota guard, and bilingual EGP responses (never issues medical diagnoses or prescriptions)

## Quick Start (Desktop — Linux / macOS / Windows WSL)

```bash
npm install
npm run lint
npm test
npm run build
```

### AI Studio / Vite Local Preview Adapter
```bash
npm run dev
```
> **Honest runtime note**: `server.ts` is an **AI Studio live-preview host adapter** using Node's built-in `node:sqlite`, in-memory KV, and a `.local/r2` folder so the Vite preview runs inside this container. It does **not** prove Cloudflare Workers/D1/KV/R2 production runtime compatibility.

### Real Local Cloudflare Parity (Wrangler)
```bash
npx wrangler d1 migrations apply eissa-aly-store-db --local
npx wrangler d1 execute eissa-aly-store-db --file=./seed.sql --local
npm run dev:wrangler
```

## Android Termux Commands
```bash
pkg update && pkg upgrade -y
pkg install nodejs-lts git -y
git clone <YOUR_REPO_URL>
cd <YOUR_REPO_DIR>
npm install
npm run lint
npm test
npm run build
```
*(If running Wrangler on Termux, check current ARM64/Android support for `workerd`; GitHub Actions deployment via `cloudflare/wrangler-action` runs reliably on Ubuntu runners.)*

## Operational Guides
- **First Owner & Staff Roles**: Configure `BOOTSTRAP_SECRET` (min 16 chars) on the server, open `/admin`, create the first `owner` account once (the endpoint permanently returns `409` afterward), then add staff members under **Staff & Roles** (`manager`, `catalog_staff`, `order_staff`, `support_staff`).
- **Shipping Zones**: Manage Egypt and international zones, countries, EGP fees, free-shipping thresholds, and delivery estimates under **Admin → Shipping Zones**.
- **Real Product Photos**: Upload verified JPEG/PNG/WebP images directly in **Admin → Products → Upload Photo (R2)**.
- **Removing Demo Data**: Seeded sample orders carry `is_demo = 1` and `[DEMO]` labels. Before launching live, remove demo rows via D1 SQL (`DELETE FROM orders WHERE is_demo = 1;`).
- **Free-Tier Note**: Cloudflare D1/KV/R2/Workers Free Tier includes generous daily quotas; always keep AI chat reading solely from KV (`catalog:v2`), keep public catalog responses cached (`Cache-Control`), and avoid unindexed full-table scans.

See also: [DEPLOYMENT.md](./DEPLOYMENT.md), [SECURITY.md](./SECURITY.md), and [TESTING.md](./TESTING.md).
