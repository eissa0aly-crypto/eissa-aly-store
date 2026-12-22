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
