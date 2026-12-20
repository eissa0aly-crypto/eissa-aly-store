import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetRateLimitsForTests } from '../src/worker/auth';
import { buildCsvBuffer, buildXlsxBuffer, parseCsvText, parseXlsxBuffer } from '../src/worker/excel';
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

function createEnterpriseTestEnv(overrides?: Partial<Env>) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  const m0003 = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0003_additive_columns.sql'), 'utf-8');
  for (const stmt of m0003.split(';').map((s) => s.trim()).filter(Boolean)) {
    try {
      sqlite.exec(stmt + ';');
    } catch {
      // Idempotent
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
          : new Uint8Array(val as ArrayBuffer | Uint8Array);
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
    BOOTSTRAP_SECRET: 'ent-bootstrap-secret-123456',
    SESSION_JWT_SECRET: 'ent-jwt-secret-9876543210abcdef',
    MASTER_ENCRYPTION_KEY: 'ent-master-enc-key-0123456789abcdef',
    ALLOWED_ORIGINS: 'https://eissa.test',
    ...overrides,
  };

  const pending: Promise<unknown>[] = [];
  const ctx: ExecutionContext = { waitUntil: (p) => pending.push(p) };
  const call = (urlPath: string, init?: RequestInit) =>
    worker.fetch(new Request(`https://eissa.test${urlPath}`, init), env, ctx);

  return { env, sqlite, r2Map, call, flush: () => Promise.all(pending) };
}

function getCookie(res: Response): string {
  return (res.headers.get('set-cookie') || '').split(';')[0] || '';
}

async function bootstrapOwner(t: ReturnType<typeof createEnterpriseTestEnv>, mustRotatePassword = false) {
  const res = await t.call('/api/v1/admin/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Bootstrap-Secret': 'ent-bootstrap-secret-123456' },
    body: JSON.stringify({
      username: 'admin',
      fullName: 'Eissa Owner',
      password: 'InitialStrongPassword!1',
      mustRotatePassword,
    }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { csrfToken: string; user: { username: string; email: string; mustRotatePassword?: boolean } };
  return { cookie: getCookie(res), csrf: body.csrfToken, user: body.user };
}

describe('EISSA ALY Enterprise Upgrade Test Suite', () => {
  beforeEach(() => {
    resetRateLimitsForTests();
  });

  it('supports username-only bootstrap & login (no email required), generic auth errors, and password rotation revoking old sessions', async () => {
    const t = createEnterpriseTestEnv();
    const owner = await bootstrapOwner(t, true);
    expect(owner.user.username).toBe('admin');
    expect(owner.user.email).toBe(''); // internal placeholder hidden
    expect(owner.user.mustRotatePassword).toBe(true);

    // Generic error for unknown user vs wrong password (no enumeration)
    const badUser = await t.call('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nobody', password: 'WrongPassword123!' }),
    });
    const badPass = await t.call('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'WrongPassword123!' }),
    });
    expect(badUser.status).toBe(401);
    expect(badPass.status).toBe(401);
    expect(((await badUser.json()) as { error: string }).error).toBe(
      ((await badPass.json()) as { error: string }).error
    );

    // Valid username-only login
    const loginRes = await t.call('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'InitialStrongPassword!1' }),
    });
    expect(loginRes.status).toBe(200);
    const secondCookie = getCookie(loginRes);
    const secondCsrf = ((await loginRes.json()) as { csrfToken: string }).csrfToken;

    // Rotate password -> revokes prior sessions and clears mustRotatePassword
    const rotRes = await t.call('/api/v1/admin/change-password', {
      method: 'POST',
      headers: { Cookie: secondCookie, 'X-CSRF-Token': secondCsrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: 'InitialStrongPassword!1',
        newPassword: 'RotatedNewPassword!2026',
      }),
    });
    expect(rotRes.status).toBe(200);
    const newCookie = getCookie(rotRes);

    // Old bootstrap cookie is immediately revoked -> 401
    expect((await t.call('/api/v1/admin/me', { headers: { Cookie: owner.cookie } })).status).toBe(401);
    // New cookie works and mustRotatePassword is now false
    const meRes = await t.call('/api/v1/admin/me', { headers: { Cookie: newCookie } });
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { user: { mustRotatePassword?: boolean } }).user.mustRotatePassword).toBe(false);
  });

  it('enforces 7-role RBAC (inventory_staff & accountant)', async () => {
    const t = createEnterpriseTestEnv();
    const owner = await bootstrapOwner(t);

    // Create inventory_staff & accountant using username only
    const mkInv = await t.call('/api/v1/admin/staff', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'inv_user', fullName: 'Inv Clerk', password: 'InvPassword123!', role: 'inventory_staff' }),
    });
    expect(mkInv.status).toBe(201);

    const mkAcc = await t.call('/api/v1/admin/staff', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'acc_user', fullName: 'Accountant', password: 'AccPassword123!', role: 'accountant' }),
    });
    expect(mkAcc.status).toBe(201);

    const invLogin = await t.call('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'inv_user', password: 'InvPassword123!' }),
    });
    const invCookie = getCookie(invLogin);
    expect((await t.call('/api/v1/admin/inventory/logs', { headers: { Cookie: invCookie } })).status).toBe(200);
    expect((await t.call('/api/v1/admin/integrations', { headers: { Cookie: invCookie } })).status).toBe(403);
    expect((await t.call('/api/v1/admin/backups', { headers: { Cookie: invCookie } })).status).toBe(403);

    const accLogin = await t.call('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'acc_user', password: 'AccPassword123!' }),
    });
    const accCookie = getCookie(accLogin);
    expect((await t.call('/api/v1/admin/dashboard/analytics', { headers: { Cookie: accCookie } })).status).toBe(200);
    expect((await t.call('/api/v1/admin/excel/export/orders?format=csv', { headers: { Cookie: accCookie } })).status).toBe(200);
    expect((await t.call('/api/v1/admin/integrations', { headers: { Cookie: accCookie } })).status).toBe(403);
  });

  it('encrypts API integration keys with AES-256-GCM, hides secrets from GET/audit logs, and blocks core secret names', async () => {
    const t = createEnterpriseTestEnv();
    const owner = await bootstrapOwner(t);

    // Block reserved platform core secret names
    const blocked = await t.call('/api/v1/admin/integrations', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'MASTER_ENCRYPTION_KEY', displayName: 'Nope', category: 'other', apiKey: 'hack' }),
    });
    expect(blocked.status).toBe(403);

    // Save secret key into groq slot
    const secretKey = 'gsk_super_secret_test_value_9876';
    const upd = await t.call('/api/v1/admin/integrations/groq', {
      method: 'PUT',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: secretKey, isEnabled: true }),
    });
    expect(upd.status).toBe(200);

    // GET never leaks plaintext OR ciphertext
    const listText = await (await t.call('/api/v1/admin/integrations', { headers: { Cookie: owner.cookie } })).text();
    expect(listText).not.toContain(secretKey);
    expect(listText).not.toContain('ciphertext_b64');

    // Audit log never contains plaintext
    const auditText = await (await t.call('/api/v1/admin/audit-logs', { headers: { Cookie: owner.cookie } })).text();
    expect(auditText).not.toContain(secretKey);

    // Delete key clears and disables
    const del = await t.call('/api/v1/admin/integrations/groq', {
      method: 'DELETE',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf },
    });
    expect(del.status).toBe(200);
    const afterRow = t.sqlite.prepare(`SELECT ciphertext_b64, key_hint, is_enabled FROM integration_settings WHERE provider = 'groq'`).get() as {
      ciphertext_b64: string;
      key_hint: string;
      is_enabled: number;
    };
    expect(afterRow.ciphertext_b64).toBe('');
    expect(afterRow.key_hint).toBe('');
    expect(afterRow.is_enabled).toBe(0);
  });

  it('handles Excel .xlsx & .csv Arabic round-trip, CSV formula injection neutralization, preview, and import job logging', async () => {
    // Unit check: formula injection neutralization & Arabic UTF-8 preservation
    const headers = ['sku', 'name_en', 'name_ar', 'price_egp'];
    const rows = [{ sku: 'EA-TST-1', name_en: '=SUM(1,1)', name_ar: 'نظارة شمسية عيسى علي', price_egp: '1999.50' }];
    const csvBuf = buildCsvBuffer(headers, rows);
    const parsedCsv = parseCsvText(new TextDecoder().decode(csvBuf));
    expect(parsedCsv.rows[0].name_ar).toBe('نظارة شمسية عيسى علي');
    expect(parsedCsv.rows[0].name_en.startsWith("'=")).toBe(true);

    const xlsxBuf = buildXlsxBuffer('products', headers, rows);
    const parsedXlsx = parseXlsxBuffer(xlsxBuf);
    expect(parsedXlsx.rows[0].name_ar).toBe('نظارة شمسية عيسى علي');
    expect(parsedXlsx.rows[0].sku).toBe('EA-TST-1');

    // End-to-end API preview & import + orders export-only
    const t = createEnterpriseTestEnv();
    const owner = await bootstrapOwner(t);

    const importBuf = buildXlsxBuffer(
      'products',
      ['sku', 'name_en', 'name_ar', 'product_type', 'brand_slug', 'category_slug', 'price_egp', 'stock'],
      [
        {
          sku: 'EA-XLSX-99',
          name_en: 'XLSX Test Frame',
          name_ar: 'إطار اختبار إكسل',
          product_type: 'optical_frame',
          brand_slug: 'eissa-aly',
          category_slug: 'optical-frames',
          price_egp: '3200',
          stock: '7',
        },
        {
          sku: 'EA-XLSX-99',
          name_en: 'Duplicate SKU Row',
          name_ar: 'صف مكرر',
          product_type: 'optical_frame',
          brand_slug: 'eissa-aly',
          category_slug: 'optical-frames',
          price_egp: '3200',
          stock: '3',
        },
      ]
    );

    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(importBuf)], 'products.xlsx'));
    const prevRes = await t.call('/api/v1/admin/excel/preview/products', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf },
      body: fd,
    });
    expect(prevRes.status).toBe(200);
    const prevJson = (await prevRes.json()) as { insertCount: number; errorCount: number };
    expect(prevJson.insertCount).toBe(1);
    expect(prevJson.errorCount).toBe(1);

    const fd2 = new FormData();
    fd2.append('file', new File([new Uint8Array(importBuf)], 'products.xlsx'));
    const impRes = await t.call('/api/v1/admin/excel/import/products', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf },
      body: fd2,
    });
    expect(impRes.status).toBe(200);
    const impJson = (await impRes.json()) as { inserted: number; failed: number };
    expect(impJson.inserted).toBe(1);
    expect(impJson.failed).toBe(1);

    // Orders import blocked (export-only)
    const fd3 = new FormData();
    fd3.append('file', new File([csvBuf as unknown as BlobPart], 'orders.csv'));
    expect(
      (
        await t.call('/api/v1/admin/excel/import/orders', {
          method: 'POST',
          headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf },
          body: fd3,
        })
      ).status
    ).toBe(400);
  });

  it('creates SHA-256 verified R2 backup excluding secrets, previews restore, requires RESTORE phrase, and performs safe merge restore', async () => {
    const t = createEnterpriseTestEnv();
    const owner = await bootstrapOwner(t);

    const createRes = await t.call('/api/v1/admin/backups', {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: 'Enterprise test snapshot' }),
    });
    expect(createRes.status).toBe(201);
    const { backup } = (await createRes.json()) as { backup: { id: string; rowCount: number } };
    expect(backup.rowCount).toBeGreaterThan(0);

    // Verify archive excludes sensitive tables
    const dlText = await (await t.call(`/api/v1/admin/backups/${backup.id}/download`, { headers: { Cookie: owner.cookie } })).text();
    const parsed = JSON.parse(dlText) as { tables: Record<string, unknown[]> };
    expect(parsed.tables.users).toBeUndefined();
    expect(parsed.tables.sessions).toBeUndefined();
    expect(parsed.tables.integration_settings).toBeUndefined();
    expect(parsed.tables.products).toBeDefined();

    // Verify checksum
    const verifyRes = await t.call(`/api/v1/admin/backups/${backup.id}/verify`, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf },
    });
    expect(((await verifyRes.json()) as { checksumValid: boolean }).checksumValid).toBe(true);

    // Restore without RESTORE phrase -> 400
    const badRestore = await t.call(`/api/v1/admin/backups/${backup.id}/restore`, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmPhrase: 'WRONG' }),
    });
    expect(badRestore.status).toBe(400);

    // Mutate a product name, then safe merge restore brings original back & creates pre_restore snapshot
    t.sqlite.prepare(`UPDATE products SET name_en = 'MUTATED' WHERE id = 1`).run();
    const okRestore = await t.call(`/api/v1/admin/backups/${backup.id}/restore`, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmPhrase: 'RESTORE' }),
    });
    expect(okRestore.status).toBe(200);
    const restoreJson = (await okRestore.json()) as { restoredRows: number; safetyBackupId: string };
    expect(restoreJson.restoredRows).toBeGreaterThan(0);
    expect(restoreJson.safetyBackupId).toContain('bk_');

    const restoredProd = t.sqlite.prepare(`SELECT name_en FROM products WHERE id = 1`).get() as { name_en: string };
    expect(restoredProd.name_en).not.toBe('MUTATED');
  });

  it('enforces order idempotency, rejects invalid variantId/coupon/status, and restores stock ONCE on cancel', async () => {
    const t = createEnterpriseTestEnv();
    const owner = await bootstrapOwner(t);

    // Invalid variantId rejected -> 400
    const badVar = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Variant Test',
        phone: '+201001112233',
        countryCode: 'EG',
        city: 'Cairo',
        address: 'Zamalek',
        paymentMethod: 'cod',
        items: [{ productId: 1, variantId: 999999, quantity: 1 }],
      }),
    });
    expect(badVar.status).toBe(400);

    // Invalid coupon rejected -> 400
    const badCoupon = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Coupon Test',
        phone: '+201001112233',
        countryCode: 'EG',
        city: 'Cairo',
        address: 'Zamalek',
        paymentMethod: 'cod',
        couponCode: 'NONEXISTENT',
        items: [{ productId: 1, quantity: 1 }],
      }),
    });
    expect(badCoupon.status).toBe(400);

    // Idempotent order creation
    const stockBefore = (t.sqlite.prepare(`SELECT stock FROM products WHERE id = 1`).get() as { stock: number }).stock;
    const payload = {
      customerName: 'Idem Buyer',
      phone: '+201009991111',
      countryCode: 'EG',
      city: 'Cairo',
      address: 'New Cairo',
      paymentMethod: 'cod',
      idempotencyKey: 'idem-key-123456',
      items: [{ productId: 1, quantity: 1 }],
    };
    const r1 = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const r2 = await t.call('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    const o1 = ((await r1.json()) as { order: { id: number; orderNumber: string } }).order;
    const o2 = ((await r2.json()) as { order: { orderNumber: string } }).order;
    expect(o1.orderNumber).toBe(o2.orderNumber);
    const stockAfterOrder = (t.sqlite.prepare(`SELECT stock FROM products WHERE id = 1`).get() as { stock: number }).stock;
    expect(stockAfterOrder).toBe(stockBefore - 1);

    // Invalid status rejected -> 400
    const badStatus = await t.call(`/api/v1/admin/orders/${o1.id}/status`, {
      method: 'PATCH',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'awaiting_rx' }),
    });
    expect(badStatus.status).toBe(400);

    // Cancel twice -> stock restored EXACTLY ONCE
    await t.call(`/api/v1/admin/orders/${o1.id}/status`, {
      method: 'PATCH',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    await t.call(`/api/v1/admin/orders/${o1.id}/status`, {
      method: 'PATCH',
      headers: { Cookie: owner.cookie, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    const stockAfterCancel = (t.sqlite.prepare(`SELECT stock FROM products WHERE id = 1`).get() as { stock: number }).stock;
    expect(stockAfterCancel).toBe(stockBefore);
  });
});
