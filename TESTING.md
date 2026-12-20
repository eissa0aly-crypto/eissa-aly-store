# Testing Guide — EISSA ALY

## Available Commands
```bash
npm run lint   # TypeScript typecheck (tsc --noEmit)
npm test       # Vitest automated suite (unit + Worker API/security integration)
npm run build  # Vite production bundle check
```

## Test Suites
- **`tests/worker.test.ts`**: Core storefront & Worker security tests:
  - EISSA ALY locked #1 in brands and products.
  - SQL `LIKE` wildcard escaping, pagination cap (`50`), EGP piastres filtering.
  - Shipping zone validation, server-side total calculation, tamper resistance, payment status separation.
  - Concurrent checkout oversell prevention.
  - Secret-protected bootstrap, revocable sessions, CSRF, RBAC, R2 magic-byte validation, AI chat KV snapshot isolation.
- **`tests/enterprise.test.ts`**: Enterprise upgrade verification:
  - Username-only bootstrap & login (no email required), generic auth errors, `must_rotate_password`, and password rotation revoking prior sessions.
  - 7-role RBAC (`inventory_staff` & `accountant`).
  - AES-256-GCM encrypted API vault (no plaintext/ciphertext leak in GET or audit logs, reserved core secret blocking, delete/clear).
  - Excel `.xlsx` & `.csv` Arabic UTF-8 round-trip, CSV formula-injection neutralization, duplicate SKU preview detection, batch import logging, orders export-only guard.
  - R2 backup creation with SHA-256 checksum, exclusion of sensitive tables, `RESTORE` confirm phrase enforcement, automatic `pre_restore` safety backup, safe merge restore.
  - Order idempotency key replay protection, invalid `variantId` (`400`), invalid coupon (`400`), invalid order status (`400`), and single-restock cancellation.

## Manual Verification Before Production Release
1. Run `npm run dev:wrangler` with local D1/KV/R2 simulations and verify migrations `0001`, `0002`, and `0003` apply cleanly.
2. Perform real browser smoke testing in both **Arabic (RTL)** and **English (LTR)** for cart shipping, checkout payment toggles, admin login, Excel upload preview, and backup restore preview.
3. Confirm real Cloudflare Worker secrets are set (`wrangler secret list`) before deploying.

> **Honesty Note:** Passing `npm test` runs against an in-memory `node:sqlite` D1 shim and mocked R2/KV adapters. It verifies logic and SQL correctness, NOT live Cloudflare network latency, WAF rules, or real third-party APIs.
