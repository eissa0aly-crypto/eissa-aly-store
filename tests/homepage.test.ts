import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import { createServerSession } from '../src/worker/auth';
import {
  cloneDefaultHomepageConfig,
  validateHomepagePayload,
} from '../src/types/homepage';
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

function createMockKV() {
  const store = new Map<string, string>();
  const puts: Array<{ key: string; value: string; ttl?: number }> = [];
  const deletes: string[] = [];
  const kv = {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string, opts?: { expirationTtl?: number }) => {
      puts.push({ key, value, ttl: opts?.expirationTtl });
      store.set(key, value);
    },
    delete: async (key: string) => {
      deletes.push(key);
      store.delete(key);
    },
  } as unknown as KVNamespace;
  return { kv, store, puts, deletes };
}

function createMockR2(): R2Bucket {
  return {
    put: async () => null,
    get: async () => null,
    delete: async () => {},
  } as unknown as R2Bucket;
}

function createTestEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0005_theme_settings.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0006_fonts_and_media.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0011_homepage_manager.sql'), 'utf-8'));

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
    MEDIA_BUCKET: createMockR2(),
    SESSION_JWT_SECRET: 'test-session-jwt-secret-1234567890',
    MASTER_ENCRYPTION_KEY: 'dGVzdC1tYXN0ZXIta2V5LTMyLWJ5dGVzLWxvbmchISE=',
    ENVIRONMENT: 'test',
  };
  const ctx: ExecutionContext = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  return { sqlite, env, ctx, kvStore: kvWrap.store, kvPuts: kvWrap.puts, kvDeletes: kvWrap.deletes };
}

const BASE = 'https://eissa-aly-store.eissa0aly.workers.dev';

describe('Homepage Manager Validation', () => {
  it('accepts valid default config and rejects unsafe URLs, out-of-range values, and bad sections', () => {
    const valid = cloneDefaultHomepageConfig();
    expect(validateHomepagePayload(valid).ok).toBe(true);

    // Unsafe hero URL
    const badHeroUrl = cloneDefaultHomepageConfig();
    badHeroUrl.hero.background_image_url = 'javascript:alert(1)';
    expect(validateHomepagePayload(badHeroUrl).ok).toBe(false);

    // Unsafe carousel slide URL
    const badSlideUrl = cloneDefaultHomepageConfig();
    badSlideUrl.carousel.slides = [{ image_url: 'data:text/html,<script>', title_ar: '', title_en: '', link_href: '/' }];
    expect(validateHomepagePayload(badSlideUrl).ok).toBe(false);

    // Unsafe custom banner URL
    const badBannerUrl = cloneDefaultHomepageConfig();
    badBannerUrl.sections = badBannerUrl.sections.map((s) =>
      s.type === 'custom_banner' ? { ...s, config: { image_url: 'ftp://example.com/a.jpg' } } : s
    );
    expect(validateHomepagePayload(badBannerUrl).ok).toBe(false);

    // overlay_opacity bounds
    const lowOpacity = cloneDefaultHomepageConfig();
    lowOpacity.hero.overlay_opacity = -0.1;
    expect(validateHomepagePayload(lowOpacity).ok).toBe(false);

    const highOpacity = cloneDefaultHomepageConfig();
    highOpacity.hero.overlay_opacity = 1.2;
    expect(validateHomepagePayload(highOpacity).ok).toBe(false);

    // interval_ms bounds
    const lowInterval = cloneDefaultHomepageConfig();
    lowInterval.carousel.interval_ms = 500;
    expect(validateHomepagePayload(lowInterval).ok).toBe(false);

    const highInterval = cloneDefaultHomepageConfig();
    highInterval.carousel.interval_ms = 20000;
    expect(validateHomepagePayload(highInterval).ok).toBe(false);

    // Unknown section type
    const unknownSection = cloneDefaultHomepageConfig();
    unknownSection.sections = [
      { type: 'invalid_widget' as unknown as 'brand_marquee', enabled: true, order: 1, config: {} },
    ];
    expect(validateHomepagePayload(unknownSection).ok).toBe(false);

    // Duplicate section type
    const dupSection = cloneDefaultHomepageConfig();
    dupSection.sections = [
      { type: 'brand_marquee', enabled: true, order: 1, config: {} },
      { type: 'brand_marquee', enabled: false, order: 2, config: {} },
    ];
    expect(validateHomepagePayload(dupSection).ok).toBe(false);

    // Sanitizes dangerous hrefs in CTAs and carousel slides
    const dangerousHref = cloneDefaultHomepageConfig();
    dangerousHref.hero.cta_primary_href = 'javascript:alert(1)';
    dangerousHref.carousel.slides = [
      { image_url: '/media/slide.jpg', title_ar: 'شريحة', title_en: 'Slide', link_href: 'javascript:evil()' },
    ];
    const sanitized = validateHomepagePayload(dangerousHref);
    expect(sanitized.ok).toBe(true);
    if (sanitized.ok) {
      expect(sanitized.config.hero.cta_primary_href).toBe('/sunglasses');
      expect(sanitized.config.carousel.slides[0].link_href).toBe('');
    }
  });
});

describe('Homepage Manager Worker Routes', () => {
  it('serves GET /api/v1/homepage publicly with KV caching (300s) and no-store header', async () => {
    const { env, ctx, kvStore, kvPuts } = createTestEnv();

    const res = await worker.fetch(new Request(`${BASE}/api/v1/homepage`), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    const body = (await res.json()) as { config: ReturnType<typeof cloneDefaultHomepageConfig> };
    expect(body.config.hero.title_ar).toBeTruthy();
    expect(body.config.sections.length).toBe(6);

    expect(kvStore.has('homepage:v1')).toBe(true);
    expect(kvPuts[0]?.key).toBe('homepage:v1');
    expect(kvPuts[0]?.ttl).toBe(300);
  });

  it('enforces auth, settings:write RBAC, validation, KV invalidation, and audit logging on PUT /api/v1/admin/homepage', async () => {
    const { sqlite, env, ctx, kvStore, kvDeletes } = createTestEnv();
    const payload = cloneDefaultHomepageConfig();
    payload.hero.title_en = 'Updated Atelier Hero';
    payload.hero.overlay_opacity = 0.45;
    payload.carousel = {
      enabled: true,
      autoplay: true,
      interval_ms: 4000,
      slides: [
        {
          image_url: '/api/v1/media/slide-1.jpg',
          title_ar: 'تشكيلة الصيف',
          title_en: 'Summer Collection',
          link_href: '/sunglasses',
        },
      ],
    };

    // 1. Unauthenticated -> 401
    const unauth = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/homepage`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      env,
      ctx
    );
    expect(unauth.status).toBe(401);

    // 2. support_staff (no settings:write) -> 403
    const supportSession = await createServerSession(
      env,
      2,
      new Request(`${BASE}/api/v1/admin/login`)
    );
    const forbidden = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/homepage`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: supportSession.cookie,
          'X-CSRF-Token': supportSession.csrfToken,
        },
        body: JSON.stringify(payload),
      }),
      env,
      ctx
    );
    expect(forbidden.status).toBe(403);

    // 3. Owner invalid payload -> 400
    const ownerSession = await createServerSession(
      env,
      1,
      new Request(`${BASE}/api/v1/admin/login`)
    );
    const badRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/homepage`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: ownerSession.cookie,
          'X-CSRF-Token': ownerSession.csrfToken,
        },
        body: JSON.stringify({ ...payload, hero: { ...payload.hero, overlay_opacity: 2 } }),
      }),
      env,
      ctx
    );
    expect(badRes.status).toBe(400);

    // Prime KV cache first
    await worker.fetch(new Request(`${BASE}/api/v1/homepage`), env, ctx);
    expect(kvStore.has('homepage:v1')).toBe(true);

    // 4. Owner valid update -> 200, KV invalidated, audit log written
    const okRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/homepage`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: ownerSession.cookie,
          'X-CSRF-Token': ownerSession.csrfToken,
        },
        body: JSON.stringify(payload),
      }),
      env,
      ctx
    );
    expect(okRes.status).toBe(200);
    expect(kvDeletes).toContain('homepage:v1');

    // Public GET reflects updated data
    const afterRes = await worker.fetch(new Request(`${BASE}/api/v1/homepage`), env, ctx);
    expect(afterRes.status).toBe(200);
    const afterBody = (await afterRes.json()) as { config: ReturnType<typeof cloneDefaultHomepageConfig> };
    expect(afterBody.config.hero.title_en).toBe('Updated Atelier Hero');
    expect(afterBody.config.hero.overlay_opacity).toBe(0.45);
    expect(afterBody.config.carousel.slides).toHaveLength(1);

    // Audit log recorded 'homepage.update'
    const audit = sqlite
      .prepare(`SELECT action, target_type FROM audit_logs WHERE action = 'homepage.update' LIMIT 1`)
      .get() as { action: string; target_type: string } | undefined;
    expect(audit?.action).toBe('homepage.update');
    expect(audit?.target_type).toBe('homepage_settings');

    // Admin GET returns metadata
    const adminGet = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/homepage`, {
        headers: { Cookie: ownerSession.cookie },
      }),
      env,
      ctx
    );
    expect(adminGet.status).toBe(200);
    const adminBody = (await adminGet.json()) as { updatedByName: string | null; config: { hero: { title_en: string } } };
    expect(adminBody.updatedByName).toBe('Owner User');
    expect(adminBody.config.hero.title_en).toBe('Updated Atelier Hero');
  });
});
