import type { Env } from './types';

export function makeRequestId(): string {
  const rand = new Uint8Array(6);
  crypto.getRandomValues(rand);
  return `req_${Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const DEFAULT_PRIMARY_ORIGIN = 'https://eissa-aly-store.eissa0aly.workers.dev';

export function getAllowedCorsOrigin(
  request: Request,
  env: Env,
  extraAllowedOrigins: string[] = []
): string | null {
  const origin = request.headers.get('origin');
  if (!origin) return null;
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== 'https:' && originUrl.protocol !== 'http:') {
      return null;
    }
    const reqUrl = new URL(request.url);
    const reqHost = (
      request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
      request.headers.get('host') ||
      reqUrl.host
    ).toLowerCase();
    // Always allow exact same-origin requests
    if (originUrl.host.toLowerCase() === reqHost) {
      return originUrl.origin;
    }
    const configured = new Set<string>([DEFAULT_PRIMARY_ORIGIN.toLowerCase()]);
    for (const s of (env.ALLOWED_ORIGINS || '').split(',')) {
      const clean = s.trim().toLowerCase().replace(/\/+$/, '');
      if (clean && clean !== '*') configured.add(clean);
    }
    for (const s of extraAllowedOrigins) {
      const clean = s.trim().toLowerCase().replace(/\/+$/, '');
      if (clean && clean !== '*') configured.add(clean);
    }
    if (configured.has(originUrl.origin.toLowerCase())) {
      return originUrl.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function baseSecurityHeaders(requestId: string, corsOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Request-Id': requestId,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export function jsonResponse(
  data: unknown,
  status = 200,
  requestId = '',
  corsOrigin: string | null = null,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...baseSecurityHeaders(requestId, corsOrigin),
      ...extraHeaders,
    },
  });
}

export function publicJsonResponse(
  data: unknown,
  maxAgeSeconds = 60,
  requestId = '',
  corsOrigin: string | null = null
): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAgeSeconds}`,
      ...baseSecurityHeaders(requestId, corsOrigin),
    },
  });
}

export function errorResponse(
  message: string,
  status: number,
  requestId: string,
  corsOrigin: string | null = null,
  code?: string
): Response {
  return jsonResponse(
    { error: message, code: code || `HTTP_${status}`, requestId },
    status,
    requestId,
    corsOrigin
  );
}

/**
 * Exact integer money math helpers (EGP piastres: 100 = 1.00 EGP).
 * Never uses floating point for financial totals.
 */
export function computeDiscountPiastres(
  subtotalPiastres: number,
  discountType: 'percent' | 'fixed_piastres',
  discountValue: number
): number {
  const safeSub = Math.max(0, Math.floor(subtotalPiastres));
  if (discountType === 'percent') {
    const pct = Math.max(0, Math.min(80, Math.floor(discountValue)));
    return Math.floor((safeSub * pct) / 100);
  }
  return Math.min(safeSub, Math.max(0, Math.floor(discountValue)));
}

export function computeShippingPiastres(
  afterDiscountPiastres: number,
  feePiastres: number,
  freeThresholdPiastres: number | null
): number {
  if (freeThresholdPiastres !== null && afterDiscountPiastres >= freeThresholdPiastres) {
    return 0;
  }
  return Math.max(0, Math.floor(feePiastres));
}
