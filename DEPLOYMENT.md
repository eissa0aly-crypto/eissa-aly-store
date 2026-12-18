# Deployment Guide — Cloudflare Workers + D1 + KV + R2

Use **one single deployment path**: **GitHub Actions** (`.github/workflows/deploy.yml`). Do **not** simultaneously connect Cloudflare's built-in Git integration to the same Worker, or you will get duplicate deployments and competing states.

## 1. Create Cloudflare Resources
```bash
npx wrangler login
npx wrangler d1 create eissa-aly-store-db
npx wrangler kv namespace create CATALOG_CACHE
npx wrangler r2 bucket create eissa-aly-media
```
Copy the returned `database_id` and KV `id` into `wrangler.toml`.

## 2. Configure Secrets (Never Commit Values!)
Set these as **Cloudflare Worker Secrets**:
```bash
npx wrangler secret put BOOTSTRAP_SECRET      # random 32+ char string for one-time owner creation
npx wrangler secret put SESSION_JWT_SECRET    # random 32+ char HMAC signing secret
npx wrangler secret put GROQ_KEYS             # optional comma-separated Groq API keys
```
Set these in **GitHub Repository → Settings → Secrets and variables → Actions**:
- `CLOUDFLARE_API_TOKEN` (scoped to Workers Scripts, D1, KV, R2 Edit)
- `CLOUDFLARE_ACCOUNT_ID`

## 3. Apply Migrations & Seed
```bash
npx wrangler d1 migrations apply eissa-aly-store-db --remote
npx wrangler d1 execute eissa-aly-store-db --file=./seed.sql --remote
```
*(Run `seed.sql` only once on initial setup or safely again — all inserts use `INSERT OR IGNORE`.)*

## 4. Provision the First Owner Account
Option A (UI): With `BOOTSTRAP_SECRET` set on the Worker, visit `https://<your-domain>/admin`, enter `BOOTSTRAP_SECRET`, email, full name, and a password (10+ characters). This permanently locks `/api/v1/admin/bootstrap` (`409`). Remove `BOOTSTRAP_SECRET` afterward (`npx wrangler secret delete BOOTSTRAP_SECRET`) if desired.

Option B (CLI): Insert a PBKDF2-SHA256 hashed user + `user_roles` mapping pointing to `roles.name = 'owner'` via `wrangler d1 execute`.

## 5. Deploy & Rollback
Push to `main` (or trigger `workflow_dispatch`) to run:
1. `npm run lint`
2. `npm test`
3. `npm run build`
4. `npx wrangler deploy --dry-run`
5. `cloudflare/wrangler-action@v4` deploy

Rollback to a prior release:
```bash
npx wrangler deployments list
npx wrangler rollback
```
