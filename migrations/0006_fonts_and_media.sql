-- Migration 0006: Font Manager, R2 Media Manager, and Dynamic Pages Manager
-- Strictly ADDITIVE migration: NO DROP TABLE, NO TRUNCATE, NO destructive changes.

CREATE TABLE IF NOT EXISTS font_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  heading_font TEXT NOT NULL DEFAULT 'Cairo',
  body_font TEXT NOT NULL DEFAULT 'Cairo',
  arabic_font TEXT NOT NULL DEFAULT 'Cairo',
  google_fonts_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER
);

INSERT OR IGNORE INTO font_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS media_files (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_media_files_folder ON media_files(folder, created_at DESC);

CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title_ar TEXT NOT NULL,
  title_en TEXT NOT NULL,
  content_json TEXT NOT NULL DEFAULT '[]',
  seo_title_ar TEXT NOT NULL DEFAULT '',
  seo_title_en TEXT NOT NULL DEFAULT '',
  seo_description_ar TEXT NOT NULL DEFAULT '',
  seo_description_en TEXT NOT NULL DEFAULT '',
  is_published INTEGER NOT NULL DEFAULT 0,
  show_in_footer INTEGER NOT NULL DEFAULT 0,
  show_in_header INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER
);

CREATE INDEX IF NOT EXISTS idx_pages_published ON pages(is_published, display_order);
