import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import { createServerSession } from '../src/worker/auth';
import { DEFAULT_THEME_CONFIG, validateThemePayload } from '../src/theme/ThemeConfig';
import { THEME_PRESETS } from '../src/theme/themeEngine';
import type { D1Database, D1PreparedStatement, Env, ExecutionContext, KVNamespace } from '../src/worker/types';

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

function createMockKV() {
  const store = new Map<string, string>();
  const deletes: string[] = [];
  const kv = {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      deletes.push(key);
      store.delete(key);
    },
  } as unknown as KVNamespace;
  return { kv, store, deletes };
}

function createTestEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0005_theme_settings.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8'));

  sqlite.exec(`
    INSERT INTO users (id, email, username, full_name, password_hash, is_active) VALUES
      (1, 'owner@eissa.test', 'owner', 'Owner User', 'hash', 1),
      (2, 'support@eissa.test', 'support', 'Support User', 'hash', 1);
    INSERT INTO user_roles (user_id, role_id)
      SELECT 1, id FROM roles WHERE name = 'owner';
    INSERT INTO user_roles (user_id, role_id)
      SELECT 2, id FROM roles WHERE name = 'support_staff';
  `);

  const kvWrap = createMockKV();
  const env: Env = {
    DB: createMockD1(sqlite),
    CATALOG_CACHE: kvWrap.kv,
    MEDIA_BUCKET: {} as Env['MEDIA_BUCKET'],
    SESSION_JWT_SECRET: 'test-session-jwt-secret-1234567890',
    MASTER_ENCRYPTION_KEY: 'dGVzdC1tYXN0ZXIta2V5LTMyLWJ5dGVzLWxvbmchISE=',
    ENVIRONMENT: 'test',
  };
  const ctx: ExecutionContext = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  return { sqlite, env, ctx, kvStore: kvWrap.store, kvDeletes: kvWrap.deletes };
}

describe('Theme Engine Validation & Presets', () => {
  it('validates all built-in presets cleanly', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(7);
    for (const preset of THEME_PRESETS) {
      const res = validateThemePayload(preset.config);
      expect(res.ok).toBe(true);
    }
  });

  it('rejects unknown fields, malformed hex, invalid glowIntensity and mode', () => {
    expect(validateThemePayload({ ...DEFAULT_THEME_CONFIG, extra: 'nope' }).ok).toBe(false);
    expect(validateThemePayload({ ...DEFAULT_THEME_CONFIG, primary: '#FFF' }).ok).toBe(false);
    expect(validateThemePayload({ ...DEFAULT_THEME_CONFIG, accent: 'cyan' }).ok).toBe(false);
    expect(validateThemePayload({ ...DEFAULT_THEME_CONFIG, glowIntensity: 'ultra' }).ok).toBe(false);
    expect(validateThemePayload({ ...DEFAULT_THEME_CONFIG, mode: 'sepia' }).ok).toBe(false);
  });
});

describe('Theme Worker API (D1 + KV + RBAC)', () => {
  it('GET /api/v1/theme is public, returns whitelisted fields, and caches in KV theme:v1', async () => {
    const { env, ctx, kvStore } = createTestEnv();
    const res = await worker.fetch(new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/theme'), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const data = (await res.json()) as { theme: typeof DEFAULT_THEME_CONFIG };
    expect(data.theme.name).toBe('luxury-gold');
    expect(kvStore.has('theme:v1')).toBe(true);
    expect(Object.keys(data.theme).sort()).toEqual(Object.keys(DEFAULT_THEME_CONFIG).sort());
  });

  it('PUT /api/v1/admin/theme rejects unauthenticated (401) and non-admin (403)', async () => {
    const { env, ctx } = createTestEnv();
    const neon = THEME_PRESETS.find((p) => p.id === 'neon-cyan-pink')!.config;

    const unauth = await worker.fetch(
      new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/admin/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(neon),
      }),
      env,
      ctx
    );
    expect(unauth.status).toBe(401);

    const supportSession = await createServerSession(env, 2, new Request('https://eissa-aly-store.eissa0aly.workers.dev/'));
    const forbidden = await worker.fetch(
      new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/admin/theme', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${supportSession.token}`,
        },
        body: JSON.stringify(neon),
      }),
      env,
      ctx
    );
    expect(forbidden.status).toBe(403);
  });

  it('PUT /api/v1/admin/theme validates payload, persists in D1, invalidates theme:v1, and writes audit log', async () => {
    const { sqlite, env, ctx, kvDeletes } = createTestEnv();
    const ownerSession = await createServerSession(env, 1, new Request('https://eissa-aly-store.eissa0aly.workers.dev/'));

    // Warm cache
    await worker.fetch(new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/theme'), env, ctx);

    // Invalid payload -> 400
    const bad = await worker.fetch(
      new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/admin/theme', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerSession.token}`,
        },
        body: JSON.stringify({ ...DEFAULT_THEME_CONFIG, unknownKey: 123 }),
      }),
      env,
      ctx
    );
    expect(bad.status).toBe(400);

    // Valid cyberpunk theme -> 200
    const neon = THEME_PRESETS.find((p) => p.id === 'cyberpunk')!.config;
    const ok = await worker.fetch(
      new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/admin/theme', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerSession.token}`,
        },
        body: JSON.stringify(neon),
      }),
      env,
      ctx
    );
    expect(ok.status).toBe(200);
    expect(kvDeletes).toContain('theme:v1');

    // Audit log recorded
    const audit = sqlite.prepare(`SELECT action, target_type FROM audit_logs WHERE action = 'theme.update'`).get() as {
      action: string;
      target_type: string;
    };
    expect(audit?.action).toBe('theme.update');
    expect(audit?.target_type).toBe('theme_settings');

    // Public GET returns updated theme
    const after = await worker.fetch(new Request('https://eissa-aly-store.eissa0aly.workers.dev/api/v1/theme'), env, ctx);
    const afterData = (await after.json()) as { theme: typeof DEFAULT_THEME_CONFIG };
    expect(afterData.theme.name).toBe('cyberpunk');
    expect(afterData.theme.primary).toBe('#00F0FF');
  });
});
