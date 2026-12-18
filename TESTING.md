# Testing Guide

## Automated Test Suite (Vitest)
```bash
npm test
```
Tests run against the real `src/worker/index.ts` fetch handler with `migrations/0001_initial.sql`, `seed.sql`, an in-memory SQLite D1 adapter, in-memory KV, and in-memory R2.

Covered scenarios:
- **Exact EGP Piastre Math & i18n** (`tests/i18n-and-money.test.ts`): Whole/fractional formatting, drift-free string parsing, indicative secondary currency labeling, Arabic/English parity, and brand non-affiliation disclaimers.
- **Worker API & Security** (`tests/worker.test.ts`):
  - `EISSA ALY` locked first in brands and catalog regardless of sort
  - SQL `LIKE` wildcard escaping, pagination cap (`<= 50`), EGP piastre price/type filtering
  - Shipping zone validation (inactive country `GB` rejected with `400`)
  - Paymob placeholder rejection (`400`)
  - Server-side price/coupon computation ignoring tampered client totals & distinct `paymentStatus` vs `order.status`
  - Phone-verified order tracking (`403` vs `200`)
  - Concurrent oversell prevention (`Promise.all` → `[201, 409]`, stock `0`)
  - Secret-protected bootstrap (`403` missing secret, `201` valid, `409` permanently locked afterward)
  - `/api/v1/admin/me` (`401` unauthenticated, `200` authenticated), CSRF enforcement (`403`), RBAC (`catalog_staff` denied `staff:manage` & `audit:read`), and immediate logout session revocation
  - R2 upload consent enforcement, magic-byte spoofing rejection (`400`), and private prescription auth (`403`)
  - AI chat strictly KV-only (`503` on KV miss with **0 D1 reads**; graceful fallback without `GROQ_KEYS` with **0 D1 reads**)

## Type Checking & Production Build
```bash
npm run lint
npm run build
```

## Local HTTP Smoke Checks (Preview Server on Port 3000)
```bash
curl -sf http://127.0.0.1:3000/api/v1/health
curl -sf http://127.0.0.1:3000/api/v1/brands?marquee=1
curl -sf http://127.0.0.1:3000/api/v1/products?limit=4
curl -sf http://127.0.0.1:3000/api/v1/shipping/options
curl -i  http://127.0.0.1:3000/api/v1/shipping/options?country=GB   # expect 400
curl -i  http://127.0.0.1:3000/api/v1/admin/me                      # expect 401
```
