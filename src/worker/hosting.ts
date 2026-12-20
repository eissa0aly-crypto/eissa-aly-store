import { DEFAULT_PRIMARY_ORIGIN } from './config';
import { createCloudflareDataAdapter } from './dataAccess/cloudflareAdapter';
import type { D1Database, Env, KVNamespace } from './types';
import { safeJsonParse } from './validation';

// Multi-Platform Hosting Registry, SSRF-Safe Health Monitoring & Honest Failover State Machine.
// IMPORTANT: Never stores platform API tokens/secrets. Never claims full-stack failover when
// standby platforms lack a synchronized transactional database.

export const DOMAIN_CONFIG_KV_KEY = 'config:allowed_origins:v1';

export interface DomainConfig {
  primaryUrl: string;
  apiBaseUrl: string;
  allowedOrigins: string[];
  futureCustomDomains: string[];
  customDomainPurchased: boolean;
  pagesUrl: string;
  netlifyUrl: string;
  vercelUrl: string;
}

export interface FailoverConfig {
  checkRetries: number;
  timeoutMs: number;
  checkIntervalSeconds: number;
  maxOutageBeforeFailoverSeconds: number;
  stabilityPeriodBeforeRecoverySeconds: number;
  autoFailoverEnabled: boolean;
  activePlatformKey: string;
  lastAlertMessage: string;
  lastAlertAt: string;
}

export interface HostingPlatformRow {
  id: number;
  platform_key: string;
  display_name: string;
  provider: 'cloudflare_workers' | 'cloudflare_pages' | 'netlify' | 'vercel' | 'custom';
  role: 'primary' | 'standby';
  mode: 'full_stack' | 'static_readonly' | 'api_proxy';
  base_url: string;
  api_base_url: string;
  health_path: string;
  is_enabled: number;
  compatibility_status: 'full' | 'partial' | 'frontend_only' | 'incompatible';
  last_deploy_status: 'success' | 'failed' | 'pending' | 'not_deployed';
  last_deploy_at: string | null;
  last_deploy_ref: string;
  last_deploy_url: string;
  last_check_at: string | null;
  last_response_ms: number | null;
  last_health_status: 'healthy' | 'degraded' | 'down' | 'unknown';
  api_status: 'ok' | 'degraded' | 'down' | 'not_available' | 'unknown';
  db_status: 'ok' | 'readonly' | 'down' | 'not_available' | 'unknown';
  storage_status: 'ok' | 'readonly' | 'down' | 'not_available' | 'unknown';
  sync_status: 'synced' | 'lagging' | 'unsynced' | 'not_configured' | 'primary';
  consecutive_failures: number;
  consecutive_successes: number;
  outage_started_at: string | null;
  free_tier_limits_en: string;
  free_tier_limits_ar: string;
  notes_en: string;
  notes_ar: string;
  updated_at: string;
}

export const DEFAULT_DOMAIN_CONFIG: DomainConfig = {
  primaryUrl: DEFAULT_PRIMARY_ORIGIN,
  apiBaseUrl: DEFAULT_PRIMARY_ORIGIN,
  allowedOrigins: [DEFAULT_PRIMARY_ORIGIN],
  futureCustomDomains: ['eissaaly.com', 'www.eissaaly.com'],
  customDomainPurchased: false,
  pagesUrl: '',
  netlifyUrl: '',
  vercelUrl: '',
};

export const DEFAULT_FAILOVER_CONFIG: FailoverConfig = {
  checkRetries: 3,
  timeoutMs: 5000,
  checkIntervalSeconds: 60,
  maxOutageBeforeFailoverSeconds: 180,
  stabilityPeriodBeforeRecoverySeconds: 300,
  autoFailoverEnabled: false,
  activePlatformKey: 'cloudflare_workers',
  lastAlertMessage: '',
  lastAlertAt: '',
};

export function normalizeHttpsOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isBlockedHost(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1') return true;
  if (host === '127.0.0.1' || host.startsWith('127.')) return true;
  if (host === '169.254.169.254' || host.startsWith('169.254.')) return true;
  if (host.startsWith('10.') || host.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  return false;
}

/**
 * Strict SSRF allowlist validator for health probes.
 * Allows ONLY HTTPS URLs on recognized hosting suffixes or explicitly configured custom domains.
 */
export function isSafeHostingProbeUrl(rawUrl: string, domainConfig: DomainConfig): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (isBlockedHost(host)) return false;

    const allowedSuffixes = ['.workers.dev', '.pages.dev', '.netlify.app', '.vercel.app'];
    if (allowedSuffixes.some((s) => host.endsWith(s))) return true;

    const configuredHosts = new Set<string>();
    for (const candidate of [
      domainConfig.primaryUrl,
      domainConfig.apiBaseUrl,
      domainConfig.pagesUrl,
      domainConfig.netlifyUrl,
      domainConfig.vercelUrl,
      ...domainConfig.allowedOrigins,
    ]) {
      if (!candidate) continue;
      try {
        configuredHosts.add(new URL(candidate).hostname.toLowerCase());
      } catch {
        // skip invalid
      }
    }
    for (const custom of domainConfig.futureCustomDomains) {
      const clean = custom.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
      if (clean && !isBlockedHost(clean)) configuredHosts.add(clean);
    }

    return configuredHosts.has(host);
  } catch {
    return false;
  }
}

export async function loadDomainConfig(db: D1Database): Promise<DomainConfig> {
  try {
    const row = await db
      .prepare(`SELECT value_json FROM site_settings WHERE key = 'domain_config' LIMIT 1`)
      .first<{ value_json: string }>();
    if (!row) return { ...DEFAULT_DOMAIN_CONFIG };
    const parsed = safeJsonParse<Partial<DomainConfig>>(row.value_json, {});
    return {
      primaryUrl: normalizeHttpsOrigin(parsed.primaryUrl) || DEFAULT_PRIMARY_ORIGIN,
      apiBaseUrl: normalizeHttpsOrigin(parsed.apiBaseUrl) || DEFAULT_PRIMARY_ORIGIN,
      allowedOrigins: Array.isArray(parsed.allowedOrigins)
        ? Array.from(
            new Set(
              parsed.allowedOrigins
                .map((o) => normalizeHttpsOrigin(o))
                .filter((o): o is string => Boolean(o))
            )
          )
        : [DEFAULT_PRIMARY_ORIGIN],
      futureCustomDomains: Array.isArray(parsed.futureCustomDomains)
        ? parsed.futureCustomDomains
            .map((d) => String(d || '').trim().toLowerCase())
            .filter((d) => Boolean(d) && !isBlockedHost(d))
            .slice(0, 10)
        : ['eissaaly.com', 'www.eissaaly.com'],
      customDomainPurchased: Boolean(parsed.customDomainPurchased),
      pagesUrl: normalizeHttpsOrigin(parsed.pagesUrl) || '',
      netlifyUrl: normalizeHttpsOrigin(parsed.netlifyUrl) || '',
      vercelUrl: normalizeHttpsOrigin(parsed.vercelUrl) || '',
    };
  } catch {
    return { ...DEFAULT_DOMAIN_CONFIG };
  }
}

export async function syncAllowedOriginsToKV(kv: KVNamespace, cfg: DomainConfig): Promise<void> {
  const origins = new Set<string>([DEFAULT_PRIMARY_ORIGIN, cfg.primaryUrl, cfg.apiBaseUrl]);
  for (const o of [cfg.pagesUrl, cfg.netlifyUrl, cfg.vercelUrl, ...cfg.allowedOrigins]) {
    const norm = normalizeHttpsOrigin(o);
    if (norm) origins.add(norm);
  }
  await kv.put(DOMAIN_CONFIG_KV_KEY, JSON.stringify(Array.from(origins)));
}

export async function readAllowedOriginsFromKV(kv: KVNamespace): Promise<string[]> {
  try {
    const raw = await kv.get(DOMAIN_CONFIG_KV_KEY, 'text');
    if (!raw) return [DEFAULT_PRIMARY_ORIGIN];
    const parsed = safeJsonParse<string[]>(raw, []);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [DEFAULT_PRIMARY_ORIGIN];
  } catch {
    return [DEFAULT_PRIMARY_ORIGIN];
  }
}

export async function loadFailoverConfig(db: D1Database): Promise<FailoverConfig> {
  try {
    const row = await db
      .prepare(`SELECT value_json FROM site_settings WHERE key = 'failover_config' LIMIT 1`)
      .first<{ value_json: string }>();
    if (!row) return { ...DEFAULT_FAILOVER_CONFIG };
    const parsed = safeJsonParse<Partial<FailoverConfig>>(row.value_json, {});
    return {
      checkRetries: clampRange(parsed.checkRetries, 1, 5, 3),
      timeoutMs: clampRange(parsed.timeoutMs, 1000, 15000, 5000),
      checkIntervalSeconds: clampRange(parsed.checkIntervalSeconds, 30, 3600, 60),
      maxOutageBeforeFailoverSeconds: clampRange(parsed.maxOutageBeforeFailoverSeconds, 30, 3600, 180),
      stabilityPeriodBeforeRecoverySeconds: clampRange(
        parsed.stabilityPeriodBeforeRecoverySeconds,
        30,
        3600,
        300
      ),
      autoFailoverEnabled: Boolean(parsed.autoFailoverEnabled),
      activePlatformKey:
        typeof parsed.activePlatformKey === 'string' && parsed.activePlatformKey.trim()
          ? parsed.activePlatformKey.trim()
          : 'cloudflare_workers',
      lastAlertMessage: typeof parsed.lastAlertMessage === 'string' ? parsed.lastAlertMessage.slice(0, 400) : '',
      lastAlertAt: typeof parsed.lastAlertAt === 'string' ? parsed.lastAlertAt : '',
    };
  } catch {
    return { ...DEFAULT_FAILOVER_CONFIG };
  }
}

function clampRange(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export async function saveFailoverConfig(db: D1Database, cfg: FailoverConfig): Promise<void> {
  await db
    .prepare(
      `INSERT INTO site_settings (key, value_json, updated_at) VALUES ('failover_config', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
    )
    .bind(JSON.stringify(cfg))
    .run();
}

export async function logFailoverEvent(
  db: D1Database,
  event: {
    eventType:
      | 'outage_detected'
      | 'transient_glitch'
      | 'failover_triggered'
      | 'failover_blocked_readonly'
      | 'recovery_detected'
      | 'recovered_to_primary'
      | 'health_check'
      | 'config_updated'
      | 'dryrun_test'
      | 'alert';
    fromPlatform?: string;
    toPlatform?: string;
    reason: string;
    downtimeStartedAt?: string | null;
    recoveredAt?: string | null;
    durationSeconds?: number | null;
    details?: Record<string, unknown>;
    actor?: string;
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO failover_events
        (event_type, from_platform, to_platform, reason, downtime_started_at, recovered_at, duration_seconds, details_json, actor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      event.eventType,
      event.fromPlatform || '',
      event.toPlatform || '',
      event.reason.slice(0, 400),
      event.downtimeStartedAt || null,
      event.recoveredAt || null,
      event.durationSeconds ?? null,
      JSON.stringify(event.details || {}),
      event.actor || 'system'
    )
    .run();
}

export interface ProbeOutcome {
  ok: boolean;
  healthStatus: 'healthy' | 'degraded' | 'down';
  responseMs: number;
  apiStatus: 'ok' | 'degraded' | 'down' | 'not_available';
  dbStatus: 'ok' | 'readonly' | 'down' | 'not_available';
  storageStatus: 'ok' | 'readonly' | 'down' | 'not_available';
  productsReadable: boolean;
  authReady: boolean;
  message: string;
  httpStatus?: number;
}

/**
 * Performs a real health check against a hosting platform.
 * For the currently executing primary Workers instance when probing self (or relative URL),
 * runs an internal non-mutating DB/KV/R2 probe directly to avoid self-fetch loops inside Workers.
 */
export async function probePlatformHealth(
  platform: HostingPlatformRow,
  env: Env,
  domainConfig: DomainConfig,
  failoverConfig: FailoverConfig,
  options: { isSelfPrimary?: boolean; fetcher?: typeof fetch } = {}
): Promise<ProbeOutcome> {
  const started = Date.now();
  const useFetch = options.fetcher || fetch;

  if (options.isSelfPrimary || !platform.base_url) {
    if (platform.role === 'primary' && options.isSelfPrimary) {
      const adapter = createCloudflareDataAdapter(env);
      const probe = await adapter.probeHealth();
      const responseMs = Math.max(1, Date.now() - started);
      const allOk = probe.db === 'ok' && probe.kv === 'ok' && probe.storage === 'ok' && probe.productsReadable;
      const status: ProbeOutcome['healthStatus'] =
        probe.db === 'down' ? 'down' : allOk ? 'healthy' : 'degraded';
      return {
        ok: status === 'healthy',
        healthStatus: status,
        responseMs,
        apiStatus: 'ok',
        dbStatus: probe.db,
        storageStatus: probe.storage,
        productsReadable: probe.productsReadable,
        authReady: probe.db === 'ok',
        message: allOk
          ? 'Primary Workers API, D1, KV, R2, and catalog reads are healthy.'
          : probe.error || 'One or more primary services reported degraded status.',
        httpStatus: status === 'down' ? 503 : 200,
      };
    }

    return {
      ok: false,
      healthStatus: 'down',
      responseMs: 0,
      apiStatus: 'not_available',
      dbStatus: 'not_available',
      storageStatus: 'not_available',
      productsReadable: false,
      authReady: false,
      message: 'No deployment URL configured for this standby platform yet.',
    };
  }

  const targetUrl = `${platform.base_url.replace(/\/+$/, '')}${platform.health_path.startsWith('/') ? platform.health_path : `/${platform.health_path}`}`;
  if (!isSafeHostingProbeUrl(targetUrl, domainConfig)) {
    return {
      ok: false,
      healthStatus: 'down',
      responseMs: 0,
      apiStatus: 'not_available',
      dbStatus: 'not_available',
      storageStatus: 'not_available',
      productsReadable: false,
      authReady: false,
      message: 'Blocked by outbound URL allowlist (only HTTPS allowlisted hosting domains permitted).',
    };
  }

  let lastErr = 'Unreachable';
  const attempts = Math.max(1, Math.min(failoverConfig.checkRetries, 3));
  for (let i = 0; i < attempts; i += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), failoverConfig.timeoutMs);
    const attemptStart = Date.now();
    try {
      const res = await useFetch(targetUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'EissaAly-HealthMonitor/1.0' },
      });
      clearTimeout(timer);
      const responseMs = Math.max(1, Date.now() - attemptStart);

      if (platform.mode === 'full_stack') {
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          api?: string;
          db?: string;
          storage?: string;
          productsReadable?: boolean;
          authReady?: boolean;
        };
        const apiOk = json.api === 'ok';
        const dbOk = json.db === 'ok';
        const storageOk = json.storage === 'ok';
        const healthy = Boolean(json.ok && apiOk && dbOk);
        return {
          ok: healthy,
          healthStatus: dbOk ? (healthy ? 'healthy' : 'degraded') : 'down',
          responseMs,
          apiStatus: apiOk ? 'ok' : 'degraded',
          dbStatus: dbOk ? 'ok' : json.db === 'readonly' ? 'readonly' : 'down',
          storageStatus: storageOk ? 'ok' : 'down',
          productsReadable: Boolean(json.productsReadable),
          authReady: Boolean(json.authReady),
          message: healthy
            ? `Full-stack health OK (${responseMs}ms).`
            : `Full-stack health degraded (${responseMs}ms).`,
          httpStatus: res.status,
        };
      }

      // Static / read-only standby check (frontend reachability only — NEVER claims DB/order failover!)
      const reachable = res.status >= 200 && res.status < 400;
      if (reachable) {
        return {
          ok: true,
          healthStatus: 'healthy',
          responseMs,
          apiStatus: 'not_available',
          dbStatus: 'not_available',
          storageStatus: 'not_available',
          productsReadable: false,
          authReady: false,
          message: `Static frontend reachable (${responseMs}ms). Mode is Read-Only / API-proxied; no local DB.`,
          httpStatus: res.status,
        };
      }
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err instanceof Error ? (err.name === 'AbortError' ? 'Timeout' : err.message) : 'Network error';
    }
  }

  return {
    ok: false,
    healthStatus: 'down',
    responseMs: Math.max(1, Date.now() - started),
    apiStatus: platform.mode === 'full_stack' ? 'down' : 'not_available',
    dbStatus: platform.mode === 'full_stack' ? 'down' : 'not_available',
    storageStatus: platform.mode === 'full_stack' ? 'down' : 'not_available',
    productsReadable: false,
    authReady: false,
    message: `Probe failed after ${attempts} attempt(s): ${lastErr}`,
  };
}

/**
 * Persists probe results and runs the honest failover/recovery state machine.
 * Purely deterministic and testable (accepts `nowMs`).
 */
export async function recordProbeAndEvaluateFailover(params: {
  db: D1Database;
  platform: HostingPlatformRow;
  outcome: ProbeOutcome;
  failoverConfig: FailoverConfig;
  actor?: string;
  nowMs?: number;
}): Promise<{
  action:
    | 'none'
    | 'transient_glitch'
    | 'failover_triggered'
    | 'failover_blocked_readonly'
    | 'recovery_detected'
    | 'recovered_to_primary';
  activePlatformKey: string;
  alertMessage: string;
}> {
  const { db, platform, outcome, failoverConfig, actor = 'system', nowMs = Date.now() } = params;
  const nowIso = new Date(nowMs).toISOString();

  const nextFailures = outcome.healthStatus === 'down' ? platform.consecutive_failures + 1 : 0;
  const nextSuccesses = outcome.healthStatus === 'healthy' ? platform.consecutive_successes + 1 : 0;
  const nextOutageStart =
    outcome.healthStatus === 'down'
      ? platform.outage_started_at || nowIso
      : null;

  await db
    .prepare(
      `UPDATE hosting_platforms
       SET last_check_at = ?, last_response_ms = ?, last_health_status = ?,
           api_status = ?, db_status = ?, storage_status = ?,
           consecutive_failures = ?, consecutive_successes = ?,
           outage_started_at = ?, updated_at = datetime('now')
       WHERE platform_key = ?`
    )
    .bind(
      nowIso,
      outcome.responseMs,
      outcome.healthStatus,
      outcome.apiStatus,
      outcome.dbStatus,
      outcome.storageStatus,
      nextFailures,
      nextSuccesses,
      nextOutageStart,
      platform.platform_key
    )
    .run();

  let action:
    | 'none'
    | 'transient_glitch'
    | 'failover_triggered'
    | 'failover_blocked_readonly'
    | 'recovery_detected'
    | 'recovered_to_primary' = 'none';
  let activePlatformKey = failoverConfig.activePlatformKey;
  let alertMessage = failoverConfig.lastAlertMessage;

  if (platform.role === 'primary') {
    if (outcome.healthStatus === 'down') {
      const outageMs = nextOutageStart ? nowMs - Date.parse(nextOutageStart) : 0;
      const thresholdMs = failoverConfig.maxOutageBeforeFailoverSeconds * 1000;

      if (nextFailures < failoverConfig.checkRetries || outageMs < thresholdMs) {
        action = 'transient_glitch';
        await logFailoverEvent(db, {
          eventType: 'transient_glitch',
          fromPlatform: platform.platform_key,
          reason: `Primary probe failed (${nextFailures}/${failoverConfig.checkRetries}, outage ${Math.round(outageMs / 1000)}s/${failoverConfig.maxOutageBeforeFailoverSeconds}s). Waiting before failover.`,
          downtimeStartedAt: nextOutageStart,
          details: { responseMs: outcome.responseMs, message: outcome.message },
          actor,
        });
      } else if (failoverConfig.activePlatformKey === platform.platform_key) {
        // Outage confirmed beyond retry & duration threshold
        await logFailoverEvent(db, {
          eventType: 'outage_detected',
          fromPlatform: platform.platform_key,
          reason: `Primary outage confirmed (${nextFailures} failures, ${Math.round(outageMs / 1000)}s). Evaluating standby platforms.`,
          downtimeStartedAt: nextOutageStart,
          details: { message: outcome.message },
          actor,
        });

        const standbysRes = await db
          .prepare(
            `SELECT * FROM hosting_platforms WHERE role = 'standby' AND is_enabled = 1 ORDER BY id ASC`
          )
          .all<HostingPlatformRow>();

        const fullStackReady = standbysRes.results.find(
          (s) =>
            s.mode === 'full_stack' &&
            s.last_health_status === 'healthy' &&
            s.api_status === 'ok' &&
            s.db_status === 'ok' &&
            s.sync_status === 'synced'
        );

        if (fullStackReady && failoverConfig.autoFailoverEnabled) {
          action = 'failover_triggered';
          activePlatformKey = fullStackReady.platform_key;
          alertMessage = `Traffic switched to full-stack standby ${fullStackReady.display_name} due to primary outage.`;
          await logFailoverEvent(db, {
            eventType: 'failover_triggered',
            fromPlatform: platform.platform_key,
            toPlatform: fullStackReady.platform_key,
            reason: alertMessage,
            downtimeStartedAt: nextOutageStart,
            actor,
          });
        } else {
          // Honest guard: NEVER pretend a static/unsynced platform can process orders/inventory!
          action = 'failover_blocked_readonly';
          const reason = fullStackReady
            ? 'Healthy full-stack standby found, but autoFailoverEnabled is OFF (manual approval required).'
            : 'Automatic transactional failover blocked: no enabled standby has a synchronized database (standby platforms are Static/Read-Only).';
          alertMessage = reason;
          await logFailoverEvent(db, {
            eventType: 'failover_blocked_readonly',
            fromPlatform: platform.platform_key,
            reason,
            downtimeStartedAt: nextOutageStart,
            details: { enabledStandbys: standbysRes.results.map((s) => ({ key: s.platform_key, mode: s.mode, sync: s.sync_status, health: s.last_health_status })) },
            actor,
          });
        }

        await saveFailoverConfig(db, {
          ...failoverConfig,
          activePlatformKey,
          lastAlertMessage: alertMessage,
          lastAlertAt: nowIso,
        });
      }
    } else if (outcome.healthStatus === 'healthy') {
      // Check recovery back to primary
      if (failoverConfig.activePlatformKey !== platform.platform_key) {
        const estimatedStableSec = nextSuccesses * failoverConfig.checkIntervalSeconds;
        if (estimatedStableSec >= failoverConfig.stabilityPeriodBeforeRecoverySeconds) {
          action = 'recovered_to_primary';
          const prevActive = failoverConfig.activePlatformKey;
          activePlatformKey = platform.platform_key;
          alertMessage = `Primary ${platform.display_name} stabilized (${nextSuccesses} checks) and resumed active status.`;
          await logFailoverEvent(db, {
            eventType: 'recovered_to_primary',
            fromPlatform: prevActive,
            toPlatform: platform.platform_key,
            reason: alertMessage,
            recoveredAt: nowIso,
            actor,
          });
          await saveFailoverConfig(db, {
            ...failoverConfig,
            activePlatformKey,
            lastAlertMessage: alertMessage,
            lastAlertAt: nowIso,
          });
        } else {
          action = 'recovery_detected';
          await logFailoverEvent(db, {
            eventType: 'recovery_detected',
            toPlatform: platform.platform_key,
            reason: `Primary healthy (${nextSuccesses} consecutive checks); waiting for ${failoverConfig.stabilityPeriodBeforeRecoverySeconds}s stability window before switching back.`,
            actor,
          });
        }
      } else if (platform.outage_started_at) {
        const durationSeconds = Math.max(0, Math.round((nowMs - Date.parse(platform.outage_started_at)) / 1000));
        action = 'recovery_detected';
        await logFailoverEvent(db, {
          eventType: 'recovery_detected',
          toPlatform: platform.platform_key,
          reason: `Primary recovered after ${durationSeconds}s outage.`,
          downtimeStartedAt: platform.outage_started_at,
          recoveredAt: nowIso,
          durationSeconds,
          actor,
        });
      }
    }
  }

  return { action, activePlatformKey, alertMessage };
}
