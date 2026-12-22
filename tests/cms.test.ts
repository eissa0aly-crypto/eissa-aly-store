import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import { createServerSession } from '../src/worker/auth';
import {
  ALL_FONTS,
  DEFAULT_FONT_CONFIG,
  FONT_PRESETS,
  buildGoogleFontsUrl,
  validateFontPayload,
} from '../src/theme/fontEngine';
import { sanitizeHtmlAllowlist, validateAndNormalizeBlocks } from '../src/types/cms';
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

function createMockR2() {
  const objects = new Map<
    string,
    { bytes: Uint8Array; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
  >();
  const bucket = {
    put: async (
      key: string,
      value: ArrayBuffer | Uint8Array | string,
      opts?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
    ) => {
      const bytes =
        value instanceof Uint8Array
          ? new Uint8Array(value)
          : value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : new TextEncoder().encode(value);
      objects.set(key, { bytes, httpMetadata: opts?.httpMetadata, customMetadata: opts?.customMetadata });
    },
    get: async (key: string) => {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        key,
        body: entry.bytes,
        size: entry.bytes.byteLength,
        httpMetadata: entry.httpMetadata,
        customMetadata: entry.customMetadata,
        arrayBuffer: async () => entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength),
      };
    },
    delete: async (key: string) => {
      objects.delete(key);
    },
  } as unknown as R2Bucket;
  return { bucket, objects };
}

function createTestEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0005_theme_settings.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0006_fonts_and_media.sql'), 'utf-8'));

  sqlite.exec(`
    INSERT INTO users (id, email, username, full_name, password_hash, is_active) VALUES
      (1, 'owner@eissa.test', 'owner', 'Owner User', 'hash', 1),
      (2, 'support@eissa.test', 'support', 'Support User', 'hash', 1),
      (3, 'catalog@eissa.test', 'catalog', 'Catalog Staff', 'hash', 1);
    INSERT INTO user_roles (user_id, role_id)
      SELECT 1, id FROM roles WHERE name = 'owner';
    INSERT INTO user_roles (user_id, role_id)
      SELECT 2, id FROM roles WHERE name = 'support_staff';
    INSERT INTO user_roles (user_id, role_id)
      SELECT 3, id FROM roles WHERE name = 'catalog_staff';
  `);

  const kvWrap = createMockKV();
  const r2Wrap = createMockR2();
  const env: Env = {
    DB: createMockD1(sqlite),
    CATALOG_CACHE: kvWrap.kv,
    MEDIA_BUCKET: r2Wrap.bucket,
    SESSION_JWT_SECRET: 'test-session-jwt-secret-1234567890',
    MASTER_ENCRYPTION_KEY: 'dGVzdC1tYXN0ZXIta2V5LTMyLWJ5dGVzLWxvbmchISE=',
    ENVIRONMENT: 'test',
  };
  const ctx: ExecutionContext = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  return { sqlite, env, ctx, kvStore: kvWrap.store, kvDeletes: kvWrap.deletes, r2Objects: r2Wrap.objects };
}

// Valid minimal 1x1 PNG bytes
const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

const BASE = 'https://eissa-aly-store.eissa0aly.workers.dev';

describe('Font Manager Engine & API', () => {
  it('validates all 22 fonts, presets, URL restrictions, and rejects invalid names', () => {
    expect(ALL_FONTS.length).toBe(22);
    for (const preset of FONT_PRESETS) {
      expect(validateFontPayload(preset.config).ok).toBe(true);
    }
    expect(validateFontPayload({ ...DEFAULT_FONT_CONFIG, heading_font: 'Cairo; drop' }).ok).toBe(false);
    expect(
      validateFontPayload({ ...DEFAULT_FONT_CONFIG, google_fonts_url: 'https://evil.example/font.css' }).ok
    ).toBe(false);
    expect(
      validateFontPayload({
        ...DEFAULT_FONT_CONFIG,
        google_fonts_url: 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap',
      }).ok
    ).toBe(true);
    expect(buildGoogleFontsUrl(DEFAULT_FONT_CONFIG)).toContain('family=Cairo');
  });

  it('serves GET /api/v1/fonts publicly with KV caching and enforces RBAC on PUT', async () => {
    const { sqlite, env, ctx, kvStore, kvDeletes } = createTestEnv();

    const pub = await worker.fetch(new Request(`${BASE}/api/v1/fonts`), env, ctx);
    expect(pub.status).toBe(200);
    const pubData = (await pub.json()) as { fonts: typeof DEFAULT_FONT_CONFIG };
    expect(pubData.fonts.heading_font).toBe('Cairo');
    expect(kvStore.has('fonts:v1')).toBe(true);

    const payload = {
      heading_font: 'Playfair Display',
      body_font: 'DM Sans',
      arabic_font: 'Amiri',
      google_fonts_url: '',
    };

    // 401 unauthenticated
    const unauth = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/fonts`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      env,
      ctx
    );
    expect(unauth.status).toBe(401);

    // 403 support_staff
    const support = await createServerSession(env, 2, new Request(`${BASE}/`));
    const forbidden = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/fonts`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${support.token}` },
        body: JSON.stringify(payload),
      }),
      env,
      ctx
    );
    expect(forbidden.status).toBe(403);

    // 200 owner
    const owner = await createServerSession(env, 1, new Request(`${BASE}/`));
    const ok = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/fonts`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify(payload),
      }),
      env,
      ctx
    );
    expect(ok.status).toBe(200);
    expect(kvDeletes).toContain('fonts:v1');

    const audit = sqlite.prepare(`SELECT action FROM audit_logs WHERE action = 'fonts.update'`).get() as {
      action: string;
    };
    expect(audit?.action).toBe('fonts.update');

    const after = await worker.fetch(new Request(`${BASE}/api/v1/fonts`), env, ctx);
    const afterData = (await after.json()) as { fonts: typeof DEFAULT_FONT_CONFIG };
    expect(afterData.fonts.heading_font).toBe('Playfair Display');
    expect(afterData.fonts.arabic_font).toBe('Amiri');
  });
});

describe('Media Manager R2 & D1 API', () => {
  it('enforces media:write RBAC, validates magic bytes & SVG safety, supports list/filter/delete', async () => {
    const { sqlite, env, ctx, r2Objects } = createTestEnv();
    const support = await createServerSession(env, 2, new Request(`${BASE}/`));
    const catalog = await createServerSession(env, 3, new Request(`${BASE}/`));

    // 401 unauth
    const unauth = await worker.fetch(new Request(`${BASE}/api/v1/admin/media`), env, ctx);
    expect(unauth.status).toBe(401);

    // 403 support_staff (no media:write)
    const forbidden = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media`, {
        headers: { Authorization: `Bearer ${support.token}` },
      }),
      env,
      ctx
    );
    expect(forbidden.status).toBe(403);

    // Reject spoofed PNG (invalid magic bytes)
    const fakeFd = new FormData();
    fakeFd.append('file', new File([new TextEncoder().encode('not-a-png')], 'fake.png', { type: 'image/png' }));
    const spoofRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${catalog.token}` },
        body: fakeFd,
      }),
      env,
      ctx
    );
    expect(spoofRes.status).toBe(400);

    // Reject SVG with script tag
    const badSvgFd = new FormData();
    badSvgFd.append(
      'file',
      new File(['<svg><script>alert(1)</script></svg>'], 'xss.svg', { type: 'image/svg+xml' })
    );
    const badSvgRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${catalog.token}` },
        body: badSvgFd,
      }),
      env,
      ctx
    );
    expect(badSvgRes.status).toBe(400);

    // Upload valid PNG with folder
    const okFd = new FormData();
    okFd.append('file', new File([VALID_PNG], 'hero-frame.png', { type: 'image/png' }));
    okFd.append('folder', 'banners');
    const upRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${catalog.token}` },
        body: okFd,
      }),
      env,
      ctx
    );
    expect(upRes.status).toBe(201);
    const uploaded = (await upRes.json()) as { id: string; url: string; publicUrl: string; key: string };
    expect(uploaded.url).toMatch(/^\/api\/v1\/media\/[0-9a-f-]+\.png$/);
    expect(uploaded.publicUrl).toBe(uploaded.url);
    expect(r2Objects.has(uploaded.key)).toBe(true);

    // Public serve returns immutable cache + nosniff
    const serveRes = await worker.fetch(new Request(`${BASE}${uploaded.url}`), env, ctx);
    expect(serveRes.status).toBe(200);
    expect(serveRes.headers.get('Cache-Control')).toContain('immutable');
    expect(serveRes.headers.get('X-Content-Type-Options')).toBe('nosniff');

    // Upload clean SVG & verify sandbox CSP
    const svgFd = new FormData();
    svgFd.append(
      'file',
      new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'], 'mark.svg', {
        type: 'image/svg+xml',
      })
    );
    svgFd.append('folder', 'icons');
    const svgUp = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${catalog.token}` },
        body: svgFd,
      }),
      env,
      ctx
    );
    expect(svgUp.status).toBe(201);
    const svgItem = (await svgUp.json()) as { id: string; url: string };
    const svgServe = await worker.fetch(new Request(`${BASE}${svgItem.url}`), env, ctx);
    expect(svgServe.status).toBe(200);
    expect(svgServe.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(svgServe.headers.get('Content-Security-Policy')).toContain('sandbox');

    // List + filter
    const listRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media?folder=banners&q=hero`, {
        headers: { Authorization: `Bearer ${catalog.token}` },
      }),
      env,
      ctx
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { items: Array<{ id: string }>; folders: string[] };
    expect(listData.items.map((i) => i.id)).toEqual([uploaded.id]);
    expect(listData.folders).toContain('banners');
    expect(listData.folders).toContain('icons');

    // Delete removes from R2 and D1
    const delRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/media/${uploaded.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${catalog.token}` },
      }),
      env,
      ctx
    );
    expect(delRes.status).toBe(200);
    expect(r2Objects.has(uploaded.key)).toBe(false);
    const deletedRow = sqlite.prepare(`SELECT id FROM media_files WHERE id = ?`).get(uploaded.id);
    expect(deletedRow).toBeUndefined();
  });
});

describe('Pages Manager CMS & Sanitization', () => {
  it('sanitizes HTML allowlist and blocks dangerous tags/schemes', () => {
    const dirty =
      '<script>alert(1)</script><p onclick="evil()">Hello <strong>World</strong></p>' +
      '<a href="javascript:alert(2)">Bad</a><a href="https://example.com">Good</a><iframe src="x"></iframe>';
    const clean = sanitizeHtmlAllowlist(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('<iframe');
    expect(clean).toContain('<strong>World</strong>');
    expect(clean).toContain('href="https://example.com/"');

    const badBlocks = validateAndNormalizeBlocks([{ type: 'script_inject' }]);
    expect(badBlocks).toBeNull();
  });

  it('supports full RBAC-protected CRUD, slug uniqueness, and draft visibility', async () => {
    const { env, ctx } = createTestEnv();
    const owner = await createServerSession(env, 1, new Request(`${BASE}/`));
    const support = await createServerSession(env, 2, new Request(`${BASE}/`));

    const pagePayload = {
      slug: 'warranty-guide',
      title_en: 'Warranty Guide',
      title_ar: 'دليل الضمان',
      is_published: false,
      show_in_header: true,
      show_in_footer: true,
      display_order: 5,
      content_json: [
        { type: 'heading', level: 2, text_en: 'Coverage', text_ar: 'التغطية' },
        { type: 'html', html: '<p>2-year frame warranty</p><script>bad()</script>' },
        { type: 'cta', label_en: 'Shop Now', label_ar: 'تسوق الآن', href: 'javascript:alert(1)' },
      ],
    };

    // 403 for support_staff
    const forbidden = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${support.token}` },
        body: JSON.stringify(pagePayload),
      }),
      env,
      ctx
    );
    expect(forbidden.status).toBe(403);

    // Create draft page
    const createRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify(pagePayload),
      }),
      env,
      ctx
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; slug: string };

    // Duplicate slug -> 409
    const dupRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify(pagePayload),
      }),
      env,
      ctx
    );
    expect(dupRes.status).toBe(409);

    // Draft is hidden publicly
    const draftPublic = await worker.fetch(new Request(`${BASE}/api/v1/pages/warranty-guide`), env, ctx);
    expect(draftPublic.status).toBe(404);

    // Publish via PUT
    const pubUpdate = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/pages/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ is_published: true }),
      }),
      env,
      ctx
    );
    expect(pubUpdate.status).toBe(200);

    // Now visible publicly in list & detail, with sanitized HTML/CTA
    const listPub = await worker.fetch(new Request(`${BASE}/api/v1/pages`), env, ctx);
    const listPubData = (await listPub.json()) as { pages: Array<{ slug: string; show_in_header: boolean }> };
    expect(listPubData.pages.some((p) => p.slug === 'warranty-guide' && p.show_in_header)).toBe(true);

    const detailPub = await worker.fetch(new Request(`${BASE}/api/v1/pages/warranty-guide`), env, ctx);
    expect(detailPub.status).toBe(200);
    const detailData = (await detailPub.json()) as {
      page: { content_json: Array<{ type: string; html?: string; href?: string }> };
    };
    const htmlBlock = detailData.page.content_json.find((b) => b.type === 'html');
    const ctaBlock = detailData.page.content_json.find((b) => b.type === 'cta');
    expect(htmlBlock?.html).not.toContain('<script');
    expect(ctaBlock?.href).toBe('/');

    // Delete page
    const delRes = await worker.fetch(
      new Request(`${BASE}/api/v1/admin/pages/${created.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${owner.token}` },
      }),
      env,
      ctx
    );
    expect(delRes.status).toBe(200);

    const afterDel = await worker.fetch(new Request(`${BASE}/api/v1/pages/warranty-guide`), env, ctx);
    expect(afterDel.status).toBe(404);
  });
});
