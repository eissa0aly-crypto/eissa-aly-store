# Security Architecture — EISSA ALY

## 1. Authentication & Session Security
- **Username + Password Login:** Email is optional for admin and staff accounts. When omitted, an internal placeholder (`<username>@internal.eissa-aly.local`) satisfies the legacy `users.email NOT NULL UNIQUE` constraint and is stripped to `""` in API responses.
- **No User Enumeration:** Unknown usernames and wrong passwords return the same `401` message (`Invalid username or password.`).
- **Password Hashing:** PBKDF2 with random per-user salt and timing-safe comparison (`src/worker/crypto.ts`).
- **Session Revocation:** Server-side `sessions` table in D1. Logout revokes immediately; changing password via `/api/v1/admin/change-password` revokes all prior sessions and issues a fresh HttpOnly/Secure cookie + CSRF token.
- **Forced Rotation:** Accounts flagged with `must_rotate_password = 1` receive a mandatory rotation banner in `/admin` until updated.
- **CSRF & Origin Checks:** Admin cookie mutations require matching CSRF token (`X-CSRF-Token`) and allowed origin checks.
- **Rate Limiting:** Auth and public endpoints enforce request rate limiting (note: in-memory isolate limits in Workers should be paired with Cloudflare WAF/Rate Limiting rules in production).

## 2. 7-Role RBAC (Server-Side Enforced)
Every admin endpoint checks `requirePermission(...)` on the server:
`owner`, `manager`, `catalog_staff`, `order_staff`, `inventory_staff`, `support_staff`, `accountant`.
Client-side tab hiding is purely UX convenience.

## 3. Encrypted API Key Vault (`AES-256-GCM`)
- External provider keys (`groq`, `gemini`, `paymob`, custom HTTPS) are encrypted via Web Crypto **AES-256-GCM** using `MASTER_ENCRYPTION_KEY` (`src/worker/secrets.ts`).
- `GET /api/v1/admin/integrations` NEVER selects or returns `ciphertext_b64`, `iv_b64`, or plaintext keys — only a masked `keyHint`.
- Audit logs record `keyRotated: boolean`, never key values.
- Reserved core platform secrets (`MASTER_ENCRYPTION_KEY`, `SESSION_JWT_SECRET`, `BOOTSTRAP_SECRET`) are blocked from Admin UI creation/modification (`403`).
- Custom HTTPS integration connection tests apply SSRF host validation blocking loopback/private IP ranges.

## 4. Storage, Uploads & Spreadsheet Safety
- R2 uploads validate magic bytes (PNG/JPEG/WebP/PDF) and enforce consent for prescription files.
- Prescription downloads require signed short-lived links issued only to roles with `orders:read_rx`.
- `.xlsx` parser enforces an 8 MB decompressed entry guard (zip-bomb protection) and 500 rows/batch max.
- CSV exports neutralize formula injection (`=`, `+`, `-`, `@`, tab, CR prefixed with `'`).

## 5. Backups Exclusion Policy
Backup archives (`backups/*.json` in R2) **never** include `users`, password hashes, `sessions`, `integration_settings`, or raw prescription files. Only `owner` may execute restores, with mandatory `RESTORE` confirmation phrase and automatic `pre_restore` safety backup.

## 6. Known Production Considerations
- Ensure `ALLOWED_ORIGINS` is configured to your exact production domain(s).
- Rotate `MASTER_ENCRYPTION_KEY` carefully: changing it without re-encrypting `integration_settings` rows renders stored API keys unreadable until re-entered.
- Do not rely on `server.ts` preview cookies/storage in production.
