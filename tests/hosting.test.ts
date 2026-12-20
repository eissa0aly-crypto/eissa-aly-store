import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetRateLimitsForTests } from '../src/worker/auth';
import { DEFAULT_PRIMARY_ORIGIN, getAllowedCorsOrigin } from '../src/worker/config';
import { createCloudflareDataAdapter } from '../src/worker/dataAccess/cloudflareAdapter';
import {
  DEFAULT_DOMAIN_CONFIG,
  isSafeHostingProbeUrl,
  loadFailoverConfig,
  recordProbeAndEvaluateFailover,
  type HostingPlatformRow,
} from '../src/worker/hosting';
import worker from '../src/worker/index';
import type {
  D1Database,
  D1ExecResult,
  D1PreparedStatement,
  Env,
  ExecutionContext,
  KVNamespace,
  R2Bucket,
  R2ObjectBody,
} from '../src/worker/types';

function createHostingTestEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  const m0003 = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0003_additive_columns.sql'), 'utf-8');
  for (const stmt of m0003.split(';').map((s) => s.trim()).filter(Boolean)) {
    try {
      sqlite.exec(stmt + ';');
    } catch {
      // idempotent
    }
  }
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0004_hosting_failover.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8'));

  const norm = (vals: unknown[]): SQLInputValue[] =>
    vals.map((v) => {
      if (v === undefined || v === null) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
      if (v instanceof Uint8Array) return v;
      return JSON.stringify(v);
    });

  const mkStmt = (query: string, initial: unknown[] = []): D1PreparedStatement => {
    const params = [...initial];
    return {
      bind(...vals: unknown[]) {
        return mkStmt(query, vals);
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        const row = sqlite.prepare(query).get(...norm(params)) as Record<string, unknown> | undefined;
        if (!row) return null;
        return col ? ((row[col] as T) ?? null) : (row as T);
      },
      async all<T = Record<string, unknown>>(): Promise<D1ExecResult<T>> {
        return {
          results: sqlite.prepare(query).all(...norm(params)) as T[],
          success: true,
          meta: {},
        };
      },
      async run<T = Record<string, unknown>>(): Promise<D1ExecResult<T>> {
        const info = sqlite.prepare(query).run(...norm(params));
        return {
          results: [],
          success: true,
          meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
        };
      },
    };
  };

  const db: D1Database = {
    prepare: (q) => mkStmt(q),
    async batch(stmts) {
      const out: D1ExecResult<never>[] = [];
      for (const s of stmts) out.push(await s.run<never>());
      return out;
    },
  };

  const kvStore = new Map<string, string>();
  const kv: KVNamespace = {
    async get(key: string, type?: string) {
      const val = kvStore.get(key) ?? null;
      if (!val) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      kvStore.set(key, value);
    },
    async delete(key: string) {
      kvStore.delete(key);
    },
  } as KVNamespace;

  const r2Store = new Map<string, Uint8Array>();
  const bucket: R2Bucket = {
    async put(key, value) {
      const bytes =
        value instanceof Uint8Array
          ? value
          : typeof value === 'string'
            ? new TextEncoder().encode(value)
            : new Uint8Array(value);
      r2Store.set(key, bytes);
    },
    async get(key) {
      const bytes = r2Store.get(key);
      if (!bytes) return null;
      return {
        body: null,
        size: bytes.byteLength,
        async arrayBuffer() {
          return bytes.slice().buffer;
        },
      } as R2ObjectBody;
    },
    async delete(key) {
      r2Store.delete(key);
    },
  };

  const env: Env = {
    DB: db,
    CATALOG_CACHE: kv,
    MEDIA_BUCKET: bucket,
    BOOTSTRAP_SECRET: 'test-bootstrap-secret-123456',
    SESSION_JWT_SECRET: 'test-session-jwt-secret-987654321',
    MASTER_ENCRYPTION_KEY: 'test-master-encryption-key-abcdef',
  };

  const ctx: ExecutionContext = {
    waitUntil(p) {
      void p;
    },
  };

  const call = (urlPath: string, init?: RequestInit) =>
    worker.fetch(new Request(`https://eissa-aly-store.eissa0aly.workers.dev${urlPath}`, init), env, ctx);

  return { sqlite, env, kvStore, call };
}

async function bootstrapOwner(t: ReturnType<typeof createHostingTestEnv>) {
  const res = await t.call('/api/v1/admin/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bootstrapSecret: 'test-bootstrap-secret-123456',
      username: 'admin',
      fullName: 'Owner',
      password: 'OwnerPassword123!',
    }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { csrfToken: string };
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  return { cookie, csrf: body.csrfToken };
}

describe('EISSA ALY Multi-Platform Hosting, Domain & Failover Suite', () => {
  beforeEach(() => {
    resetRateLimitsForTests();
  });

  it('defaults primary domain to https://eissa-aly-store.eissa0aly.workers.dev and enforces strict CORS (no wildcards)', () => {
    const t = createHostingTestEnv();
    expect(DEFAULT_PRIMARY_ORIGIN).toBe('https://eissa-aly-store.eissa0aly.workers.dev');

    const allowedReq = new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/products', {
      headers: { Origin: 'https://eissa-aly-store.eissa0aly.workers.dev' },
    });
    expect(getAllowedCorsOrigin(allowedReq, t.env)).toBe('https://eissa-aly-store.eissa0aly.workers.dev');

    const dynamicReq = new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/products', {
      headers: { Origin: 'https://eissaaly.com' },
    });
    expect(getAllowedCorsOrigin(dynamicReq, t.env, ['https://eissaaly.com'])).toBe('https://eissaaly.com');

    const evilReq = new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/products', {
      headers: { Origin: 'https://attacker.example.com' },
    });
    expect(getAllowedCorsOrigin(evilReq, t.env, ['*', 'https://eissaaly.com'])).toBeNull();
  });

  it('blocks SSRF targets in hosting probe URL validation while allowing HTTPS hosting domains', () => {
    expect(isSafeHostingProbeUrl('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/health/deep', DEFAULT_DOMAIN_CONFIG)).toBe(true);
    expect(isSafeHostingProbeUrl('https://eissa-aly.pages.dev/', DEFAULT_DOMAIN_CONFIG)).toBe(true);
    expect(isSafeHostingProbeUrl('https://eissa-aly.netlify.app/', DEFAULT_DOMAIN_CONFIG)).toBe(true);
    expect(isSafeHostingProbeUrl('https://eissaaly.com/', DEFAULT_DOMAIN_CONFIG)).toBe(true);

    // Blocked schemes / loopback / metadata / private IPs / unknown hosts
    expect(isSafeHostingProbeUrl('http://eissa-aly-store.eissa0aly.workers.dev/', DEFAULT_DOMAIN_CONFIG)).toBe(false);
    expect(isSafeHostingProbeUrl('https://localhost/api/v1/health/deep', DEFAULT_DOMAIN_CONFIG)).toBe(false);
    expect(isSafeHostingProbeUrl('https://127.0.0.1/', DEFAULT_DOMAIN_CONFIG)).toBe(false);
    expect(isSafeHostingProbeUrl('https://169.254.169.254/latest/meta-data/', DEFAULT_DOMAIN_CONFIG)).toBe(false);
    expect(isSafeHostingProbeUrl('https://10.0.0.5/', DEFAULT_DOMAIN_CONFIG)).toBe(false);
    expect(isSafeHostingProbeUrl('https://192.168.1.1/', DEFAULT_DOMAIN_CONFIG)).toBe(false);
    expect(isSafeHostingProbeUrl('https://evil.example.org/', DEFAULT_DOMAIN_CONFIG)).toBe(false);
  });

  it('exposes /api/v1/health/deep with DB/KV/R2/product checks and zero secret leakage', async () => {
    const t = createHostingTestEnv();
    const res = await t.call('/api/v1/health/deep');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.api).toBe('ok');
    expect(body.db).toBe('ok');
    expect(body.kv).toBe('ok');
    expect(body.storage).toBe('ok');
    expect(body.productsReadable).toBe(true);
    expect(body.platformKey).toBe('cloudflare_workers');
    expect(JSON.stringify(body)).not.toContain('test-session-jwt-secret');
    expect(JSON.stringify(body)).not.toContain('test-master-encryption-key');
  });

  it('supports Hosting Control Center APIs, RBAC, central domain updates, and read-only safe order dry-run', async () => {
    const t = createHostingTestEnv();

    // Unauthenticated blocked
    expect((await t.call('/api/v1/admin/hosting/status')).status).toBe(401);

    const owner = await bootstrapOwner(t);

    // Status includes all 4 platforms and data compatibility matrix
    const statusRes = await t.call('/api/v1/admin/hosting/status', {
      headers: { Cookie: owner.cookie },
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      platforms: Array<{ platformKey: string; mode: string }>;
      dataCompatibilityMatrix: unknown[];
      domainConfig: { primaryUrl: string };
    };
    expect(statusJson.domainConfig.primaryUrl).toBe('https://eissa-aly-store.eissa0aly.workers.dev');
    expect(statusJson.platforms.map((p) => p.platformKey)).toEqual([
      'cloudflare_workers',
      'cloudflare_pages',
      'netlify_free',
      'vercel_hobby',
    ]);
    expect(statusJson.dataCompatibilityMatrix.length).toBe(8);

    // Update central domain config syncs KV CORS origins
    const domRes = await t.call('/api/v1/admin/hosting/domain-config', {
      method: 'PUT',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        primaryUrl: 'https://eissa-aly-store.eissa0aly.workers.dev',
        apiBaseUrl: 'https://eissa-aly-store.eissa0aly.workers.dev',
        allowedOrigins: ['https://eissa-aly-store.eissa0aly.workers.dev', 'https://eissa-aly.pages.dev'],
        futureCustomDomains: ['eissaaly.com', 'www.eissaaly.com'],
      }),
    });
    expect(domRes.status).toBe(200);
    expect(t.kvStore.get('config:allowed_origins:v1')).toContain('https://eissa-aly.pages.dev');

    // CORS preflight allows Idempotency-Key for allowed standby origin
    const preflight = await t.call('/api/v1/orders', {
      method: 'OPTIONS',
      headers: { Origin: 'https://eissa-aly.pages.dev' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://eissa-aly.pages.dev');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Idempotency-Key');

    // Safe synthetic order dry-run creates ZERO orders and mutates ZERO stock
    const ordersBefore = (t.sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number }).cnt;
    const stockBefore = (t.sqlite.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }).stock;
    const dryRes = await t.call('/api/v1/admin/hosting/test-order-dryrun', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf },
    });
    expect(dryRes.status).toBe(200);
    const dryJson = (await dryRes.json()) as { ok: boolean; realOrderCreated: boolean; stockMutated: boolean };
    expect(dryJson.ok).toBe(true);
    expect(dryJson.realOrderCreated).toBe(false);
    expect(dryJson.stockMutated).toBe(false);
    expect((t.sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number }).cnt).toBe(ordersBefore);
    expect((t.sqlite.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }).stock).toBe(stockBefore);
  });

  it('prevents failover on transient glitches and blocks transactional failover to static_readonly standbys', async () => {
    const t = createHostingTestEnv();
    const getPrimary = () =>
      t.sqlite.prepare(`SELECT * FROM hosting_platforms WHERE platform_key = 'cloudflare_workers'`).get() as unknown as HostingPlatformRow;

    const downOutcome = {
      ok: false,
      healthStatus: 'down' as const,
      responseMs: 5000,
      apiStatus: 'down' as const,
      dbStatus: 'down' as const,
      storageStatus: 'down' as const,
      productsReadable: false,
      authReady: false,
      message: 'Simulated outage',
    };

    const baseTime = Date.parse('2026-12-19T12:00:00Z');
    const cfg = await loadFailoverConfig(t.env.DB);

    // First failure -> transient_glitch (no failover!)
    const step1 = await recordProbeAndEvaluateFailover({
      db: t.env.DB,
      platform: getPrimary(),
      outcome: downOutcome,
      failoverConfig: cfg,
      nowMs: baseTime,
    });
    expect(step1.action).toBe('transient_glitch');
    expect(step1.activePlatformKey).toBe('cloudflare_workers');

    // Second & third failures past outage threshold -> blocks failover because standbys are static_readonly!
    await recordProbeAndEvaluateFailover({
      db: t.env.DB,
      platform: getPrimary(),
      outcome: downOutcome,
      failoverConfig: cfg,
      nowMs: baseTime + 90_000,
    });
    const step3 = await recordProbeAndEvaluateFailover({
      db: t.env.DB,
      platform: getPrimary(),
      outcome: downOutcome,
      failoverConfig: cfg,
      nowMs: baseTime + 240_000,
    });
    expect(step3.action).toBe('failover_blocked_readonly');
    expect(step3.activePlatformKey).toBe('cloudflare_workers');
    expect(step3.alertMessage).toContain('Static/Read-Only');

    // Verify recovery event logged when primary returns healthy
    const healthyOutcome = {
      ok: true,
      healthStatus: 'healthy' as const,
      responseMs: 42,
      apiStatus: 'ok' as const,
      dbStatus: 'ok' as const,
      storageStatus: 'ok' as const,
      productsReadable: true,
      authReady: true,
      message: 'Recovered',
    };
    const rec = await recordProbeAndEvaluateFailover({
      db: t.env.DB,
      platform: getPrimary(),
      outcome: healthyOutcome,
      failoverConfig: await loadFailoverConfig(t.env.DB),
      nowMs: baseTime + 300_000,
    });
    expect(rec.action).toBe('recovery_detected');

    // Data adapter exposes live D1/KV/R2 probe
    const adapter = createCloudflareDataAdapter(t.env);
    expect(adapter.supportsTransactionalWrites).toBe(true);
    expect((await adapter.probeHealth()).productsReadable).toBe(true);
  });
});
