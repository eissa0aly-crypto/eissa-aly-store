# Integrations & Encrypted API Keys Guide

The **Integrations & API Keys** vault (`/admin → Integrations & Keys`) allows the store `owner` (or any role granted `integrations:manage`) to manage external service keys securely without redeploying the Worker.

## Core Secrets vs. Admin-Managed Integration Keys
These are strictly separated:

| Type | Where to Configure | Examples |
|------|-------------------|----------|
| **Core Platform Secrets** | `wrangler secret put` (CLI only — **blocked** in Admin UI) | `MASTER_ENCRYPTION_KEY`, `SESSION_JWT_SECRET`, `BOOTSTRAP_SECRET` |
| **External Integration Keys** | Admin UI Vault (encrypted with `AES-256-GCM` in D1) | `groq`, `gemini`, `paymob`, shipping API, SMS, email, custom HTTPS providers |

## Prerequisite
Set `MASTER_ENCRYPTION_KEY` (32+ random characters) via Wrangler CLI before adding or rotating API keys:
```bash
npx wrangler secret put MASTER_ENCRYPTION_KEY
```
Without `MASTER_ENCRYPTION_KEY`, the Admin UI warns you and disables encryption/decryption operations.

## How Encryption Works
- When you save or rotate an API key, `src/worker/secrets.ts` encrypts it with a random 12-byte IV using Web Crypto **AES-256-GCM** (`ciphertext_b64`, `iv_b64`, and a masked `key_hint` like `gsk_...9876`).
- Plaintext keys are **immediately cleared** from the input box after saving and are **never** returned by any API endpoint or written to `audit_logs`.
- AI Chat (`/api/v1/chat`) checks the encrypted `groq` slot first, then falls back to `env.GROQ_KEYS`.

## Testing Connections & Custom Providers
- Built-in adapters: `groq`, `gemini`, `paymob`, plus a generic HTTPS adapter.
- Click **Test** on any configured integration to run a server-side health check (timestamp and status message stored without leaking keys).
- Custom HTTPS base URLs are checked against SSRF rules blocking `localhost`, loopback, and private IP ranges.
- Clicking **Delete** clears the ciphertext/IV/hint and disables the integration immediately.
