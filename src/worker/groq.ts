import type { CatalogSnapshot, CatalogSnapshotItem, KVNamespace } from './types';

// Groq API — server-side ONLY. Daily limits are configurable safeguards, not guarantees of unlimited free usage.
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

// قائمة النماذج (مرتبة حسب الأولوية) — هيتم تجربة كل نموذج بالترتيب
const GROQ_MODELS = [
  'openai/gpt-oss-120b',       // البديل الرسمي لـ 70B
  'openai/gpt-oss-20b',        // البديل الرسمي لـ 8B
  'qwen/qwen3.6-27b',          // نموذج متعدد الوسائط (معاينة)
  'llama-3.1-8b-instant',      // احتياطي (لو موجود)
];

const MAX_DAILY_REQUESTS = 900;
const KEY_COOLDOWN_MS = 60_000;
const PROVIDER_TIMEOUT_MS = 12_000;

const keyCooldowns = new Map<string, number>();

export interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface GroqAssistantResult {
  reply: string;
  language: 'ar' | 'en';
  recommendedProducts: Array<{
    id: number;
    slug: string;
    name_en: string;
    name_ar: string;
    brand_en: string;
    brand_ar: string;
    price_piastres: number;
    image_url: string;
    stock: number;
  }>;
  configured: boolean;
  errorCode?: string;
}

function detectLanguage(text: string, fallback: 'ar' | 'en'): 'ar' | 'en' {
  return /[\u0600-\u06FF]/.test(text) ? 'ar' : fallback;
}

function parseKeys(rawKeys: string | undefined): string[] {
  if (!rawKeys) return [];
  return rawKeys
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length >= 10);
}

function pickAvailableKey(keys: string[]): string | null {
  const now = Date.now();
  for (const k of keys) {
    if (now >= (keyCooldowns.get(k) ?? 0)) return k;
  }
  return null;
}

function formatEgpSimple(piastres: number): string {
  const egp = Math.floor(piastres / 100);
  const rem = Math.abs(piastres % 100);
  return rem === 0 ? `EGP ${egp}` : `EGP ${egp}.${String(rem).padStart(2, '0')}`;
}

function selectCompactCatalogLines(snapshot: CatalogSnapshot, query: string) {
  const tokens = query
    .toLowerCase()
    .split(/[\s,?.!؟،]+/)
    .filter((t) => t.length >= 2);

  const scored = snapshot.products.map((p) => {
    let score = p.brand_type === 'private_label' ? 3 : 0;
    const hay = `${p.name_en} ${p.name_ar} ${p.brand_en} ${p.brand_ar} ${p.category_en} ${p.category_ar} ${p.type} ${p.shape} ${p.material} ${p.gender}`.toLowerCase();
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 5;
    }
    if (p.stock > 0) score += 1;
    return { product: p, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const topByScore = scored.slice(0, 18).map((s) => s.product);

  // خد أرخص 6 منتجات متاحة عشان أسئلة "أرخص نظارة" و"نظارة 50 جنيه"
  const cheapest = [...snapshot.products]
    .filter((p) => p.stock > 0)
    .sort((a, b) => a.price_piastres - b.price_piastres)
    .slice(0, 6);

  // دمج + إزالة التكرار
  const seen = new Set<number>();
  const combined = [...topByScore, ...cheapest].filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });

  const promptCatalog = combined
    .map(
      (p) =>
        `#${p.id} | ${p.name_en} / ${p.name_ar} | Brand:${p.brand_en}${p.brand_type === 'private_label' ? ' (House)' : ''} | Type:${p.type} | ${formatEgpSimple(p.price_piastres)} | Stock:${p.stock} | ${p.shape || '-'} ${p.material || '-'} ${p.polarized ? 'Polarized' : ''}`
    )
    .join('\n');

  return { promptCatalog, candidateProducts: combined };
}

function buildSystemPrompt(lang: 'ar' | 'en', promptCatalog: string): string {
  const languageRule =
    lang === 'ar'
      ? 'Respond ONLY in clear, refined Arabic.'
      : 'Respond ONLY in concise, refined English.';

  return [
    'You are the product information concierge for EISSA ALY (عيسي علي), an optical store with private-label Eissa Aly eyewear and configurable international brands.',
    languageRule,
    'STRICT RULES:',
    '1. Answer ONLY from the CATALOG snapshot and approved store policies below. Never invent specs, prices, stock, or policies.',
    '2. Base currency is Egyptian Pounds (EGP). Prioritize EISSA ALY house frames when relevant.',
    '3. Include exact product IDs like [#14] when mentioning specific items.',
    '4. NEVER diagnose medical conditions, prescribe lenses, or recommend corrective powers. Direct medical/Rx questions to a qualified optician.',
    '5. Store facts: Cash on Delivery & Manual Bank Transfer only (no online card gateway active yet). Shipping fees and supported countries are configured dynamically at checkout. Unused non-Rx items can be returned within 14 days.',
    '6. If requested info is unavailable in the catalog snapshot, clearly state so and direct the customer to human support.',
    '7. If the customer asks for "cheapest", "lowest price", "أرخص", or similar, compare ALL prices in the catalog below and return the lowest one.',
    '8. If the customer mentions "reading" / "قراءة", prioritize products whose name contains "قراءة" or "reading".',
    '9. If the customer asks about a specific price like "50", check the catalog for any product at or near that price and report it.',
    '',
    'CATALOG (Snapshot v2, EGP):',
    promptCatalog,
  ].join('\n');
}

function extractReferencedProducts(reply: string, candidates: CatalogSnapshotItem[]) {
  const matched = new Map<number, CatalogSnapshotItem>();
  const idRegex = /#(\d{1,5})/g;
  let m: RegExpExecArray | null;
  while ((m = idRegex.exec(reply)) !== null) {
    const id = parseInt(m[1], 10);
    const found = candidates.find((c) => c.id === id);
    if (found && !matched.has(id)) matched.set(id, found);
  }
  return Array.from(matched.values())
    .slice(0, 3)
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      name_en: p.name_en,
      name_ar: p.name_ar,
      brand_en: p.brand_en,
      brand_ar: p.brand_ar,
      price_piastres: p.price_piastres,
      image_url: p.image_url,
      stock: p.stock,
    }));
}

export async function runGroqShoppingAssistant(params: {
  message: string;
  history: ChatMessageInput[];
  preferredLang: 'ar' | 'en';
  snapshot: CatalogSnapshot;
  groqKeysRaw?: string;
  kv: KVNamespace;
}): Promise<GroqAssistantResult> {
  const lang = detectLanguage(params.message, params.preferredLang);
  const keys = parseKeys(params.groqKeysRaw);

  if (keys.length === 0) {
    return {
      configured: false,
      language: lang,
      errorCode: 'GROQ_NOT_CONFIGURED',
      recommendedProducts: [],
      reply:
        lang === 'ar'
          ? 'المساعد الذكي (Groq) غير مفعّل حالياً على الخادم. يمكنك استخدام البحث والفلاتر أو التواصل مع فريق الدعم.'
          : 'The Groq product assistant is not currently configured on the server. Please use search and filters or contact human support.',
    };
  }

  const dayKey = `groq:usage:${new Date().toISOString().slice(0, 10)}`;
  const rawCount = await params.kv.get(dayKey, 'text');
  const currentCount = rawCount ? parseInt(rawCount, 10) || 0 : 0;
  if (currentCount >= MAX_DAILY_REQUESTS) {
    return {
      configured: true,
      language: lang,
      errorCode: 'DAILY_LIMIT_REACHED',
      recommendedProducts: [],
      reply:
        lang === 'ar'
          ? 'تم الوصول إلى الحد اليومي المؤقت للمساعد. يرجى متابعة التصفح أو التواصل مع الدعم.'
          : 'The configurable daily assistant quota has been reached. Please continue browsing or contact support.',
    };
  }

  const { promptCatalog, candidateProducts } = selectCompactCatalogLines(params.snapshot, params.message);
  const systemPrompt = buildSystemPrompt(lang, promptCatalog);
  const boundedHistory = params.history
    .slice(-4)
    .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
    .map((h) => ({ role: h.role, content: h.content.slice(0, 400) }));

  const messages = [
    { role: 'system', content: systemPrompt },
    ...boundedHistory,
    { role: 'user', content: params.message.slice(0, 500) },
  ];

  let lastStatus = 0;
  let lastErrorCode = 'GROQ_UNKNOWN_ERROR';

  // حلقة محاولات المفاتيح
  for (let keyAttempt = 0; keyAttempt < Math.min(keys.length, 3); keyAttempt++) {
    const apiKey = pickAvailableKey(keys);
    if (!apiKey) {
      return {
        configured: true,
        language: lang,
        errorCode: 'ALL_KEYS_COOLDOWN',
        recommendedProducts: [],
        reply:
          lang === 'ar'
            ? 'المساعد في فترة انتظار قصيرة بسبب حدود الطلبات. يرجى المحاولة بعد دقيقة.'
            : 'The assistant is temporarily cooling down due to rate limits. Please try again shortly.',
      };
    }

    // حلقة محاولات النماذج (بالترتيب)
    for (const model of GROQ_MODELS) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);

      try {
        const res = await fetch(GROQ_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.3,
            max_tokens: 380,
          }),
        });

        lastStatus = res.status;

        // 429 = rate limit → cool down المفتاح، اخرج من حلقة النماذج
        if (res.status === 429) {
          keyCooldowns.set(apiKey, Date.now() + KEY_COOLDOWN_MS);
          lastErrorCode = 'GROQ_RATE_LIMIT';
          break;
        }

        // 401/403 = مفتاح غلط → cool down طويل
        if (res.status === 401 || res.status === 403) {
          keyCooldowns.set(apiKey, Date.now() + KEY_COOLDOWN_MS * 15);
          lastErrorCode = 'GROQ_AUTH_ERROR';
          break;
        }

        // 404/400 = نموذج مش موجود → جرّب النموذج التالي
        if (res.status === 404 || res.status === 400) {
          lastErrorCode = `GROQ_MODEL_${model}_NOT_AVAILABLE`;
          continue;
        }

        // أي خطأ تاني → جرّب النموذج التالي
        if (!res.ok) {
          lastErrorCode = `GROQ_HTTP_${res.status}`;
          continue;
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawReply = data.choices?.[0]?.message?.content?.trim() || '';
        if (!rawReply) {
          lastErrorCode = 'GROQ_EMPTY_REPLY';
          continue;
        }

        await params.kv.put(dayKey, String(currentCount + 1), { expirationTtl: 60 * 60 * 36 });
        return {
          configured: true,
          language: lang,
          reply: rawReply,
          recommendedProducts: extractReferencedProducts(rawReply, candidateProducts),
        };
      } catch (e) {
        // timeout أو network error → جرّب النموذج التالي
        lastErrorCode = e instanceof Error && e.name === 'AbortError'
          ? 'GROQ_TIMEOUT'
          : 'GROQ_NETWORK_ERROR';
        continue;
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // لو كل النماذج فشلت مع المفتاح ده، cool down المفتاح وجرّب المفتاح التالي
    keyCooldowns.set(apiKey, Date.now() + 15_000);
  }

  return {
    configured: true,
    language: lang,
    errorCode: lastErrorCode,
    recommendedProducts: [],
    reply:
      lang === 'ar'
        ? 'تعذر الوصول إلى مزود المساعد حالياً. يرجى المحاولة لاحقاً أو التواصل مع الدعم البشري.'
        : 'Unable to reach the assistant provider right now. Please try again later or contact human support.',
  };
}

// ==================== GROQ VISION PRESCRIPTION EXTRACTION ====================

const GROQ_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'llama-3.2-90b-vision-preview',
  'llama-3.2-11b-vision-preview',
];

const VISION_TIMEOUT_MS = 20_000;

export interface ExtractedRxFieldsData {
  prescription_type: 'glasses' | 'contacts' | null;
  od_sphere: string | null;
  od_cylinder: string | null;
  od_axis: string | null;
  od_add: string | null;
  od_pd: string | null;
  os_sphere: string | null;
  os_cylinder: string | null;
  os_axis: string | null;
  os_add: string | null;
  os_pd: string | null;
  ipd: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  last_eye_exam_date: string | null;
  contact_lens_brand: string | null;
  contact_lens_type: string | null;
  contact_lens_base_curve: string | null;
  contact_lens_diameter: string | null;
  od_contact_power: string | null;
  os_contact_power: string | null;
}

export interface GroqVisionRxResult {
  ok: boolean;
  configured: boolean;
  status: number;
  errorCode?: string;
  error?: string;
  fields: ExtractedRxFieldsData;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  model?: string;
}

export function emptyExtractedFields(): ExtractedRxFieldsData {
  return {
    prescription_type: null,
    od_sphere: null,
    od_cylinder: null,
    od_axis: null,
    od_add: null,
    od_pd: null,
    os_sphere: null,
    os_cylinder: null,
    os_axis: null,
    os_add: null,
    os_pd: null,
    ipd: null,
    doctor_name: null,
    clinic_name: null,
    last_eye_exam_date: null,
    contact_lens_brand: null,
    contact_lens_type: null,
    contact_lens_base_curve: null,
    contact_lens_diameter: null,
    od_contact_power: null,
    os_contact_power: null,
  };
}

function cleanExtractedVal(val: unknown, max = 120): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return String(val).slice(0, max);
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || /^(null|n\/a|none|unknown|—|-)$/i.test(trimmed)) return null;
  return trimmed.slice(0, max);
}

export function parseJsonObjectLenient(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidates: string[] = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function buildRxExtractionPrompt(lang: 'ar' | 'en'): string {
  const warnLang = lang === 'ar' ? 'Write warnings in clear Arabic.' : 'Write warnings in clear English.';
  return [
    'You are an optical prescription OCR extractor. Read the attached prescription image carefully (printed or handwritten, English or Arabic labels).',
    'Return ONLY a valid JSON object matching this exact structure (no markdown, no explanation):',
    '{',
    '  "fields": {',
    '    "prescription_type": "glasses" | "contacts" | null,',
    '    "od_sphere": string | null,',
    '    "od_cylinder": string | null,',
    '    "od_axis": string | null,',
    '    "od_add": string | null,',
    '    "od_pd": string | null,',
    '    "os_sphere": string | null,',
    '    "os_cylinder": string | null,',
    '    "os_axis": string | null,',
    '    "os_add": string | null,',
    '    "os_pd": string | null,',
    '    "ipd": string | null,',
    '    "doctor_name": string | null,',
    '    "clinic_name": string | null,',
    '    "last_eye_exam_date": string | null,',
    '    "contact_lens_brand": string | null,',
    '    "contact_lens_type": string | null,',
    '    "contact_lens_base_curve": string | null,',
    '    "contact_lens_diameter": string | null,',
    '    "od_contact_power": string | null,',
    '    "os_contact_power": string | null',
    '  },',
    '  "confidence": "high" | "medium" | "low",',
    '  "warnings": string[]',
    '}',
    'STRICT RULES:',
    '1. OD / R / RE / Right = Right eye (العين اليمنى). OS / L / LE / Left = Left eye (العين اليسرى).',
    '2. Preserve exact sign and decimals for SPH, CYL, ADD, and contact lens power (e.g. "-1.25", "+0.75", "0.00").',
    '3. Format last_eye_exam_date as YYYY-MM-DD when clearly readable, otherwise null.',
    '4. NEVER guess or fabricate any value. If a field is blurry, ambiguous, cut off, or absent, return null and add a short warning.',
    '5. Set confidence to "low" if handwritten/blurry or key values are missing, "medium" if partially clear, "high" only if clearly printed and unambiguous.',
    `6. ${warnLang}`,
  ].join('\n');
}

export function normalizeExtractedRxPayload(parsed: Record<string, unknown>): {
  fields: ExtractedRxFieldsData;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
} {
  const src =
    parsed.fields && typeof parsed.fields === 'object' && !Array.isArray(parsed.fields)
      ? (parsed.fields as Record<string, unknown>)
      : parsed;

  const rawType = cleanExtractedVal(src.prescription_type, 20)?.toLowerCase();
  const fields: ExtractedRxFieldsData = {
    prescription_type: rawType === 'glasses' || rawType === 'contacts' ? rawType : null,
    od_sphere: cleanExtractedVal(src.od_sphere, 40),
    od_cylinder: cleanExtractedVal(src.od_cylinder, 40),
    od_axis: cleanExtractedVal(src.od_axis, 40),
    od_add: cleanExtractedVal(src.od_add, 40),
    od_pd: cleanExtractedVal(src.od_pd, 40),
    os_sphere: cleanExtractedVal(src.os_sphere, 40),
    os_cylinder: cleanExtractedVal(src.os_cylinder, 40),
    os_axis: cleanExtractedVal(src.os_axis, 40),
    os_add: cleanExtractedVal(src.os_add, 40),
    os_pd: cleanExtractedVal(src.os_pd, 40),
    ipd: cleanExtractedVal(src.ipd, 40),
    doctor_name: cleanExtractedVal(src.doctor_name, 140),
    clinic_name: cleanExtractedVal(src.clinic_name, 140),
    last_eye_exam_date: cleanExtractedVal(src.last_eye_exam_date, 30),
    contact_lens_brand: cleanExtractedVal(src.contact_lens_brand, 120),
    contact_lens_type: cleanExtractedVal(src.contact_lens_type, 40),
    contact_lens_base_curve: cleanExtractedVal(src.contact_lens_base_curve, 40),
    contact_lens_diameter: cleanExtractedVal(src.contact_lens_diameter, 40),
    od_contact_power: cleanExtractedVal(src.od_contact_power, 40),
    os_contact_power: cleanExtractedVal(src.os_contact_power, 40),
  };

  const rawConf = typeof parsed.confidence === 'string' ? parsed.confidence.toLowerCase() : '';
  const confidence: 'high' | 'medium' | 'low' =
    rawConf === 'high' || rawConf === 'medium' || rawConf === 'low' ? rawConf : 'low';

  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim().slice(0, 220))
        .slice(0, 8)
    : [];

  return { fields, confidence, warnings };
}

export async function runGroqVisionRxExtraction(params: {
  imageDataUrl: string;
  preferredLang: 'ar' | 'en';
  groqKeysRaw?: string;
  kv: KVNamespace;
}): Promise<GroqVisionRxResult> {
  const lang = params.preferredLang;
  const keys = parseKeys(params.groqKeysRaw);

  if (keys.length === 0) {
    return {
      ok: false,
      configured: false,
      status: 503,
      errorCode: 'GROQ_NOT_CONFIGURED',
      error:
        lang === 'ar'
          ? 'ميزة الاستخراج التلقائي غير مفعّلة حالياً على الخادم. يمكنك إدخال بيانات الكشف يدوياً.'
          : 'Automatic extraction is not currently configured on the server. You can enter your prescription manually.',
      fields: emptyExtractedFields(),
      confidence: 'low',
      warnings: [],
    };
  }

  const dayKey = `groq:usage:${new Date().toISOString().slice(0, 10)}`;
  const rawCount = await params.kv.get(dayKey, 'text');
  const currentCount = rawCount ? parseInt(rawCount, 10) || 0 : 0;
  if (currentCount >= MAX_DAILY_REQUESTS) {
    return {
      ok: false,
      configured: true,
      status: 429,
      errorCode: 'DAILY_LIMIT_REACHED',
      error:
        lang === 'ar'
          ? 'تم الوصول إلى الحد اليومي المؤقت لخدمة الاستخراج. يرجى إدخال البيانات يدوياً.'
          : 'The daily extraction quota has been reached. Please enter the prescription manually.',
      fields: emptyExtractedFields(),
      confidence: 'low',
      warnings: [],
    };
  }

  const messages = [
    {
      role: 'user',
      content: [
        { type: 'text', text: buildRxExtractionPrompt(lang) },
        { type: 'image_url', image_url: { url: params.imageDataUrl } },
      ],
    },
  ];

  let lastStatus = 502;
  let lastErrorCode = 'GROQ_UNKNOWN_ERROR';

  for (let keyAttempt = 0; keyAttempt < Math.min(keys.length, 3); keyAttempt++) {
    const apiKey = pickAvailableKey(keys);
    if (!apiKey) {
      return {
        ok: false,
        configured: true,
        status: 429,
        errorCode: 'ALL_KEYS_COOLDOWN',
        error:
          lang === 'ar'
            ? 'خدمة الاستخراج في فترة انتظار قصيرة بسبب حدود الطلبات. يرجى المحاولة بعد دقيقة.'
            : 'The extraction service is cooling down due to rate limits. Please try again in a minute.',
        fields: emptyExtractedFields(),
        confidence: 'low',
        warnings: [],
      };
    }

    for (const model of GROQ_VISION_MODELS) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), VISION_TIMEOUT_MS);

      try {
        const res = await fetch(GROQ_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.1,
            max_tokens: 700,
            response_format: { type: 'json_object' },
          }),
        });

        lastStatus = res.status;

        if (res.status === 413) {
          return {
            ok: false,
            configured: true,
            status: 413,
            errorCode: 'IMAGE_TOO_LARGE',
            error:
              lang === 'ar'
                ? 'حجم الصورة كبير جداً للتحليل. يرجى استخدام صورة أصغر (أقل من 5 ميجابايت).'
                : 'The image is too large to analyze. Please use a smaller image (under 5 MB).',
            fields: emptyExtractedFields(),
            confidence: 'low',
            warnings: [],
          };
        }

        if (res.status === 429) {
          keyCooldowns.set(apiKey, Date.now() + KEY_COOLDOWN_MS);
          lastErrorCode = 'GROQ_RATE_LIMIT';
          break;
        }

        if (res.status === 401 || res.status === 403) {
          keyCooldowns.set(apiKey, Date.now() + KEY_COOLDOWN_MS * 15);
          lastErrorCode = 'GROQ_AUTH_ERROR';
          break;
        }

        if (res.status === 404 || res.status === 400) {
          lastErrorCode = `GROQ_MODEL_UNAVAILABLE`;
          continue;
        }

        if (!res.ok) {
          lastErrorCode = `GROQ_HTTP_${res.status}`;
          continue;
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawContent = data.choices?.[0]?.message?.content?.trim() || '';
        const parsed = parseJsonObjectLenient(rawContent);
        if (!parsed) {
          lastErrorCode = 'GROQ_INVALID_JSON';
          continue;
        }

        const { fields, confidence, warnings } = normalizeExtractedRxPayload(parsed);

        await params.kv.put(dayKey, String(currentCount + 1), { expirationTtl: 60 * 60 * 36 });
        return {
          ok: true,
          configured: true,
          status: 200,
          fields,
          confidence,
          warnings,
          model,
        };
      } catch (e) {
        lastErrorCode =
          e instanceof Error && e.name === 'AbortError' ? 'GROQ_TIMEOUT' : 'GROQ_NETWORK_ERROR';
        continue;
      } finally {
        clearTimeout(timeoutId);
      }
    }

    keyCooldowns.set(apiKey, Date.now() + 15_000);
  }

  const httpStatus = lastStatus === 429 ? 429 : lastStatus === 413 ? 413 : 502;
  const msg =
    lastErrorCode === 'GROQ_RATE_LIMIT'
      ? lang === 'ar'
        ? 'تم تجاوز حد الطلبات مؤقتاً لدى خدمة الاستخراج. يرجى المحاولة بعد قليل أو إدخال البيانات يدوياً.'
        : 'Extraction service rate limit reached. Please try again shortly or enter data manually.'
      : lastErrorCode === 'GROQ_MODEL_UNAVAILABLE'
      ? lang === 'ar'
        ? 'نموذج قراءة الصور غير متاح حالياً. يمكنك إدخال البيانات يدوياً.'
        : 'The vision extraction model is currently unavailable. Please enter data manually.'
      : lang === 'ar'
      ? 'تعذر قراءة الصورة تلقائياً في الوقت الحالي. يمكنك المحاولة مرة أخرى أو إدخال البيانات يدوياً.'
      : 'Could not automatically read the prescription image right now. Please retry or enter data manually.';

  return {
    ok: false,
    configured: true,
    status: httpStatus,
    errorCode: lastErrorCode,
    error: msg,
    fields: emptyExtractedFields(),
    confidence: 'low',
    warnings: [],
  };
}
