// Centralized runtime domain & API base URL configuration.
// Supports workers.dev (current primary), pages.dev, netlify.app, vercel.app,
// and future custom domains (e.g. https://eissaaly.com) without rewriting URLs across components.

export const DEFAULT_PRIMARY_SITE_URL = 'https://eissa-aly-store.eissa0aly.workers.dev';

declare global {
  interface Window {
    __EISSA_RUNTIME_CONFIG__?: {
      primaryUrl?: string;
      apiBaseUrl?: string;
    };
  }
}

function normalizeOrigin(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

const envSiteUrl = normalizeOrigin(import.meta.env.VITE_PRIMARY_SITE_URL as string | undefined);
const envApiBaseUrl = normalizeOrigin(import.meta.env.VITE_API_BASE_URL as string | undefined);

export function getCanonicalSiteUrl(): string {
  if (typeof window !== 'undefined') {
    const runtime = normalizeOrigin(window.__EISSA_RUNTIME_CONFIG__?.primaryUrl);
    if (runtime) return runtime;
  }
  return envSiteUrl || DEFAULT_PRIMARY_SITE_URL;
}

/**
 * Returns the API origin to prepend to `/api/...` calls.
 * - On the primary Cloudflare Workers host (or local dev proxy), returns '' (same-origin relative URLs).
 * - On standalone static hosts (Cloudflare Pages, Netlify, Vercel), reads VITE_API_BASE_URL
 *   or defaults safely to the primary Workers API URL so catalog/API calls work cross-origin.
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const runtimeApi = normalizeOrigin(window.__EISSA_RUNTIME_CONFIG__?.apiBaseUrl);
    if (runtimeApi && runtimeApi !== window.location.origin) return runtimeApi;

    const host = window.location.hostname.toLowerCase();
    // Always use same-origin relative /api/* on full-stack hosts so a stray VITE_API_BASE_URL
    // cannot break AI Studio preview, localhost dev, or the primary Cloudflare Worker itself.
    const isSameOriginFullStackHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.run.app') ||
      host.endsWith('.workers.dev');
    if (isSameOriginFullStackHost) {
      return '';
    }

    if (envApiBaseUrl && envApiBaseUrl !== window.location.origin) return envApiBaseUrl;

    const isStandaloneStaticHost =
      host.endsWith('.netlify.app') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.pages.dev');
    if (isStandaloneStaticHost) {
      return envApiBaseUrl || DEFAULT_PRIMARY_SITE_URL;
    }
    return '';
  }
  return envApiBaseUrl;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

export function resolvePublicUrl(path = '/'): string {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${getCanonicalSiteUrl()}${cleanPath}`;
}

export function isStandbyStaticOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.netlify.app') ||
    host.endsWith('.vercel.app') ||
    host.endsWith('.pages.dev')
  );
}
