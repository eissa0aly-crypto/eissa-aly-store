import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createServer as createViteServer } from 'vite';
import worker from './src/worker/index.ts';
import { rebuildCatalogSnapshot } from './src/worker/catalogCache.ts';
import type {
  D1Database,
  D1ExecResult,
  D1PreparedStatement,
  Env,
  ExecutionContext,
  KVNamespace,
  R2Bucket,
  R2ObjectBody,
} from './src/worker/types.ts';

/**
 * AI Studio Live-Preview Host Adapter ONLY.
 *
 * NOTE: This file is NOT used in Cloudflare Workers production deployment.
 * It provides local SQLite (node:sqlite), in-memory KV, and filesystem R2 adapters
 * solely so the Vite live preview can invoke `src/worker/index.ts` inside this container.
 * For genuine Cloudflare runtime parity (local D1, KV, R2), run:
 *   npm run db:migrate:local && npm run db:seed:local && npm run dev:wrangler
 */

const DATA_DIR = path.resolve(process.cwd(), '.local');
const DB_FILE = path.join(DATA_DIR, 'store.sqlite');
const R2_DIR = path.join(DATA_DIR, 'r2');
const R2_META_FILE = path.join(R2_DIR, '_meta.json');

fs.mkdirSync(R2_DIR, { recursive: true });

const sqlite = new DatabaseSync(DB_FILE);
sqlite.exec('PRAGMA foreign_keys = ON;');
sqlite.exec('PRAGMA journal_mode = WAL;');

// Apply migrations/0001_initial.sql and additive enterprise migrations (the sole schema mechanism)
const migrationSql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0001_initial.sql'),
  'utf-8'
);
sqlite.exec(migrationSql);

const migration0002Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0002_enterprise_upgrade.sql'),
  'utf-8'
);
sqlite.exec(migration0002Sql);

const migration0004Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0004_hosting_failover.sql'),
  'utf-8'
);
sqlite.exec(migration0004Sql);

const migration0005Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0005_theme_settings.sql'),
  'utf-8'
);
sqlite.exec(migration0005Sql);

const migration0006Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0006_fonts_and_media.sql'),
  'utf-8'
);
sqlite.exec(migration0006Sql);

const migration0011Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0011_homepage_manager.sql'),
  'utf-8'
);
sqlite.exec(migration0011Sql);

// Idempotently apply additive columns from migrations/0003_additive_columns.sql
const additive0003Columns: Array<[string, string, string]> = [
  ['products', 'sku', "TEXT DEFAULT ''"],
  ['products', 'cost_piastres', 'INTEGER'],
  ['products', 'seo_title_en', "TEXT DEFAULT ''"],
  ['products', 'seo_title_ar', "TEXT DEFAULT ''"],
  ['products', 'seo_description_en', "TEXT DEFAULT ''"],
  ['products', 'seo_description_ar', "TEXT DEFAULT ''"],
  ['product_variants', 'is_active', 'INTEGER NOT NULL DEFAULT 1'],
  ['categories', 'parent_id', 'INTEGER REFERENCES categories(id) ON DELETE SET NULL'],
  ['categories', 'is_active', 'INTEGER NOT NULL DEFAULT 1'],
  ['customers', 'notes', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'idempotency_key', 'TEXT'],
  ['orders', 'stock_restored', 'INTEGER NOT NULL DEFAULT 0'],
  ['promotions', 'max_uses_per_customer', 'INTEGER'],
  ['promotions', 'applies_to_type', "TEXT NOT NULL DEFAULT 'all'"],
  ['promotions', 'applies_to_ids_json', "TEXT NOT NULL DEFAULT '[]'"],
];
for (const [table, col, def] of additive0003Columns) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === col)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
  }
}
sqlite.exec('CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);');
sqlite.exec('CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);');
sqlite.exec(
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL AND idempotency_key != '';"
);

// Idempotently seed only when catalog is empty
const existingBrands = sqlite.prepare('SELECT COUNT(*) AS cnt FROM brands').get() as { cnt: number };
if (existingBrands.cnt === 0) {
  const seedSql = fs.readFileSync(path.resolve(process.cwd(), 'seed.sql'), 'utf-8');
  sqlite.exec(seedSql);
}

const migration0012Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0012_wallet_payment.sql'),
  'utf-8'
);
sqlite.exec(migration0012Sql);

const migration0013Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0013_ensure_owner_permissions.sql'),
  'utf-8'
);
sqlite.exec(migration0013Sql);

const migration0014Sql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0014_seed_default_pages.sql'),
  'utf-8'
);
sqlite.exec(migration0014Sql);

// Idempotently apply migrations/0017_prescriptions.sql (guard ALTER TABLE columns via PRAGMA)
const migration0017Raw = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '0017_prescriptions.sql'),
  'utf-8'
);
const migration0017NoAlter = migration0017Raw
  .split('\n')
  .filter((line) => !line.trim().toUpperCase().startsWith('ALTER TABLE '))
  .join('\n');
sqlite.exec(migration0017NoAlter);
const additive0017Columns: Array<[string, string, string]> = [
  ['customers', 'trust_status', "TEXT NOT NULL DEFAULT 'new'"],
  ['orders', 'prescription_id', 'INTEGER NULL'],
];
for (const [table, col, def] of additive0017Columns) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === col)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
  }
}

function normalizeSqlParams(values: unknown[]): SQLInputValue[] {
  return values.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
    if (v instanceof Uint8Array) return v;
    return JSON.stringify(v);
  });
}

function isReadQuery(query: string): boolean {
  const trimmed = query.trim().toUpperCase();
  return trimmed.startsWith('SELECT') || trimmed.startsWith('WITH') || trimmed.startsWith('PRAGMA');
}

function createPreparedStatement(query: string, initialParams: unknown[] = []): D1PreparedStatement {
  const params = [...initialParams];
  const stmtApi: D1PreparedStatement = {
    bind(...values: unknown[]) {
      return createPreparedStatement(query, values);
    },
    async first<T = Record<string, unknown>>(columnName?: string): Promise<T | null> {
      const prepared = sqlite.prepare(query);
      const row = prepared.get(...normalizeSqlParams(params)) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (columnName) return (row[columnName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>(): Promise<D1ExecResult<T>> {
      const prepared = sqlite.prepare(query);
      const results = prepared.all(...normalizeSqlParams(params)) as T[];
      return { results, success: true, meta: { changes: 0 } };
    },
    async run<T = Record<string, unknown>>(): Promise<D1ExecResult<T>> {
      const prepared = sqlite.prepare(query);
      const info = prepared.run(...normalizeSqlParams(params));
      return {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
        },
      };
    },
    // Internal metadata used only by local batch adapter
    ...({ __query: query } as object),
  };
  return stmtApi;
}

const d1Adapter: D1Database = {
  prepare(query: string) {
    return createPreparedStatement(query);
  },
  async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1ExecResult<T>[]> {
    const out: D1ExecResult<T>[] = [];
    sqlite.exec('BEGIN IMMEDIATE;');
    try {
      for (const s of statements) {
        const rawQuery = (s as unknown as { __query?: string }).__query || '';
        if (isReadQuery(rawQuery)) {
          out.push(await s.all<T>());
        } else {
          out.push(await s.run<T>());
        }
      }
      sqlite.exec('COMMIT;');
      return out;
    } catch (err) {
      sqlite.exec('ROLLBACK;');
      throw err;
    }
  },
};

// Local KV preview adapter
const kvStore = new Map<string, { value: string; expiresAt: number | null }>();
const kvAdapter: KVNamespace = {
  async get(key: string, type?: 'text' | 'json') {
    const entry = kvStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      kvStore.delete(key);
      return null;
    }
    if (type === 'json') {
      return JSON.parse(entry.value);
    }
    return entry.value;
  },
  async put(key: string, value: string, options?: { expirationTtl?: number }) {
    const expiresAt = options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null;
    kvStore.set(key, { value, expiresAt });
  },
  async delete(key: string) {
    kvStore.delete(key);
  },
};

// Local filesystem R2 preview adapter (strictly safe path joining)
type LocalR2Meta = Record<string, { contentType?: string; size: number }>;
function loadR2Meta(): LocalR2Meta {
  try {
    return JSON.parse(fs.readFileSync(R2_META_FILE, 'utf-8')) as LocalR2Meta;
  } catch {
    return {};
  }
}
function saveR2Meta(meta: LocalR2Meta) {
  fs.writeFileSync(R2_META_FILE, JSON.stringify(meta, null, 2));
}
function resolveSafeR2Path(key: string): string {
  const safeName = key.replace(/[^a-zA-Z0-9._/-]/g, '_');
  const full = path.resolve(R2_DIR, safeName);
  if (!full.startsWith(R2_DIR + path.sep)) {
    throw new Error('Invalid storage object key.');
  }
  return full;
}

const r2Adapter: R2Bucket = {
  async put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }) {
    const filePath = resolveSafeR2Path(key);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const buf =
      typeof value === 'string'
        ? Buffer.from(value, 'utf-8')
        : value instanceof Uint8Array
          ? Buffer.from(value)
          : Buffer.from(new Uint8Array(value));
    fs.writeFileSync(filePath, buf);
    const meta = loadR2Meta();
    meta[key] = { contentType: options?.httpMetadata?.contentType, size: buf.byteLength };
    saveR2Meta(meta);
  },
  async get(key: string): Promise<R2ObjectBody | null> {
    let filePath: string;
    try {
      filePath = resolveSafeR2Path(key);
    } catch {
      return null;
    }
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    const meta = loadR2Meta()[key];
    const bytes = new Uint8Array(buf.byteLength);
    bytes.set(buf);
    return {
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      size: bytes.byteLength,
      httpMetadata: meta?.contentType ? { contentType: meta.contentType } : undefined,
      async arrayBuffer() {
        return bytes.buffer.slice(0);
      },
    };
  },
  async delete(key: string) {
    try {
      const filePath = resolveSafeR2Path(key);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      const meta = loadR2Meta();
      delete meta[key];
      saveR2Meta(meta);
    } catch {
      // Ignore invalid keys
    }
  },
};

// Ephemeral in-memory fallback ONLY for AI Studio live preview when MASTER_ENCRYPTION_KEY is unset.
// NEVER written to disk or source code, and NEVER used in Cloudflare Workers production.
const previewMasterKey =
  process.env.MASTER_ENCRYPTION_KEY && process.env.MASTER_ENCRYPTION_KEY.trim().length >= 16
    ? process.env.MASTER_ENCRYPTION_KEY.trim()
    : crypto.randomBytes(32).toString('base64url');

const env: Env = {
  DB: d1Adapter,
  CATALOG_CACHE: kvAdapter,
  MEDIA_BUCKET: r2Adapter,
  GROQ_KEYS: process.env.GROQ_KEYS,
  BOOTSTRAP_SECRET: process.env.BOOTSTRAP_SECRET,
  SESSION_JWT_SECRET: process.env.SESSION_JWT_SECRET,
  MASTER_ENCRYPTION_KEY: previewMasterKey,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  APP_URL: process.env.APP_URL,
  ENVIRONMENT: process.env.ENVIRONMENT || 'preview',
  PAYMOB_API_KEY: process.env.PAYMOB_API_KEY,
  PAYMOB_HMAC_SECRET: process.env.PAYMOB_HMAC_SECRET,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
  MAILJET_API_KEY: process.env.MAILJET_API_KEY,
  MAILJET_SECRET: process.env.MAILJET_SECRET,
  MAILJET_FROM_EMAIL: process.env.MAILJET_FROM_EMAIL,
  MAILJET_FROM_NAME: process.env.MAILJET_FROM_NAME,
  WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_BUSINESS_NUMBER: process.env.WHATSAPP_BUSINESS_NUMBER,
  WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
  WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
  TEXTBEE_API_KEY: process.env.TEXTBEE_API_KEY,
  TEXTBEE_DEVICE_ID: process.env.TEXTBEE_DEVICE_ID,
  ADMIN_2FA_ENABLED: process.env.ADMIN_2FA_ENABLED,
};

async function startServer() {
  // Warm KV catalog snapshot on boot so AI assistant never reads D1
  await rebuildCatalogSnapshot(env.DB, env.CATALOG_CACHE);

  const app = express();
  app.set('trust proxy', true);

  // Forward all /api/* requests directly to the Cloudflare Worker handler
  app.all('/api/*', async (req, res) => {
    try {
      const protocol = req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol || 'http';
      const host = req.headers['x-forwarded-host']?.toString().split(',')[0] || req.headers.host || 'localhost:3000';
      const fullUrl = `${protocol}://${host}${req.originalUrl}`;

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }

      let bodyBuffer: Buffer | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        }
        bodyBuffer = Buffer.concat(chunks);
      }

      const webReq = new Request(fullUrl, {
        method: req.method,
        headers,
        body: bodyBuffer && bodyBuffer.length > 0 ? new Uint8Array(bodyBuffer) : undefined,
      });

      const ctx: ExecutionContext = {
        waitUntil(promise: Promise<unknown>) {
          promise.catch((err) => console.error('Background task error:', err));
        },
      };

      const webRes = await worker.fetch(webReq, env, ctx);
      res.status(webRes.status);

      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') {
          res.append('Set-Cookie', value);
        } else {
          res.setHeader(key, value);
        }
      });

      const outBuf = Buffer.from(await webRes.arrayBuffer());
      res.end(outBuf);
    } catch (err) {
      console.error('Preview host adapter error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EISSA ALY optical store (preview adapter) running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start preview server:', err);
  process.exit(1);
});
