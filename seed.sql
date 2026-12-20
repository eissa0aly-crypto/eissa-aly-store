-- EISSA ALY (عيسي علي) — Idempotent Seed Data (Base Currency: EGP Piastres)
-- All demo products, orders, and international brand entries are clearly editable/removable from /admin.
-- International brands are configurable retail entries; NO official authorization is implied.

-- 1. RBAC ROLES
INSERT OR IGNORE INTO roles (id, name, description_en, description_ar) VALUES
(1, 'owner', 'Full system access including staff management and security settings.', 'صلاحيات كاملة تشمل إدارة الفريق وإعدادات الأمان.'),
(2, 'manager', 'Manage catalog, orders, customers, shipping, content, and reports.', 'إدارة الكتالوج والطلبات والعملاء والشحن والمحتوى والتقارير.'),
(3, 'catalog_staff', 'Manage products, variants, categories, brands, inventory, and media.', 'إدارة المنتجات والمتغيرات والفئات والماركات والمخزون والصور.'),
(4, 'order_staff', 'Manage orders, payment verification, and fulfillment customer details.', 'إدارة الطلبات ومراجعة الدفع وتفاصيل تجهيز الشحنات.'),
(5, 'support_staff', 'Respond to contact inquiries and perform limited order lookups.', 'الرد على الرسائل واستعلامات الطلبات المحدودة.');

-- 2. GRANULAR PERMISSIONS
INSERT OR IGNORE INTO permissions (id, code, description) VALUES
(1, 'dashboard:read', 'View admin overview KPIs'),
(2, 'products:read', 'List and inspect products'),
(3, 'products:write', 'Create, update, and delete products/variants'),
(4, 'brands:write', 'Create, update, reorder, and delete brands'),
(5, 'categories:write', 'Create, update, and delete categories'),
(6, 'inventory:write', 'Adjust stock levels and view inventory movements'),
(7, 'media:write', 'Upload and manage product images'),
(8, 'orders:read', 'List and view orders'),
(9, 'orders:write', 'Update order statuses and payment verification'),
(10, 'orders:read_rx', 'Access private customer prescription records and files'),
(11, 'customers:read', 'View customer contact profiles'),
(12, 'shipping:write', 'Configure shipping zones, destinations, and rates'),
(13, 'promotions:write', 'Create and edit discount promotions'),
(14, 'settings:write', 'Manage banners, contact/social links, and bank instructions'),
(15, 'messages:read', 'View customer contact messages'),
(16, 'messages:write', 'Update contact inquiry status'),
(17, 'staff:manage', 'Create, disable, and assign roles to staff accounts'),
(18, 'audit:read', 'Inspect immutable admin audit log'),
(19, 'cache:refresh', 'Trigger KV catalog snapshot refresh');

-- Owner: ALL permissions (1..19)
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT 1, id FROM permissions;

-- Manager: all EXCEPT staff:manage (17) and audit:read (18)
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT 2, id FROM permissions WHERE code NOT IN ('staff:manage', 'audit:read');

-- Catalog Staff
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT 3, id FROM permissions WHERE code IN (
  'dashboard:read', 'products:read', 'products:write', 'brands:write', 'categories:write', 'inventory:write', 'media:write', 'cache:refresh'
);

-- Order Staff
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT 4, id FROM permissions WHERE code IN (
  'dashboard:read', 'orders:read', 'orders:write', 'orders:read_rx', 'customers:read'
);

-- Support Staff
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT 5, id FROM permissions WHERE code IN (
  'dashboard:read', 'orders:read', 'messages:read', 'messages:write'
);

-- 3. SITE SETTINGS (Admin-configurable social links, contact, bank instructions, banners)
INSERT OR IGNORE INTO site_settings (key, value_json) VALUES
('contact_social', '{"email":"concierge@eissaaly.example","phone":"+20 100 000 0000","whatsapp":"https://wa.me/201000000000","facebook":"https://facebook.com/eissaalyeyewear","instagram":"https://instagram.com/eissaalyeyewear","hoursEn":"Sat – Thu · 10:00 – 22:00","hoursAr":"السبت – الخميس · 10:00 – 22:00"}'),
('payment_config', '{"codEnabled":true,"bankTransferEnabled":true,"bankName":"National Bank (Demo)","accountName":"EISSA ALY Optical","iban":"EG000000000000000000000000000","instructionsEn":"Transfer the exact EGP total using your Order Number as reference, then share receipt with our support team.","instructionsAr":"يرجى تحويل إجمالي المبلغ بالجنيه المصري مع كتابة رقم الطلب في المرجع وإرسال الإيصال لفريق الدعم."}'),
('homepage_banner', '{"enabled":true,"textEn":"Complimentary Egypt shipping over EGP 3,500 · Use code EISSA10 for 10% off.","textAr":"شحن مجاني داخل مصر للطلبات فوق 3,500 ج.م · استخدم كود EISSA10 لخصم 10%.","announcementEn":"Complimentary Egypt shipping over EGP 3,500 · Use code EISSA10 for 10% off.","announcementAr":"شحن مجاني داخل مصر للطلبات فوق 3,500 ج.م · استخدم كود EISSA10 لخصم 10%.","promoTitleEn":"Pair any Eissa Aly optical frame with custom high-index prescription lenses.","promoTitleAr":"أضف عدسات طبية رفيعة وعالية الجودة لأي إطار طبي من عيسي علي."}'),
('currency_config', '{"base":"EGP","baseCurrency":"EGP","indicativeUsdRate":0.020,"indicativeEurRate":0.019,"indicativeSarRate":0.075,"indicativeRates":{"USD":0.020,"EUR":0.019,"SAR":0.075,"AED":0.073},"disclaimerEn":"All charges are billed in EGP. Any secondary display is indicative only.","disclaimerAr":"يتم احتساب جميع المدفوعات بالجنيه المصري. أي عملة أخرى استرشادية فقط."}');

-- 4. SHIPPING ZONES & RATES (Integer EGP piastres: 100 = 1.00 EGP)
INSERT OR IGNORE INTO shipping_zones (id, code, name_en, name_ar, countries_json, is_active, restriction_note_en, restriction_note_ar) VALUES
(1, 'EG-METRO', 'Egypt — Cairo, Giza & Alexandria', 'مصر — القاهرة والجيزة والإسكندرية', '["EG"]', 1, '', ''),
(2, 'GCC-EXP', 'GCC Express (UAE & Saudi Arabia)', 'الشحن السريع للخليج (الإمارات والسعودية)', '["AE","SA"]', 1, 'Customs duties may apply at destination.', 'قد تطبق رسوم جمركية في بلد الوصول.'),
(3, 'KWT-JOR', 'Regional (Kuwait & Jordan)', 'إقليمي (الكويت والأردن)', '["KW","JO"]', 1, 'Rx lenses require additional processing time.', 'العدسات الطبية تتطلب وقت تجهيز إضافي.'),
(4, 'EU-UK-HOLD', 'Europe & UK (Configurable)', 'أوروبا والمملكة المتحدة (قابل للتفعيل)', '["GB","DE","FR","IT"]', 0, 'Currently disabled by admin pending carrier contract.', 'متوقف مؤقتاً لحين تفعيل شركة الشحن.');

INSERT OR IGNORE INTO shipping_rates (id, zone_id, label_en, label_ar, fee_piastres, free_threshold_piastres, estimated_min_days, estimated_max_days, is_active) VALUES
(1, 1, 'Standard Doorstep Courier', 'شحن قياسي لباب المنزل', 9000, 350000, 2, 4, 1),
(2, 2, 'International Air Express', 'شحن جوي دولي سريع', 85000, NULL, 5, 8, 1),
(3, 3, 'Regional Tracked Delivery', 'توصيل إقليمي متتبع', 65000, NULL, 4, 7, 1),
(4, 4, 'International Carrier (Inactive)', 'ناقل دولي (غير مفعل)', 140000, NULL, 7, 12, 0);

-- 5. PROMOTIONS
INSERT OR IGNORE INTO promotions (id, code, title_en, title_ar, discount_type, discount_value, min_subtotal_piastres, max_uses, is_active) VALUES
(1, 'EISSA10', '10% Off First Pair', 'خصم 10% على طلبك الأول', 'percent', 10, 150000, 500, 1),
(2, 'VISION15', '15% Off Orders Over EGP 5,000', 'خصم 15% فوق 5,000 ج.م', 'percent', 15, 500000, 250, 1),
(3, 'WELCOME200', 'EGP 200 Off', 'خصم 200 ج.م', 'fixed_piastres', 20000, 200000, 1000, 1);

-- 6. 17 BRANDS (EISSA ALY strictly private_label and display_order = 1)
INSERT OR IGNORE INTO brands (id, name_ar, name_en, slug, logo_url, description_ar, description_en, brand_type, is_active, show_in_marquee, display_order) VALUES
(1, 'عيسي علي', 'EISSA ALY', 'eissa-aly', '', 'علامتنا الخاصة للنظارات المصممة بعناية لتجمع بين الدقة البصرية والفخامة المعاصرة.', 'Our house private-label eyewear collection crafted to balance architectural form, daily comfort, and optical clarity.', 'private_label', 1, 1, 1),
(2, 'راي بان', 'RAY-BAN', 'ray-ban', '', 'مجموعة مختارة من التصاميم الكلاسيكية العصرية للنظارات الشمسية والطبية (سجل كتالوج تجريبي).', 'Selected classic and contemporary silhouettes across sun and optical frames (configurable demo catalog entry).', 'international', 1, 1, 2),
(3, 'أوكلي', 'OAKLEY', 'oakley', '', 'إطارات أداء رياضي خفيفة الوزن مصممة للوضوح والثبات.', 'Performance-driven lightweight frames engineered for everyday clarity and stability.', 'international', 1, 1, 3),
(4, 'برادا', 'PRADA', 'prada', '', 'خطوط هندسية راقية وتصاميم أسيتات جريئة بطابع أوروبي.', 'Sculptural acetate profiles and refined architectural lines for contemporary eyewear.', 'international', 1, 1, 4),
(5, 'غوتشي', 'GUCCI', 'gucci', '', 'تشكيلة مختارة من النظارات الفاخرة ذات التفاصيل المميزة.', 'Curated selection of statement luxury silhouettes and refined metal finishes.', 'international', 1, 1, 5),
(6, 'فيرساتشي', 'VERSACE', 'versace', '', 'إطارات مميزة تجمع بين الجرأة والخطوط الإيطالية الأنيقة.', 'Distinctive frames combining bold proportions with refined Italian detailing.', 'international', 1, 1, 6),
(7, 'توم فورد', 'TOM FORD', 'tom-ford', '', 'تصاميم خالدة من الأسيتات والتيتانيوم بلمسات معدنية هادئة.', 'Timeless acetate and titanium silhouettes finished with understated metal detailing.', 'international', 1, 1, 7),
(8, 'كاريرا', 'CARRERA', 'carrera', '', 'نظارات مستوحاة من التراث الرياضي الكلاسيكي براحة يومية.', 'Heritage sport-inspired eyewear profiles designed for lightweight everyday wear.', 'international', 1, 1, 8),
(9, 'بيرسول', 'PERSOL', 'persol', '', 'حرفية إيطالية كلاسيكية وتفاصيل مفاصل دقيقة ومريحة.', 'Classic Italian-inspired profiles with flexible temple ergonomics and warm tortoise tones.', 'international', 1, 1, 9),
(10, 'أرماني', 'ARMANI', 'armani', '', 'أناقة بسيطة وهادئة للنظارات اليومية والطبية.', 'Understated everyday elegance tailored for minimalist optical and sun styling.', 'international', 1, 1, 10),
(11, 'بربري', 'BURBERRY', 'burberry', '', 'توازن أنيق بين التراث البريطاني والتفاصيل العصرية.', 'Refined silhouettes bridging heritage tailoring with modern everyday wearability.', 'international', 1, 1, 11),
(12, 'مايكل كورس', 'MICHAEL KORS', 'michael-kors', '', 'تصاميم أنثوية وعصرية بألوان دافئة ومريحة.', 'Polished contemporary eyewear in warm neutral and metallic palettes.', 'international', 1, 1, 12),
(13, 'دولتشي آند غابانا', 'DOLCE & GABBANA', 'dolce-gabbana', '', 'خطوط متوسطية أنيقة وإطارات بارزة للحضور المميز.', 'Mediterranean-inspired silhouettes with expressive proportions and rich finishes.', 'international', 1, 1, 13),
(14, 'بوليس', 'POLICE', 'police', '', 'تصاميم حضرية عصرية وإطارات معدنية متينة.', 'Urban metallic and acetate styles suited for crisp everyday wear.', 'international', 1, 1, 14),
(15, 'فوغ آي وير', 'VOGUE EYEWEAR', 'vogue-eyewear', '', 'إطارات خفيفة ومتنوعة تلائم الإطلالات اليومية الحديثة.', 'Accessible fashion-forward silhouettes across optical and sun collections.', 'international', 1, 1, 15),
(16, 'موسكوت', 'MOSCOT', 'moscot', '', 'إطارات كلاسيكية مستوحاة من أرشيف النظارات الحرفية.', 'Heritage optical silhouettes inspired by archival acetate shapes and warm crystal tones.', 'international', 1, 1, 16),
(17, 'جنتل مونستر', 'GENTLE MONSTER', 'gentle-monster', '', 'تصاميم فنية معمارية ذات أبعاد جريئة ومعاصرة.', 'Avant-garde architectural silhouettes featuring sculptural volumes and tinted lenses.', 'international', 1, 1, 17);

-- 7. 5 CATEGORIES
INSERT OR IGNORE INTO categories (id, slug, name_ar, name_en, description_ar, description_en, image_url, display_order) VALUES
(1, 'sunglasses', 'النظارات الشمسية', 'Sunglasses', 'عدسات بحماية UV400 وإطارات أسيتات وتيتانيوم مصممة لكل موسم.', 'UV400 protective lenses paired with sculpted acetate and titanium frames.', '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 1),
(2, 'optical-frames', 'الإطارات الطبية', 'Optical Frames', 'إطارات طبية خفيفة ومريحة جاهزة لتركيب العدسات حسب وصفتك.', 'Balanced, lightweight optical frames ready for custom prescription lens fitting.', '/src/assets/images/cat_optical_frames_1797626936784.jpg', 2),
(3, 'contact-lenses', 'العدسات اللاصقة', 'Contact Lenses', 'عدسات يومية وشهرية شفافة وملونة وطبية بقياسات دقيقة.', 'Daily and monthly clear, colored, toric, and multifocal lens options.', '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 3),
(4, 'prescription-lenses', 'العدسات الطبية', 'Prescription Lenses', 'خيارات عدسات أحادية الرؤية وحماية الضوء الأزرق وفوتوكروميك ومتعددة البؤر.', 'Single vision, blue-light, anti-reflective, photochromic, and progressive lenses.', '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 4),
(5, 'accessories', 'الإكسسوارات والعناية', 'Accessories', 'حافظات جلدية، سلاسل تيتانيوم، وأطقم تنظيف عالية الدقة.', 'Structured cases, titanium chains, microfiber cloths, and lens care essentials.', '/src/assets/images/story_craftsmanship_1797626940276.jpg', 5);

-- 8. 42 DEMO PRODUCTS (Prices in exact INTEGER EGP piastres, 100 = 1.00 EGP)
-- SUNGLASSES (1-13)
INSERT OR IGNORE INTO products (id, slug, name_ar, name_en, description_ar, description_en, price_piastres, compare_at_piastres, category_id, brand_id, image_url, product_type, frame_shape, frame_material, frame_color, frame_size, lens_color, gender, uv_protection, polarized, lens_type, specs_json, stock, is_featured, is_new, is_bestseller, popularity, is_active, is_demo) VALUES
(1, 'eissa-aly-nocturne-01', 'عيسي علي نوكتورن 01', 'Eissa Aly Nocturne 01', 'نظارة شمسية من توقيع عيسي علي مصنوعة من الأسيتات الأسود المصقول مع لمسات ذهبية شامبين وعدسات مستقطبة.', 'Signature Eissa Aly sculpted obsidian acetate sunglasses with brushed champagne gold hinge accents and polarized smoke lenses.', 285000, 340000, 1, 1, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'square', 'acetate', 'Obsidian Black', '52-20-145', 'Smoked Slate', 'unisex', 'UV400 (100% UVA/UVB)', 1, 'Polarized Sun Lens', '{"bridge":"20mm","temple":"145mm","lensWidth":"52mm"}', 24, 1, 1, 1, 98, 1, 1),
(2, 'eissa-aly-solaris-aviator', 'عيسي علي سولاريس أفياتور', 'Eissa Aly Solaris Aviator', 'إطار أفياتور أنيق من التيتانيوم الذهبي المصقول بعدسات زيتونية هادئة وحماية كاملة من الأشعة فوق البنفسجية.', 'Refined brushed champagne titanium aviator silhouette fitted with muted olive tinted lenses and full UV400 protection.', 320000, 375000, 1, 1, '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'sunglasses', 'aviator', 'titanium', 'Champagne Gold', '55-18-145', 'Muted Olive', 'unisex', 'UV400 (100% UVA/UVB)', 1, 'Polarized Mineral Glass', '{"bridge":"18mm","temple":"145mm","lensWidth":"55mm","weight":"21g"}', 18, 1, 1, 1, 95, 1, 1),
(3, 'eissa-aly-dune-geometric', 'عيسي علي ديون الهندسية', 'Eissa Aly Dune Geometric', 'تصميم هندسي جريء من أسيتات السلحفاة الداكن مع عدسات رمادية مريحة للرؤية في الضوء الساطع.', 'Architectural geometric profile crafted from rich dark Havana acetate with balanced slate lenses for bright daylight.', 265000, NULL, 1, 1, '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'sunglasses', 'geometric', 'acetate', 'Dark Tortoise', '51-21-145', 'Deep Olive', 'women', 'UV400', 1, 'CR-39 Polarized', '{"bridge":"21mm","temple":"145mm","lensWidth":"51mm"}', 14, 1, 1, 0, 89, 1, 1),
(4, 'eissa-aly-monolith-wayfarer', 'عيسي علي مونوليث وايفارير', 'Eissa Aly Monolith Wayfarer', 'وايفارير عصري بخطوط نظيفة وهيكل متين يمنحك راحة وثباتاً طوال اليوم.', 'Contemporary reinterpretation of the classic wayfarer with balanced temple weight and crisp bevelled edges.', 245000, 290000, 1, 1, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'wayfarer', 'acetate', 'Espresso Black', '53-19-145', 'Warm Grey', 'men', 'UV400', 0, 'Tinted CR-39', '{"bridge":"19mm","temple":"145mm","lensWidth":"53mm"}', 19, 0, 0, 1, 86, 1, 1),
(5, 'ray-ban-classic-aviator-gold', 'راي بان أفياتور ذهبي كلاسيكي', 'Ray-Ban Classic Aviator Gold', 'نظارة أفياتور معدنية كلاسيكية بعدسات خضراء داكنة وحماية كاملة من الأشعة فوق البنفسجية.', 'Classic thin metal aviator profile paired with dark green tinted lenses and adjustable nose pads.', 540000, NULL, 1, 2, '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'sunglasses', 'aviator', 'metal', 'Gold', '58-14-140', 'Classic Green', 'unisex', 'UV400', 0, 'Glass Sun Lens', '{"bridge":"14mm","temple":"140mm","lensWidth":"58mm"}', 22, 1, 0, 1, 93, 1, 1),
(6, 'ray-ban-wayfarer-ease', 'راي بان وايفارير أسود', 'Ray-Ban Wayfarer Ebony', 'إطار وايفارير أسود خالد مناسب للإطلالات اليومية الكاجوال والرسمية.', 'Timeless ebony acetate wayfarer frame suited for everyday outdoor clarity and styling.', 520000, NULL, 1, 2, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'wayfarer', 'acetate', 'Black', '50-22-150', 'Dark Green', 'unisex', 'UV400', 1, 'Polarized Glass', '{"bridge":"22mm","temple":"150mm","lensWidth":"50mm"}', 15, 0, 0, 1, 91, 1, 1),
(7, 'oakley-horizon-rectangle', 'أوكلي هورايزون مستطيلة', 'Oakley Horizon Rectangle', 'إطار رياضي خفيف من مادة TR90 المقاومة للصدمات مع عدسات مستقطبة.', 'Lightweight TR90 rectangular performance frame built for outdoor glare reduction.', 580000, 650000, 1, 3, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'rectangle', 'tr90', 'Matte Black', '56-17-142', 'Slate Polarized', 'men', 'UV400', 1, 'High-Contrast Polarized', '{"bridge":"17mm","temple":"142mm","lensWidth":"56mm"}', 11, 0, 1, 0, 82, 1, 1),
(8, 'prada-symbole-oversized', 'برادا سيمبول أوفرسايز', 'Prada Symbole Oversized', 'تصميم هندسي عريض من الأسيتات الفاخر بحواف مشطوفة وأذرع أنيقة.', 'Bold oversized geometric acetate silhouette featuring bevelled rims.', 980000, NULL, 1, 4, '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'sunglasses', 'oversized', 'acetate', 'Black Tortoise', '54-20-145', 'Dark Grey', 'women', 'UV400', 0, 'Gradient Sun Lens', '{"bridge":"20mm","temple":"145mm","lensWidth":"54mm"}', 4, 1, 1, 1, 90, 1, 1),
(9, 'gucci-riviera-cateye', 'غوتشي ريفييرا كات آي', 'Gucci Riviera Cat Eye', 'إطار كات آي راقٍ يجمع بين الأنوثة والخطوط المعاصرة مع عدسات داكنة دافئة.', 'Sculpted cat-eye frame crafted in lustrous dark acetate with warm gradient tint.', 1050000, 1180000, 1, 5, '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'sunglasses', 'cat-eye', 'acetate', 'Havana Brown', '53-19-145', 'Warm Brown', 'women', 'UV400', 0, 'Gradient CR-39', '{"bridge":"19mm","temple":"145mm","lensWidth":"53mm"}', 6, 0, 0, 1, 88, 1, 1),
(10, 'tom-ford-milano-square', 'توم فورد ميلانو مربعة', 'Tom Ford Milano Square', 'نظارة مربعة من الأسيتات السميك بتفاصيل معدنية هادئة وأذرع مريحة.', 'Substantial square acetate frame finished with subtle metallic temple hardware.', 1120000, NULL, 1, 7, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'square', 'acetate', 'Smoked Black', '54-19-145', 'Smoke', 'men', 'UV400', 1, 'Polarized Sun Lens', '{"bridge":"19mm","temple":"145mm","lensWidth":"54mm"}', 8, 1, 0, 0, 87, 1, 1),
(11, 'persol-heritage-round', 'بيرسول هيريتج دائرية', 'Persol Heritage Round', 'إطار دائري كلاسيكي بنقشة السلحفاة الدافئة ومفاصل مرنة للارتداء الطويل.', 'Warm tortoiseshell round frame designed with articulated flex hinges.', 820000, NULL, 1, 9, '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'sunglasses', 'round', 'acetate', 'Honey Tortoise', '49-22-145', 'Bottle Green', 'unisex', 'UV400', 1, 'Polarized Glass', '{"bridge":"22mm","temple":"145mm","lensWidth":"49mm"}', 9, 0, 0, 0, 80, 1, 1),
(12, 'carrera-grand-prix-mixed', 'كاريرا غراند بري', 'Carrera Grand Prix Mixed', 'إطار مزدوج المواد يجمع المعدن والأسيتات لطابع عصري مستوحى من السباقات.', 'Mixed-material aviator inspired silhouette pairing lightweight metal rims.', 460000, 520000, 1, 8, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'aviator', 'mixed', 'Black Gold', '60-13-135', 'Amber Smoke', 'men', 'UV400', 0, 'Polycarbonate UV400', '{"bridge":"13mm","temple":"135mm","lensWidth":"60mm"}', 12, 0, 1, 0, 74, 1, 1),
(13, 'gentle-monster-atelier-geo', 'جنتل مونستر أتيليه', 'Gentle Monster Atelier Geo', 'تصميم معماري مستطيل منحوت بأسيتات لامع وعدسات مظللة بحماية كاملة.', 'Contemporary low-profile sculptural rectangle silhouette in glossy black acetate.', 890000, NULL, 1, 17, '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'sunglasses', 'geometric', 'acetate', 'Jet Black', '55-18-146', 'Charcoal', 'unisex', 'UV400', 0, 'Flat Nylon UV400', '{"bridge":"18mm","temple":"146mm","lensWidth":"55mm"}', 3, 1, 1, 0, 92, 1, 1),

-- OPTICAL FRAMES (14-23)
(14, 'eissa-aly-atelier-round-ti', 'عيسي علي أتيليه دائري تيتانيوم', 'Eissa Aly Atelier Round Titanium', 'إطار طبي دائري فائق الخفة من التيتانيوم الذهبي المصقول مناسب للعدسات الطبية بمختلف الدرجات.', 'Featherweight brushed champagne titanium round optical frame engineered for full-day prescription wear.', 265000, NULL, 2, 1, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'round', 'titanium', 'Brushed Champagne Gold', '48-21-145', 'Clear Demo', 'unisex', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"21mm","temple":"145mm","lensWidth":"48mm","weight":"12g","rxReady":true}', 28, 1, 1, 1, 97, 1, 1),
(15, 'eissa-aly-crystal-square', 'عيسي علي كريستال مربع', 'Eissa Aly Crystal Square', 'إطار طبي مربع بلون الشامبين الشفاف الدافئ مصنوع من الأسيتات المصقول يدوياً.', 'Hand-polished translucent champagne crystal square acetate frame with internal wire-core temples.', 235000, 275000, 2, 1, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'square', 'acetate', 'Champagne Crystal', '51-19-145', 'Clear Demo', 'unisex', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"19mm","temple":"145mm","lensWidth":"51mm","rxReady":true}', 21, 1, 1, 1, 94, 1, 1),
(16, 'eissa-aly-forma-rectangle', 'عيسي علي فورما مستطيل', 'Eissa Aly Forma Rectangle', 'إطار مستطيل أنيق بلون رمادي مدخن مناسب للوجوه المتوسطة والعريضة.', 'Structured smoked acetate rectangular optical frame for single vision or progressive prescriptions.', 220000, NULL, 2, 1, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'rectangle', 'acetate', 'Smoked Stone', '53-18-145', 'Clear Demo', 'men', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"18mm","temple":"145mm","lensWidth":"53mm","rxReady":true}', 16, 0, 1, 0, 84, 1, 1),
(17, 'eissa-aly-lyra-cateye', 'عيسي علي ليرا كات آي طبي', 'Eissa Aly Lyra Cat Eye', 'إطار كات آي ناعم بحواف رفيعة يمنح توازناً جمالياً وخفة مثالية طوال اليوم.', 'Softly lifted cat-eye optical frame with slim acetate rims for balanced comfort.', 240000, NULL, 2, 1, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'cat-eye', 'acetate', 'Warm Tortoise', '50-18-142', 'Clear Demo', 'women', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"18mm","temple":"142mm","lensWidth":"50mm","rxReady":true}', 14, 0, 0, 1, 83, 1, 1),
(18, 'tom-ford-optical-classic', 'توم فورد إطار طبي كلاسيكي', 'Tom Ford Classic Square Optical', 'إطار طبي أسود كلاسيكي بتفاصيل أنيقة وجودة تصنيع عالية.', 'Refined black acetate square frame tailored for executive everyday optical wear.', 920000, NULL, 2, 7, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'square', 'acetate', 'Obsidian', '52-20-145', 'Clear Demo', 'men', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"20mm","temple":"145mm","lensWidth":"52mm","rxReady":true}', 7, 1, 0, 0, 85, 1, 1),
(19, 'moscot-lemtosh-archival', 'موسكوت ليمتوش أرشيفي', 'Moscot Archival Round Optical', 'إطار دائري مستوحى من الأرشيف الكلاسيكي بلون العنبر الشفاف الدافئ.', 'Timeless round archival silhouette crafted from warm translucent amber acetate.', 860000, NULL, 2, 16, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'round', 'acetate', 'Warm Amber', '49-24-145', 'Clear Demo', 'unisex', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"24mm","temple":"145mm","lensWidth":"49mm","rxReady":true}', 5, 0, 0, 1, 81, 1, 1),
(20, 'prada-minimal-optical', 'برادا إطار طبي عصري', 'Prada Architectural Rectangle', 'خطوط معمارية رفيعة بلون الأسيتات الهادئ لإطلالة عملية راقية.', 'Clean architectural rectangular silhouette suitable for thin high-index lenses.', 840000, 940000, 2, 4, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'rectangle', 'mixed', 'Tortoise Slate', '52-18-140', 'Clear Demo', 'women', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"18mm","temple":"140mm","lensWidth":"52mm","rxReady":true}', 8, 0, 1, 0, 79, 1, 1),
(21, 'armani-slim-metal-optical', 'أرماني إطار معدني رفيع', 'Armani Slim Titanium Frame', 'إطار معدني رفيع وخفيف بتشطيب مطفي يناسب الارتداء المكتبي الطويل.', 'Minimalist matte gunmetal titanium frame engineered for featherlight comfort.', 620000, NULL, 2, 10, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'rectangle', 'titanium', 'Matte Gunmetal', '54-17-145', 'Clear Demo', 'men', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"17mm","temple":"145mm","lensWidth":"54mm","rxReady":true}', 11, 0, 0, 0, 75, 1, 1),
(22, 'ray-ban-clubround-optical', 'راي بان كلاب راوند طبي', 'Ray-Ban Mixed Round Optical', 'مزيج متوازن بين المعدن الذهبي وإطار الحاجب الأسيتات.', 'Balanced mixed-material browline frame combining brushed gold metal with acetate.', 495000, NULL, 2, 2, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'round', 'mixed', 'Tortoise Gold', '49-19-145', 'Clear Demo', 'unisex', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"19mm","temple":"145mm","lensWidth":"49mm","rxReady":true}', 13, 0, 0, 0, 78, 1, 1),
(23, 'vogue-sculpt-geo-optical', 'فوغ إطار هندسي طبي', 'Vogue Sculpt Geometric Optical', 'إطار هندسي خفيف بتفاصيل ذهبية ناعمة يلائم الإطلالات اليومية.', 'Slender geometric optical frame in satin champagne metal.', 365000, 420000, 2, 15, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'optical_frame', 'geometric', 'metal', 'Satin Gold', '51-17-140', 'Clear Demo', 'women', 'Prescription Ready', 0, 'Optical Frame', '{"bridge":"17mm","temple":"140mm","lensWidth":"51mm","rxReady":true}', 17, 0, 1, 0, 72, 1, 1),

-- CONTACT LENSES (24-31)
(24, 'eissa-hydro-daily-clear-30', 'عيسي علي هايدرو يومية شفافة (30 عدسة)', 'Eissa Aly Hydro Clear Daily (30 Pack)', 'عدسات لاصقة يومية شفافة عالية الترطيب لراحة مريحة طوال اليوم.', 'Breathable daily disposable clear hydrogel contact lenses for effortless hygiene.', 95000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'silicone-hydrogel', 'Clear', '14.2mm', 'Clear', 'unisex', 'UV Class 2', 0, 'Daily Clear', '{"schedule":"Daily","bc":"8.6","dia":"14.2","packQty":"30 lenses","waterContent":"58%"}', 45, 1, 1, 1, 91, 1, 1),
(25, 'eissa-air-monthly-clear-6', 'عيسي علي إير شهرية شفافة (6 عدسات)', 'Eissa Aly Air Clear Monthly (6 Pack)', 'عدسات شهرية ناعمة بنفاذية أكسجين عالية مناسبة للاستخدام اليومي المنظم.', 'High oxygen-transmissibility monthly clear contact lenses (6-lens pack).', 115000, 135000, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'silicone-hydrogel', 'Clear', '14.2mm', 'Clear', 'unisex', 'UV Blocking', 0, 'Monthly Clear', '{"schedule":"Monthly","bc":"8.6","dia":"14.2","packQty":"6 lenses","waterContent":"48%"}', 32, 0, 0, 1, 86, 1, 1),
(26, 'eissa-aura-hazel-daily', 'عيسي علي أورا ملونة يومية — عسلي دافئ', 'Eissa Aly Aura Colored Daily — Warm Hazel', 'عدسات ملونة يومية بتدرج عسلي طبيعي وهادئ يبرز جمال العين.', 'Natural warm hazel daily colored lenses with subtle micro-dot tonal blending.', 105000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'hydrogel', 'Warm Hazel', '14.2mm', 'Hazel', 'women', 'UV Blocking', 0, 'Daily Colored', '{"schedule":"Daily","bc":"8.6","dia":"14.2","packQty":"10 lenses"}', 26, 1, 1, 0, 88, 1, 1),
(27, 'eissa-aura-olive-monthly', 'عيسي علي أورا ملونة شهرية — زيتوني حجري', 'Eissa Aly Aura Colored Monthly — Olive Stone', 'عدسات ملونة شهرية بلون زيتوني هادئ ومريح للعين.', 'Soft olive-stone monthly colored contact lenses with smooth edge geometry.', 120000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'hydrogel', 'Olive Stone', '14.2mm', 'Olive Stone', 'women', 'UV Blocking', 0, 'Monthly Colored', '{"schedule":"Monthly","bc":"8.6","dia":"14.2","packQty":"2 lenses"}', 20, 0, 1, 0, 83, 1, 1),
(28, 'eissa-toric-astigmatism-daily', 'عيسي علي توريك يومية للاستجماتيزم', 'Eissa Aly Toric Daily Astigmatism (30 Pack)', 'عدسات توريك يومية مصممة للاستقرار. تتطلب بيانات SPH و CYL و AXIS.', 'Stabilized daily toric lenses. Requires customer-provided SPH, CYL, and AXIS values.', 145000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'silicone-hydrogel', 'Clear', '14.5mm', 'Clear', 'unisex', 'UV Class 2', 0, 'Toric Daily', '{"schedule":"Daily","bc":"8.5","dia":"14.5","packQty":"30 lenses"}', 19, 0, 0, 0, 77, 1, 1),
(29, 'eissa-toric-monthly-pack', 'عيسي علي توريك شهرية للاستجماتيزم', 'Eissa Aly Toric Monthly Astigmatism (6 Pack)', 'عدسات شهرية لتصحيح الاستجماتيزم بثبات بصري مريح.', 'Monthly toric lenses requiring verified SPH, CYL, and AXIS prescription values.', 160000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'silicone-hydrogel', 'Clear', '14.5mm', 'Clear', 'unisex', 'UV Blocking', 0, 'Toric Monthly', '{"schedule":"Monthly","bc":"8.7","dia":"14.5","packQty":"6 lenses"}', 15, 0, 0, 0, 73, 1, 1),
(30, 'eissa-multifocal-monthly', 'عيسي علي متعددة البؤر شهرية', 'Eissa Aly Multifocal Monthly (6 Pack)', 'عدسات متعددة البؤر تتطلب تقديم قيمة ADD من فحص البصر الخاص بك.', 'Monthly multifocal lenses requiring optician-verified ADD power.', 180000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'silicone-hydrogel', 'Clear', '14.2mm', 'Clear', 'unisex', 'UV Blocking', 0, 'Multifocal Monthly', '{"schedule":"Monthly","bc":"8.6","dia":"14.2","packQty":"6 lenses"}', 10, 0, 0, 0, 69, 1, 1),
(31, 'eissa-aura-stone-grey-daily', 'عيسي علي أورا رمادي حجري يومية', 'Eissa Aly Aura Daily — Muted Grey', 'درجة رمادي هادئة تندمج بنعومة مع لون العين الطبيعي.', 'Subtle muted stone-grey daily colored contact lenses.', 105000, NULL, 3, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'contact_lens', '', 'hydrogel', 'Muted Grey', '14.2mm', 'Grey', 'women', 'UV Blocking', 0, 'Daily Colored', '{"schedule":"Daily","bc":"8.6","dia":"14.2","packQty":"10 lenses"}', 22, 0, 1, 0, 76, 1, 1),

-- PRESCRIPTION LENSES (32-36)
(32, 'rx-single-vision-156', 'عدسات أحادية الرؤية 1.56', 'Single Vision Optical Lenses 1.56', 'عدسات قياسية أحادية الرؤية مع طبقة مقاومة للخدش. تخضع لمراجعة الوصفة الطبية.', 'Standard 1.56 index single-vision lenses. Requires manual optician verification.', 110000, NULL, 4, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'prescription_lens', '', 'organic-1.56', 'Clear', 'Custom Edged', 'Clear', 'unisex', 'UV380', 0, 'Single Vision', '{"index":"1.56","coating":"Hard Anti-Scratch"}', 99, 1, 0, 1, 90, 1, 1),
(33, 'rx-blue-light-161', 'عدسات حماية من الضوء الأزرق 1.61', 'Blue Light Filter High-Index 1.61', 'عدسات رفيعة بترشيح الضوء الأزرق وطلاء مانع للانعكاسات للشاشات.', 'Slimmer 1.61 index lenses combining blue-light filtration and AR coating.', 185000, 220000, 4, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'prescription_lens', '', 'high-index-1.61', 'Clear Subtle Warm', 'Custom Edged', 'Clear', 'unisex', 'UV400', 0, 'Blue Light Filter', '{"index":"1.61","coating":"Blue Light + AR + Hydrophobic"}', 99, 1, 1, 1, 93, 1, 1),
(34, 'rx-anti-reflective-167', 'عدسات مضادة للانعكاس فائقة النحافة 1.67', 'Ultra-Thin Anti-Reflective 1.67', 'عدسات عالية المعامل رفيعة وخفيفة للوصفات المتوسطة والعالية.', 'Ultra-thin 1.67 high-index lenses featuring multi-layer AR finish.', 295000, NULL, 4, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'prescription_lens', '', 'high-index-1.67', 'Clear', 'Custom Edged', 'Clear', 'unisex', 'UV400', 0, 'Anti-Reflective High Index', '{"index":"1.67","coating":"Multi-Layer AR + Oleophobic"}', 99, 0, 0, 1, 88, 1, 1),
(35, 'rx-photochromic-161', 'عدسات فوتوكروميك متغيرة اللون 1.61', 'Photochromic Transition Lenses 1.61', 'عدسات شفافة بالداخل وتغمق تلقائياً بالشمس مع حماية UV400.', 'Light-adaptive lenses shifting from clear indoors to grey outdoors.', 330000, 380000, 4, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'prescription_lens', '', 'high-index-1.61', 'Adaptive Grey', 'Custom Edged', 'Adaptive Grey', 'unisex', 'UV400', 0, 'Photochromic', '{"index":"1.61","coating":"Photochromic + AR"}', 99, 1, 1, 0, 87, 1, 1),
(36, 'rx-progressive-167', 'عدسات متعددة البؤر (بروغريسيف) 1.67', 'Progressive Digital Lenses 1.67', 'انتقال سلس بين الرؤية البعيدة والمتوسطة والقريبة. تتطلب قيمة ADD.', 'Freeform digital progressive lenses requiring verified ADD and PD.', 490000, NULL, 4, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'prescription_lens', '', 'high-index-1.67', 'Clear', 'Custom Edged', 'Clear', 'unisex', 'UV400', 0, 'Progressive', '{"index":"1.67","coating":"Freeform Digital + AR"}', 99, 0, 0, 0, 82, 1, 1),

-- ACCESSORIES (37-42)
(37, 'eissa-leather-hard-case', 'حافظة نظارات جلدية صلبة — عيسي علي', 'Eissa Aly Architectural Hard Case', 'حافظة متينة بكسوة جلدية ناعمة وبطانة داخلية من الشامواه.', 'Structured matte leather hard case lined with stone-toned suede.', 55000, NULL, 5, 1, '/src/assets/images/story_craftsmanship_1797626940276.jpg', 'accessory', '', 'leather', 'Obsidian / Stone', 'Universal', '', 'unisex', '', 0, 'Eyewear Case', '{"dimensions":"165 x 68 x 42 mm"}', 40, 1, 1, 1, 84, 1, 1),
(38, 'eissa-cleaning-care-kit', 'طقم تنظيف العدسات الاحترافي', 'Eissa Aly Lens Care Atelier Kit', 'بخاخ تنظيف لطيف خالٍ من الكحول مع قماشتي مايكروفايبر فاخرة.', 'Alcohol-free botanical anti-static cleanser with two microfiber cloths.', 32000, NULL, 5, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'accessory', '', 'solution', 'Clear Bottle', '60ml', '', 'unisex', '', 0, 'Cleaning Kit', '{"volume":"60ml","alcoholFree":true}', 55, 0, 0, 1, 81, 1, 1),
(39, 'eissa-microfiber-trio', 'مجموعة أقمشة مايكروفايبر (3 قطع)', 'Woven Microfiber Cloth Trio', 'ثلاث قطع قماش ناعمة عالية الكثافة مناسبة للعدسات المطلية.', 'Three ultra-fine woven optical cloths in obsidian, stone, and olive.', 22000, NULL, 5, 1, '/src/assets/images/cat_prescription_lenses_1797626937392.jpg', 'accessory', '', 'microfiber', 'Stone Trio', '18x18cm', '', 'unisex', '', 0, 'Microfiber Cloth', '{"pack":"3 cloths"}', 68, 0, 0, 0, 70, 1, 1),
(40, 'eissa-titanium-chain', 'سلسلة نظارات من التيتانيوم الذهبي', 'Eissa Aly Brushed Gold Chain', 'سلسلة رفيعة أنيقة بمشابك سيليكون شفافة وثابتة.', 'Lightweight brushed champagne-gold eyewear chain.', 48000, NULL, 5, 1, '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'accessory', '', 'metal', 'Champagne Gold', '72cm', '', 'unisex', '', 0, 'Eyewear Chain', '{"length":"72cm"}', 22, 0, 1, 0, 78, 1, 1),
(41, 'eissa-dual-travel-folio', 'حافظة سفر مزدوجة للنظارات', 'Eissa Aly Dual Travel Eyewear Folio', 'حافظة سفر أنيقة تتسع لنظارتين شمسية وطبية مع جيب مخصص.', 'Compact travel organizer holding one optical frame and one sun pair.', 95000, 115000, 5, 1, '/src/assets/images/story_craftsmanship_1797626940276.jpg', 'accessory', '', 'leather', 'Warm Taupe', 'Dual Slot', '', 'unisex', '', 0, 'Travel Case', '{"capacity":"2 frames"}', 3, 1, 1, 0, 85, 1, 1),
(42, 'eissa-antifog-lens-mist', 'محلول مانع للضباب للعدسات', 'Anti-Fog Optical Mist (30ml)', 'تركيبة آمنة لجميع طبقات العدسات الطبية تمنع تكثف البخار.', 'Coating-safe anti-fog mist engineered for prescription and sun lenses.', 28000, NULL, 5, 1, '/src/assets/images/cat_contact_lenses_1797626938809.jpg', 'accessory', '', 'solution', 'Clear', '30ml', '', 'unisex', '', 0, 'Cleaning Solution', '{"volume":"30ml"}', 30, 0, 0, 0, 68, 1, 1);

-- 9. VARIANTS
INSERT OR IGNORE INTO product_variants (id, product_id, sku, color, size, lens_option, price_piastres, stock, attributes_json) VALUES
(1, 1, 'EA-NOC-BLK-52', 'Obsidian Black', '52-20-145', 'Smoked Slate Polarized', 285000, 14, '{"lens":"Smoked Slate"}'),
(2, 1, 'EA-NOC-TOR-52', 'Dark Tortoise', '52-20-145', 'Olive Smoke Polarized', 285000, 10, '{"lens":"Olive Smoke"}'),
(3, 2, 'EA-SOL-GLD-55', 'Champagne Gold', '55-18-145', 'Muted Olive', 320000, 12, '{"lens":"Muted Olive"}'),
(4, 2, 'EA-SOL-GUN-55', 'Brushed Gunmetal', '55-18-145', 'Cool Grey', 320000, 6, '{"lens":"Cool Grey"}'),
(5, 14, 'EA-ATR-GLD-48', 'Brushed Champagne Gold', '48-21-145', 'Frame Only / Rx Ready', 265000, 18, '{"material":"Titanium"}'),
(6, 14, 'EA-ATR-SLV-48', 'Satin Silver', '48-21-145', 'Frame Only / Rx Ready', 265000, 10, '{"material":"Titanium"}'),
(7, 15, 'EA-CRY-CHP-51', 'Champagne Crystal', '51-19-145', 'Frame Only / Rx Ready', 235000, 12, '{"material":"Acetate"}'),
(8, 15, 'EA-CRY-SMK-51', 'Smoked Crystal', '51-19-145', 'Frame Only / Rx Ready', 235000, 9, '{"material":"Acetate"}'),
(9, 26, 'EA-AUR-HZL-D', 'Warm Hazel', 'DIA 14.2 / BC 8.6', 'Daily 10-Pack', 105000, 14, '{"pack":"10 lenses"}'),
(10, 26, 'EA-AUR-OLV-D', 'Olive Stone', 'DIA 14.2 / BC 8.6', 'Daily 10-Pack', 105000, 12, '{"pack":"10 lenses"}');

-- 10. SAMPLE PRODUCT IMAGES
INSERT OR IGNORE INTO product_images (id, product_id, object_key, url, alt_en, alt_ar, sort_order) VALUES
(1, 1, 'demo/hero', '/src/assets/images/hero_eissa_aly_1797626936173.jpg', 'Eissa Aly Nocturne 01', 'عيسي علي نوكتورن 01', 0),
(2, 1, 'demo/sun', '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'Eissa Aly Nocturne 01 alternate angle', 'عيسي علي نوكتورن 01 زاوية إضافية', 1),
(3, 2, 'demo/sun', '/src/assets/images/cat_sunglasses_editorial_1797626936410.jpg', 'Eissa Aly Solaris Aviator', 'عيسي علي سولاريس أفياتور', 0),
(4, 14, 'demo/optical', '/src/assets/images/cat_optical_frames_1797626936784.jpg', 'Eissa Aly Atelier Round Titanium', 'عيسي علي أتيليه دائري تيتانيوم', 0),
(5, 14, 'demo/craft', '/src/assets/images/story_craftsmanship_1797626940276.jpg', 'Eissa Aly Atelier craftsmanship detail', 'تفاصيل الحرفية في عيسي علي', 1);

-- 11. CLEARLY MARKED SAMPLE ORDERS (EGP piastres, separate payment status)
INSERT OR IGNORE INTO customers (id, full_name, phone, email) VALUES
(1, '[DEMO] Karim Mansour', '+201001234567', 'karim.demo@example.com'),
(2, '[DEMO] Nadia El-Sayed', '+971501234567', 'nadia.demo@example.com');

INSERT OR IGNORE INTO orders (id, order_number, customer_id, customer_name, phone, email, country_code, shipping_zone_id, address_json, prescription_json, prescription_consent, prescription_status, subtotal_piastres, shipping_piastres, discount_piastres, tax_piastres, total_piastres, currency, coupon_code, status, notes, is_demo, created_at) VALUES
(1, 'EA-2026-DEMO01', 1, '[DEMO] Karim Mansour', '+201001234567', 'karim.demo@example.com', 'EG', 1, '{"country":"Egypt","city":"Cairo","address":"14 Zamalek Street"}', NULL, 0, 'not_required', 285000, 9000, 0, 0, 294000, 'EGP', '', 'delivered', 'Sample completed order.', 1, datetime('now', '-3 days')),
(2, 'EA-2026-DEMO02', 2, '[DEMO] Nadia El-Sayed', '+971501234567', 'nadia.demo@example.com', 'AE', 2, '{"country":"UAE","city":"Dubai","address":"Downtown Blvd, Tower B"}', '{"lensType":"blue_light","materialIndex":"1.61","method":"manual","od":{"sph":"-1.75","cyl":"-0.50","axis":"180","add":""},"os":{"sph":"-2.00","cyl":"-0.25","axis":"170","add":""},"pd":"62"}', 1, 'pending_review', 450000, 85000, 45000, 0, 490000, 'EGP', 'EISSA10', 'processing', 'Sample Rx order awaiting manual optician review.', 1, datetime('now', '-1 days'));

INSERT OR IGNORE INTO order_items (id, order_id, product_id, variant_id, product_name_en, product_name_ar, variant_label, sku, quantity, unit_price_piastres, line_total_piastres) VALUES
(1, 1, 1, 1, 'Eissa Aly Nocturne 01', 'عيسي علي نوكتورن 01', 'Obsidian Black', 'EA-NOC-BLK-52', 1, 285000, 285000),
(2, 2, 14, 5, 'Eissa Aly Atelier Round Titanium', 'عيسي علي أتيليه دائري تيتانيوم', 'Brushed Champagne Gold', 'EA-ATR-GLD-48', 1, 265000, 265000),
(3, 2, 33, NULL, 'Blue Light Filter High-Index 1.61', 'عدسات حماية من الضوء الأزرق 1.61', 'Custom Rx', '', 1, 185000, 185000);

INSERT OR IGNORE INTO order_status_history (id, order_id, from_status, to_status, note, actor_email) VALUES
(1, 1, NULL, 'pending', 'Demo order created', 'system'),
(2, 1, 'pending', 'delivered', 'Demo order completed', 'system'),
(3, 2, NULL, 'pending', 'Demo order created', 'system'),
(4, 2, 'pending', 'processing', 'Awaiting manual prescription verification', 'system');

INSERT OR IGNORE INTO payments (id, order_id, provider, payment_status, amount_piastres, currency, external_reference, instructions_note) VALUES
(1, 1, 'cod', 'paid', 294000, 'EGP', '', 'Collected on delivery (demo).'),
(2, 2, 'bank_transfer', 'manual_review', 490000, 'EGP', 'DEMO-BT-991', 'Awaiting transfer receipt confirmation (demo).');
