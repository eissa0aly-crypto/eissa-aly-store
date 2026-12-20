# Backup & Safe Merge Restore Guide

## Overview
EISSA ALY stores structured JSON database snapshots inside your private Cloudflare R2 bucket (`MEDIA_BUCKET`) under the prefix `backups/<backup_id>.json`, indexed in D1 table `backup_records` with a **SHA-256 integrity checksum**.

## What Is Excluded (Security Policy)
Backups intentionally **NEVER** include:
- `users` / password hashes / salts
- `sessions`
- `integration_settings` (encrypted API keys)
- Raw prescription images/PDFs stored in R2

## Creating a Backup
1. Open **Admin → Backups** (requires `backup:manage` permission — `owner` or `manager`).
2. Add an optional note (e.g., `"Before seasonal sale"`) and click **Create Backup Now**.
3. The snapshot is hashed with SHA-256, saved to R2, and recorded in `backup_records`.

## Verifying Integrity & Downloading
- Click **Verify** on any row to re-read the archive from R2 and validate its SHA-256 checksum (`verified` vs `corrupted`).
- Click **JSON** to download the archive directly over an authenticated admin route (`Cache-Control: private, no-store`).

## Safe Merge Restore (Owner Only)
Restores are strictly **non-destructive** (`INSERT OR REPLACE` filtered by live `PRAGMA table_info` columns — no `DROP TABLE` or `TRUNCATE`).
1. Click **Restore** next to a backup to open the **Restore Preview** showing schema version, timestamp, and row counts per table.
2. Verify checksum is valid.
3. Type the exact confirmation phrase: `RESTORE`.
4. Click **Execute Restore**.
   - The backend automatically creates a **`pre_restore` safety backup** first.
   - Merges the selected archive's rows into the database.
   - Refreshes the KV catalog cache and records the restore in `audit_logs`.

> **Tip:** For full disaster recovery including user accounts and raw media files, combine application backups with Cloudflare D1 Time Travel / Exports and R2 bucket replication.
