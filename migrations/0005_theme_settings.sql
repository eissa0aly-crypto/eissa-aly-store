-- Migration 0005: Customizable Storefront Theme Settings for EISSA ALY
-- Strictly ADDITIVE migration: NO DROP TABLE, NO TRUNCATE, NO destructive changes.

CREATE TABLE IF NOT EXISTS theme_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER
);

INSERT OR IGNORE INTO theme_settings (id, config_json) VALUES (
  1,
  '{"name":"luxury-gold","primary":"#C9A227","secondary":"#1F2937","accent":"#C9A227","background":"#F7F7F5","surface":"#FFFFFF","text":"#1F2937","glowIntensity":"off","mode":"light"}'
);
