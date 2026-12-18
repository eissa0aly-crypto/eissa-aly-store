# Security Architecture — EISSA ALY Optical Store

## Threat Model & Controls

| Area | Control Implemented |
|---|---|
| **Passwords** | Web Crypto PBKDF2-SHA256 (`100,000` iterations, random 16-byte salt, constant-time comparison). |
| **Owner Bootstrap** | No public unauthenticated setup endpoint. Requires `BOOTSTRAP_SECRET` (`>=16` chars, constant-time compare). Permanently locked (`409`) once any `owner` row exists. |
| **Sessions & Revocation** | D1-persisted `sessions` table bound to short-lived HS256 JWT (`sid`, 8h TTL). Logging out or deactivating a staff account immediately revokes server sessions. |
| **Session Cookies & CSRF** | `HttpOnly` cookie (`Secure; SameSite=None; Partitioned` over HTTPS; `SameSite=Lax` over local HTTP). All cookie-authenticated mutations require matching `X-CSRF-Token` (held strictly in React memory) or same-origin `Origin` + `X-Requested-With: EissaAlyAdmin`. |
| **RBAC** | Server-side `requirePermission(...)` checks across 5 roles (`owner`, `manager`, `catalog_staff`, `order_staff`, `support_staff`) and 19 granular permissions. Private prescription JSON is stripped from `/api/v1/admin/orders` unless caller has `orders:read_rx`. |
| **Money & Pricing** | Authoritative server-side EGP integer piastre computation from D1. Client totals are never trusted. Atomic conditional stock decrements prevent overselling. |
| **R2 Uploads** | Magic-byte inspection (JPEG, PNG, WebP for product photos max 5 MB; JPEG, PNG, WebP, PDF for Rx max 8 MB). UUID object keys prevent path traversal. Private Rx uploads require explicit customer consent and staff permission or short-lived HMAC-signed download token (10 min). |
| **Search & SQL Injection** | Parameterized D1 queries everywhere, allowlisted `ORDER BY` sort map, escaped `LIKE` wildcards (`%`, `_`), pagination capped at 50 items. |
| **Audit Logs** | Immutable `audit_logs` table with automatic key-based redaction (`password`, `secret`, `token`, `authorization`, `cookie`, `key`, `hmac`, `cvv`). |
| **Payments** | Only COD and Manual Bank Transfer are active. Card/CVV collection is never performed; Paymob adapter is a disabled placeholder. |
| **AI Assistant** | Server-side Groq API only; reads strictly from KV `catalog:v2` snapshot (zero D1 reads, zero customer/Rx data). Includes 12s timeout, key cooldowns, and daily quota guard. |

## Secret Rotation
- **`SESSION_JWT_SECRET`**: Rotating via `wrangler secret put SESSION_JWT_SECRET` immediately invalidates all active sessions and signed Rx links.
- **`BOOTSTRAP_SECRET`**: Delete with `wrangler secret delete BOOTSTRAP_SECRET` after the initial owner account is created.
- **`GROQ_KEYS`**: Replace comma-separated keys at any time via `wrangler secret put GROQ_KEYS`.
