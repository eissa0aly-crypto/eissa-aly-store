import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker/index';
import {
  buildOtpAuthUri,
  computeTotpCode,
  generateBackupCodes,
  generateBase32Secret,
  hmacSha256Hex,
  signVerificationToken,
  verifyAndConsumeBackupCode,
  verifyTotpCode,
} from '../src/worker/totp';
import {
  RX_SESSION_STORAGE_KEY,
  RX_SESSION_TTL_MS,
  clearRxSession,
  isRxSessionExpired,
  loadRxSession,
  maskEmail,
  maskPhone,
  saveRxSession,
  updateRxSessionMeta,
} from '../src/utils/rxSessionStorage';
import type {
  D1Database,
  D1PreparedStatement,
  Env,
  ExecutionContext,
  KVNamespace,
  R2Bucket,
} from '../src/worker/types';

function createMockD1(sqlite: DatabaseSync): D1Database {
  const norm = (vals: unknown[]): SQLInputValue[] =>
    vals.map((v) => {
      if (v === undefined || v === null) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
      if (v instanceof Uint8Array) return v;
      return JSON.stringify(v);
    });

  const makeStmt = (sql: string, bound: unknown[] = []): D1PreparedStatement => ({
    bind: (...params: unknown[]) => makeStmt(sql, params),
    first: async <T = Record<string, unknown>>() => {
      const row = sqlite.prepare(sql).get(...norm(bound));
      return (row as T) ?? null;
    },
    all: async <T = Record<string, unknown>>() => {
      const results = sqlite.prepare(sql).all(...norm(bound)) as T[];
      return { results, success: true, meta: {} };
    },
    run: async () => {
      const info = sqlite.prepare(sql).run(...norm(bound));
      return {
        results: [],
        success: true,
        meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
      };
    },
  });

  return {
    prepare: (sql: string) => makeStmt(sql),
    batch: async <T = Record<string, unknown>>(stmts: D1PreparedStatement[]) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out as unknown as Array<import('../src/worker/types').D1ExecResult<T>>;
    },
  };
}

function applyRxMigration(sqlite: DatabaseSync) {
  const sql = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0017_prescriptions.sql'), 'utf-8');
  for (const stmt of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
    const clean = stmt.replace(/^--.*$/gm, '').trim();
    if (!clean) continue;
    try {
      sqlite.exec(clean + ';');
    } catch {
      // Idempotent duplicate column skips
    }
  }
}

function createTestEnv(extraEnv: Partial<Env> = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  const m0003 = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0003_additive_columns.sql'), 'utf-8');
  for (const stmt of m0003.split(';').map((s) => s.trim()).filter(Boolean)) {
    try {
      sqlite.exec(stmt + ';');
    } catch {
      // Idempotent
    }
  }
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0012_wallet_payment.sql'), 'utf-8'));
  applyRxMigration(sqlite);

  const kvStore = new Map<string, string>();
  const kv = {
    get: async (key: string) => kvStore.get(key) ?? null,
    put: async (key: string, value: string) => {
      kvStore.set(key, value);
    },
    delete: async (key: string) => {
      kvStore.delete(key);
    },
  } as unknown as KVNamespace;

  const r2Store = new Map<string, Uint8Array>();
  const r2 = {
    put: async (key: string, val: Uint8Array | ArrayBuffer) => {
      r2Store.set(key, val instanceof Uint8Array ? val : new Uint8Array(val));
      return null;
    },
    get: async (key: string) => {
      const b = r2Store.get(key);
      if (!b) return null;
      return {
        arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        httpMetadata: { contentType: 'image/png' },
      };
    },
    delete: async (key: string) => {
      r2Store.delete(key);
    },
  } as unknown as R2Bucket;

  const env: Env = {
    DB: createMockD1(sqlite),
    CATALOG_CACHE: kv,
    MEDIA_BUCKET: r2,
    SESSION_JWT_SECRET: 'test-rx-session-secret-0123456789abcdef',
    MASTER_ENCRYPTION_KEY: 'dGVzdC1tYXN0ZXIta2V5LTMyLWJ5dGVzLWxvbmchISE=',
    BOOTSTRAP_SECRET: 'boot-secret-1234567890',
    ENVIRONMENT: 'test',
    ...extraEnv,
  };
  const ctx: ExecutionContext = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  return { sqlite, env, ctx };
}

const BASE = 'https://eissa-aly-store.eissa0aly.workers.dev';

async function bootstrapAdmin(env: Env, ctx: ExecutionContext) {
  const res = await worker.fetch(
    new Request(`${BASE}/api/v1/admin/bootstrap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bootstrap-Secret': 'boot-secret-1234567890',
      },
      body: JSON.stringify({
        username: 'rxowner',
        email: 'owner@eissaaly.test',
        fullName: 'Rx Owner',
        password: 'StrongPassword#2026!',
      }),
    }),
    env,
    ctx
  );
  expect(res.status).toBe(201);
  const cookie = res.headers.get('set-cookie')?.split(';')[0] || '';
  const data = (await res.json()) as { csrfToken: string };
  return { cookie, csrfToken: data.csrfToken };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Prescriptions & Multi-Channel OTP System', () => {
  it('applies migration 0017 idempotently and adds required tables/columns', () => {
    const { sqlite } = createTestEnv();
    // Run a second time to verify idempotency
    applyRxMigration(sqlite);

    const tables = (
      sqlite
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('prescriptions','otp_codes','verification_sessions','admin_totp')`)
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    expect(tables.sort()).toEqual(['admin_totp', 'otp_codes', 'prescriptions', 'verification_sessions']);

    const customerCols = (sqlite.prepare(`PRAGMA table_info(customers)`).all() as Array<{ name: string }>).map((c) => c.name);
    expect(customerCols).toContain('trust_status');

    const orderCols = (sqlite.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>).map((c) => c.name);
    expect(orderCols).toContain('prescription_id');
  });

  it('implements RFC 6238 TOTP and single-use hashed backup codes', async () => {
    const secret = generateBase32Secret(20);
    const now = Date.now();
    const counter = Math.floor(now / 1000 / 30);
    const codeNow = await computeTotpCode(secret, counter);
    expect(codeNow).toMatch(/^\d{6}$/);
    expect(await verifyTotpCode(secret, codeNow, 1, 30, now)).toBe(true);
    // ±1 step window works
    const codePrev = await computeTotpCode(secret, counter - 1);
    expect(await verifyTotpCode(secret, codePrev, 1, 30, now)).toBe(true);
    // 3 steps away is rejected
    const codeFar = await computeTotpCode(secret, counter - 3);
    expect(await verifyTotpCode(secret, codeFar, 1, 30, now)).toBe(false);

    const uri = buildOtpAuthUri(secret, 'admin@eissaaly.test', 'EISSA ALY');
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);

    const { plain, hashes } = await generateBackupCodes(8);
    expect(plain).toHaveLength(8);
    expect(hashes).toHaveLength(8);
    const firstCheck = await verifyAndConsumeBackupCode(plain[0], JSON.stringify(hashes));
    expect(firstCheck.valid).toBe(true);
    expect(JSON.parse(firstCheck.remainingJson)).toHaveLength(7);
    // Reusing consumed backup code must fail
    const secondCheck = await verifyAndConsumeBackupCode(plain[0], firstCheck.remainingJson);
    expect(secondCheck.valid).toBe(false);
  });

  it('skips unconfigured channels gracefully and never leaks secrets to clients', async () => {
    const { env, ctx } = createTestEnv();
    const pubRes = await worker.fetch(new Request(`${BASE}/api/v1/prescriptions/channels`), env, ctx);
    expect(pubRes.status).toBe(200);
    const pub = (await pubRes.json()) as { available: string[]; defaultChannel: string | null };
    expect(pub.available).toEqual([]);
    expect(pub.defaultChannel).toBeNull();

    // Unconfigured SMS returns 503 with alternativeChannels
    const smsRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/sms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '01011223344' }),
      }),
      env,
      ctx
    );
    expect(smsRes.status).toBe(503);

    // Admin endpoint returns boolean configured status without any secret values
    const admin = await bootstrapAdmin(env, ctx);
    const cfgRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/otp-channels`, {
        headers: { Cookie: admin.cookie },
      }),
      env,
      ctx
    );
    expect(cfgRes.status).toBe(200);
    const rawText = await cfgRes.text();
    expect(rawText).not.toContain('test-rx-session-secret');
    expect(rawText).not.toContain('boot-secret-123');
    const cfg = JSON.parse(rawText) as { configured: Record<string, boolean> };
    expect(cfg.configured).toEqual({ telegram: false, email: false, whatsapp: false, sms: false });
  });

  it('verifies Email OTP via Mailjet, enforces rate limits, and protects Prescription CRUD by ownership', async () => {
    let capturedCode = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}')) as {
          Messages?: Array<{ TextPart?: string }>;
        };
        const m = body.Messages?.[0]?.TextPart?.match(/(\d{6})/);
        if (m) capturedCode = m[1];
        return new Response(JSON.stringify({ Messages: [{ Status: 'success' }] }), { status: 200 });
      })
    );

    const { env, ctx } = createTestEnv({
      MAILJET_API_KEY: 'mj-key-secret-value',
      MAILJET_SECRET: 'mj-secret-value',
      MAILJET_FROM_EMAIL: 'noreply@eissaaly.test',
    });

    // Request 1..3 succeed, 4th rate limited (429)
    for (let i = 0; i < 3; i++) {
      const r = await worker.fetch(
        new Request(`${BASE}/api/v1/prescriptions/otp/email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'buyer@example.com' }),
        }),
        env,
        ctx
      );
      expect(r.status).toBe(200);
    }
    const r4 = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'buyer@example.com' }),
      }),
      env,
      ctx
    );
    expect(r4.status).toBe(429);
    expect(capturedCode).toMatch(/^\d{6}$/);

    // Verify wrong code fails
    const badVerify = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'buyer@example.com', code: capturedCode === '000000' ? '111111' : '000000' }),
      }),
      env,
      ctx
    );
    expect(badVerify.status).toBe(400);

    // Verify real code succeeds & returns signed X-Rx-Token
    const okVerify = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'buyer@example.com', code: capturedCode }),
      }),
      env,
      ctx
    );
    expect(okVerify.status).toBe(200);
    const verifiedData = (await okVerify.json()) as { verificationToken: string; channel: string };
    expect(verifiedData.channel).toBe('email');
    expect(verifiedData.verificationToken.startsWith('rxv.')).toBe(true);

    // Create prescription
    const createRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Rx-Token': verifiedData.verificationToken,
        },
        body: JSON.stringify({
          customer_name: 'Omar Hassan',
          customer_phone: '01099887766',
          customer_email: 'buyer@example.com',
          prescription_type: 'glasses',
          od_sphere: '-1.50',
          od_cylinder: '-0.75',
          od_axis: '180',
          os_sphere: '-1.25',
          ipd: '63',
        }),
      }),
      env,
      ctx
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; prescription: { od_sphere: string } };
    expect(created.prescription.od_sphere).toBe('-1.50');

    // List own prescriptions
    const listRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        headers: { 'X-Rx-Token': verifiedData.verificationToken },
      }),
      env,
      ctx
    );
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as { prescriptions: Array<{ id: number }> };
    expect(list.prescriptions).toHaveLength(1);

    // Unverified access is blocked
    const unauth = await worker.fetch(new Request(`${BASE}/api/v1/prescriptions`), env, ctx);
    expect(unauth.status).toBe(401);

    // Soft-delete
    const delRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/${created.id}`, {
        method: 'DELETE',
        headers: { 'X-Rx-Token': verifiedData.verificationToken },
      }),
      env,
      ctx
    );
    expect(delRes.status).toBe(200);

    // No longer in active list
    const listAfter = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        headers: { 'X-Rx-Token': verifiedData.verificationToken },
      }),
      env,
      ctx
    );
    const afterData = (await listAfter.json()) as { prescriptions: Array<{ id: number }> };
    expect(afterData.prescriptions).toHaveLength(0);

    // Admin OTP settings never leak Mailjet secrets
    const admin = await bootstrapAdmin(env, ctx);
    const adminCfg = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/otp-channels`, { headers: { Cookie: admin.cookie } }),
      env,
      ctx
    );
    const raw = await adminCfg.text();
    expect(raw).not.toContain('mj-key-secret-value');
    expect(raw).not.toContain('mj-secret-value');
  });

  it('verifies WhatsApp Reverse OTP webhook signature and completes polling session', async () => {
    const appSecret = 'wa-app-secret-test';
    const { env, ctx } = createTestEnv({
      WHATSAPP_VERIFY_TOKEN: 'wa-verify-tok',
      WHATSAPP_APP_SECRET: appSecret,
      WHATSAPP_BUSINESS_NUMBER: '201287556215',
    });

    // GET webhook challenge
    const chRes = await worker.fetch(
      new Request(`${BASE}/api/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wa-verify-tok&hub.challenge=CHALLENGE123`),
      env,
      ctx
    );
    expect(chRes.status).toBe(200);
    expect(await chRes.text()).toBe('CHALLENGE123');

    // Request Reverse OTP code
    const reqRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/whatsapp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '01055667788' }),
      }),
      env,
      ctx
    );
    expect(reqRes.status).toBe(200);
    const waReq = (await reqRes.json()) as { sessionId: string; code: string; waLink: string };
    expect(waReq.code).toMatch(/^VQ-\d{6}$/);
    expect(waReq.waLink).toContain('https://wa.me/201287556215');

    const webhookPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ from: '201055667788', text: { body: waReq.code } }],
              },
            },
          ],
        },
      ],
    });

    // Bad signature rejected
    const badSig = await worker.fetch(
      new Request(`${BASE}/api/v1/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=deadbeef' },
        body: webhookPayload,
      }),
      env,
      ctx
    );
    expect(badSig.status).toBe(403);

    // Valid signature verifies session
    const sig = await hmacSha256Hex(webhookPayload, appSecret);
    const okHook = await worker.fetch(
      new Request(`${BASE}/api/v1/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${sig}` },
        body: webhookPayload,
      }),
      env,
      ctx
    );
    expect(okHook.status).toBe(200);

    // Polling returns verified + rxv token
    const poll = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/session-status/${waReq.sessionId}`),
      env,
      ctx
    );
    const pollData = (await poll.json()) as { verified: boolean; verificationToken: string; channel: string };
    expect(pollData.verified).toBe(true);
    expect(pollData.channel).toBe('whatsapp');
    expect(pollData.verificationToken.startsWith('rxv.')).toBe(true);
  });

  it('verifies Telegram webhook secret and contact sharing flow', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    const { env, ctx } = createTestEnv({
      TELEGRAM_BOT_TOKEN: '123456:TESTTOKEN',
      TELEGRAM_BOT_USERNAME: 'eissa_test_bot',
      TELEGRAM_WEBHOOK_SECRET: 'tg-secret-xyz',
    });

    const req = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/telegram/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env,
      ctx
    );
    expect(req.status).toBe(200);
    const { sessionId, deepLink } = (await req.json()) as { sessionId: string; deepLink: string };
    expect(deepLink).toBe(`https://t.me/eissa_test_bot?start=verify_${sessionId}`);

    // Wrong webhook secret rejected
    const bad = await worker.fetch(
      new Request(`${BASE}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
        body: JSON.stringify({ message: { chat: { id: 99 }, text: `/start verify_${sessionId}` } }),
      }),
      env,
      ctx
    );
    expect(bad.status).toBe(403);

    // Valid /start + contact share
    await worker.fetch(
      new Request(`${BASE}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'tg-secret-xyz' },
        body: JSON.stringify({ message: { chat: { id: 99 }, text: `/start verify_${sessionId}` } }),
      }),
      env,
      ctx
    );
    await worker.fetch(
      new Request(`${BASE}/api/v1/telegram/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'tg-secret-xyz' },
        body: JSON.stringify({ message: { chat: { id: 99 }, contact: { phone_number: '+201022334455' } } }),
      }),
      env,
      ctx
    );

    const poll = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/session-status/${sessionId}`),
      env,
      ctx
    );
    const pollData = (await poll.json()) as { verified: boolean; phone: string; verificationToken: string };
    expect(pollData.verified).toBe(true);
    expect(pollData.phone).toBe('+201022334455');
    expect(pollData.verificationToken.startsWith('rxv.')).toBe(true);
  });

  it('auto-promotes customer to trusted when an order is marked delivered', async () => {
    const { sqlite, env, ctx } = createTestEnv();
    const admin = await bootstrapAdmin(env, ctx);
    const prod = sqlite.prepare(`SELECT id FROM products WHERE is_active = 1 AND stock > 2 LIMIT 1`).get() as { id: number };

    const createOrderRes = await worker.fetch(
      new Request(`${BASE}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Mona Said',
          phone: '01234567890',
          countryCode: 'EG',
          city: 'Cairo',
          address: '10 Maadi St',
          paymentMethod: 'cod',
          items: [{ productId: prod.id, quantity: 1 }],
        }),
      }),
      env,
      ctx
    );
    expect(createOrderRes.status).toBe(201);
    const orderData = (await createOrderRes.json()) as { order: { orderNumber: string } };
    const orderRow = sqlite
      .prepare(`SELECT id FROM orders WHERE order_number = ? LIMIT 1`)
      .get(orderData.order.orderNumber) as { id: number };

    // Mark order delivered
    const patchRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/orders/${orderRow.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrfToken,
        },
        body: JSON.stringify({ status: 'delivered' }),
      }),
      env,
      ctx
    );
    expect(patchRes.status).toBe(200);

    const cust = sqlite
      .prepare(`SELECT trust_status FROM customers WHERE phone = ? LIMIT 1`)
      .get('01234567890') as { trust_status: string } | undefined;
    expect(cust?.trust_status).toBe('trusted');
  });

  it('enforces Admin 2FA TOTP challenge on login and accepts backup code once', async () => {
    const { env, ctx } = createTestEnv();
    const admin = await bootstrapAdmin(env, ctx);

    // Setup 2FA
    const setupRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/2fa/setup`, {
        method: 'POST',
        headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrfToken },
      }),
      env,
      ctx
    );
    expect(setupRes.status).toBe(200);
    const { secret } = (await setupRes.json()) as { secret: string; otpauthUri: string };

    // Verify & enable
    const totp = await computeTotpCode(secret, Math.floor(Date.now() / 1000 / 30));
    const verifyRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/2fa/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
          'X-CSRF-Token': admin.csrfToken,
        },
        body: JSON.stringify({ code: totp }),
      }),
      env,
      ctx
    );
    expect(verifyRes.status).toBe(200);
    const { backupCodes } = (await verifyRes.json()) as { backupCodes: string[] };
    expect(backupCodes).toHaveLength(8);

    // Login without totpCode returns requires2FA challenge
    const challengeRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'rxowner', password: 'StrongPassword#2026!' }),
      }),
      env,
      ctx
    );
    expect(challengeRes.status).toBe(200);
    const ch = (await challengeRes.json()) as { requires2FA: boolean; pendingToken: string };
    expect(ch.requires2FA).toBe(true);
    expect(ch.pendingToken.startsWith('2fa.')).toBe(true);

    // Complete login with a backup code
    const login2fa = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/2fa/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingToken: ch.pendingToken, code: backupCodes[0] }),
      }),
      env,
      ctx
    );
    expect(login2fa.status).toBe(200);
    const loginData = (await login2fa.json()) as { ok: boolean; csrfToken: string };
    expect(loginData.ok).toBe(true);
    expect(loginData.csrfToken).toBeTruthy();

    // Reusing consumed backup code is rejected
    const replay = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/2fa/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingToken: ch.pendingToken, code: backupCodes[0] }),
      }),
      env,
      ctx
    );
    expect(replay.status).toBe(401);
  });

  it('persists only masked metadata in rxSessionStorage with 30-day TTL and clears expired/corrupted tokens', () => {
    const map = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (key) => map.get(key) ?? null,
      key: (idx) => Array.from(map.keys())[idx] ?? null,
      removeItem: (key) => {
        map.delete(key);
      },
      setItem: (key, value) => {
        map.set(key, value);
      },
    };

    expect(RX_SESSION_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
    expect(maskPhone('01099887766')).toBe('010****766');
    expect(maskEmail('buyer@example.com')).toBe('bu***@example.com');

    const now = Date.now();
    const saved = saveRxSession(
      {
        token: 'rxv.testbody.testsig',
        channel: 'email',
        customerName: 'Omar Hassan',
        phone: '01099887766',
        email: 'buyer@example.com',
        trustStatus: 'new',
        expiresAt: now + RX_SESSION_TTL_MS,
      },
      memoryStorage
    );
    expect(saved).not.toBeNull();

    // Ensure raw PII and medical prescription fields are never stored
    const rawStored = memoryStorage.getItem(RX_SESSION_STORAGE_KEY) ?? '';
    expect(rawStored).not.toContain('01099887766');
    expect(rawStored).not.toContain('buyer@example.com');
    expect(rawStored).not.toContain('od_sphere');
    expect(rawStored).not.toContain('prescription_type');
    expect(rawStored).toContain('010****766');
    expect(rawStored).toContain('bu***@example.com');

    // Valid restore within 30 days
    const loaded = loadRxSession(memoryStorage, now + 1000);
    expect(loaded?.token).toBe('rxv.testbody.testsig');
    expect(loaded?.customerName).toBe('Omar Hassan');
    expect(loaded?.trustStatus).toBe('new');
    expect(isRxSessionExpired(loaded, now + 1000)).toBe(false);

    // Update metadata keeps token & expiry
    const updated = updateRxSessionMeta({ customerName: 'Omar H.', trustStatus: 'trusted' }, memoryStorage);
    expect(updated?.token).toBe('rxv.testbody.testsig');
    expect(updated?.customerName).toBe('Omar H.');
    expect(updated?.trustStatus).toBe('trusted');

    // Past 30-day expiry returns null and clears storage
    expect(isRxSessionExpired(updated, now + RX_SESSION_TTL_MS + 1)).toBe(true);
    expect(loadRxSession(memoryStorage, now + RX_SESSION_TTL_MS + 1)).toBeNull();
    expect(memoryStorage.getItem(RX_SESSION_STORAGE_KEY)).toBeNull();

    // Non-rxv token and malformed JSON are auto-cleared
    memoryStorage.setItem(RX_SESSION_STORAGE_KEY, JSON.stringify({ token: 'bad.token', expiresAt: now + 10000 }));
    expect(loadRxSession(memoryStorage, now)).toBeNull();
    expect(memoryStorage.getItem(RX_SESSION_STORAGE_KEY)).toBeNull();

    memoryStorage.setItem(RX_SESSION_STORAGE_KEY, '{not-json');
    expect(loadRxSession(memoryStorage, now)).toBeNull();
    expect(memoryStorage.getItem(RX_SESSION_STORAGE_KEY)).toBeNull();

    // Explicit sign-out clear
    saveRxSession({ token: 'rxv.a.b', channel: 'sms', trustStatus: 'new' }, memoryStorage);
    clearRxSession(memoryStorage);
    expect(memoryStorage.getItem(RX_SESSION_STORAGE_KEY)).toBeNull();
  });

  it('issues 30-day verification tokens, rejects expired tokens with 401, and drives trust badge & edit refresh from API', async () => {
    let capturedCode = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}')) as {
          Messages?: Array<{ TextPart?: string }>;
        };
        const m = body.Messages?.[0]?.TextPart?.match(/(\d{6})/);
        if (m) capturedCode = m[1];
        return new Response(JSON.stringify({ Messages: [{ Status: 'success' }] }), { status: 200 });
      })
    );

    const { sqlite, env, ctx } = createTestEnv({
      MAILJET_API_KEY: 'mj-key-30d',
      MAILJET_SECRET: 'mj-sec-30d',
      MAILJET_FROM_EMAIL: 'noreply@eissaaly.test',
    });

    await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'trusted@example.com' }),
      }),
      env,
      ctx
    );
    const verifyRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/otp/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'trusted@example.com', code: capturedCode }),
      }),
      env,
      ctx
    );
    expect(verifyRes.status).toBe(200);
    const { verificationToken } = (await verifyRes.json()) as { verificationToken: string };

    // Decode payload exp and confirm ~30-day TTL (29.9 to 30.1 days)
    const bodyPart = verificationToken.split('.')[1];
    const padded = bodyPart.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(bodyPart.length / 4) * 4, '=');
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf-8')) as { exp: number };
    const remainingSec = payload.exp - Math.floor(Date.now() / 1000);
    const thirtyDaysSec = 30 * 24 * 60 * 60;
    expect(remainingSec).toBeGreaterThan(thirtyDaysSec - 120);
    expect(remainingSec).toBeLessThanOrEqual(thirtyDaysSec + 10);

    // Expired token signed with negative TTL returns 401
    const expiredToken = await signVerificationToken(
      { sid: 'expired-sid', email: 'trusted@example.com', channel: 'email' },
      env.SESSION_JWT_SECRET!,
      -60
    );
    const expiredRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        headers: { 'X-Rx-Token': expiredToken },
      }),
      env,
      ctx
    );
    expect(expiredRes.status).toBe(401);

    // Create → List → Edit → List refresh → Trust badge from API → Delete → Empty
    const createRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': verificationToken },
        body: JSON.stringify({
          customer_name: 'Nadia Karim',
          customer_phone: '01122334455',
          customer_email: 'trusted@example.com',
          prescription_type: 'glasses',
          od_sphere: '-1.00',
          os_sphere: '-1.00',
        }),
      }),
      env,
      ctx
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number };

    const list1 = (await (
      await worker.fetch(
        new Request(`${BASE}/api/v1/prescriptions`, { headers: { 'X-Rx-Token': verificationToken } }),
        env,
        ctx
      )
    ).json()) as { prescriptions: Array<{ id: number; od_sphere: string; customer_trust_status: string; is_verified: number }>; trustStatus: string };
    expect(list1.prescriptions).toHaveLength(1);
    expect(list1.prescriptions[0].od_sphere).toBe('-1.00');
    expect(list1.trustStatus).toBe('new');

    // Edit prescription
    const editRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': verificationToken },
        body: JSON.stringify({
          od_sphere: '-2.25',
          os_sphere: '-2.00',
          notes: 'Updated after checkup',
        }),
      }),
      env,
      ctx
    );
    expect(editRes.status).toBe(200);

    // Simulate customer promoted to trusted in DB, then verify API returns trusted status
    sqlite
      .prepare(`INSERT INTO customers (full_name, phone, email, trust_status) VALUES (?, ?, ?, 'trusted')`)
      .run('Nadia Karim', '01122334455', 'trusted@example.com');
    sqlite
      .prepare(`UPDATE prescriptions SET customer_trust_status = 'trusted', is_verified = 2 WHERE id = ?`)
      .run(created.id);

    const list2 = (await (
      await worker.fetch(
        new Request(`${BASE}/api/v1/prescriptions`, { headers: { 'X-Rx-Token': verificationToken } }),
        env,
        ctx
      )
    ).json()) as { prescriptions: Array<{ id: number; od_sphere: string; notes: string; customer_trust_status: string; is_verified: number }>; trustStatus: string };
    expect(list2.prescriptions).toHaveLength(1);
    expect(list2.prescriptions[0].od_sphere).toBe('-2.25');
    expect(list2.prescriptions[0].notes).toBe('Updated after checkup');
    expect(list2.prescriptions[0].customer_trust_status).toBe('trusted');
    expect(list2.prescriptions[0].is_verified).toBe(2);
    expect(list2.trustStatus).toBe('trusted');

    // Delete and confirm empty state
    const delRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/${created.id}`, {
        method: 'DELETE',
        headers: { 'X-Rx-Token': verificationToken },
      }),
      env,
      ctx
    );
    expect(delRes.status).toBe(200);

    const list3 = (await (
      await worker.fetch(
        new Request(`${BASE}/api/v1/prescriptions`, { headers: { 'X-Rx-Token': verificationToken } }),
        env,
        ctx
      )
    ).json()) as { prescriptions: unknown[] };
    expect(list3.prescriptions).toHaveLength(0);
  });

  it('returns per-request signed image URLs, enforces 403 without token, and allows admin orders:read_rx without token', async () => {
    const { env, ctx, sqlite } = createTestEnv();
    const admin = await bootstrapAdmin(env, ctx);

    // Valid minimal 1x1 PNG magic bytes
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);

    const customerToken = await signVerificationToken(
      { sid: 'img-owner-sid', phone: '+201077788899', channel: 'sms' },
      env.SESSION_JWT_SECRET!,
      3600
    );

    // Create prescription
    const createRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': customerToken },
        body: JSON.stringify({
          customer_name: 'Salma Adel',
          customer_phone: '01077788899',
          prescription_type: 'glasses',
          od_sphere: '-1.50',
          os_sphere: '-1.25',
        }),
      }),
      env,
      ctx
    );
    expect(createRes.status).toBe(201);
    const { id: rxId } = (await createRes.json()) as { id: number };

    // Upload real PNG image
    const fd = new FormData();
    fd.append('file', new File([pngBytes], 'rx.png', { type: 'image/png' }));
    const upRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/${rxId}/image`, {
        method: 'POST',
        headers: { 'X-Rx-Token': customerToken },
        body: fd,
      }),
      env,
      ctx
    );
    expect(upRes.status).toBe(201);
    const upData = (await upRes.json()) as {
      uploadId: string;
      prescription_image_url: string;
      prescription_image_signed_url: string;
    };
    expect(upData.prescription_image_signed_url).toContain('?token=');

    // Confirm raw D1 column has NO token stored
    const rawRow = sqlite
      .prepare(`SELECT prescription_image_url FROM prescriptions WHERE id = ?`)
      .get(rxId) as { prescription_image_url: string };
    expect(rawRow.prescription_image_url).toBe(`/api/v1/media/prescriptions/${upData.uploadId}`);
    expect(rawRow.prescription_image_url).not.toContain('token=');

    // GET /api/v1/prescriptions returns fresh prescription_image_signed_url
    const listRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, { headers: { 'X-Rx-Token': customerToken } }),
      env,
      ctx
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      prescriptions: Array<{ id: number; prescription_image_url: string; prescription_image_signed_url: string | null }>;
    };
    expect(listData.prescriptions).toHaveLength(1);
    const signedUrl = listData.prescriptions[0].prescription_image_signed_url!;
    expect(signedUrl).toContain(`/api/v1/media/prescriptions/${upData.uploadId}?token=`);

    // Signed URL works
    const okMedia = await worker.fetch(new Request(`${BASE}${signedUrl}`), env, ctx);
    expect(okMedia.status).toBe(200);
    expect(okMedia.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await okMedia.arrayBuffer()).byteLength).toBe(pngBytes.byteLength);

    // Missing token -> 403
    const noTok = await worker.fetch(
      new Request(`${BASE}/api/v1/media/prescriptions/${upData.uploadId}`),
      env,
      ctx
    );
    expect(noTok.status).toBe(403);

    // Invalid token -> 403
    const badTok = await worker.fetch(
      new Request(`${BASE}/api/v1/media/prescriptions/${upData.uploadId}?token=123456.invalid`),
      env,
      ctx
    );
    expect(badTok.status).toBe(403);

    // Refresh endpoint works for owner
    const refreshRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/${rxId}/image-url`, {
        headers: { 'X-Rx-Token': customerToken },
      }),
      env,
      ctx
    );
    expect(refreshRes.status).toBe(200);
    const refreshData = (await refreshRes.json()) as { prescription_image_signed_url: string };
    expect(refreshData.prescription_image_signed_url).toContain('?token=');

    // Admin with orders:read_rx can fetch raw image WITHOUT a token
    const adminRaw = await worker.fetch(
      new Request(`${BASE}/api/v1/media/prescriptions/${upData.uploadId}`, {
        headers: { Cookie: admin.cookie },
      }),
      env,
      ctx
    );
    expect(adminRaw.status).toBe(200);

    // Admin GET list also includes prescription_image_signed_url
    const adminList = (await (
      await worker.fetch(
        new Request(`${BASE}/api/v1/admin/prescriptions`, { headers: { Cookie: admin.cookie } }),
        env,
        ctx
      )
    ).json()) as { prescriptions: Array<{ id: number; prescription_image_signed_url: string | null }> };
    expect(adminList.prescriptions.find((p) => p.id === rxId)?.prescription_image_signed_url).toContain('?token=');
  });

  it('handles POST /api/v1/prescriptions/extract auth, missing GROQ_KEYS, mocked vision response, and errors safely', async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    const pngDataUrl = `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`;

    // 1. Unauthenticated -> 401
    const envNoKey = createTestEnv();
    const unauth = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: pngDataUrl }),
      }),
      envNoKey.env,
      envNoKey.ctx
    );
    expect(unauth.status).toBe(401);

    // 2. Authenticated without GROQ_KEYS -> graceful 503 not configured
    const tokNoKey = await signVerificationToken(
      { sid: 'ext-nokey', phone: '+201088899900', channel: 'sms' },
      envNoKey.env.SESSION_JWT_SECRET!,
      3600
    );
    const noKeyRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': tokNoKey },
        body: JSON.stringify({ imageBase64: pngDataUrl, lang: 'en' }),
      }),
      envNoKey.env,
      envNoKey.ctx
    );
    expect(noKeyRes.status).toBe(503);
    const noKeyData = (await noKeyRes.json()) as { configured: boolean; errorCode: string };
    expect(noKeyData.configured).toBe(false);
    expect(noKeyData.errorCode).toBe('VISION_NOT_CONFIGURED');

    // 3. Authenticated with mocked Groq Vision response -> returns parsed fields, never auto-saves
    const { env, ctx, sqlite } = createTestEnv({ GROQ_KEYS: 'gsk_super_secret_test_key_123456' });
    const ownerTok = await signVerificationToken(
      { sid: 'ext-owner', phone: '+201033344455', channel: 'sms' },
      env.SESSION_JWT_SECRET!,
      3600
    );
    const otherTok = await signVerificationToken(
      { sid: 'ext-other', phone: '+201099900011', channel: 'sms' },
      env.SESSION_JWT_SECRET!,
      3600
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    fields: {
                      prescription_type: 'glasses',
                      od_sphere: '-2.00',
                      od_cylinder: '-0.75',
                      od_axis: '180',
                      od_add: null,
                      od_pd: null,
                      os_sphere: '-1.75',
                      os_cylinder: '-0.50',
                      os_axis: '170',
                      os_add: null,
                      os_pd: null,
                      ipd: '62',
                      doctor_name: 'Dr. Tarek',
                      clinic_name: 'Cairo Vision',
                      last_eye_exam_date: '2026-10-01',
                      contact_lens_brand: null,
                      contact_lens_type: null,
                      contact_lens_base_curve: null,
                      contact_lens_diameter: null,
                      od_contact_power: null,
                      os_contact_power: null,
                    },
                    confidence: 'medium',
                    warnings: ['Handwritten axis value — please double check.'],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );

    const beforeCount = (sqlite.prepare(`SELECT COUNT(*) AS cnt FROM prescriptions`).get() as { cnt: number }).cnt;
    const extRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': ownerTok },
        body: JSON.stringify({ imageBase64: pngDataUrl, lang: 'en' }),
      }),
      env,
      ctx
    );
    expect(extRes.status).toBe(200);
    const extData = (await extRes.json()) as {
      ok: boolean;
      fields: { od_sphere: string; os_sphere: string; ipd: string; doctor_name: string };
      confidence: string;
      warnings: string[];
    };
    expect(extData.ok).toBe(true);
    expect(extData.fields.od_sphere).toBe('-2.00');
    expect(extData.fields.os_sphere).toBe('-1.75');
    expect(extData.fields.ipd).toBe('62');
    expect(extData.fields.doctor_name).toBe('Dr. Tarek');
    expect(extData.confidence).toBe('medium');
    expect(extData.warnings).toHaveLength(1);
    // Must NEVER auto-save
    const afterCount = (sqlite.prepare(`SELECT COUNT(*) AS cnt FROM prescriptions`).get() as { cnt: number }).cnt;
    expect(afterCount).toBe(beforeCount);

    // 4. Cross-customer uploadId access is forbidden (403)
    const createRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': ownerTok },
        body: JSON.stringify({
          customer_name: 'Owner',
          customer_phone: '01033344455',
          prescription_type: 'glasses',
        }),
      }),
      env,
      ctx
    );
    const { id: ownerRxId } = (await createRes.json()) as { id: number };
    const fd = new FormData();
    fd.append('file', new File([pngBytes], 'rx.png', { type: 'image/png' }));
    const upRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/${ownerRxId}/image`, {
        method: 'POST',
        headers: { 'X-Rx-Token': ownerTok },
        body: fd,
      }),
      env,
      ctx
    );
    const { uploadId } = (await upRes.json()) as { uploadId: string };

    const crossRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': otherTok },
        body: JSON.stringify({ uploadId, lang: 'en' }),
      }),
      env,
      ctx
    );
    expect(crossRes.status).toBe(403);

    // 5. Owner extracting by uploadId succeeds
    const ownerUploadExt = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': ownerTok },
        body: JSON.stringify({ uploadId, lang: 'en' }),
      }),
      env,
      ctx
    );
    expect(ownerUploadExt.status).toBe(200);

    // 6. Groq provider failure returns clean error and NEVER leaks API key
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('rate limit exceeded', { status: 429 }))
    );
    const failEnv = createTestEnv({ GROQ_KEYS: 'gsk_another_secret_key_9999999' });
    const failTok = await signVerificationToken(
      { sid: 'ext-fail', phone: '+201044455566', channel: 'sms' },
      failEnv.env.SESSION_JWT_SECRET!,
      3600
    );
    const failRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': failTok },
        body: JSON.stringify({ imageBase64: pngDataUrl, lang: 'en' }),
      }),
      failEnv.env,
      failEnv.ctx
    );
    expect(failRes.status).toBe(429);
    const failText = await failRes.text();
    expect(failText).not.toContain('gsk_another_secret_key_9999999');
  });

  it('uses Cloudflare Workers AI first for Rx extraction, falls back to Groq on model error, and degrades gracefully', async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    const pngDataUrl = `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`;

    // 1. Workers AI succeeds -> returns configured: true, provider: 'workers_ai', parsed fields (and never calls Groq)
    const fetchSpy = vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Groq should not be called when Workers AI succeeds');
      })
    );
    const aiRunOk = vi.fn(async () => ({
      response: JSON.stringify({
        fields: {
          prescription_type: 'glasses',
          od_sphere: '-3.25',
          od_cylinder: '-0.50',
          od_axis: '90',
          os_sphere: '-2.75',
          ipd: '64',
          doctor_name: 'Dr. Hany',
        },
        confidence: 'high',
        warnings: [],
      }),
    }));
    const envAi = createTestEnv({
      AI: { run: aiRunOk },
      GROQ_KEYS: 'gsk_fallback_should_not_run_123456',
    });
    const tokAi = await signVerificationToken(
      { sid: 'ext-cfai', phone: '+201055566677', channel: 'sms' },
      envAi.env.SESSION_JWT_SECRET!,
      3600
    );
    const aiRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': tokAi },
        body: JSON.stringify({ imageBase64: pngDataUrl, lang: 'en' }),
      }),
      envAi.env,
      envAi.ctx
    );
    expect(aiRes.status).toBe(200);
    const aiData = (await aiRes.json()) as {
      ok: boolean;
      configured: boolean;
      provider: string;
      fields: { od_sphere: string; os_sphere: string; ipd: string; doctor_name: string };
      confidence: string;
    };
    expect(aiData.ok).toBe(true);
    expect(aiData.configured).toBe(true);
    expect(aiData.provider).toBe('workers_ai');
    expect(aiData.fields.od_sphere).toBe('-3.25');
    expect(aiData.fields.os_sphere).toBe('-2.75');
    expect(aiData.fields.ipd).toBe('64');
    expect(aiData.fields.doctor_name).toBe('Dr. Hany');
    expect(aiData.confidence).toBe('high');
    expect(aiRunOk).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toBeDefined();

    // 2. Workers AI throws model-not-found -> falls back to Groq Vision and returns provider: 'groq'
    const aiRunMissing = vi.fn(async () => {
      throw new Error('5007: No such model');
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    fields: {
                      prescription_type: 'contacts',
                      contact_lens_brand: 'Acuvue',
                      od_contact_power: '-2.00',
                      os_contact_power: '-2.25',
                    },
                    confidence: 'medium',
                    warnings: ['Check base curve on box.'],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
    );
    const envFallback = createTestEnv({
      AI: { run: aiRunMissing },
      GROQ_KEYS: 'gsk_fallback_key_enabled_123456',
    });
    const tokFallback = await signVerificationToken(
      { sid: 'ext-fb', phone: '+201055566688', channel: 'sms' },
      envFallback.env.SESSION_JWT_SECRET!,
      3600
    );
    const fbRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': tokFallback },
        body: JSON.stringify({ imageBase64: pngDataUrl, lang: 'en' }),
      }),
      envFallback.env,
      envFallback.ctx
    );
    expect(fbRes.status).toBe(200);
    const fbData = (await fbRes.json()) as {
      ok: boolean;
      configured: boolean;
      provider: string;
      fields: { contact_lens_brand: string; od_contact_power: string };
    };
    expect(fbData.ok).toBe(true);
    expect(fbData.configured).toBe(true);
    expect(fbData.provider).toBe('groq');
    expect(fbData.fields.contact_lens_brand).toBe('Acuvue');
    expect(fbData.fields.od_contact_power).toBe('-2.00');
    expect(aiRunMissing).toHaveBeenCalledTimes(3); // Tried all 3 Workers AI models before falling back

    // 3. Workers AI model-not-found AND Groq vision models unavailable -> graceful configured: false (503)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'model not found' } }), { status: 404 }))
    );
    const envNoneAvail = createTestEnv({
      AI: { run: aiRunMissing },
      GROQ_KEYS: 'gsk_text_only_account_123456',
    });
    const tokNoneAvail = await signVerificationToken(
      { sid: 'ext-none', phone: '+201055566699', channel: 'sms' },
      envNoneAvail.env.SESSION_JWT_SECRET!,
      3600
    );
    const noneRes = await worker.fetch(
      new Request(`${BASE}/api/v1/prescriptions/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Rx-Token': tokNoneAvail },
        body: JSON.stringify({ imageBase64: pngDataUrl, lang: 'en' }),
      }),
      envNoneAvail.env,
      envNoneAvail.ctx
    );
    expect(noneRes.status).toBe(503);
    const noneData = (await noneRes.json()) as { configured: boolean; reason: string };
    expect(noneData.configured).toBe(false);
    expect(noneData.reason).toBe('no_vision_model_available');
  });
});
