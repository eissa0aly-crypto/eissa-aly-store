-- Migration 0014: Seed default static storefront pages (idempotent & additive)
-- Populates the `pages` table (created in migrations/0006_fonts_and_media.sql)
-- using the exact `content_json` PageBlock[] schema validated by src/types/cms.ts.

INSERT OR IGNORE INTO pages (
  slug,
  title_ar,
  title_en,
  content_json,
  seo_title_ar,
  seo_title_en,
  seo_description_ar,
  seo_description_en,
  is_published,
  show_in_header,
  show_in_footer,
  display_order
) VALUES (
  'about',
  'عن عيسي علي',
  'About EISSA ALY',
  '[{"type":"heading","level":2,"text_ar":"رؤية عصرية لعالم النظارات الفاخرة","text_en":"A Modern Vision for Luxury Eyewear"},{"type":"paragraph","text_ar":"تأسس متجر عيسي علي في القاهرة ليقدم تشكيلة مختارة بعناية من النظارات الشمسية والإطارات الطبية من أرقى دور التصميم العالمية. نجمع بين الدقة البصرية والأناقة الهادئة لنجعل كل قطعة انعكاساً لشخصيتك.","text_en":"Founded in Cairo, EISSA ALY curates sunglasses and optical frames from the world''s finest eyewear houses. We bring together optical precision and understated elegance so every frame feels unmistakably yours."},{"type":"heading","level":3,"text_ar":"ما يميزنا","text_en":"What Sets Us Apart"},{"type":"list","ordered":false,"items":[{"text_ar":"إطارات وعدسات أصلية 100% من موزعين معتمدين","text_en":"100% authentic frames and lenses sourced from authorized distributors"},{"text_ar":"اختيارات منتقاة توازن بين الكلاسيكية والتصميم المعاصر","text_en":"Curated silhouettes balancing heritage craft with contemporary design"},{"text_ar":"خدمة عملاء متخصصة للمساعدة في اختيار المقاس وشكل الإطار","text_en":"Dedicated optical specialists to guide frame shape, fit, and lens selection"},{"text_ar":"شحن سريع وآمن إلى جميع محافظات مصر","text_en":"Fast, insured delivery across all governorates in Egypt"}]},{"type":"cta","label_ar":"تصفح المجموعة","label_en":"Explore the Collection","href":"/sunglasses"}]',
  'عن عيسي علي | EISSA ALY للبصريات',
  'About EISSA ALY | Luxury Optical Boutique',
  'تعرف على قصة متجر عيسي علي للبصريات الفاخرة في القاهرة والتزامنا بالأصالة والدقة البصرية.',
  'Discover the story of EISSA ALY, Cairo''s luxury optical boutique dedicated to authentic eyewear and optical craft.',
  1,
  0,
  1,
  10
);

INSERT OR IGNORE INTO pages (
  slug,
  title_ar,
  title_en,
  content_json,
  seo_title_ar,
  seo_title_en,
  seo_description_ar,
  seo_description_en,
  is_published,
  show_in_header,
  show_in_footer,
  display_order
) VALUES (
  'contact',
  'تواصل معنا',
  'Contact Us',
  '[{"type":"heading","level":2,"text_ar":"يسعدنا التواصل معك","text_en":"We Are Here to Help"},{"type":"paragraph","text_ar":"فريق عيسي علي (EISSA ALY) جاهز للرد على استفساراتك حول الطلبات أو مقاسات الإطارات أو العدسات الطبية أو توفر الموديلات.","text_en":"The EISSA ALY team is happy to assist with orders, frame sizing, prescription lenses, or product availability."},{"type":"heading","level":3,"text_ar":"بيانات المتجر","text_en":"Store Information"},{"type":"list","ordered":false,"items":[{"text_ar":"اسم المتجر: عيسي علي (EISSA ALY)","text_en":"Store Name: EISSA ALY"},{"text_ar":"العنوان: القاهرة، مصر","text_en":"Address: Cairo, Egypt"},{"text_ar":"الخدمة: دعم الطلبات واستشارات النظارات عبر الإنترنت","text_en":"Support: Online order assistance and eyewear consultations"}]},{"type":"paragraph","text_ar":"لإرسال رسالة مباشرة إلى فريق خدمة العملاء، يمكنك استخدام نموذج التواصل الموجود على صفحة تواصل معنا في الموقع وسنرد عليك في أقرب وقت ممكن.","text_en":"To send a direct message to our customer care team, please use the site''s contact form and we will reply as soon as possible."},{"type":"cta","label_ar":"افتح نموذج التواصل","label_en":"Open Contact Form","href":"/contact"}]',
  'تواصل معنا | عيسي علي (EISSA ALY)',
  'Contact Us | EISSA ALY',
  'تواصل مع فريق متجر عيسي علي (EISSA ALY) في القاهرة، مصر عبر نموذج التواصل المباشر.',
  'Get in touch with EISSA ALY in Cairo, Egypt using our online contact form.',
  1,
  0,
  1,
  20
);

INSERT OR IGNORE INTO pages (
  slug,
  title_ar,
  title_en,
  content_json,
  seo_title_ar,
  seo_title_en,
  seo_description_ar,
  seo_description_en,
  is_published,
  show_in_header,
  show_in_footer,
  display_order
) VALUES (
  'privacy',
  'سياسة الخصوصية',
  'Privacy Policy',
  '[{"type":"heading","level":2,"text_ar":"التزامنا بحماية خصوصيتك","text_en":"Our Commitment to Your Privacy"},{"type":"paragraph","text_ar":"نحن في عيسي علي (EISSA ALY) نحترم خصوصيتك ونلتزم بحماية بياناتك الشخصية التي تشاركها معنا أثناء تصفح الموقع أو إتمام الطلبات.","text_en":"At EISSA ALY, we respect your privacy and are committed to safeguarding the personal information you share when browsing or placing an order."},{"type":"heading","level":3,"text_ar":"البيانات التي نجمعها وكيف نستخدمها","text_en":"Information We Collect and Use"},{"type":"list","ordered":false,"items":[{"text_ar":"بيانات التواصل والشحن مثل الاسم ورقم الهاتف والعنوان لتنفيذ الطلبات وتوصيلها","text_en":"Contact and shipping details such as your name, phone number, and address to fulfill deliveries"},{"text_ar":"تفاصيل الطلبات والدفع لأغراض التأكيد والفوترة ودعم ما بعد البيع","text_en":"Order and payment confirmation details for billing, verification, and after-sales support"},{"text_ar":"الرسائل والاستفسارات المرسلة عبر نموذج التواصل للرد على طلباتك وتحسين الخدمة","text_en":"Messages sent through our contact form to respond to your inquiries and improve service"}]},{"type":"paragraph","text_ar":"لا نقوم ببيع أو تأجير بياناتك الشخصية لأي طرف ثالث، وتتم مشاركة الحد الأدنى اللازم فقط مع شركاء الشحن أو الدفع المعتمدين لإتمام طلبك بأمان.","text_en":"We do not sell or rent your personal data to third parties. Only the minimum required information is shared with trusted shipping and payment partners to complete your order securely."}]',
  'سياسة الخصوصية | عيسي علي (EISSA ALY)',
  'Privacy Policy | EISSA ALY',
  'اطلع على كيفية جمع واستخدام وحماية بياناتك الشخصية في متجر عيسي علي.',
  'Learn how EISSA ALY collects, uses, and protects your personal information.',
  1,
  0,
  1,
  30
);

INSERT OR IGNORE INTO pages (
  slug,
  title_ar,
  title_en,
  content_json,
  seo_title_ar,
  seo_title_en,
  seo_description_ar,
  seo_description_en,
  is_published,
  show_in_header,
  show_in_footer,
  display_order
) VALUES (
  'terms',
  'الشروط والأحكام',
  'Terms & Conditions',
  '[{"type":"heading","level":2,"text_ar":"شروط استخدام المتجر","text_en":"Terms of Use"},{"type":"paragraph","text_ar":"باستخدامك لموقع عيسي علي (EISSA ALY) أو تقديم طلب شراء، فإنك توافق على الشروط والأحكام الموضحة أدناه.","text_en":"By accessing the EISSA ALY storefront or placing an order, you agree to the terms and conditions outlined below."},{"type":"heading","level":3,"text_ar":"الطلبات والأسعار والشحن","text_en":"Orders, Pricing, and Delivery"},{"type":"list","ordered":false,"items":[{"text_ar":"تُعرض الأسعار بالجنيه المصري وتخضع للتأكيد عند إتمام الطلب","text_en":"Prices are listed in Egyptian Pounds (EGP) and confirmed at checkout"},{"text_ar":"يتم تجهيز الطلبات وشحنها وفقاً لمناطق التغطية ومواعيد التوصيل المعلنة","text_en":"Orders are prepared and shipped according to our stated delivery zones and timelines"},{"text_ar":"يُسمح بالاستبدال أو الاسترجاع للمنتجات غير المستخدمة بحالتها الأصلية وكامل ملحقاتها وفق سياسة المتجر","text_en":"Returns and exchanges apply to unused items in original condition with all accessories per store policy"},{"text_ar":"نحتفظ بحق تحديث هذه الشروط أو تفاصيل المنتجات أو التوفر في أي وقت","text_en":"We reserve the right to update these terms, product details, or availability at any time"}]},{"type":"paragraph","text_ar":"إذا كان لديك أي استفسار بخصوص هذه الشروط، يمكنك مراسلتنا عبر صفحة التواصل وسيسعد فريقنا بمساعدتك.","text_en":"If you have any questions about these terms, please reach out through our contact page and our team will be glad to help."}]',
  'الشروط والأحكام | عيسي علي (EISSA ALY)',
  'Terms & Conditions | EISSA ALY',
  'اقرأ الشروط والأحكام المنظمة للطلبات والشحن والاسترجاع في متجر عيسي علي.',
  'Review the terms and conditions governing orders, shipping, and returns at EISSA ALY.',
  1,
  0,
  1,
  40
);
