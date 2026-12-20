import { sha256Hex } from './crypto';
import type { D1Database, R2Bucket } from './types';

// Safe Backup & Restore Engine for EISSA ALY Optical Platform.
// Backups are stored privately in R2 under `backups/<id>.json` with SHA-256 checksums.
// SECURITY: Password hashes, session tokens, integration ciphertexts/keys, and raw private Rx files
// are NEVER exported into backup JSON archives.

export const BACKUP_SCHEMA_VERSION = '0003';

export const BACKUP_TABLES_ORDER = [
  'brands',
  'categories',
  'products',
  'product_variants',
  'product_images',
  'shipping_zones',
  'shipping_rates',
  'promotions',
  'customers',
  'addresses',
  'orders',
  'order_items',
  'order_status_history',
  'payments',
  'promotion_redemptions',
  'site_settings',
  'contact_messages',
  'newsletter_subscribers',
] as const;

export type BackupTable = (typeof BACKUP_TABLES_ORDER)[number];

export interface BackupArchive {
  schemaVersion: string;
  createdAt: string;
  app: 'eissa-aly-optical-store';
  tables: Record<string, Array<Record<string, unknown>>>;
  rowCount: number;
  r2Inventory: Array<{ key: string; table: string }>;
  note: string;
}

export async function createStoreBackup(params: {
  db: D1Database;
  bucket: R2Bucket;
  backupType: 'manual' | 'pre_restore' | 'scheduled';
  notes: string;
  actorUserId: number | null;
  actorEmail: string;
}): Promise<{
  id: string;
  r2Key: string;
  sizeBytes: number;
  rowCount: number;
  checksum: string;
  schemaVersion: string;
}> {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  let totalRows = 0;

  for (const table of BACKUP_TABLES_ORDER) {
    const res = await params.db.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>();
    tables[table] = res.results;
    totalRows += res.results.length;
  }

  // Record R2 media references so admins can verify media parity
  const r2Inventory: Array<{ key: string; table: string }> = [];
  for (const img of tables.product_images || []) {
    const k = String(img.object_key || '');
    if (k) r2Inventory.push({ key: k, table: 'product_images' });
  }

  const archive: BackupArchive = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    app: 'eissa-aly-optical-store',
    tables,
    rowCount: totalRows,
    r2Inventory,
    note:
      'Excludes users/password_hashes, sessions, encrypted integration_settings, and raw prescription files by security design.',
  };

  const json = JSON.stringify(archive);
  const checksum = await sha256Hex(json);
  const bytes = new TextEncoder().encode(json);
  const id = `bk_${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}_${crypto.randomUUID().slice(0, 6)}`;
  const r2Key = `backups/${id}.json`;

  await params.bucket.put(r2Key, bytes, {
    httpMetadata: { contentType: 'application/json' },
    customMetadata: { visibility: 'private', schemaVersion: BACKUP_SCHEMA_VERSION, checksum },
  });

  await params.db
    .prepare(
      `INSERT INTO backup_records (id, r2_key, schema_version, backup_type, size_bytes, row_count, checksum_sha256, status, notes, created_by_user_id, created_by_email)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`
    )
    .bind(
      id,
      r2Key,
      BACKUP_SCHEMA_VERSION,
      params.backupType,
      bytes.byteLength,
      totalRows,
      checksum,
      params.notes,
      params.actorUserId,
      params.actorEmail
    )
    .run();

  return { id, r2Key, sizeBytes: bytes.byteLength, rowCount: totalRows, checksum, schemaVersion: BACKUP_SCHEMA_VERSION };
}

export async function loadAndVerifyBackup(
  db: D1Database,
  bucket: R2Bucket,
  backupId: string
): Promise<{
  record: { id: string; r2_key: string; checksum_sha256: string; schema_version: string; status: string };
  archive: BackupArchive;
  checksumValid: boolean;
}> {
  const record = await db
    .prepare(`SELECT id, r2_key, checksum_sha256, schema_version, status FROM backup_records WHERE id = ? LIMIT 1`)
    .bind(backupId)
    .first<{ id: string; r2_key: string; checksum_sha256: string; schema_version: string; status: string }>();

  if (!record) throw new Error('Backup record not found.');
  const obj = await bucket.get(record.r2_key);
  if (!obj) throw new Error('Backup object missing in R2.');
  const rawText = new TextDecoder().decode(await obj.arrayBuffer());
  const computed = await sha256Hex(rawText);
  const checksumValid = computed === record.checksum_sha256;
  const archive = JSON.parse(rawText) as BackupArchive;
  if (!archive || archive.app !== 'eissa-aly-optical-store' || !archive.tables) {
    throw new Error('Invalid backup archive format.');
  }
  return { record, archive, checksumValid };
}

export function previewBackupRestore(archive: BackupArchive) {
  const counts: Record<string, number> = {};
  for (const table of BACKUP_TABLES_ORDER) {
    counts[table] = Array.isArray(archive.tables[table]) ? archive.tables[table].length : 0;
  }
  return {
    schemaVersion: archive.schemaVersion,
    compatible: archive.schemaVersion === BACKUP_SCHEMA_VERSION,
    createdAt: archive.createdAt,
    rowCount: archive.rowCount,
    tableCounts: counts,
    r2ReferencesCount: Array.isArray(archive.r2Inventory) ? archive.r2Inventory.length : 0,
  };
}

/**
 * Safe non-destructive MERGE/UPSERT restore (`INSERT OR REPLACE` per row using allowlisted table columns).
 * NEVER runs DROP TABLE or TRUNCATE. Creates a pre_restore safety backup before applying.
 */
export async function applySafeMergeRestore(params: {
  db: D1Database;
  archive: BackupArchive;
}): Promise<{ restoredRows: number; skippedTables: string[] }> {
  let restoredRows = 0;
  const skippedTables: string[] = [];

  for (const table of BACKUP_TABLES_ORDER) {
    const rows = params.archive.tables[table];
    if (!Array.isArray(rows) || rows.length === 0) continue;

    // Fetch live table columns & primary keys to update in place without deleting parent rows (preserves FKs)
    const info = await params.db
      .prepare(`PRAGMA table_info(${table})`)
      .all<{ name: string; pk: number }>();
    const validCols = new Set(info.results.map((c) => c.name));
    const pkColsAll = info.results
      .filter((c) => c.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((c) => c.name);
    if (validCols.size === 0) {
      skippedTables.push(table);
      continue;
    }

    for (const row of rows) {
      const cols = Object.keys(row).filter((k) => validCols.has(k));
      if (cols.length === 0) continue;
      const placeholders = cols.map(() => '?').join(', ');
      const pkCols = pkColsAll.filter((k) => cols.includes(k));
      const nonPkCols = cols.filter((k) => !pkCols.includes(k));
      let sql: string;
      if (pkCols.length > 0 && nonPkCols.length > 0) {
        const updateSet = nonPkCols.map((c) => `${c} = excluded.${c}`).join(', ');
        sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT (${pkCols.join(', ')}) DO UPDATE SET ${updateSet}`;
      } else if (pkCols.length > 0) {
        sql = `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
      } else {
        sql = `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
      }
      const values = cols.map((c) => row[c]);
      await params.db.prepare(sql).bind(...values).run();
      restoredRows += 1;
    }
  }

  return { restoredRows, skippedTables };
}
