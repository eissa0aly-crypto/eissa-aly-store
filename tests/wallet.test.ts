import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import {
  DEFAULT_WALLET_NUMBER,
  encodeWalletReference,
  parseWalletPaymentMeta,
} from '../src/worker/payments/provider';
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

function createTestEnv() {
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
      // Idempotent column/index skip
    }
  }
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0012_wallet_payment.sql'), 'utf-8'));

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

  const r2 = {
    put: async () => null,
    get: async () => null,
    delete: async () => {},
  } as unknown as R2Bucket;

  const env: Env = {
    DB: createMockD1(sqlite),
    CATALOG_CACHE: kv,
    MEDIA_BUCKET: r2,
    SESSION_JWT_SECRET: 'test-session-jwt-secret-1234567890',
    MASTER_ENCRYPTION_KEY: 'dGVzdC1tYXN0ZXIta2V5LTMyLWJ5dGVzLWxvbmchISE=',
    ENVIRONMENT: 'test',
  };
  const ctx: ExecutionContext = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  return { sqlite, env, ctx };
}

const BASE = 'https://eissa-aly-store.eissa0aly.workers.dev';

describe('Mobile Wallet Payment (01287556215)', () => {
  it('encodes and parses wallet metadata safely', () => {
    expect(DEFAULT_WALLET_NUMBER).toBe('01287556215');

    const encodedTransferred = encodeWalletReference(true, '01099887766');
    expect(encodedTransferred).toBe('WALLET:TRANSFERRED|01099887766');
    expect(parseWalletPaymentMeta('bank_transfer', encodedTransferred, 'manual_review')).toEqual({
      paymentMethod: 'wallet',
      walletTransferred: true,
      walletReference: '01099887766',
    });

    const encodedPending = encodeWalletReference(false);
    expect(encodedPending).toBe('WALLET:PENDING');
    expect(parseWalletPaymentMeta('bank_transfer', encodedPending, 'pending')).toEqual({
      paymentMethod: 'wallet',
      walletTransferred: false,
      walletReference: '',
    });

    // Verified paid status always reflects transferred=true
    expect(parseWalletPaymentMeta('bank_transfer', encodedPending, 'paid').walletTransferred).toBe(true);
  });

  it('seeds walletNumber 01287556215 into payment_config without losing existing settings', async () => {
    const { env, ctx } = createTestEnv();
    const res = await worker.fetch(new Request(`${BASE}/api/v1/settings`), env, ctx);
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      settings: {
        payment_config: {
          codEnabled: boolean;
          bankTransferEnabled: boolean;
          walletEnabled: boolean;
          walletNumber: string;
        };
      };
    };
    expect(data.settings.payment_config.codEnabled).toBe(true);
    expect(data.settings.payment_config.bankTransferEnabled).toBe(true);
    expect(data.settings.payment_config.walletEnabled).toBe(true);
    expect(data.settings.payment_config.walletNumber).toBe('01287556215');
  });

  it('creates wallet orders with Transferred status and supports phone-verified post-order confirmation', async () => {
    const { sqlite, env, ctx } = createTestEnv();
    const prod = sqlite
      .prepare(`SELECT id FROM products WHERE is_active = 1 AND stock > 2 LIMIT 1`)
      .get() as { id: number };
    expect(prod?.id).toBeTruthy();

    // 1. Place wallet order marked as transferred at checkout
    const createTransferred = await worker.fetch(
      new Request(`${BASE}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Ahmed Ali',
          phone: '01012345678',
          countryCode: 'EG',
          city: 'Cairo',
          address: '12 Zamalek St',
          paymentMethod: 'wallet',
          walletTransferred: true,
          walletReference: '01012345678',
          items: [{ productId: prod.id, quantity: 1 }],
        }),
      }),
      env,
      ctx
    );
    expect(createTransferred.status).toBe(201);
    const body1 = (await createTransferred.json()) as {
      order: {
        orderNumber: string;
        paymentMethod: string;
        paymentStatus: string;
        walletTransferred: boolean;
        walletReference: string;
      };
    };
    expect(body1.order.paymentMethod).toBe('wallet');
    expect(body1.order.paymentStatus).toBe('manual_review'); // Never auto-'paid'
    expect(body1.order.walletTransferred).toBe(true);
    expect(body1.order.walletReference).toBe('01012345678');

    // 2. Place wallet order NOT yet transferred, then confirm via /wallet-transfer
    const createPending = await worker.fetch(
      new Request(`${BASE}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Sara Hassan',
          phone: '01198765432',
          countryCode: 'EG',
          city: 'Giza',
          address: '5 Dokki St',
          paymentMethod: 'wallet',
          walletTransferred: false,
          items: [{ productId: prod.id, quantity: 1 }],
        }),
      }),
      env,
      ctx
    );
    expect(createPending.status).toBe(201);
    const body2 = (await createPending.json()) as {
      order: { orderNumber: string; paymentMethod: string; paymentStatus: string; walletTransferred: boolean };
    };
    expect(body2.order.paymentMethod).toBe('wallet');
    expect(body2.order.paymentStatus).toBe('pending');
    expect(body2.order.walletTransferred).toBe(false);

    // Wrong phone -> 403
    const badPhone = await worker.fetch(
      new Request(`${BASE}/api/v1/orders/${body2.order.orderNumber}/wallet-transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '01000000000', walletReference: 'TX-999' }),
      }),
      env,
      ctx
    );
    expect(badPhone.status).toBe(403);

    // Correct phone -> 200, marked transferred / manual_review
    const confirmOk = await worker.fetch(
      new Request(`${BASE}/api/v1/orders/${body2.order.orderNumber}/wallet-transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '01198765432', walletReference: 'TX-999' }),
      }),
      env,
      ctx
    );
    expect(confirmOk.status).toBe(200);
    const confirmBody = (await confirmOk.json()) as {
      ok: boolean;
      paymentStatus: string;
      walletTransferred: boolean;
      walletReference: string;
    };
    expect(confirmBody.ok).toBe(true);
    expect(confirmBody.paymentStatus).toBe('manual_review');
    expect(confirmBody.walletTransferred).toBe(true);
    expect(confirmBody.walletReference).toBe('TX-999');

    // Tracking GET reflects transferred state
    const track = await worker.fetch(
      new Request(`${BASE}/api/v1/orders/${body2.order.orderNumber}?phone=01198765432`),
      env,
      ctx
    );
    expect(track.status).toBe(200);
    const trackBody = (await track.json()) as {
      order: { paymentMethod: string; walletTransferred: boolean; walletReference: string };
    };
    expect(trackBody.order.paymentMethod).toBe('wallet');
    expect(trackBody.order.walletTransferred).toBe(true);
    expect(trackBody.order.walletReference).toBe('TX-999');
  });
});
