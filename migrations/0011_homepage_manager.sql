-- Additive migration: Homepage Manager (single row id = 1)
-- Safe for existing production D1 databases (no destructive changes)

CREATE TABLE IF NOT EXISTS homepage_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER
);

INSERT OR IGNORE INTO homepage_settings (id, config_json)
VALUES (
  1,
  '{"hero":{"title_ar":"شوف ستايلك.. وحدد رؤيتك.","title_en":"See Your Style. Define Your Vision.","subtitle_ar":"دار نظارات خاصة ووجهة منتقاة للعلامات البصرية العالمية.","subtitle_en":"A private-label eyewear house and curated destination for international optical icons.","cta_primary_text_ar":"تسوق الشمسية","cta_primary_text_en":"Shop Sunglasses","cta_primary_href":"/sunglasses","cta_secondary_text_ar":"استكشف الطبية","cta_secondary_text_en":"Explore Optical","cta_secondary_href":"/optical-frames","background_image_url":"/src/assets/images/hero_eissa_aly_1797626936173.jpg","overlay_opacity":0.62},"sections":[{"type":"brand_marquee","enabled":true,"order":1,"config":{}},{"type":"featured_products","enabled":true,"order":2,"config":{}},{"type":"categories","enabled":true,"order":3,"config":{}},{"type":"carousel","enabled":false,"order":4,"config":{}},{"type":"custom_banner","enabled":false,"order":5,"config":{"image_url":"","title_ar":"","title_en":"","text_ar":"","text_en":"","cta_text_ar":"","cta_text_en":"","link_href":"/offers"}},{"type":"newsletter","enabled":true,"order":6,"config":{}}],"carousel":{"enabled":false,"autoplay":true,"interval_ms":5000,"slides":[]}}'
);
