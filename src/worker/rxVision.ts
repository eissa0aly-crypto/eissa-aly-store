import {
  buildRxExtractionPrompt,
  emptyExtractedFields,
  normalizeExtractedRxPayload,
  parseJsonObjectLenient,
  runGroqVisionRxExtraction,
  type ExtractedRxFieldsData,
} from './groq';
import type { Env, KVNamespace } from './types';

export type RxVisionProvider = 'workers_ai' | 'groq';

const WORKERS_AI_VISION_MODELS = [
  '@cf/meta/llama-3.2-11b-vision-instruct',
  '@cf/llava-hf/llava-1.5-7b-hf',
  '@cf/meta/llama-3.2-90b-vision-instruct',
] as const;

const WORKERS_AI_TIMEOUT_MS = 22_000;
const MAX_DAILY_WORKERS_AI_REQUESTS = 500;

export interface RxVisionResult {
  ok: boolean;
  configured: boolean;
  status: number;
  provider?: RxVisionProvider;
  reason?: string;
  errorCode?: string;
  error?: string;
  fields: ExtractedRxFieldsData;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  model?: string;
}

function extractWorkersAiText(output: unknown): string {
  if (typeof output === 'string') return output.trim();
  if (!output || typeof output !== 'object') return '';
  const obj = output as Record<string, unknown>;
  if (typeof obj.response === 'string') return obj.response.trim();
  if (typeof obj.description === 'string') return obj.description.trim();
  if (typeof obj.text === 'string') return obj.text.trim();
  if (Array.isArray(obj.choices)) {
    const first = obj.choices[0] as { message?: { content?: unknown } } | undefined;
    if (typeof first?.message?.content === 'string') return first.message.content.trim();
  }
  return '';
}

function classifyWorkersAiError(err: unknown): { code: string; status: number } {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('abort')) {
    return { code: 'WORKERS_AI_TIMEOUT', status: 504 };
  }
  if (msg.includes('429') || msg.includes('rate limit') || msg.includes('quota') || msg.includes('capacity')) {
    return { code: 'WORKERS_AI_RATE_LIMIT', status: 429 };
  }
  if (msg.includes('413') || msg.includes('too large') || msg.includes('payload size')) {
    return { code: 'IMAGE_TOO_LARGE', status: 413 };
  }
  if (
    msg.includes('not found') ||
    msg.includes('no such model') ||
    msg.includes('unknown model') ||
    msg.includes('model does not exist') ||
    msg.includes('unavailable') ||
    msg.includes('404') ||
    msg.includes('5007') ||
    msg.includes('license') ||
    msg.includes('agree')
  ) {
    return { code: 'WORKERS_AI_MODEL_UNAVAILABLE', status: 503 };
  }
  return { code: 'WORKERS_AI_ERROR', status: 502 };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function decodeDataUrlToBytes(imageDataUrl: string): Uint8Array | null {
  const match = imageDataUrl.match(/^data:[^;]+;base64,([\s\S]+)$/);
  if (!match?.[1]) return null;
  try {
    const binary = atob(match[1].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export async function runWorkersAiRxExtraction(
  env: Pick<Env, 'AI' | 'CATALOG_CACHE'>,
  params: {
    imageDataUrl: string;
    imageBytes?: Uint8Array;
    preferredLang: 'ar' | 'en';
    kv?: KVNamespace;
  }
): Promise<RxVisionResult> {
  const lang = params.preferredLang;
  if (!env.AI) {
    return {
      ok: false,
      configured: false,
      status: 503,
      reason: 'no_ai_binding',
      errorCode: 'NO_AI_BINDING',
      error:
        lang === 'ar'
          ? 'ميزة الاستخراج التلقائي عبر Cloudflare AI غير مفعّلة حالياً.'
          : 'Cloudflare Workers AI binding is not configured.',
      fields: emptyExtractedFields(),
      confidence: 'low',
      warnings: [],
    };
  }

  const kv = params.kv ?? env.CATALOG_CACHE;
  const dayKey = `workers_ai:rx_usage:${new Date().toISOString().slice(0, 10)}`;
  let currentCount = 0;
  try {
    const rawCount = await kv.get(dayKey, 'text');
    currentCount = rawCount ? parseInt(rawCount, 10) || 0 : 0;
    if (currentCount >= MAX_DAILY_WORKERS_AI_REQUESTS) {
      return {
        ok: false,
        configured: true,
        status: 429,
        provider: 'workers_ai',
        reason: 'daily_limit_reached',
        errorCode: 'WORKERS_AI_DAILY_LIMIT',
        error:
          lang === 'ar'
            ? 'تم الوصول إلى الحد اليومي المؤقت لخدمة الاستخراج. يرجى إدخال البيانات يدوياً.'
            : 'The daily extraction quota has been reached. Please enter the prescription manually.',
        fields: emptyExtractedFields(),
        confidence: 'low',
        warnings: [],
      };
    }
  } catch {
    // Non-fatal: continue even if KV read fails
  }

  const prompt = buildRxExtractionPrompt(lang);
  let lastCode = 'WORKERS_AI_MODEL_UNAVAILABLE';
  let lastStatus = 503;

  for (const model of WORKERS_AI_VISION_MODELS) {
    try {
      const isLlava = model.includes('llava');
      let input: Record<string, unknown>;

      if (isLlava) {
        const bytes = params.imageBytes ?? decodeDataUrlToBytes(params.imageDataUrl);
        if (!bytes) {
          lastCode = 'WORKERS_AI_INVALID_IMAGE';
          lastStatus = 400;
          continue;
        }
        input = {
          prompt,
          image: Array.from(bytes),
          max_tokens: 700,
        };
      } else {
        input = {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: params.imageDataUrl } },
              ],
            },
          ],
          temperature: 0.1,
          max_tokens: 700,
        };
      }

      const rawOutput = await withTimeout(env.AI.run(model, input), WORKERS_AI_TIMEOUT_MS);
      const rawText = extractWorkersAiText(rawOutput);
      const parsed = parseJsonObjectLenient(rawText);
      if (!parsed) {
        lastCode = 'WORKERS_AI_INVALID_JSON';
        lastStatus = 502;
        continue;
      }

      const { fields, confidence, warnings } = normalizeExtractedRxPayload(parsed);
      try {
        await kv.put(dayKey, String(currentCount + 1), { expirationTtl: 60 * 60 * 36 });
      } catch {
        // Non-fatal
      }

      return {
        ok: true,
        configured: true,
        status: 200,
        provider: 'workers_ai',
        fields,
        confidence,
        warnings,
        model,
      };
    } catch (err) {
      const classified = classifyWorkersAiError(err);
      lastCode = classified.code;
      lastStatus = classified.status;
      if (classified.status === 413) {
        return {
          ok: false,
          configured: true,
          status: 413,
          provider: 'workers_ai',
          reason: 'image_too_large',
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
      continue;
    }
  }

  return {
    ok: false,
    configured: lastCode !== 'WORKERS_AI_MODEL_UNAVAILABLE',
    status: lastStatus,
    provider: 'workers_ai',
    reason: lastCode === 'WORKERS_AI_MODEL_UNAVAILABLE' ? 'no_vision_model_available' : lastCode.toLowerCase(),
    errorCode: lastCode,
    error:
      lastStatus === 429
        ? lang === 'ar'
          ? 'تم تجاوز حد الطلبات مؤقتاً لدى خدمة الاستخراج. يرجى المحاولة بعد قليل.'
          : 'Extraction service rate limit reached. Please try again shortly.'
        : lang === 'ar'
        ? 'نموذج قراءة الصور غير متاح حالياً. يمكنك إدخال البيانات يدوياً.'
        : 'The vision extraction model is currently unavailable. Please enter data manually.',
    fields: emptyExtractedFields(),
    confidence: 'low',
    warnings: [],
  };
}

/**
 * Multi-provider Rx vision orchestrator:
 * 1. Tries Cloudflare Workers AI first (if env.AI binding is present).
 * 2. Falls back to Groq Vision (if GROQ_KEYS / KV Groq key is present).
 * 3. Degrades gracefully to manual entry (configured: false) if neither is usable.
 */
export async function runRxVisionExtraction(
  env: Pick<Env, 'AI' | 'CATALOG_CACHE' | 'GROQ_KEYS'>,
  params: {
    imageDataUrl: string;
    imageBytes?: Uint8Array;
    preferredLang: 'ar' | 'en';
    groqKeysRaw?: string;
    kv?: KVNamespace;
  }
): Promise<RxVisionResult> {
  const lang = params.preferredLang;
  const kv = params.kv ?? env.CATALOG_CACHE;
  const resolvedGroqKeys = params.groqKeysRaw ?? env.GROQ_KEYS;
  const hasWorkersAi = Boolean(env.AI);
  const hasGroq = Boolean(resolvedGroqKeys && resolvedGroqKeys.trim().length >= 10);

  if (!hasWorkersAi && !hasGroq) {
    return {
      ok: false,
      configured: false,
      status: 503,
      reason: 'no_provider_configured',
      errorCode: 'VISION_NOT_CONFIGURED',
      error:
        lang === 'ar'
          ? 'ميزة الاستخراج التلقائي غير مفعّلة حالياً على الخادم. يمكنك إدخال بيانات الكشف يدوياً.'
          : 'Automatic extraction is not currently configured on the server. You can enter your prescription manually.',
      fields: emptyExtractedFields(),
      confidence: 'low',
      warnings: [],
    };
  }

  let workersAiFailure: RxVisionResult | null = null;
  if (hasWorkersAi) {
    const aiRes = await runWorkersAiRxExtraction(env, {
      imageDataUrl: params.imageDataUrl,
      imageBytes: params.imageBytes,
      preferredLang: lang,
      kv,
    });
    if (aiRes.ok) return aiRes;
    if (aiRes.status === 413) return aiRes;
    workersAiFailure = aiRes;
  }

  if (hasGroq) {
    const groqRes = await runGroqVisionRxExtraction({
      imageDataUrl: params.imageDataUrl,
      preferredLang: lang,
      groqKeysRaw: resolvedGroqKeys,
      kv,
    });
    if (groqRes.ok) {
      return {
        ...groqRes,
        provider: 'groq',
      };
    }
    if (groqRes.status === 429 || groqRes.status === 413) {
      return {
        ...groqRes,
        provider: 'groq',
      };
    }
    const modelUnavailable =
      groqRes.errorCode === 'GROQ_MODEL_UNAVAILABLE' &&
      (!workersAiFailure || workersAiFailure.errorCode === 'WORKERS_AI_MODEL_UNAVAILABLE');
    return {
      ...groqRes,
      configured: modelUnavailable ? false : groqRes.configured,
      status: modelUnavailable ? 503 : groqRes.status,
      provider: 'groq',
      reason: modelUnavailable ? 'no_vision_model_available' : groqRes.errorCode?.toLowerCase(),
    };
  }

  // Only Workers AI was configured and all its models failed
  if (workersAiFailure) {
    return workersAiFailure;
  }

  return {
    ok: false,
    configured: false,
    status: 503,
    reason: 'no_vision_model_available',
    errorCode: 'NO_VISION_MODEL_AVAILABLE',
    error:
      lang === 'ar'
        ? 'نموذج قراءة الصور غير متاح حالياً. يمكنك إدخال البيانات يدوياً.'
        : 'No vision extraction model is currently available. Please enter data manually.',
    fields: emptyExtractedFields(),
    confidence: 'low',
    warnings: [],
  };
}
