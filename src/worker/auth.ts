import {
  parseCookies,
  randomTokenHex,
  sha256Hex,
  signSessionJwt,
  verifySessionJwt,
} from './crypto';
import { errorResponse } from './config';
import type { AuthUser, D1Database, Env, RoleName } from './types';

export const SESSION_COOKIE_NAME = 'eissa_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

// Per-isolate ephemeral fallback JWT secret ONLY for local dev when SESSION_JWT_SECRET is unset
let devEphemeralSecret: string | null = null;
export function getSessionSecret(env: Env): string {
  if (env.SESSION_JWT_SECRET && env.SESSION_JWT_SECRET.trim().length >= 16) {
    return env.SESSION_JWT_SECRET.trim();
  }
  if (!devEphemeralSecret) {
    devEphemeralSecret = randomTokenHex(32);
  }
  return devEphemeralSecret;
}

// Per-isolate best-effort sliding-window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateBuckets.size > 3000) {
      for (const [k, v] of rateBuckets) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

export function resetRateLimitsForTests() {
  rateBuckets.clear();
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export function buildSessionCookie(token: string, request: Request, maxAge = SESSION_TTL_SECONDS): string {
  const url = new URL(request.url);
  const proto = request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '');
  const isHttps = proto === 'https';
  if (isHttps) {
    return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`;
  }
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export async function createServerSession(
  env: Env,
  userId: number,
  request: Request
): Promise<{ token: string; sessionId: string; csrfToken: string; cookie: string }> {
  const sessionId = `sid_${randomTokenHex(16)}`;
  const csrfToken = randomTokenHex(16);
  const token = await signSessionJwt(userId, sessionId, getSessionSecret(env), SESSION_TTL_SECONDS);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const ua = (request.headers.get('user-agent') || '').slice(0, 180);
  const ipHint = getClientIp(request).slice(0, 48);

  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, csrf_token, expires_at, ip_hint, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(sessionId, userId, tokenHash, csrfToken, expiresAt, ipHint, ua)
    .run();

  return { token, sessionId, csrfToken, cookie: buildSessionCookie(token, request) };
}

export async function revokeSession(db: D1Database, sessionId: string): Promise<void> {
  await db
    .prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?`)
    .bind(sessionId)
    .run();
}

export async function revokeAllUserSessions(db: D1Database, userId: number): Promise<void> {
  await db
    .prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL`)
    .bind(userId)
    .run();
}

export async function authenticateRequest(request: Request, env: Env): Promise<AuthUser | null> {
  let token = '';
  let authSource: 'cookie' | 'bearer' = 'cookie';

  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim();
    authSource = 'bearer';
  } else {
    const cookies = parseCookies(request.headers.get('cookie'));
    token = cookies[SESSION_COOKIE_NAME] || '';
    authSource = 'cookie';
  }

  if (!token) return null;
  const payload = await verifySessionJwt(token, getSessionSecret(env));
  if (!payload) return null;

  const tokenHash = await sha256Hex(token);
  const sessionRow = await env.DB.prepare(
    `SELECT s.id, s.user_id, s.csrf_token, s.expires_at, s.revoked_at,
            u.email, u.username, u.full_name, u.is_active, u.must_rotate_password
     FROM sessions s
     JOIN users u ON s.user_id = u.id
     WHERE s.id = ? AND s.token_hash = ?
     LIMIT 1`
  )
    .bind(payload.sid, tokenHash)
    .first<{
      id: string;
      user_id: number;
      csrf_token: string;
      expires_at: string;
      revoked_at: string | null;
      email: string;
      username: string;
      full_name: string;
      is_active: number;
      must_rotate_password: number;
    }>();

  if (!sessionRow || sessionRow.revoked_at || !sessionRow.is_active) return null;
  if (new Date(sessionRow.expires_at).getTime() <= Date.now()) return null;

  const { roles, permissions } = await loadUserRolesAndPermissions(env.DB, sessionRow.user_id);

  return {
    id: sessionRow.user_id,
    email: sessionRow.email,
    username: sessionRow.username,
    fullName: sessionRow.full_name,
    mustRotatePassword: Boolean(sessionRow.must_rotate_password),
    roles,
    permissions,
    sessionId: sessionRow.id,
    csrfToken: sessionRow.csrf_token,
    authSource,
  };
}

export async function loadUserRolesAndPermissions(
  db: D1Database,
  userId: number
): Promise<{ roles: RoleName[]; permissions: string[] }> {
  const roleSet = new Set<RoleName>();
  const permSet = new Set<string>();

  const legacyRoles = await db
    .prepare(
      `SELECT r.name
       FROM user_roles ur
       JOIN roles r ON ur.role_id = r.id
       WHERE ur.user_id = ?`
    )
    .bind(userId)
    .all<{ name: RoleName }>();
  for (const r of legacyRoles.results) roleSet.add(r.name);

  try {
    const extRoles = await db
      .prepare(`SELECT role_name FROM user_extended_roles WHERE user_id = ?`)
      .bind(userId)
      .all<{ role_name: RoleName }>();
    for (const r of extRoles.results) roleSet.add(r.role_name);
  } catch {
    // Extended tables may not exist before migration 0002
  }

  const legacyPerms = await db
    .prepare(
      `SELECT DISTINCT p.code
       FROM user_roles ur
       JOIN role_permissions rp ON ur.role_id = rp.role_id
       JOIN permissions p ON rp.permission_id = p.id
       WHERE ur.user_id = ?`
    )
    .bind(userId)
    .all<{ code: string }>();
  for (const p of legacyPerms.results) permSet.add(p.code);

  try {
    const extPerms = await db
      .prepare(
        `SELECT DISTINCT erp.permission_code AS code
         FROM user_extended_roles uer
         JOIN extended_role_permissions erp ON uer.role_name = erp.role_name
         WHERE uer.user_id = ?`
      )
      .bind(userId)
      .all<{ code: string }>();
    for (const p of extPerms.results) permSet.add(p.code);
  } catch {
    // Extended tables may not exist before migration 0002
  }

  return { roles: Array.from(roleSet), permissions: Array.from(permSet) };
}

export async function assignUserRole(db: D1Database, userId: number, roleName: string): Promise<void> {
  const stmts = [
    db.prepare(`DELETE FROM user_roles WHERE user_id = ?`).bind(userId),
    db.prepare(`DELETE FROM user_extended_roles WHERE user_id = ?`).bind(userId),
    db.prepare(`INSERT OR IGNORE INTO user_extended_roles (user_id, role_name) VALUES (?, ?)`).bind(userId, roleName),
  ];
  if (['owner', 'manager', 'catalog_staff', 'order_staff', 'support_staff'].includes(roleName)) {
    stmts.push(
      db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?`).bind(userId, roleName)
    );
  }
  await db.batch(stmts);
}

export function verifyCsrfProtection(request: Request, user: AuthUser): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (user.authSource === 'bearer') return true; // Bearer header cannot be attached cross-site automatically

  const csrfHeader = request.headers.get('x-csrf-token');
  if (csrfHeader && csrfHeader === user.csrfToken) return true;

  // Fallback origin verification for cookie-authenticated mutations
  const origin = request.headers.get('origin');
  const requestedWith = request.headers.get('x-requested-with');
  if (!origin) return requestedWith === 'EissaAlyAdmin';
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = (
      request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
      request.headers.get('host') ||
      new URL(request.url).host
    ).toLowerCase();
    return originHost === expectedHost && requestedWith === 'EissaAlyAdmin';
  } catch {
    return false;
  }
}

export async function requirePermission(
  request: Request,
  env: Env,
  permission: string | null,
  requestId: string,
  corsOrigin: string | null
): Promise<AuthUser | Response> {
  const user = await authenticateRequest(request, env);
  if (!user) {
    return errorResponse('Authentication required.', 401, requestId, corsOrigin, 'UNAUTHORIZED');
  }
  if (!verifyCsrfProtection(request, user)) {
    return errorResponse('Invalid CSRF token or origin.', 403, requestId, corsOrigin, 'CSRF_FAILED');
  }
  if (permission && !user.permissions.includes(permission) && !user.roles.includes('owner')) {
    return errorResponse(
      `Missing required permission: ${permission}`,
      403,
      requestId,
      corsOrigin,
      'FORBIDDEN'
    );
  }
  return user;
}

const SENSITIVE_KEY_RE = /(password|secret|token|authorization|cookie|key|hmac|cvv)/i;
function scrubMetadata(meta: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      safe[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      safe[k] = scrubMetadata(v as Record<string, unknown>);
    } else {
      safe[k] = v;
    }
  }
  return safe;
}

export async function writeAuditLog(
  db: D1Database,
  actor: AuthUser | { id: number | null; email: string },
  action: string,
  targetType: string,
  targetId: string | number,
  metadata: Record<string, unknown>,
  requestId: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (actor_user_id, actor_email, action, target_type, target_id, metadata_json, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      actor.id,
      actor.email,
      action,
      targetType,
      String(targetId),
      JSON.stringify(scrubMetadata(metadata)),
      requestId
    )
    .run();
}
