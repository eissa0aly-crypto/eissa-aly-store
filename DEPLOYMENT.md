# Deployment Guide — Cloudflare Workers, D1, KV, R2

> **Status:** This codebase has NOT been deployed automatically. `wrangler.toml` contains placeholder resource IDs that you must replace with your real Cloudflare IDs before deploying.

## 1. Replace Placeholder IDs in `wrangler.toml`
1. Create your Cloudflare resources (do not rename bindings):
   ```bash
   npx wrangler d1 create eissa-aly-store-db
   npx wrangler kv namespace create CATALOG_CACHE
   npx wrangler r2 bucket create eissa-aly-media
   ```
2. Update `wrangler.toml` by replacing:
   - `<REPLACE_WITH_YOUR_D1_DATABASE_ID>`
   - `<REPLACE_WITH_YOUR_KV_NAMESPACE_ID>`
   Keep the existing worker name (`eissa-aly-optical-store`) and binding names (`DB`, `CATALOG_CACHE`, `MEDIA_BUCKET`).

## 2. Configure Required Worker Secrets (Never Commit to Git!)
Set these core platform secrets exclusively via Wrangler CLI:
```bash
npx wrangler secret put MASTER_ENCRYPTION_KEY   # 32+ random chars (AES-256-GCM key for API vault)
npx wrangler secret put SESSION_JWT_SECRET      # 32+ random chars (HMAC session/signed URL secret)
npx wrangler secret put BOOTSTRAP_SECRET        # Random secret for one-time owner account creation
```
Optional fallback secret (recommended to configure via Admin UI vault once booted):
```bash
npx wrangler secret put GROQ_KEYS
```

## 3. Apply Additive D1 Migrations & Seed Data
Apply migrations strictly in order (never run `DROP TABLE` or `RESET` on production):
```bash
npx wrangler d1 migrations apply eissa-aly-store-db --remote
# Only on a fresh empty database:
npx wrangler d1 execute eissa-aly-store-db --file=./seed.sql --remote
```
For local Wrangler simulation:
```bash
npm run db:migrate:local
npm run db:seed:local
```

## 4. Build & Deploy
```bash
npm run lint
npm test
npm run build
npx wrangler deploy
```

## 5. GitHub Actions CI/CD
`.github/workflows/deploy.yml` uses the official Cloudflare Wrangler action. Add these repository secrets in GitHub Settings:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- Do **not** store `MASTER_ENCRYPTION_KEY`, `SESSION_JWT_SECRET`, or `BOOTSTRAP_SECRET` in GitHub or code — manage them with `wrangler secret put`.

## 6. Post-Deployment First-Owner Bootstrap
1. Open `/admin`.
2. Enter your `BOOTSTRAP_SECRET`, username (suggested: `admin`), full name, optional email, and a strong password (10+ characters).
3. Immediately after creating the owner account, rotate/remove `BOOTSTRAP_SECRET` if desired (the endpoint also permanently locks after the first owner exists).
4. Refresh the KV catalog snapshot from the Admin header button (`Refresh Cache`).
