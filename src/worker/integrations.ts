import { decryptSecretValue } from './secrets';
import type { D1Database, Env } from './types';
import { safeJsonParse } from './validation';

// Extensible Integration Adapter Registry.
// Resolves encrypted API keys from D1 `integration_settings` at runtime (zero redeploy needed on rotation).
// Plaintext secrets are NEVER returned to the frontend or written to logs.

export type IntegrationCategory = 'ai' | 'payment' | 'shipping' | 'sms' | 'email' | 'other';

export interface IntegrationRow {
  id: number;
  provider: string;
  display_name: string;
  category: IntegrationCategory;
  is_enabled: number;
  ciphertext_b64: string;
  iv_b64: string;
  key_hint: string;
  config_json: string;
  status: string;
  last_test_at: string | null;
  last_test_message: string;
  updated_at: string;
  created_at: string;
}

export interface IntegrationTestResult {
  ok: boolean;
  status: 'connected' | 'error';
  message: string;
}

function isSafeExternalHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, link-local, metadata, and private RFC1918 IP literals
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function getDecryptedIntegrationKey(
  db: D1Database,
  env: Env,
  provider: string
): Promise<{ apiKey: string; config: Record<string, unknown> } | null> {
  try {
    const row = await db
      .prepare(
        `SELECT ciphertext_b64, iv_b64, is_enabled, config_json
         FROM integration_settings WHERE provider = ? LIMIT 1`
      )
      .bind(provider)
      .first<{ ciphertext_b64: string; iv_b64: string; is_enabled: number; config_json: string }>();

    if (!row || !row.is_enabled || !row.ciphertext_b64) return null;
    const apiKey = await decryptSecretValue(row.ciphertext_b64, row.iv_b64, env);
    if (!apiKey) return null;
    return {
      apiKey,
      config: safeJsonParse<Record<string, unknown>>(row.config_json, {}),
    };
  } catch {
    return null;
  }
}

export async function readCachedIntegrationKeyFromKV(
  kv: Env['CATALOG_CACHE'],
  env: Env,
  provider: string
): Promise<{ apiKey: string; config: Record<string, unknown> } | null> {
  try {
    const raw = await kv.get(`integration:${provider}:v1`, 'text');
    if (!raw) return null;
    const row = safeJsonParse<{ ciphertext_b64?: string; iv_b64?: string; is_enabled?: number; config_json?: string }>(
      raw,
      {}
    );
    if (!row.is_enabled || !row.ciphertext_b64 || !row.iv_b64) return null;
    const apiKey = await decryptSecretValue(row.ciphertext_b64, row.iv_b64, env);
    if (!apiKey) return null;
    return {
      apiKey,
      config: safeJsonParse<Record<string, unknown>>(row.config_json || '{}', {}),
    };
  } catch {
    return null;
  }
}

export async function syncIntegrationCacheToKV(
  kv: Env['CATALOG_CACHE'],
  provider: string,
  payload: { ciphertext_b64: string; iv_b64: string; is_enabled: number; config_json: string } | null
): Promise<void> {
  const key = `integration:${provider}:v1`;
  if (!payload || !payload.is_enabled || !payload.ciphertext_b64) {
    await kv.delete(key);
    return;
  }
  await kv.put(key, JSON.stringify(payload));
}

export interface IntegrationAdapter {
  testConnection(apiKey: string, config: Record<string, unknown>): Promise<IntegrationTestResult>;
}

const groqAdapter: IntegrationAdapter = {
  async testConnection(apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.groq.com/openai/v1/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey.split(',')[0].trim()}` },
        signal: controller.signal,
      });
      if (res.ok) return { ok: true, status: 'connected', message: 'Groq API reachable and key accepted.' };
      return { ok: false, status: 'error', message: `Groq API returned HTTP ${res.status}.` };
    } catch {
      return { ok: false, status: 'error', message: 'Network error or timeout reaching Groq API.' };
    } finally {
      clearTimeout(timer);
    }
  },
};

const geminiAdapter: IntegrationAdapter = {
  async testConnection(apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey.trim() },
        signal: controller.signal,
      });
      if (res.ok) return { ok: true, status: 'connected', message: 'Gemini API reachable and key accepted.' };
      return { ok: false, status: 'error', message: `Gemini API returned HTTP ${res.status}.` };
    } catch {
      return { ok: false, status: 'error', message: 'Network error or timeout reaching Gemini API.' };
    } finally {
      clearTimeout(timer);
    }
  },
};

const paymobAdapter: IntegrationAdapter = {
  async testConnection(apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://accept.paymob.com/api/auth/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: apiKey.trim() }),
        signal: controller.signal,
      });
      if (res.ok) {
        return {
          ok: true,
          status: 'connected',
          message: 'Paymob auth accepted. Note: live checkout remains disabled until webhook HMAC flow is activated.',
        };
      }
      return { ok: false, status: 'error', message: `Paymob returned HTTP ${res.status}.` };
    } catch {
      return { ok: false, status: 'error', message: 'Network error or timeout reaching Paymob.' };
    } finally {
      clearTimeout(timer);
    }
  },
};

const genericHttpsAdapter: IntegrationAdapter = {
  async testConnection(apiKey, config) {
    const baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : '';
    if (!baseUrl) {
      return {
        ok: true,
        status: 'connected',
        message: 'Encrypted key stored. Add a valid HTTPS baseUrl to run a live connectivity probe.',
      };
    }
    if (!isSafeExternalHttpsUrl(baseUrl)) {
      return {
        ok: false,
        status: 'error',
        message: 'Invalid baseUrl: only public HTTPS endpoints are permitted.',
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(baseUrl, {
        method: 'HEAD',
        headers: { Authorization: `Bearer ${apiKey.trim()}` },
        signal: controller.signal,
      });
      if (res.status < 500) {
        return { ok: true, status: 'connected', message: `Endpoint responded with HTTP ${res.status}.` };
      }
      return { ok: false, status: 'error', message: `Endpoint returned HTTP ${res.status}.` };
    } catch {
      return { ok: false, status: 'error', message: 'Could not reach configured HTTPS endpoint.' };
    } finally {
      clearTimeout(timer);
    }
  },
};

const ADAPTER_REGISTRY: Record<string, IntegrationAdapter> = {
  groq: groqAdapter,
  gemini: geminiAdapter,
  paymob: paymobAdapter,
};

export function getIntegrationAdapter(provider: string): IntegrationAdapter {
  return ADAPTER_REGISTRY[provider.toLowerCase()] || genericHttpsAdapter;
}
