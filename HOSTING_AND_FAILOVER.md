# Multi-Platform Hosting, Domain & Failover Guide — EISSA ALY

## 1. Current Primary Free URL

- **Primary URL:** `https://eissa-aly-store.eissa0aly.workers.dev`
- **Status:** Default across `wrangler.toml`, `.env.example`, `src/config/runtime.ts`, `src/worker/config.ts`, `migrations/0004_hosting_failover.sql`, and Hosting & Failover Control Center.
- **No custom domain has been purchased or attached yet.** Future custom domains (e.g., `eissaaly.com`, `www.eissaaly.com`) can be configured centrally via **Admin → Hosting & Failover → Central Domain Config** without rebuilding code or editing URLs across components.

## 2. Multi-Platform Compatibility Matrix

| Platform | Compatible? | Deploy Config Created? | Build Verified? | Runtime Tested? | Working Services | Needs Extra Setup | Failover Mode | Free-Tier Limits | Future Paid Triggers |
|---|---|---|---|---|---|---|---|---|---|
| **Cloudflare Workers** (`workers.dev`) | Yes (Primary) | `wrangler.toml` + `.github/workflows/deploy.yml` | Yes (`vite build` + `tsc`) | Local simulator only (not deployed live here) | SPA Assets, Worker API, D1, KV, R2, Auth, Excel, Backups | Real D1/KV IDs in `wrangler.toml` + `wrangler secret put` | **Full-Stack Primary** | 100k req/day, D1 5M reads/100k writes per day, KV 100k reads/1k writes, R2 10GB | High traffic beyond free quotas, Workers Paid ($5/mo), custom domain registration |
| **Cloudflare Pages** (`pages.dev`) | Frontend only (Static Standby) | `wrangler.pages.toml` + `public/_redirects` + `public/_headers` + `.github/workflows/deploy-cloudflare-pages.yml` | Yes (`vite build`) | Config validated only (no deploy run) | Static React SPA calling primary Workers API | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` GitHub Secrets + CORS origin in Admin | **Frontend / Read-Only Proxy** (cannot run orders if Workers API is down) | Unlimited static bandwidth, 500 builds/month | Independent D1/R2 bindings via Pages Functions require separate config & share Workers quota |
| **Netlify Free** (`netlify.app`) | Frontend only (Static Standby) | `netlify.toml` + `public/_redirects` + `public/_headers` + `.github/workflows/deploy-netlify.yml` | Yes (`vite build`) | Config validated only (no deploy run) | Static React SPA calling primary Workers API | `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID` GitHub Secrets + CORS origin in Admin | **Frontend / Read-Only Proxy** (no native D1/KV/R2) | 100GB bandwidth/mo, 300 build min/mo | External synced DB + object storage required for full failover; bandwidth overages |
| **Vercel Hobby** (`vercel.app`) | Frontend only (Static Standby — **Check Terms**) | `vercel.json` + `.github/workflows/deploy-vercel.yml` | Yes (`vite build`) | Config validated only (no deploy run) | Static React SPA calling primary Workers API | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` GitHub Secrets + CORS origin | **Frontend / Read-Only Proxy** (no native D1/KV/R2) | 100GB bandwidth/mo | **Commercial use restricted on Hobby plan** — Pro plan ($20/user/mo) required for commercial traffic |

## 3. GitHub Actions Deployment Policy

- **Do NOT enable Cloudflare Git Integration** (Workers or Pages) on this repository.
- All deployments run strictly through independent GitHub Actions workflows:
  - `.github/workflows/deploy.yml` (Cloudflare Workers primary)
  - `.github/workflows/deploy-cloudflare-pages.yml` (Cloudflare Pages standby — `workflow_dispatch` only)
  - `.github/workflows/deploy-netlify.yml` (Netlify Free standby — `workflow_dispatch` only)
  - `.github/workflows/deploy-vercel.yml` (Vercel Hobby standby — `workflow_dispatch` only)
  - `.github/workflows/health-monitor.yml` (Lightweight non-destructive health probe — `workflow_dispatch` by default; `schedule:` commented out until approved)
- Zero secrets are committed to the repository.

## 4. Database, Inventory, Orders & Prescriptions Strategy

Cloudflare `D1`, `KV`, and `R2` bindings are **not natively accessible** from Netlify or Vercel.
To avoid split-brain inventory, lost orders, or duplicated checkout execution:

1. **Backend Abstraction (`src/worker/dataAccess/`)**: Isolates `products`, `variants`, `customers`, `orders`, `inventory`, `coupons`, `images`, and `prescriptions` behind `DataBackendAdapter`.
2. **Idempotent Operation Journal (`operation_journal`)**: Every order creation logs an `Idempotency-Key` record so switchovers never duplicate or lose orders.
3. **Honest Failover Guard (`src/worker/hosting.ts`)**: Automatic transactional failover is **blocked** unless an enabled standby reports `mode: 'full_stack'`, `api_status: 'ok'`, `db_status: 'ok'`, and `sync_status: 'synced'`. Otherwise the platform logs `failover_blocked_readonly` and alerts Admin.
4. **Private Prescriptions**: Never replicated to public static hosting. Always kept inside encrypted private storage behind signed short-lived tokens.

## 5. Adding Future Custom Domains (`eissaaly.com` / `www.eissaaly.com`)

1. Purchase the domain separately (when ready — nothing has been purchased automatically).
2. Point DNS to Cloudflare (do not change DNS before approval).
3. Update **Admin → Hosting & Failover → Central Domain Config**:
   - Set `Primary Site URL` and `Primary API Base URL` to `https://eissaaly.com` (keeping `workers.dev` in `Allowed CORS Origins` during transition).
   - Changes sync immediately to KV (`config:allowed_origins:v1`) with zero code changes across components.

## 6. Adding Another Hosting Platform or Synced DB Adapter

- **New Static Standby Platform**: Insert a row into `hosting_platforms` with `mode = 'static_readonly'`, add its HTTPS URL to `Central Domain Config`, and add an independent manual `.github/workflows/deploy-<provider>.yml`.
- **New Full-Stack Synced DB Adapter**: Implement `DataBackendAdapter` from `src/worker/dataAccess/types.ts` (e.g., Postgres via Neon/Supabase/Hyperdrive or Turso LibSQL), configure sync policy (`append_only_idempotent` for orders, `server_atomic_reject_on_shortage` for inventory), verify parity tests, then mark `sync_status = 'synced'`.
