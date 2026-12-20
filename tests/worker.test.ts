import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetRateLimitsForTests } from '../src/worker/auth';
import { rebuildCatalogSnapshot } from '../src/worker/catalogCache';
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

function createTestEnv(overrides?: Partial<Env>) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  const m0003 = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0003_additive_columns.sql'), 'utf-8');
  for (const stmt of m0003.split(';').map((s) => s.trim()).filter(Boolean)) {
    try {
      sqlite.exec(stmt + ';');
    } catch {
      // Idempotent column/index skip
    }
  }
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8'));

  const norm = (vals: unknown[]): SQLInputValue[] =>
    vals.map((v) => {
      if (v === undefined || v === null) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
      if (v instanceof Uint8Array) return v;
      return JSON.stringify(v);
    });

  const isRead = (q: string) => {
    const t = q.trim().toUpperCase();
    return t.startsWith('SELECT') || t.startsWith('WITH') || t.startsWith('PRAGMA');
  };

  let d1Reads = 0;

  const mkStmt = (query: string, initial: unknown[] = []): D1PreparedStatement => {
    const params = [...initial];
    return {
      bind(...vals: unknown[]) {
        return mkStmt(query, vals);
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        if (isRead(query)) d1Reads += 1;
        const row = sqlite.prepare(query).get(...norm(params)) as Record<string, unknown> | undefined;
        if (!row) return null;
        return col ? ((row[col] as T) ?? null) : (row as T);
      },
      async all<T = Record<string, unknown>>(): Promise<D1ExecResult<T>> {
        if (isRead(query)) d1Reads += 1;
        const results = sqlite.prepare(query).all(...norm(params)) as T[];
        return { results, success: true, meta: { changes: 0 } };
      },
      async run<T = Record<string, unknown>>(): Promise<D1ExecResult<T>> {
        const info = sqlite.prepare(query).run(...norm(params));
        return {
          results: [],
          success: true,
          meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) },
        };
      },
      ...({ __query: query } as object),
    };
  };

  const db: D1Database = {
    prepare: (q) => mkStmt(q),
    async batch<T = Record<string, unknown>>(stmts: D1PreparedStatement[]) {
      const out: D1ExecResult<T>[] = [];
      sqlite.exec('BEGIN IMMEDIATE;');
      try {
        for (const s of stmts) {
          const raw = (s as unknown as { __query?: string }).__query || '';
          out.push(isRead(raw) ? await s.all<T>() : await s.run<T>());
        }
        sqlite.exec('COMMIT;');
        return out;
      } catch (e) {
        sqlite.exec('ROLLBACK;');
        throw e;
      }
    },
  };

  const kvMap = new Map<string, string>();
  const kv: KVNamespace = {
    async get(key: string, type?: 'text' | 'json') {
      const val = kvMap.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, val: string) {
      kvMap.set(key, val);
    },
    async delete(key: string) {
      kvMap.delete(key);
    },
  } as KVNamespace;

  const r2Map = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const r2: R2Bucket = {
    async put(key, val, opts) {
      const bytes =
        typeof val === 'string'
          ? new TextEncoder().encode(val)
          : val instanceof Uint8Array
            ? new Uint8Array(val)
            : new Uint8Array(val);
      r2Map.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
    },
    async get(key): Promise<R2ObjectBody | null> {
      const item = r2Map.get(key);
      if (!item) return null;
      const bytes = new Uint8Array(item.bytes.byteLength);
      bytes.set(item.bytes);
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        size: bytes.byteLength,
        httpMetadata: item.contentType ? { contentType: item.contentType } : undefined,
        async arrayBuffer() {
          return bytes.buffer.slice(0);
        },
      };
    },
    async delete(key) {
      r2Map.delete(key);
    },
  };

  const env: Env = {
    DB: db,
    CATALOG_CACHE: kv,
    MEDIA_BUCKET: r2,
    BOOTSTRAP_SECRET: 'test-bootstrap-secret-123456',
    SESSION_JWT_SECRET: 'test-jwt-secret-9876543210abcdef',
    ALLOWED_ORIGINS: 'https://eissa.test',
    ...overrides,
  };

  const pending: Promise<unknown>[] = [];
  const ctx: ExecutionContext = { waitUntil: (p) => pending.push(p) };

  const call = async (urlPath: string, init?: RequestInit) => {
    const req = new Request(`https://eissa.test${urlPath}`, init);
    return worker.fetch(req, env, ctx);
  };

  return {
    env,
    sqlite,
    kvMap,
    call,
    getD1Reads: () => d1Reads,
    resetD1Reads: () => {
      d1Reads = 0;
    },
    flushBackground: () => Promise.all(pending),
  };
}

function getCookiePair(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  return setCookie.split(';')[0] || '';
}

const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

describe('EISSA ALY Cloudflare Worker API & Security Suite', () => {
  beforeEach(() => {
    resetRateLimitsForTests();
  });

  it('locks EISSA ALY first in brands and catalog regardless of sort', async () => {
    const t = createTestEnv();
    const bRes = await t.call('/api/v1/brands?marquee=1');
    expect(bRes.status).toBe(200);
    const bJson = (await bRes.json()) as { brands: Array<{ slug: string; brand_type: string }> };
    expect(bJson.brands[0].slug).toBe('eissa-aly');
    expect(bJson.brands[0].brand_type).toBe('private_label');

    const pRes = await t.call('/api/v1/products?sort=featured&limit=10');
    const pJson = (await pRes.json()) as { currency: string; products: Array<{ brand_slug: string }> };
    expect(pJson.currency).toBe('EGP');
    expect(pJson.products[0].brand_slug).toBe('eissa-aly');
  });

  it('escapes SQL LIKE wildcards, caps pagination at 50, and filters by EGP piastres', async () => {
    const t = createTestEnv();
    const wild = await t.call('/api/v1/products/search?q=%25_');
    expect(wild.status).toBe(200);
    const wildJson = (await wild.json()) as { products: unknown[] };
    expect(wildJson.products.length).toBe(0);

    const bigPage = await t.call('/api/v1/products?limit=999');
    const bigJson = (await bigPage.json()) as { pagination: { limit: number } };
    expect(bigJson.pagination.limit).toBe(50);

    const filtered = await t.call('/api/v1/products?type=sunglasses&minPricePiastres=500000&maxPricePiastres=1000000');
    const fJson = (await filtered.json()) as { products: Array<{ price_piastres: number; product_type: string }> };
    expect(fJson.products.length).toBeGreaterThan(0);
    for (const p of fJson.products) {
      expect(p.product_type).toBe('sunglasses');
      expect(p.price_piastres).toBeGreaterThanOrEqual(500000);
      expect(p.price_piastres).toBeLessThanOrEqual(1000000);
    }
  });

  it('validates shipping zones, computes server-side EGP totals, ignores tampered client prices, and separates payment_status', async () => {
    const t = createTestEnv();

    // Unsupported country (GB inactive in seed.sql)
    const badShip = await t.call('/api/v1/shipping/options?country=GB');
    expect(badShip.status).toBe(400);

    const badOrder = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Test Buyer',
        phone: '+447700900000',
        countryCode: 'GB',
        city: 'London',
        address: '10 Test St',
        paymentMethod: 'cod',
        items: [{ productId: 1, quantity: 1 }],
      }),
    });
    expect(badOrder.status).toBe(400);

    // Paymob placeholder rejected cleanly (never simulates success)
    const paymobOrder = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Test Buyer',
        phone: '+201001112222',
        countryCode: 'EG',
        city: 'Cairo',
        address: '15 Nile St',
        paymentMethod: 'paymob',
        items: [{ productId: 1, quantity: 1 }],
      }),
    });
    expect(paymobOrder.status).toBe(400);

    // Valid order with tampered total & coupon EISSA10 on product #1 (285000 piastres)
    const okOrder = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Salma Hassan',
        phone: '+201009998888',
        countryCode: 'EG',
        city: 'Cairo',
        address: '22 Maadi Rd',
        paymentMethod: 'bank_transfer',
        couponCode: 'EISSA10',
        totalPiastres: 1, // Attempted client-side tamper — MUST be ignored
        items: [{ productId: 1, quantity: 1 }],
      }),
    });
    expect(okOrder.status).toBe(201);
    const data = (await okOrder.json()) as {
      order: {
        orderNumber: string;
        subtotalPiastres: number;
        discountPiastres: number;
        shippingPiastres: number;
        totalPiastres: number;
        status: string;
        paymentStatus: string;
      };
    };
    expect(data.order.subtotalPiastres).toBe(285000);
    expect(data.order.discountPiastres).toBe(28500);
    expect(data.order.shippingPiastres).toBe(9000);
    expect(data.order.totalPiastres).toBe(265500);
    expect(data.order.status).toBe('pending');
    expect(data.order.paymentStatus).toBe('manual_review');

    // Phone verification required for tracking
    const unverified = await t.call(`/api/v1/orders/${data.order.orderNumber}?phone=000000`);
    expect(unverified.status).toBe(403);
    const verified = await t.call(`/api/v1/orders/${data.order.orderNumber}?phone=998888`);
    expect(verified.status).toBe(200);
  });

  it('prevents overselling under concurrent checkout attempts', async () => {
    const t = createTestEnv();
    t.sqlite.prepare('UPDATE products SET stock = 1 WHERE id = 1').run();

    const makeOrder = (idx: number) =>
      t.call('/api/v1/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: `Buyer ${idx}`,
          phone: `+2010000000${idx}`,
          countryCode: 'EG',
          city: 'Alexandria',
          address: 'Corniche St',
          paymentMethod: 'cod',
          items: [{ productId: 1, quantity: 1 }],
        }),
      });

    const results = await Promise.all([makeOrder(1), makeOrder(2)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);

    const after = t.sqlite.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number };
    expect(after.stock).toBe(0);
  });

  it('enforces secret-protected bootstrap, revocable sessions, CSRF, and RBAC', async () => {
    const t = createTestEnv();

    // Missing secret -> 403
    const noSecret = await t.call('/api/v1/admin/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@eissa.test', password: 'StrongPassword123!' }),
    });
    expect(noSecret.status).toBe(403);

    // Valid bootstrap -> 201
    const okBs = await t.call('/api/v1/admin/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bootstrap-Secret': 'test-bootstrap-secret-123456' },
      body: JSON.stringify({
        email: 'owner@eissa.test',
        fullName: 'Store Owner',
        password: 'StrongPassword123!',
      }),
    });
    expect(okBs.status).toBe(201);
    const ownerCookie = getCookiePair(okBs);
    const ownerBody = (await okBs.json()) as { csrfToken: string };

    // Second bootstrap attempt permanently locked -> 409
    const dupBs = await t.call('/api/v1/admin/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bootstrap-Secret': 'test-bootstrap-secret-123456' },
      body: JSON.stringify({ email: 'evil@eissa.test', password: 'StrongPassword123!' }),
    });
    expect(dupBs.status).toBe(409);

    // /api/v1/admin/me unauthenticated -> 401; authenticated -> 200
    expect((await t.call('/api/v1/admin/me')).status).toBe(401);
    expect((await t.call('/api/v1/admin/me', { headers: { Cookie: ownerCookie } })).status).toBe(200);

    // CSRF protection blocks cookie mutation without token/header
    const noCsrf = await t.call('/api/v1/admin/categories', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ name_en: 'Hacked', name_ar: 'خطأ' }),
    });
    expect(noCsrf.status).toBe(403);

    // Owner creates catalog_staff user
    const createStaff = await t.call('/api/v1/admin/staff', {
      method: 'POST',
      headers: {
        Cookie: ownerCookie,
        'Content-Type': 'application/json',
        'X-CSRF-Token': ownerBody.csrfToken,
      },
      body: JSON.stringify({
        email: 'catalog@eissa.test',
        fullName: 'Catalog Editor',
        password: 'CatalogPassword123!',
        role: 'catalog_staff',
      }),
    });
    expect(createStaff.status).toBe(201);

    // Catalog staff logs in
    const staffLogin = await t.call('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'catalog@eissa.test', password: 'CatalogPassword123!' }),
    });
    expect(staffLogin.status).toBe(200);
    const staffCookie = getCookiePair(staffLogin);
    const staffBody = (await staffLogin.json()) as { csrfToken: string };

    // RBAC: catalog_staff can read products but is denied staff:manage & audit:read
    expect((await t.call('/api/v1/admin/products', { headers: { Cookie: staffCookie } })).status).toBe(200);
    expect((await t.call('/api/v1/admin/staff', { headers: { Cookie: staffCookie } })).status).toBe(403);
    expect((await t.call('/api/v1/admin/audit-logs', { headers: { Cookie: staffCookie } })).status).toBe(403);

    // Logout immediately revokes session server-side
    const logoutRes = await t.call('/api/v1/admin/logout', {
      method: 'POST',
      headers: { Cookie: staffCookie, 'X-CSRF-Token': staffBody.csrfToken },
    });
    expect(logoutRes.status).toBe(200);
    expect((await t.call('/api/v1/admin/me', { headers: { Cookie: staffCookie } })).status).toBe(401);
  });

  it('validates R2 magic bytes and protects private prescription uploads', async () => {
    const t = createTestEnv();

    // Missing consent -> 400
    const noConsentFd = new FormData();
    noConsentFd.append('file', new File([VALID_PNG], 'rx.png', { type: 'image/png' }));
    noConsentFd.append('consent', 'false');
    expect((await t.call('/api/v1/prescriptions/upload', { method: 'POST', body: noConsentFd })).status).toBe(400);

    // Spoofed extension with invalid magic bytes -> 400
    const spoofFd = new FormData();
    spoofFd.append('file', new File([new TextEncoder().encode('<html>xss</html>')], 'rx.png', { type: 'image/png' }));
    spoofFd.append('consent', 'true');
    expect((await t.call('/api/v1/prescriptions/upload', { method: 'POST', body: spoofFd })).status).toBe(400);

    // Valid PNG with consent -> 201
    const okFd = new FormData();
    okFd.append('file', new File([VALID_PNG], 'rx.png', { type: 'image/png' }));
    okFd.append('consent', 'true');
    const upRes = await t.call('/api/v1/prescriptions/upload', { method: 'POST', body: okFd });
    expect(upRes.status).toBe(201);
    const { uploadId } = (await upRes.json()) as { uploadId: string };

    // Unauthenticated download -> 403
    expect((await t.call(`/api/v1/media/prescriptions/${uploadId}`)).status).toBe(403);
  });

  it('ensures AI chat reads strictly from KV snapshot (zero D1 reads)', async () => {
    const t = createTestEnv();

    // Cold KV -> 503 CACHE_UNAVAILABLE, zero D1 reads
    t.resetD1Reads();
    const missRes = await t.call('/api/v1/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Recommend sunglasses', lang: 'en' }),
    });
    expect(missRes.status).toBe(503);
    expect(t.getD1Reads()).toBe(0);

    // Warm KV snapshot, then verify chat does zero D1 reads even without GROQ_KEYS
    await rebuildCatalogSnapshot(t.env.DB, t.env.CATALOG_CACHE);
    t.resetD1Reads();
    const chatRes = await t.call('/api/v1/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Recommend Eissa Aly sunglasses', lang: 'en' }),
    });
    expect(chatRes.status).toBe(200);
    expect(t.getD1Reads()).toBe(0);
    const body = (await chatRes.json()) as {
      configured: boolean;
      errorCode?: string;
      recommendedProducts: unknown[];
    };
    expect(body.configured).toBe(false);
    expect(body.errorCode).toBe('GROQ_NOT_CONFIGURED');
    expect(body.recommendedProducts).toEqual([]);
  });
});
