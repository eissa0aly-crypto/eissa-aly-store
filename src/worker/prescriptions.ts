import { errorResponse, jsonResponse } from './config';
import {
  buildSessionCookie,
  createServerSession,
  getSessionSecret,
  loadUserRolesAndPermissions,
  requirePermission,
  writeAuditLog,
} from './auth';
import { signPrescriptionAccessToken } from './crypto';
import { readCachedIntegrationKeyFromKV } from './integrations';
import { runRxVisionExtraction } from './rxVision';
import { readR2Object, storePrivatePrescriptionFile } from './storage/r2';
import { sniffFileMagicBytes } from './validation';
import {
  buildOtpAuthUri,
  generateBackupCodes,
  generateBase32Secret,
  generateNumericOtp,
  hmacSha256Hex,
  sha256Hex,
  signVerificationToken,
  timingSafeStrEq,
  verifyAndConsumeBackupCode,
  verifyPending2faToken,
  verifyTotpCode,
  verifyVerificationToken,
  type SignedVerificationPayload,
} from './totp';
import type { D1Database, Env, ExecutionContext } from './types';
import type { OtpChannel, OtpChannelSettings, PrescriptionType, TrustStatus } from '../types/prescriptions';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_RATE_LIMIT_MAX = 3;
const OTP_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const VERIFICATION_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const VERIFICATION_SESSION_TTL_MS = VERIFICATION_TOKEN_TTL_SECONDS * 1000; // 30 days

const ALLOWED_RX_TYPES = new Set<PrescriptionType>(['glasses', 'contacts']);
const ALLOWED_TRUST_STATUSES = new Set<TrustStatus>(['trusted', 'new', 'blocked']);
const ALLOWED_CHANNELS = new Set<OtpChannel>(['telegram', 'email', 'whatsapp', 'sms']);
const RX_IMAGE_SIGNED_TTL_SECONDS = 3600; // 1 hour short-lived per-request token
const MAX_EXTRACT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

function extractRxUploadId(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl) return null;
  const m = rawUrl.match(/\/api\/v1\/media\/prescriptions\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

async function attachSignedImageUrl<T extends Record<string, unknown>>(
  row: T,
  secret: string,
  ttlSeconds = RX_IMAGE_SIGNED_TTL_SECONDS
): Promise<T & { prescription_image_signed_url: string | null }> {
  const uploadId = extractRxUploadId(row.prescription_image_url);
  if (!uploadId) {
    return { ...row, prescription_image_signed_url: null };
  }
  const token = await signPrescriptionAccessToken(uploadId, secret, ttlSeconds);
  return {
    ...row,
    prescription_image_signed_url: `/api/v1/media/prescriptions/${uploadId}?token=${encodeURIComponent(token)}`,
  };
}

async function attachSignedImageUrls<T extends Record<string, unknown>>(
  rows: T[],
  secret: string,
  ttlSeconds = RX_IMAGE_SIGNED_TTL_SECONDS
): Promise<Array<T & { prescription_image_signed_url: string | null }>> {
  return Promise.all(rows.map((r) => attachSignedImageUrl(r, secret, ttlSeconds)));
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

function decodeBase64ToBytes(raw: string): { bytes: Uint8Array; declaredMime?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let declaredMime: string | undefined;
  let b64 = trimmed;
  const dataUriMatch = trimmed.match(/^data:([a-zA-Z0-9/+.-]+);base64,([\s\S]+)$/);
  if (dataUriMatch) {
    declaredMime = dataUriMatch[1].toLowerCase();
    b64 = dataUriMatch[2];
  }
  const cleanB64 = b64.replace(/\s+/g, '');
  // Quick pre-decode guard to reject huge payloads before allocating
  if (cleanB64.length > Math.ceil((MAX_EXTRACT_IMAGE_BYTES * 4) / 3) + 16) {
    return { bytes: new Uint8Array(MAX_EXTRACT_IMAGE_BYTES + 1), declaredMime };
  }
  try {
    const binary = atob(cleanB64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, declaredMime };
  } catch {
    return null;
  }
}

function cleanStr(val: unknown, max = 300): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function nullableStr(val: unknown, max = 200): string | null {
  const s = cleanStr(val, max);
  return s ? s : null;
}

export function normalizeRxPhone(raw: string): string {
  const stripped = (raw || '').replace(/[^\d+]/g, '');
  if (!stripped) return '';
  if (stripped.startsWith('+')) return stripped;
  if (stripped.startsWith('00')) return `+${stripped.slice(2)}`;
  // Egyptian local mobile format 01xxxxxxxxx -> +201xxxxxxxxx
  if (/^01\d{9}$/.test(stripped)) return `+20${stripped.slice(1)}`;
  if (/^20\d{10}$/.test(stripped)) return `+${stripped}`;
  return stripped;
}

function phoneVariants(raw: string): string[] {
  const norm = normalizeRxPhone(raw);
  const digits = norm.replace(/\D/g, '');
  const set = new Set<string>();
  if (raw.trim()) set.add(raw.trim());
  if (norm) set.add(norm);
  if (digits) set.add(digits);
  if (digits.startsWith('20') && digits.length === 12) {
    set.add(`0${digits.slice(2)}`);
  }
  return Array.from(set);
}

function normalizeEmail(raw: string): string {
  const e = (raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function makeSessionId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `vs_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// -------------------- OTP CHANNEL CONFIG --------------------

export function getConfiguredChannels(env: Env): Record<OtpChannel, boolean> {
  return {
    telegram: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.trim()),
    email: Boolean(
      env.MAILJET_API_KEY?.trim() && env.MAILJET_SECRET?.trim() && env.MAILJET_FROM_EMAIL?.trim()
    ),
    whatsapp: Boolean(
      env.WHATSAPP_VERIFY_TOKEN?.trim() &&
        (env.WHATSAPP_BUSINESS_NUMBER?.trim() || env.WHATSAPP_PHONE_NUMBER_ID?.trim())
    ),
    sms: Boolean(env.TEXTBEE_API_KEY?.trim()),
  };
}

export async function getOtpConfig(db: D1Database): Promise<OtpChannelSettings> {
  const defaults: OtpChannelSettings = {
    telegram: true,
    email: true,
    whatsapp: true,
    sms: true,
    defaultChannel: 'telegram',
  };
  try {
    const row = await db
      .prepare(`SELECT value_json FROM site_settings WHERE key = 'otp_config' LIMIT 1`)
      .first<{ value_json: string }>();
    if (!row) return defaults;
    const parsed = safeJsonParse<Partial<OtpChannelSettings>>(row.value_json, {});
    const defChan = parsed.defaultChannel && ALLOWED_CHANNELS.has(parsed.defaultChannel)
      ? parsed.defaultChannel
      : 'telegram';
    return {
      telegram: parsed.telegram !== false,
      email: parsed.email !== false,
      whatsapp: parsed.whatsapp !== false,
      sms: parsed.sms !== false,
      defaultChannel: defChan,
    };
  } catch {
    return defaults;
  }
}

export async function getAvailableChannels(env: Env): Promise<{
  config: OtpChannelSettings;
  configured: Record<OtpChannel, boolean>;
  available: OtpChannel[];
  defaultChannel: OtpChannel | null;
}> {
  const config = await getOtpConfig(env.DB);
  const configured = getConfiguredChannels(env);
  const order: OtpChannel[] = ['telegram', 'email', 'whatsapp', 'sms'];
  const available = order.filter((ch) => configured[ch] && config[ch]);
  const defaultChannel =
    config.defaultChannel && available.includes(config.defaultChannel)
      ? config.defaultChannel
      : available[0] ?? null;
  return { config, configured, available, defaultChannel };
}

// -------------------- OTP RATE LIMIT & HASHING --------------------

async function checkOtpRateLimit(env: Env, identifier: string): Promise<boolean> {
  const normId = identifier.trim().toLowerCase();
  const windowCutoff = new Date(Date.now() - OTP_RATE_LIMIT_WINDOW_MS).toISOString();

  // Check persistent D1 count first (authoritative across Workers isolates)
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM otp_codes WHERE identifier = ? AND created_at >= ?`
    )
      .bind(normId, windowCutoff)
      .first<{ cnt: number }>();
    if (Number(row?.cnt ?? 0) >= OTP_RATE_LIMIT_MAX) {
      return false;
    }
  } catch {
    // Fallback to KV below
  }

  // Secondary KV window check
  const kvKey = `otp_rl:${await sha256Hex(normId)}`;
  try {
    const current = Number((await env.CATALOG_CACHE.get(kvKey)) || '0');
    if (current >= OTP_RATE_LIMIT_MAX) return false;
    await env.CATALOG_CACHE.put(kvKey, String(current + 1), { expirationTtl: 600 });
  } catch {
    // Non-fatal if KV unavailable in tests
  }
  return true;
}

async function hashOtpCode(env: Env, identifier: string, code: string): Promise<string> {
  const secret = getSessionSecret(env);
  return sha256Hex(`${identifier.trim().toLowerCase()}|${code.trim().toUpperCase()}|${secret}`);
}

async function storeOtpCode(
  env: Env,
  identifier: string,
  code: string,
  channel: OtpChannel,
  purpose = 'prescription_verify'
): Promise<{ expiresAt: string }> {
  const normId = identifier.trim().toLowerCase();
  const codeHash = await hashOtpCode(env, normId, code);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();
  await env.DB.prepare(
    `INSERT INTO otp_codes (identifier, code_hash, purpose, channel, expires_at, attempts, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(normId, codeHash, purpose, channel, expiresAt, nowIso)
    .run();
  return { expiresAt };
}

async function verifyStoredOtpCode(
  env: Env,
  identifier: string,
  code: string,
  channel: OtpChannel,
  purpose = 'prescription_verify'
): Promise<{ ok: boolean; reason?: string }> {
  const normId = identifier.trim().toLowerCase();
  const rows = await env.DB.prepare(
    `SELECT id, code_hash, expires_at, consumed_at, attempts
     FROM otp_codes
     WHERE identifier = ? AND channel = ? AND purpose = ? AND consumed_at IS NULL
     ORDER BY id DESC LIMIT 5`
  )
    .bind(normId, channel, purpose)
    .all<{
      id: number;
      code_hash: string;
      expires_at: string;
      consumed_at: string | null;
      attempts: number;
    }>();

  const latest = rows.results[0];
  if (!latest) return { ok: false, reason: 'No active verification code found. Please request a new code.' };
  if (latest.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, reason: 'Too many invalid attempts. Please request a new code.' };
  }
  if (new Date(latest.expires_at).getTime() <= Date.now()) {
    return { ok: false, reason: 'Verification code expired. Please request a new code.' };
  }

  const candidateHash = await hashOtpCode(env, normId, code);
  if (!timingSafeStrEq(latest.code_hash, candidateHash)) {
    await env.DB.prepare(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?`).bind(latest.id).run();
    return { ok: false, reason: 'Invalid verification code.' };
  }

  await env.DB.prepare(`UPDATE otp_codes SET consumed_at = datetime('now') WHERE id = ?`).bind(latest.id).run();
  return { ok: true };
}

// -------------------- TRUSTED CUSTOMER LOGIC --------------------

export async function resolveTrustStatus(
  db: D1Database,
  phone?: string | null,
  email?: string | null
): Promise<{ trustStatus: TrustStatus; customerId: number | null }> {
  let customerId: number | null = null;
  let trustStatus: TrustStatus = 'new';

  const variants = phone ? phoneVariants(phone) : [];
  if (variants.length > 0) {
    const placeholders = variants.map(() => '?').join(', ');
    try {
      const cust = await db
        .prepare(`SELECT id, trust_status FROM customers WHERE phone IN (${placeholders}) ORDER BY id DESC LIMIT 1`)
        .bind(...variants)
        .first<{ id: number; trust_status?: string }>();
      if (cust) {
        customerId = cust.id;
        if (cust.trust_status && ALLOWED_TRUST_STATUSES.has(cust.trust_status as TrustStatus)) {
          trustStatus = cust.trust_status as TrustStatus;
        }
      }
    } catch {
      // Column trust_status may not exist before migration 0017
      const cust = await db
        .prepare(`SELECT id FROM customers WHERE phone IN (${placeholders}) ORDER BY id DESC LIMIT 1`)
        .bind(...variants)
        .first<{ id: number }>();
      if (cust) customerId = cust.id;
    }

    // Check if customer already has a paid or delivered order
    if (trustStatus !== 'blocked' && trustStatus !== 'trusted') {
      const paidOrder = await db
        .prepare(
          `SELECT o.id FROM orders o
           LEFT JOIN payments p ON p.order_id = o.id
           WHERE o.phone IN (${placeholders})
             AND (o.status = 'delivered' OR p.payment_status = 'paid')
           LIMIT 1`
        )
        .bind(...variants)
        .first<{ id: number }>();
      if (paidOrder) trustStatus = 'trusted';
    }
  }

  if (email && trustStatus === 'new') {
    const normE = normalizeEmail(email);
    if (normE) {
      try {
        const cust = await db
          .prepare(`SELECT id, trust_status FROM customers WHERE LOWER(email) = ? ORDER BY id DESC LIMIT 1`)
          .bind(normE)
          .first<{ id: number; trust_status?: string }>();
        if (cust) {
          if (!customerId) customerId = cust.id;
          if (cust.trust_status && ALLOWED_TRUST_STATUSES.has(cust.trust_status as TrustStatus)) {
            trustStatus = cust.trust_status as TrustStatus;
          }
        }
      } catch {
        // Ignore if column not yet migrated
      }
    }
  }

  return { trustStatus, customerId };
}

/**
 * Automatically promotes a customer to "trusted" (is_verified=2, trust_status='trusted')
 * after their first completed/paid payment or delivered order.
 * Never overrides a manually 'blocked' customer!
 */
export async function markCustomerTrustedByOrder(db: D1Database, orderId: number): Promise<void> {
  try {
    const order = await db
      .prepare(`SELECT customer_id, phone, email FROM orders WHERE id = ? LIMIT 1`)
      .bind(orderId)
      .first<{ customer_id: number | null; phone: string; email: string }>();
    if (!order) return;

    const variants = phoneVariants(order.phone || '');
    if (order.customer_id) {
      await db
        .prepare(
          `UPDATE customers SET trust_status = 'trusted', updated_at = datetime('now')
           WHERE id = ? AND trust_status != 'blocked'`
        )
        .bind(order.customer_id)
        .run();
    }
    if (variants.length > 0) {
      const ph = variants.map(() => '?').join(', ');
      await db
        .prepare(
          `UPDATE customers SET trust_status = 'trusted', updated_at = datetime('now')
           WHERE phone IN (${ph}) AND trust_status != 'blocked'`
        )
        .bind(...variants)
        .run();
      await db
        .prepare(
          `UPDATE prescriptions
           SET customer_trust_status = 'trusted', is_verified = 2, updated_at = datetime('now')
           WHERE customer_phone IN (${ph}) AND customer_trust_status != 'blocked'`
        )
        .bind(...variants)
        .run();
    }
  } catch (err) {
    console.warn('markCustomerTrustedByOrder skipped:', err instanceof Error ? err.message : 'unknown');
  }
}

// -------------------- EXTERNAL CHANNEL SENDERS --------------------

async function sendTelegramMessage(
  env: Env,
  chatId: string | number,
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<boolean> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendMailjetOtpEmail(env: Env, email: string, code: string): Promise<boolean> {
  const apiKey = env.MAILJET_API_KEY?.trim();
  const secret = env.MAILJET_SECRET?.trim();
  const fromEmail = env.MAILJET_FROM_EMAIL?.trim();
  const fromName = env.MAILJET_FROM_NAME?.trim() || 'EISSA ALY';
  if (!apiKey || !secret || !fromEmail) return false;

  const authHeader = 'Basic ' + btoa(`${apiKey}:${secret}`);
  const safeCode = escapeHtml(code);
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2ddd5;border-radius:10px;background:#faf9f7;">
      <h2 style="margin:0 0 8px;color:#141412;letter-spacing:2px;">EISSA ALY · عيسي علي</h2>
      <p style="margin:12px 0;color:#4a4640;font-size:14px;direction:rtl;text-align:right;">
        رمز التحقق الخاص بوصفة النظارة / العدسات الخاصة بك هو:
      </p>
      <div style="margin:16px 0;padding:14px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;background:#141412;color:#ffffff;border-radius:8px;">
        ${safeCode}
      </div>
      <p style="margin:8px 0;color:#5e5952;font-size:13px;direction:rtl;text-align:right;">
        هذا الرمز صالح لمدة 10 دقائق. لا تشاركه مع أي شخص.
      </p>
      <hr style="border:none;border-top:1px solid #e2ddd5;margin:18px 0;" />
      <p style="margin:0;color:#4a4640;font-size:13px;">
        Your verification code for EISSA ALY prescription access is <strong>${safeCode}</strong>. It expires in 10 minutes.
      </p>
    </div>
  `;

  try {
    const res = await fetch('https://api.mailjet.com/v3.1/send', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        Messages: [
          {
            From: { Email: fromEmail, Name: fromName },
            To: [{ Email: email }],
            Subject: `EISSA ALY Verification Code / رمز التحقق: ${code}`,
            TextPart: `Your EISSA ALY verification code is ${code}. Valid for 10 minutes. / رمز التحقق الخاص بك في عيسي علي: ${code}`,
            HTMLPart: html,
          },
        ],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendTextBeeSms(env: Env, phone: string, code: string): Promise<{ ok: boolean; error?: string }> {
  const apiKey = env.TEXTBEE_API_KEY?.trim();
  if (!apiKey) return { ok: false, error: 'SMS channel is not configured.' };
  const deviceId = env.TEXTBEE_DEVICE_ID?.trim();
  const endpoint = deviceId
    ? `https://api.textbee.dev/api/v1/gateway/devices/${encodeURIComponent(deviceId)}/send-sms`
    : 'https://api.textbee.dev/api/v1/gateway/send-sms';
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        recipients: [phone],
        message: `EISSA ALY: رمز التحقق الخاص بك هو ${code} (صالح 10 دقائق). Code: ${code}`,
      }),
    });
    if (!res.ok) return { ok: false, error: 'SMS gateway rejected the request.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Failed to reach SMS gateway.' };
  }
}

async function extractCustomerToken(
  request: Request,
  env: Env,
  bodyToken?: string
): Promise<SignedVerificationPayload | null> {
  const raw =
    request.headers.get('x-rx-token')?.trim() ||
    (request.headers.get('authorization')?.toLowerCase().startsWith('bearer rxv.')
      ? request.headers.get('authorization')!.slice(7).trim()
      : '') ||
    (bodyToken || '').trim();
  if (!raw) return null;
  return verifyVerificationToken(raw, getSessionSecret(env));
}

function rxFieldsFromBody(body: Record<string, unknown>, existing?: Record<string, unknown>) {
  const pick = (key: string, max = 120) => {
    if (body[key] !== undefined) return nullableStr(body[key], max);
    if (existing && existing[key] !== undefined) return existing[key] as string | null;
    return null;
  };
  return {
    od_sphere: pick('od_sphere', 30),
    od_cylinder: pick('od_cylinder', 30),
    od_axis: pick('od_axis', 30),
    od_add: pick('od_add', 30),
    od_pd: pick('od_pd', 30),
    os_sphere: pick('os_sphere', 30),
    os_cylinder: pick('os_cylinder', 30),
    os_axis: pick('os_axis', 30),
    os_add: pick('os_add', 30),
    os_pd: pick('os_pd', 30),
    ipd: pick('ipd', 30),
    contact_lens_brand: pick('contact_lens_brand', 120),
    contact_lens_type: pick('contact_lens_type', 60),
    contact_lens_base_curve: pick('contact_lens_base_curve', 30),
    contact_lens_diameter: pick('contact_lens_diameter', 30),
    od_contact_power: pick('od_contact_power', 30),
    os_contact_power: pick('os_contact_power', 30),
    contact_lens_quantity: pick('contact_lens_quantity', 30),
    contact_lens_usage: pick('contact_lens_usage', 80),
    contact_lens_expiry_date: pick('contact_lens_expiry_date', 40),
    contact_lens_refill_qty: pick('contact_lens_refill_qty', 30),
    last_eye_exam_date: pick('last_eye_exam_date', 40),
    doctor_name: pick('doctor_name', 120),
    clinic_name: pick('clinic_name', 150),
    doctor_notes: pick('doctor_notes', 800),
    prescription_image_url: pick('prescription_image_url', 600),
    notes: pick('notes', 800),
    preferred_payment_method: pick('preferred_payment_method', 40),
  };
}

// Helper to verify Meta WhatsApp HMAC-SHA256 webhook signature
async function verifyWhatsAppSignature(rawBody: string, sigHeader: string, appSecret: string): Promise<boolean> {
  if (!sigHeader.startsWith('sha256=')) return false;
  const providedHex = sigHeader.slice(7).trim().toLowerCase();
  const expectedHex = (await hmacSha256Hex(rawBody, appSecret)).toLowerCase();
  return timingSafeStrEq(providedHex, expectedHex);
}

// -------------------- MAIN ROUTE HANDLER --------------------

export async function handlePrescriptionAndOtpRoutes(
  path: string,
  method: string,
  url: URL,
  request: Request,
  env: Env,
  _ctx: ExecutionContext,
  requestId: string,
  corsOrigin: string | null
): Promise<Response | null> {
  // ===== 1. PUBLIC AVAILABLE CHANNELS =====
  if (path === '/api/v1/prescriptions/channels' && method === 'GET') {
    const { available, defaultChannel } = await getAvailableChannels(env);
    return jsonResponse(
      {
        available,
        defaultChannel,
        telegramBotUsername: available.includes('telegram')
          ? env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || undefined
          : undefined,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // ===== 2. TELEGRAM WEBHOOK =====
  if (path === '/api/v1/telegram/webhook' && method === 'POST') {
    const expectedSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided = request.headers.get('x-telegram-bot-api-secret-token') || '';
      if (!timingSafeStrEq(provided, expectedSecret)) {
        return errorResponse('Forbidden webhook.', 403, requestId, corsOrigin, 'INVALID_WEBHOOK_SECRET');
      }
    }
    const update = await readJson<{
      message?: {
        chat?: { id?: number | string };
        text?: string;
        contact?: { phone_number?: string; user_id?: number };
      };
    }>(request);
    const msg = update?.message;
    const chatId = msg?.chat?.id !== undefined ? String(msg.chat.id) : '';
    if (!chatId) return jsonResponse({ ok: true }, 200, requestId, corsOrigin);

    const text = (msg?.text || '').trim();

    // /start verify_<sessionId>
    const startMatch = text.match(/^\/start\s+verify_([a-zA-Z0-9_-]+)$/);
    if (startMatch) {
      const sessionId = startMatch[1];
      const sess = await env.DB.prepare(
        `SELECT id, expires_at FROM verification_sessions WHERE id = ? LIMIT 1`
      )
        .bind(sessionId)
        .first<{ id: string; expires_at: string | null }>();
      if (!sess) {
        await sendTelegramMessage(
          env,
          chatId,
          'عذراً، رابط التحقق غير صالح أو منتهي الصلاحية. يرجى العودة للمتجر والمحاولة مجدداً.'
        );
        return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
      }

      await env.DB.prepare(
        `UPDATE verification_sessions SET telegram_chat_id = ?, channel = 'telegram' WHERE id = ?`
      )
        .bind(chatId, sessionId)
        .run();

      await sendTelegramMessage(
        env,
        chatId,
        'مرحباً بك في عيسي علي (EISSA ALY) 👓\nاضغط على الزر بالأسفل لمشاركة رقم هاتفك وتأكيد هويتك بأمان:',
        {
          keyboard: [[{ text: 'شارك رقمك', request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        }
      );
      return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
    }

    // Contact shared
    if (msg?.contact?.phone_number) {
      const phone = normalizeRxPhone(msg.contact.phone_number);
      const pending = await env.DB.prepare(
        `SELECT id FROM verification_sessions
         WHERE telegram_chat_id = ? AND channel = 'telegram' AND is_verified = 0
         ORDER BY created_at DESC LIMIT 1`
      )
        .bind(chatId)
        .first<{ id: string }>();

      if (pending) {
        const trust = await resolveTrustStatus(env.DB, phone, null);
        await env.DB.prepare(
          `UPDATE verification_sessions
           SET phone = ?, user_id = ?, is_verified = 1, verified_at = datetime('now')
           WHERE id = ?`
        )
          .bind(phone, trust.customerId, pending.id)
          .run();

        await sendTelegramMessage(
          env,
          chatId,
          'تم التحقق بنجاح ✓ يمكنك الآن العودة إلى متجر عيسي علي لإكمال حفظ كشف النظارة.',
          { remove_keyboard: true }
        );
      }
      return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
    }

    // Alternative: 6-digit numeric code reply
    if (/^\d{6}$/.test(text)) {
      const pending = await env.DB.prepare(
        `SELECT id, phone FROM verification_sessions
         WHERE telegram_chat_id = ? AND channel = 'telegram' AND is_verified = 0
         ORDER BY created_at DESC LIMIT 1`
      )
        .bind(chatId)
        .first<{ id: string; phone: string | null }>();
      if (pending) {
        const v = await verifyStoredOtpCode(env, pending.id, text, 'telegram', 'prescription_verify');
        if (v.ok) {
          await env.DB.prepare(
            `UPDATE verification_sessions SET is_verified = 1, verified_at = datetime('now') WHERE id = ?`
          )
            .bind(pending.id)
            .run();
          await sendTelegramMessage(env, chatId, 'تم تأكيد الرمز بنجاح ✓ يمكنك العودة للموقع الآن.');
        }
      }
    }

    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ===== 3. WHATSAPP REVERSE OTP WEBHOOKS =====
  if (path === '/api/v1/whatsapp/webhook' && method === 'GET') {
    const mode = url.searchParams.get('hub.mode') || '';
    const verifyToken = url.searchParams.get('hub.verify_token') || '';
    const challenge = url.searchParams.get('hub.challenge') || '';
    const configuredToken = env.WHATSAPP_VERIFY_TOKEN?.trim() || '';
    if (!configuredToken) {
      return errorResponse('WhatsApp webhook not configured.', 503, requestId, corsOrigin);
    }
    if (mode === 'subscribe' && timingSafeStrEq(verifyToken, configuredToken)) {
      return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return errorResponse('Verification failed.', 403, requestId, corsOrigin);
  }

  if (path === '/api/v1/whatsapp/webhook' && method === 'POST') {
    const appSecret = env.WHATSAPP_APP_SECRET?.trim() || '';
    const rawBody = await request.text();
    if (appSecret) {
      const sigHeader = request.headers.get('x-hub-signature-256') || '';
      const valid = await verifyWhatsAppSignature(rawBody, sigHeader, appSecret);
      if (!valid) {
        return errorResponse('Invalid WhatsApp signature.', 403, requestId, corsOrigin, 'INVALID_SIGNATURE');
      }
    }
    const payload = safeJsonParse<{
      entry?: Array<{
        changes?: Array<{
          value?: {
            messages?: Array<{
              from?: string;
              text?: { body?: string };
            }>;
          };
        }>;
      }>;
    }>(rawBody, {});

    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        for (const message of change.value?.messages || []) {
          const waId = (message.from || '').trim();
          const bodyText = (message.text?.body || '').trim().toUpperCase();
          const codeMatch = bodyText.match(/\b(VQ-\d{6})\b/);
          if (!waId || !codeMatch) continue;
          const code = codeMatch[1];
          const normPhone = normalizeRxPhone(waId);

          // Match pending WhatsApp session for this phone
          const pendingSessions = await env.DB.prepare(
            `SELECT id, phone FROM verification_sessions
             WHERE channel = 'whatsapp' AND is_verified = 0
             ORDER BY created_at DESC LIMIT 20`
          ).all<{ id: string; phone: string | null }>();

          const matchingSession = pendingSessions.results.find((s) => {
            if (!s.phone) return false;
            const sDigits = normalizeRxPhone(s.phone).replace(/\D/g, '');
            const wDigits = normPhone.replace(/\D/g, '');
            return sDigits && wDigits && (sDigits === wDigits || sDigits.endsWith(wDigits.slice(-9)));
          });

          if (matchingSession && matchingSession.phone) {
            const check = await verifyStoredOtpCode(
              env,
              normalizeRxPhone(matchingSession.phone),
              code,
              'whatsapp',
              'prescription_verify'
            );
            if (check.ok) {
              const trust = await resolveTrustStatus(env.DB, normPhone, null);
              await env.DB.prepare(
                `UPDATE verification_sessions
                 SET whatsapp_wa_id = ?, phone = ?, user_id = ?, is_verified = 1, verified_at = datetime('now')
                 WHERE id = ?`
              )
                .bind(waId, normPhone, trust.customerId, matchingSession.id)
                .run();
            }
          }
        }
      }
    }
    return jsonResponse({ ok: true }, 200, requestId, corsOrigin);
  }

  // ===== 4. UNIFIED & PER-CHANNEL OTP REQUEST / VERIFY / POLL =====

  // Unified orchestration endpoint
  if (path === '/api/v1/prescriptions/otp/request' && method === 'POST') {
    const body = await readJson<{ channel?: string; phone?: string; email?: string; purpose?: string }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const channel = cleanStr(body.channel, 20) as OtpChannel;
    const { available, configured, config } = await getAvailableChannels(env);

    if (!ALLOWED_CHANNELS.has(channel) || !configured[channel] || !config[channel]) {
      return jsonResponse(
        {
          ok: false,
          error: `Channel "${channel || 'unknown'}" is currently unavailable.`,
          code: 'CHANNEL_UNAVAILABLE',
          availableChannels: available,
        },
        available.length === 0 ? 503 : 400,
        requestId,
        corsOrigin
      );
    }

    if (channel === 'telegram') {
      return startTelegramOtp(env, body.phone, requestId, corsOrigin);
    }
    if (channel === 'email') {
      return startEmailOtp(env, body.email, body.purpose, requestId, corsOrigin);
    }
    if (channel === 'whatsapp') {
      return startWhatsAppReverseOtp(env, body.phone, requestId, corsOrigin);
    }
    if (channel === 'sms') {
      return startSmsOtp(env, body.phone, requestId, corsOrigin);
    }
  }

  if (path === '/api/v1/prescriptions/otp/telegram/request' && method === 'POST') {
    const { configured, config, available } = await getAvailableChannels(env);
    if (!configured.telegram || !config.telegram) {
      return jsonResponse(
        { error: 'Telegram verification is not configured.', code: 'CHANNEL_UNAVAILABLE', availableChannels: available },
        503,
        requestId,
        corsOrigin
      );
    }
    const body = await readJson<{ phone?: string }>(request);
    return startTelegramOtp(env, body?.phone, requestId, corsOrigin);
  }

  if ((path === '/api/v1/prescriptions/otp/email' || path === '/api/v1/prescriptions/otp/email/request') && method === 'POST') {
    const { configured, config, available } = await getAvailableChannels(env);
    if (!configured.email || !config.email) {
      return jsonResponse(
        { error: 'Email verification is not configured.', code: 'CHANNEL_UNAVAILABLE', availableChannels: available },
        503,
        requestId,
        corsOrigin
      );
    }
    const body = await readJson<{ email?: string; purpose?: string }>(request);
    return startEmailOtp(env, body?.email, body?.purpose, requestId, corsOrigin);
  }

  if (path === '/api/v1/prescriptions/otp/email/verify' && method === 'POST') {
    const body = await readJson<{ email?: string; code?: string; purpose?: string }>(request);
    const email = normalizeEmail(body?.email || '');
    const code = cleanStr(body?.code, 12);
    const purpose = cleanStr(body?.purpose, 40) || 'prescription_verify';
    if (!email || !code) {
      return errorResponse('Valid email and verification code are required.', 400, requestId, corsOrigin);
    }
    const check = await verifyStoredOtpCode(env, email, code, 'email', purpose);
    if (!check.ok) {
      return errorResponse(check.reason || 'Invalid verification code.', 400, requestId, corsOrigin, 'INVALID_OTP');
    }
    const sessionId = makeSessionId();
    const trust = await resolveTrustStatus(env.DB, null, email);
    const expiresAt = new Date(Date.now() + VERIFICATION_SESSION_TTL_MS).toISOString();
    await env.DB.prepare(
      `INSERT INTO verification_sessions (id, user_id, email, channel, is_verified, verified_at, expires_at)
       VALUES (?, ?, ?, 'email', 1, datetime('now'), ?)`
    )
      .bind(sessionId, trust.customerId, email, expiresAt)
      .run();

    const token = await signVerificationToken(
      { sid: sessionId, email, channel: 'email' },
      getSessionSecret(env),
      VERIFICATION_TOKEN_TTL_SECONDS
    );
    return jsonResponse(
      { ok: true, sessionId, verificationToken: token, channel: 'email', email, trustStatus: trust.trustStatus },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/prescriptions/otp/whatsapp/request' && method === 'POST') {
    const { configured, config, available } = await getAvailableChannels(env);
    if (!configured.whatsapp || !config.whatsapp) {
      return jsonResponse(
        { error: 'WhatsApp verification is not configured.', code: 'CHANNEL_UNAVAILABLE', availableChannels: available },
        503,
        requestId,
        corsOrigin
      );
    }
    const body = await readJson<{ phone?: string }>(request);
    return startWhatsAppReverseOtp(env, body?.phone, requestId, corsOrigin);
  }

  if (path === '/api/v1/prescriptions/otp/sms' && method === 'POST') {
    const { configured, config, available } = await getAvailableChannels(env);
    if (!configured.sms || !config.sms) {
      return jsonResponse(
        { error: 'SMS verification is not configured.', code: 'CHANNEL_UNAVAILABLE', availableChannels: available },
        503,
        requestId,
        corsOrigin
      );
    }
    const body = await readJson<{ phone?: string }>(request);
    return startSmsOtp(env, body?.phone, requestId, corsOrigin);
  }

  if (path === '/api/v1/prescriptions/otp/sms/verify' && method === 'POST') {
    const body = await readJson<{ phone?: string; code?: string }>(request);
    const phone = normalizeRxPhone(body?.phone || '');
    const code = cleanStr(body?.code, 12);
    if (!phone || !code) {
      return errorResponse('Valid phone and verification code are required.', 400, requestId, corsOrigin);
    }
    const check = await verifyStoredOtpCode(env, phone, code, 'sms', 'prescription_verify');
    if (!check.ok) {
      return errorResponse(check.reason || 'Invalid verification code.', 400, requestId, corsOrigin, 'INVALID_OTP');
    }
    const sessionId = makeSessionId();
    const trust = await resolveTrustStatus(env.DB, phone, null);
    const expiresAt = new Date(Date.now() + VERIFICATION_SESSION_TTL_MS).toISOString();
    await env.DB.prepare(
      `INSERT INTO verification_sessions (id, user_id, phone, channel, is_verified, verified_at, expires_at)
       VALUES (?, ?, ?, 'sms', 1, datetime('now'), ?)`
    )
      .bind(sessionId, trust.customerId, phone, expiresAt)
      .run();

    const token = await signVerificationToken(
      { sid: sessionId, phone, channel: 'sms' },
      getSessionSecret(env),
      VERIFICATION_TOKEN_TTL_SECONDS
    );
    return jsonResponse(
      { ok: true, sessionId, verificationToken: token, channel: 'sms', phone, trustStatus: trust.trustStatus },
      200,
      requestId,
      corsOrigin
    );
  }

  // Polling endpoint for Telegram & WhatsApp Reverse OTP sessions
  const sessionStatusMatch = path.match(/^\/api\/v1\/prescriptions\/(?:otp\/(?:telegram|whatsapp)\/status|session-status)\/([a-zA-Z0-9_-]+)$/);
  if (sessionStatusMatch && method === 'GET') {
    const sessionId = sessionStatusMatch[1];
    const sess = await env.DB.prepare(
      `SELECT id, phone, email, channel, is_verified, verified_at, expires_at
       FROM verification_sessions WHERE id = ? LIMIT 1`
    )
      .bind(sessionId)
      .first<{
        id: string;
        phone: string | null;
        email: string | null;
        channel: OtpChannel | 'session';
        is_verified: number;
        verified_at: string | null;
        expires_at: string | null;
      }>();
    if (!sess) return errorResponse('Verification session not found.', 404, requestId, corsOrigin);
    if (sess.expires_at && new Date(sess.expires_at).getTime() <= Date.now()) {
      return jsonResponse({ verified: false, expired: true }, 200, requestId, corsOrigin);
    }
    if (!sess.is_verified) {
      return jsonResponse({ verified: false, expired: false, channel: sess.channel }, 200, requestId, corsOrigin);
    }
    const trust = await resolveTrustStatus(env.DB, sess.phone, sess.email);
    const token = await signVerificationToken(
      {
        sid: sess.id,
        phone: sess.phone || undefined,
        email: sess.email || undefined,
        channel: sess.channel,
      },
      getSessionSecret(env),
      VERIFICATION_TOKEN_TTL_SECONDS
    );
    return jsonResponse(
      {
        verified: true,
        channel: sess.channel,
        phone: sess.phone,
        email: sess.email,
        trustStatus: trust.trustStatus,
        verificationToken: token,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // ===== 5. CUSTOMER PRESCRIPTIONS CRUD + IMAGE UPLOAD =====
  if (path === '/api/v1/prescriptions' && method === 'POST') {
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    // Require either valid verified OTP token OR authenticated admin staff session
    const tokenPayload = await extractCustomerToken(request, env, cleanStr(body.verificationToken, 600));
    let adminAuth = null;
    if (!tokenPayload) {
      const maybeAdmin = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
      if (!(maybeAdmin instanceof Response)) adminAuth = maybeAdmin;
    }

    const customerName = cleanStr(body.customer_name, 140);
    const customerPhone = normalizeRxPhone(cleanStr(body.customer_phone, 40) || tokenPayload?.phone || '');
    const customerEmail = normalizeEmail(cleanStr(body.customer_email, 160) || tokenPayload?.email || '') || null;
    const rxType = cleanStr(body.prescription_type, 20) as PrescriptionType;

    if (!customerName || !customerPhone || !ALLOWED_RX_TYPES.has(rxType)) {
      return errorResponse(
        'customer_name, customer_phone, and prescription_type ("glasses" or "contacts") are required.',
        400,
        requestId,
        corsOrigin
      );
    }

    if (!tokenPayload && !adminAuth) {
      return errorResponse(
        'Verification is required before saving a prescription.',
        401,
        requestId,
        corsOrigin,
        'VERIFICATION_REQUIRED'
      );
    }

    const trust = await resolveTrustStatus(env.DB, customerPhone, customerEmail);
    if (trust.trustStatus === 'blocked' && !adminAuth) {
      return errorResponse(
        'This account is currently restricted from submitting prescriptions.',
        403,
        requestId,
        corsOrigin,
        'CUSTOMER_BLOCKED'
      );
    }

    const isVerified = trust.trustStatus === 'trusted' ? 2 : tokenPayload ? 1 : 0;
    const verificationChannel = tokenPayload?.channel || (adminAuth ? 'session' : null);
    const fields = rxFieldsFromBody(body);

    const ins = await env.DB.prepare(
      `INSERT INTO prescriptions (
        user_id, customer_name, customer_phone, customer_email, prescription_type,
        od_sphere, od_cylinder, od_axis, od_add, od_pd,
        os_sphere, os_cylinder, os_axis, os_add, os_pd, ipd,
        contact_lens_brand, contact_lens_type, contact_lens_base_curve, contact_lens_diameter,
        od_contact_power, os_contact_power, contact_lens_quantity, contact_lens_usage,
        contact_lens_expiry_date, contact_lens_refill_qty,
        last_eye_exam_date, doctor_name, clinic_name, doctor_notes,
        prescription_image_url, notes, preferred_payment_method,
        customer_trust_status, is_verified, verification_channel, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
      .bind(
        trust.customerId,
        customerName,
        customerPhone,
        customerEmail,
        rxType,
        fields.od_sphere,
        fields.od_cylinder,
        fields.od_axis,
        fields.od_add,
        fields.od_pd,
        fields.os_sphere,
        fields.os_cylinder,
        fields.os_axis,
        fields.os_add,
        fields.os_pd,
        fields.ipd,
        fields.contact_lens_brand,
        fields.contact_lens_type,
        fields.contact_lens_base_curve,
        fields.contact_lens_diameter,
        fields.od_contact_power,
        fields.os_contact_power,
        fields.contact_lens_quantity,
        fields.contact_lens_usage,
        fields.contact_lens_expiry_date,
        fields.contact_lens_refill_qty,
        fields.last_eye_exam_date,
        fields.doctor_name,
        fields.clinic_name,
        fields.doctor_notes,
        fields.prescription_image_url,
        fields.notes,
        fields.preferred_payment_method,
        trust.trustStatus,
        isVerified,
        verificationChannel
      )
      .run();

    const newId = Number(ins.meta?.last_row_id ?? 0);
    const created = await env.DB.prepare(`SELECT * FROM prescriptions WHERE id = ? LIMIT 1`)
      .bind(newId)
      .first<Record<string, unknown>>();
    const withSigned = created ? await attachSignedImageUrl(created, getSessionSecret(env)) : null;
    return jsonResponse({ ok: true, id: newId, prescription: withSigned }, 201, requestId, corsOrigin);
  }

  if (path === '/api/v1/prescriptions' && method === 'GET') {
    const tokenPayload = await extractCustomerToken(request, env);
    let adminAuth = null;
    if (!tokenPayload) {
      const maybeAdmin = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
      if (!(maybeAdmin instanceof Response)) adminAuth = maybeAdmin;
    }

    if (!tokenPayload && !adminAuth) {
      return errorResponse('Verification token required to list prescriptions.', 401, requestId, corsOrigin, 'UNAUTHORIZED');
    }

    if (adminAuth && !tokenPayload) {
      const rows = await env.DB.prepare(
        `SELECT * FROM prescriptions WHERE is_active = 1 ORDER BY created_at DESC LIMIT 100`
      ).all<Record<string, unknown>>();
      const signedRows = await attachSignedImageUrls(rows.results, getSessionSecret(env));
      return jsonResponse({ prescriptions: signedRows }, 200, requestId, corsOrigin);
    }

    // Strictly scoped to verified token's phone or email
    const clauses: string[] = [];
    const binds: unknown[] = [];
    if (tokenPayload?.phone) {
      const vars = phoneVariants(tokenPayload.phone);
      clauses.push(`customer_phone IN (${vars.map(() => '?').join(', ')})`);
      binds.push(...vars);
    }
    if (tokenPayload?.email) {
      clauses.push(`LOWER(customer_email) = ?`);
      binds.push(normalizeEmail(tokenPayload.email));
    }
    if (clauses.length === 0) {
      return jsonResponse({ prescriptions: [], trustStatus: 'new' }, 200, requestId, corsOrigin);
    }

    const rows = await env.DB.prepare(
      `SELECT * FROM prescriptions WHERE is_active = 1 AND (${clauses.join(' OR ')}) ORDER BY created_at DESC LIMIT 50`
    )
      .bind(...binds)
      .all<Record<string, unknown>>();
    const signedRows = await attachSignedImageUrls(rows.results, getSessionSecret(env));
    const trust = await resolveTrustStatus(env.DB, tokenPayload?.phone, tokenPayload?.email);
    return jsonResponse({ prescriptions: signedRows, trustStatus: trust.trustStatus }, 200, requestId, corsOrigin);
  }

  // ===== 5b. GROQ VISION AUTO-EXTRACTION (NEVER AUTO-SAVES) =====
  if (path === '/api/v1/prescriptions/extract' && method === 'POST') {
    const tokenPayload = await extractCustomerToken(request, env);
    let adminAuth = null;
    if (!tokenPayload) {
      let maybeAdmin = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
      if (maybeAdmin instanceof Response) {
        maybeAdmin = await requirePermission(request, env, 'orders:write', requestId, corsOrigin);
      }
      if (!(maybeAdmin instanceof Response)) adminAuth = maybeAdmin;
    }
    if (!tokenPayload && !adminAuth) {
      return errorResponse(
        'Verification token required to extract prescription data.',
        401,
        requestId,
        corsOrigin,
        'UNAUTHORIZED'
      );
    }

    const body = await readJson<{
      uploadId?: string;
      prescriptionId?: number;
      imageBase64?: string;
      mimeType?: string;
      lang?: string;
    }>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const preferredLang: 'ar' | 'en' = body.lang === 'en' ? 'en' : 'ar';

    // Check available vision providers early (Workers AI binding OR Groq keys)
    const kvGroq = await readCachedIntegrationKeyFromKV(env.CATALOG_CACHE, env, 'groq');
    const resolvedGroqKeys = kvGroq?.apiKey || env.GROQ_KEYS;
    const hasWorkersAi = Boolean(env.AI);
    const hasGroq = Boolean(resolvedGroqKeys && resolvedGroqKeys.trim().length >= 10);
    if (!hasWorkersAi && !hasGroq) {
      return jsonResponse(
        {
          ok: false,
          configured: false,
          reason: 'no_provider_configured',
          errorCode: 'VISION_NOT_CONFIGURED',
          error:
            preferredLang === 'ar'
              ? 'ميزة الاستخراج التلقائي غير مفعّلة حالياً على الخادم. يمكنك إدخال بيانات الكشف يدوياً.'
              : 'Automatic extraction is not currently configured on the server. You can enter your prescription manually.',
          fields: {},
          confidence: 'low',
          warnings: [],
        },
        503,
        requestId,
        corsOrigin
      );
    }

    let imageBytes: Uint8Array | null = null;
    let imageMime: string | null = null;

    if (typeof body.uploadId === 'string' && body.uploadId.trim()) {
      const uploadId = body.uploadId.trim();
      if (!/^[a-zA-Z0-9_-]{6,80}$/.test(uploadId)) {
        return errorResponse('Invalid uploadId format.', 400, requestId, corsOrigin);
      }

      const meta = await env.DB.prepare(
        `SELECT object_key, mime_type, file_size_bytes, owner_phone_hash FROM prescription_upload_metadata WHERE id = ? LIMIT 1`
      )
        .bind(uploadId)
        .first<{ object_key: string; mime_type: string; file_size_bytes: number; owner_phone_hash: string | null }>();
      if (!meta) return errorResponse('Prescription image not found.', 404, requestId, corsOrigin);

      // Ownership check for non-admin callers
      if (!adminAuth) {
        let ownsUpload = false;
        const phoneVars = tokenPayload?.phone ? phoneVariants(tokenPayload.phone) : [];

        if (meta.owner_phone_hash && phoneVars.length > 0) {
          for (const pv of phoneVars) {
            const h = await sha256Hex(pv.slice(-6));
            if (h === meta.owner_phone_hash) {
              ownsUpload = true;
              break;
            }
          }
        }

        if (!ownsUpload) {
          const clauses: string[] = [];
          const binds: unknown[] = [`%/api/v1/media/prescriptions/${uploadId}%`];
          if (phoneVars.length > 0) {
            clauses.push(`customer_phone IN (${phoneVars.map(() => '?').join(', ')})`);
            binds.push(...phoneVars);
          }
          if (tokenPayload?.email) {
            clauses.push(`LOWER(customer_email) = ?`);
            binds.push(normalizeEmail(tokenPayload.email));
          }
          if (clauses.length > 0) {
            const ownRx = await env.DB.prepare(
              `SELECT id FROM prescriptions WHERE is_active = 1 AND prescription_image_url LIKE ? AND (${clauses.join(' OR ')}) LIMIT 1`
            )
              .bind(...binds)
              .first<{ id: number }>();
            if (ownRx) ownsUpload = true;
          }
        }

        if (!ownsUpload) {
          return errorResponse('Forbidden access to prescription image.', 403, requestId, corsOrigin, 'FORBIDDEN');
        }
      }

      if (meta.mime_type === 'application/pdf') {
        return jsonResponse(
          {
            ok: false,
            configured: true,
            errorCode: 'UNSUPPORTED_FORMAT',
            error:
              preferredLang === 'ar'
                ? 'الاستخراج التلقائي يدعم الصور فقط (JPEG / PNG / WebP) وليس ملفات PDF.'
                : 'Auto-extraction supports images only (JPEG / PNG / WebP), not PDF files.',
            fields: {},
            confidence: 'low',
            warnings: [],
          },
          400,
          requestId,
          corsOrigin
        );
      }

      const obj = await readR2Object(env.MEDIA_BUCKET, meta.object_key);
      if (!obj) return errorResponse('Stored prescription image unavailable.', 404, requestId, corsOrigin);
      const rawBuf = new Uint8Array(await obj.arrayBuffer());
      if (rawBuf.byteLength > MAX_EXTRACT_IMAGE_BYTES) {
        return jsonResponse(
          {
            ok: false,
            configured: true,
            errorCode: 'IMAGE_TOO_LARGE',
            error:
              preferredLang === 'ar'
                ? 'حجم الصورة يتجاوز الحد المسموح (5 ميجابايت).'
                : 'Image exceeds the 5 MB limit for auto-extraction.',
            fields: {},
            confidence: 'low',
            warnings: [],
          },
          413,
          requestId,
          corsOrigin
        );
      }
      const detected = sniffFileMagicBytes(rawBuf, false);
      if (!detected) {
        return errorResponse('Unsupported image format. Use JPEG, PNG, or WebP.', 400, requestId, corsOrigin);
      }
      imageBytes = rawBuf;
      imageMime = detected.mimeType;
    } else if (typeof body.imageBase64 === 'string' && body.imageBase64.trim()) {
      const decoded = decodeBase64ToBytes(body.imageBase64);
      if (!decoded || decoded.bytes.byteLength === 0) {
        return errorResponse('Invalid base64 image payload.', 400, requestId, corsOrigin);
      }
      if (decoded.bytes.byteLength > MAX_EXTRACT_IMAGE_BYTES) {
        return jsonResponse(
          {
            ok: false,
            configured: true,
            errorCode: 'IMAGE_TOO_LARGE',
            error:
              preferredLang === 'ar'
                ? 'حجم الصورة يتجاوز الحد المسموح (5 ميجابايت).'
                : 'Image exceeds the 5 MB limit for auto-extraction.',
            fields: {},
            confidence: 'low',
            warnings: [],
          },
          413,
          requestId,
          corsOrigin
        );
      }
      const detected = sniffFileMagicBytes(decoded.bytes, false);
      if (!detected) {
        return errorResponse(
          preferredLang === 'ar'
            ? 'نوع الملف غير مدعوم. يرجى رفع صورة JPEG أو PNG أو WebP.'
            : 'Unsupported file format. Please provide a JPEG, PNG, or WebP image.',
          400,
          requestId,
          corsOrigin
        );
      }
      imageBytes = decoded.bytes;
      imageMime = detected.mimeType;
    } else {
      return errorResponse('Either uploadId or imageBase64 is required.', 400, requestId, corsOrigin);
    }

    const imageDataUrl = `data:${imageMime};base64,${bytesToBase64(imageBytes)}`;
    const result = await runRxVisionExtraction(env, {
      imageDataUrl,
      imageBytes,
      preferredLang,
      groqKeysRaw: resolvedGroqKeys,
      kv: env.CATALOG_CACHE,
    });

    if (!result.ok) {
      return jsonResponse(
        {
          ok: false,
          configured: result.configured,
          provider: result.provider,
          reason: result.reason,
          errorCode: result.errorCode,
          error: result.error,
          fields: result.fields,
          confidence: result.confidence,
          warnings: result.warnings,
        },
        result.status,
        requestId,
        corsOrigin
      );
    }

    return jsonResponse(
      {
        ok: true,
        configured: true,
        provider: result.provider,
        fields: result.fields,
        confidence: result.confidence,
        warnings: result.warnings,
        model: result.model,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  // Refresh a signed image URL without refetching the full prescription list
  const rxImageUrlMatch = path.match(/^\/api\/v1\/prescriptions\/(\d+)\/image-url$/);
  if (rxImageUrlMatch && method === 'GET') {
    const rxId = parseInt(rxImageUrlMatch[1], 10);
    const existing = await env.DB.prepare(
      `SELECT id, customer_phone, customer_email, prescription_image_url FROM prescriptions WHERE id = ? AND is_active = 1 LIMIT 1`
    )
      .bind(rxId)
      .first<{ id: number; customer_phone: string; customer_email: string | null; prescription_image_url: string | null }>();
    if (!existing) return errorResponse('Prescription not found.', 404, requestId, corsOrigin);

    const tokenPayload = await extractCustomerToken(request, env);
    let adminAuth = null;
    if (!tokenPayload) {
      const maybeAdmin = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
      if (!(maybeAdmin instanceof Response)) adminAuth = maybeAdmin;
    }
    const isOwner = Boolean(
      tokenPayload &&
        ((tokenPayload.phone && phoneVariants(tokenPayload.phone).includes(String(existing.customer_phone || ''))) ||
          (tokenPayload.email &&
            existing.customer_email &&
            normalizeEmail(tokenPayload.email) === normalizeEmail(String(existing.customer_email))))
    );
    if (!isOwner && !adminAuth) {
      return errorResponse('Forbidden.', 403, requestId, corsOrigin, 'FORBIDDEN');
    }

    const uploadId = extractRxUploadId(existing.prescription_image_url);
    if (!uploadId) return errorResponse('No prescription image attached.', 404, requestId, corsOrigin);
    const token = await signPrescriptionAccessToken(uploadId, getSessionSecret(env), RX_IMAGE_SIGNED_TTL_SECONDS);
    return jsonResponse(
      {
        ok: true,
        uploadId,
        prescription_image_url: existing.prescription_image_url,
        prescription_image_signed_url: `/api/v1/media/prescriptions/${uploadId}?token=${encodeURIComponent(token)}`,
        expiresIn: RX_IMAGE_SIGNED_TTL_SECONDS,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  const rxDetailMatch = path.match(/^\/api\/v1\/prescriptions\/(\d+)$/);
  if (rxDetailMatch && (method === 'GET' || method === 'PUT' || method === 'DELETE')) {
    const rxId = parseInt(rxDetailMatch[1], 10);
    const existing = await env.DB.prepare(`SELECT * FROM prescriptions WHERE id = ? AND is_active = 1 LIMIT 1`)
      .bind(rxId)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('Prescription not found.', 404, requestId, corsOrigin);

    const tokenPayload = await extractCustomerToken(request, env);
    let adminAuth = null;
    if (!tokenPayload) {
      const neededPerm = method === 'GET' ? 'orders:read_rx' : 'orders:write';
      const maybeAdmin = await requirePermission(request, env, neededPerm, requestId, corsOrigin);
      if (!(maybeAdmin instanceof Response)) adminAuth = maybeAdmin;
    }

    const isOwner = Boolean(
      tokenPayload &&
        ((tokenPayload.phone && phoneVariants(tokenPayload.phone).includes(String(existing.customer_phone || ''))) ||
          (tokenPayload.email &&
            existing.customer_email &&
            normalizeEmail(tokenPayload.email) === normalizeEmail(String(existing.customer_email))))
    );

    if (!isOwner && !adminAuth) {
      return errorResponse('Forbidden.', 403, requestId, corsOrigin, 'FORBIDDEN');
    }

    if (method === 'GET') {
      const withSigned = await attachSignedImageUrl(existing, getSessionSecret(env));
      return jsonResponse({ prescription: withSigned }, 200, requestId, corsOrigin);
    }

    if (method === 'DELETE') {
      await env.DB.prepare(`UPDATE prescriptions SET is_active = 0, updated_at = datetime('now') WHERE id = ?`)
        .bind(rxId)
        .run();
      if (adminAuth) {
        await writeAuditLog(env.DB, adminAuth, 'prescription.delete', 'prescription', rxId, {}, requestId);
      }
      return jsonResponse({ ok: true, id: rxId }, 200, requestId, corsOrigin);
    }

    // PUT update
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const nextType = body.prescription_type ? cleanStr(body.prescription_type, 20) : String(existing.prescription_type);
    if (!ALLOWED_RX_TYPES.has(nextType as PrescriptionType)) {
      return errorResponse('Invalid prescription_type.', 400, requestId, corsOrigin);
    }
    const fields = rxFieldsFromBody(body, existing);
    const nextName = body.customer_name !== undefined ? cleanStr(body.customer_name, 140) || String(existing.customer_name) : String(existing.customer_name);
    const nextPhone = body.customer_phone !== undefined ? normalizeRxPhone(cleanStr(body.customer_phone, 40)) || String(existing.customer_phone) : String(existing.customer_phone);
    const nextEmail = body.customer_email !== undefined ? normalizeEmail(cleanStr(body.customer_email, 160)) || null : (existing.customer_email as string | null);

    await env.DB.prepare(
      `UPDATE prescriptions SET
        customer_name = ?, customer_phone = ?, customer_email = ?, prescription_type = ?,
        od_sphere = ?, od_cylinder = ?, od_axis = ?, od_add = ?, od_pd = ?,
        os_sphere = ?, os_cylinder = ?, os_axis = ?, os_add = ?, os_pd = ?, ipd = ?,
        contact_lens_brand = ?, contact_lens_type = ?, contact_lens_base_curve = ?, contact_lens_diameter = ?,
        od_contact_power = ?, os_contact_power = ?, contact_lens_quantity = ?, contact_lens_usage = ?,
        contact_lens_expiry_date = ?, contact_lens_refill_qty = ?,
        last_eye_exam_date = ?, doctor_name = ?, clinic_name = ?, doctor_notes = ?,
        prescription_image_url = ?, notes = ?, preferred_payment_method = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        nextName,
        nextPhone,
        nextEmail,
        nextType,
        fields.od_sphere,
        fields.od_cylinder,
        fields.od_axis,
        fields.od_add,
        fields.od_pd,
        fields.os_sphere,
        fields.os_cylinder,
        fields.os_axis,
        fields.os_add,
        fields.os_pd,
        fields.ipd,
        fields.contact_lens_brand,
        fields.contact_lens_type,
        fields.contact_lens_base_curve,
        fields.contact_lens_diameter,
        fields.od_contact_power,
        fields.os_contact_power,
        fields.contact_lens_quantity,
        fields.contact_lens_usage,
        fields.contact_lens_expiry_date,
        fields.contact_lens_refill_qty,
        fields.last_eye_exam_date,
        fields.doctor_name,
        fields.clinic_name,
        fields.doctor_notes,
        fields.prescription_image_url,
        fields.notes,
        fields.preferred_payment_method,
        rxId
      )
      .run();

    const updated = await env.DB.prepare(`SELECT * FROM prescriptions WHERE id = ? LIMIT 1`).bind(rxId).first<Record<string, unknown>>();
    const withSigned = updated ? await attachSignedImageUrl(updated, getSessionSecret(env)) : null;
    return jsonResponse({ ok: true, prescription: withSigned }, 200, requestId, corsOrigin);
  }

  // Upload image to R2 and attach to prescription
  const rxImageMatch = path.match(/^\/api\/v1\/prescriptions\/(\d+)\/image$/);
  if (rxImageMatch && method === 'POST') {
    const rxId = parseInt(rxImageMatch[1], 10);
    const existing = await env.DB.prepare(
      `SELECT id, customer_phone, customer_email FROM prescriptions WHERE id = ? AND is_active = 1 LIMIT 1`
    )
      .bind(rxId)
      .first<{ id: number; customer_phone: string; customer_email: string | null }>();
    if (!existing) return errorResponse('Prescription not found.', 404, requestId, corsOrigin);

    const tokenPayload = await extractCustomerToken(request, env);
    let adminAuth = null;
    if (!tokenPayload) {
      const maybeAdmin = await requirePermission(request, env, 'orders:write', requestId, corsOrigin);
      if (!(maybeAdmin instanceof Response)) adminAuth = maybeAdmin;
    }
    const isOwner = Boolean(
      tokenPayload &&
        ((tokenPayload.phone && phoneVariants(tokenPayload.phone).includes(existing.customer_phone)) ||
          (tokenPayload.email &&
            existing.customer_email &&
            normalizeEmail(tokenPayload.email) === normalizeEmail(existing.customer_email)))
    );
    if (!isOwner && !adminAuth) {
      return errorResponse('Forbidden.', 403, requestId, corsOrigin, 'FORBIDDEN');
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) return errorResponse('Multipart form data required.', 400, requestId, corsOrigin);
    const file = formData.get('file');
    if (!(file instanceof File)) return errorResponse('Image file is required.', 400, requestId, corsOrigin);

    const rawBytes = new Uint8Array(await file.arrayBuffer());
    try {
      const stored = await storePrivatePrescriptionFile(env.MEDIA_BUCKET, rawBytes);
      const uploadId = `rx_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
      const phoneHash = await sha256Hex(existing.customer_phone.slice(-6));
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString();
      await env.DB.prepare(
        `INSERT INTO prescription_upload_metadata (id, object_key, mime_type, file_size_bytes, customer_consent, owner_phone_hash, expires_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`
      )
        .bind(uploadId, stored.objectKey, stored.mimeType, stored.sizeBytes, phoneHash, expiresAt)
        .run();

      const imageUrl = `/api/v1/media/prescriptions/${uploadId}`;
      await env.DB.prepare(
        `UPDATE prescriptions SET prescription_image_url = ?, updated_at = datetime('now') WHERE id = ?`
      )
        .bind(imageUrl, rxId)
        .run();

      const signedToken = await signPrescriptionAccessToken(uploadId, getSessionSecret(env), RX_IMAGE_SIGNED_TTL_SECONDS);
      const signedUrl = `${imageUrl}?token=${encodeURIComponent(signedToken)}`;
      return jsonResponse(
        {
          ok: true,
          uploadId,
          prescription_image_url: imageUrl,
          prescription_image_signed_url: signedUrl,
          signedUrl,
        },
        201,
        requestId,
        corsOrigin
      );
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : 'Upload rejected.', 400, requestId, corsOrigin);
    }
  }

  // ===== 6. ADMIN PRESCRIPTIONS CRUD =====
  if (path === '/api/v1/admin/prescriptions' && method === 'GET') {
    const auth = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const rxType = cleanStr(url.searchParams.get('type'), 20);
    const trustFilter = cleanStr(url.searchParams.get('trust_status'), 20);
    const channelFilter = cleanStr(url.searchParams.get('channel'), 20);
    const q = cleanStr(url.searchParams.get('q'), 80);
    const limit = Math.max(1, Math.min(100, parseInt(url.searchParams.get('limit') || '30', 10) || 30));
    const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);

    const where = ['is_active = 1'];
    const binds: unknown[] = [];

    if (rxType && ALLOWED_RX_TYPES.has(rxType as PrescriptionType)) {
      where.push('prescription_type = ?');
      binds.push(rxType);
    }
    if (trustFilter && ALLOWED_TRUST_STATUSES.has(trustFilter as TrustStatus)) {
      where.push('customer_trust_status = ?');
      binds.push(trustFilter);
    }
    if (channelFilter && (ALLOWED_CHANNELS.has(channelFilter as OtpChannel) || channelFilter === 'session')) {
      where.push('verification_channel = ?');
      binds.push(channelFilter);
    }
    if (q) {
      const pat = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      where.push(`(customer_name LIKE ? ESCAPE '\\' OR customer_phone LIKE ? ESCAPE '\\' OR COALESCE(customer_email, '') LIKE ? ESCAPE '\\')`);
      binds.push(pat, pat, pat);
    }

    const whereSql = where.join(' AND ');
    const [rows, countRow] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM prescriptions WHERE ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
        .bind(...binds, limit, offset)
        .all<Record<string, unknown>>(),
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM prescriptions WHERE ${whereSql}`)
        .bind(...binds)
        .first<{ cnt: number }>(),
    ]);
    const signedAdminRows = await attachSignedImageUrls(rows.results, getSessionSecret(env));

    return jsonResponse(
      {
        prescriptions: signedAdminRows,
        total: Number(countRow?.cnt ?? 0),
        limit,
        offset,
      },
      200,
      requestId,
      corsOrigin
    );
  }

  const adminRxMatch = path.match(/^\/api\/v1\/admin\/prescriptions\/(\d+)$/);
  if (adminRxMatch && (method === 'GET' || method === 'PUT' || method === 'DELETE')) {
    const rxId = parseInt(adminRxMatch[1], 10);
    const neededPerm = method === 'GET' ? 'orders:read_rx' : 'orders:write';
    const auth = await requirePermission(request, env, neededPerm, requestId, corsOrigin);
    if (auth instanceof Response) return auth;

    const existing = await env.DB.prepare(`SELECT * FROM prescriptions WHERE id = ? AND is_active = 1 LIMIT 1`)
      .bind(rxId)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('Prescription not found.', 404, requestId, corsOrigin);

    if (method === 'GET') {
      const withSigned = await attachSignedImageUrl(existing, getSessionSecret(env));
      return jsonResponse({ prescription: withSigned }, 200, requestId, corsOrigin);
    }

    if (method === 'DELETE') {
      await env.DB.prepare(`UPDATE prescriptions SET is_active = 0, updated_at = datetime('now') WHERE id = ?`)
        .bind(rxId)
        .run();
      await writeAuditLog(env.DB, auth, 'prescription.admin_delete', 'prescription', rxId, {}, requestId);
      return jsonResponse({ ok: true, id: rxId }, 200, requestId, corsOrigin);
    }

    // PUT update
    const body = await readJson<Record<string, unknown>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);

    const fields = rxFieldsFromBody(body, existing);
    const nextType = body.prescription_type ? cleanStr(body.prescription_type, 20) : String(existing.prescription_type);
    const nextName = body.customer_name !== undefined ? cleanStr(body.customer_name, 140) || String(existing.customer_name) : String(existing.customer_name);
    const nextPhone = body.customer_phone !== undefined ? normalizeRxPhone(cleanStr(body.customer_phone, 40)) || String(existing.customer_phone) : String(existing.customer_phone);
    const nextEmail = body.customer_email !== undefined ? normalizeEmail(cleanStr(body.customer_email, 160)) || null : (existing.customer_email as string | null);

    let nextTrust = String(existing.customer_trust_status || 'new') as TrustStatus;
    let nextVerified = Number(existing.is_verified ?? 0);
    if (body.customer_trust_status && ALLOWED_TRUST_STATUSES.has(body.customer_trust_status as TrustStatus)) {
      nextTrust = body.customer_trust_status as TrustStatus;
      if (nextTrust === 'trusted') nextVerified = 2;
      else if (nextTrust === 'new' && nextVerified === 2) nextVerified = 1;
      else if (nextTrust === 'blocked') nextVerified = 0;
    }

    await env.DB.prepare(
      `UPDATE prescriptions SET
        customer_name = ?, customer_phone = ?, customer_email = ?, prescription_type = ?,
        od_sphere = ?, od_cylinder = ?, od_axis = ?, od_add = ?, od_pd = ?,
        os_sphere = ?, os_cylinder = ?, os_axis = ?, os_add = ?, os_pd = ?, ipd = ?,
        contact_lens_brand = ?, contact_lens_type = ?, contact_lens_base_curve = ?, contact_lens_diameter = ?,
        od_contact_power = ?, os_contact_power = ?, contact_lens_quantity = ?, contact_lens_usage = ?,
        contact_lens_expiry_date = ?, contact_lens_refill_qty = ?,
        last_eye_exam_date = ?, doctor_name = ?, clinic_name = ?, doctor_notes = ?,
        prescription_image_url = ?, notes = ?, preferred_payment_method = ?,
        customer_trust_status = ?, is_verified = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        nextName,
        nextPhone,
        nextEmail,
        nextType,
        fields.od_sphere,
        fields.od_cylinder,
        fields.od_axis,
        fields.od_add,
        fields.od_pd,
        fields.os_sphere,
        fields.os_cylinder,
        fields.os_axis,
        fields.os_add,
        fields.os_pd,
        fields.ipd,
        fields.contact_lens_brand,
        fields.contact_lens_type,
        fields.contact_lens_base_curve,
        fields.contact_lens_diameter,
        fields.od_contact_power,
        fields.os_contact_power,
        fields.contact_lens_quantity,
        fields.contact_lens_usage,
        fields.contact_lens_expiry_date,
        fields.contact_lens_refill_qty,
        fields.last_eye_exam_date,
        fields.doctor_name,
        fields.clinic_name,
        fields.doctor_notes,
        fields.prescription_image_url,
        fields.notes,
        fields.preferred_payment_method,
        nextTrust,
        nextVerified,
        rxId
      )
      .run();

    // Sync customer trust status when changed from Rx detail view
    if (body.customer_trust_status) {
      const vars = phoneVariants(nextPhone);
      if (vars.length > 0) {
        try {
          await env.DB.prepare(
            `UPDATE customers SET trust_status = ?, updated_at = datetime('now') WHERE phone IN (${vars.map(() => '?').join(', ')})`
          )
            .bind(nextTrust, ...vars)
            .run();
        } catch {
          // Ignore if column unavailable
        }
      }
    }

    await writeAuditLog(env.DB, auth, 'prescription.admin_update', 'prescription', rxId, { trust_status: nextTrust }, requestId);
    const updated = await env.DB.prepare(`SELECT * FROM prescriptions WHERE id = ? LIMIT 1`).bind(rxId).first<Record<string, unknown>>();
    const withSigned = updated ? await attachSignedImageUrl(updated, getSessionSecret(env)) : null;
    return jsonResponse({ ok: true, prescription: withSigned }, 200, requestId, corsOrigin);
  }

  // ===== 7. ADMIN CUSTOMER TRUST STATUS =====
  const custTrustMatch = path.match(/^\/api\/v1\/admin\/customers\/(\d+)\/trust$/);
  if (custTrustMatch && method === 'PUT') {
    let auth = await requirePermission(request, env, 'customers:write', requestId, corsOrigin);
    if (auth instanceof Response) {
      auth = await requirePermission(request, env, 'orders:write', requestId, corsOrigin);
      if (auth instanceof Response) return auth;
    }
    const custId = parseInt(custTrustMatch[1], 10);
    const body = await readJson<{ status?: string }>(request);
    const status = cleanStr(body?.status, 20) as TrustStatus;
    if (!ALLOWED_TRUST_STATUSES.has(status)) {
      return errorResponse('Invalid trust status. Allowed: trusted, new, blocked.', 400, requestId, corsOrigin);
    }
    const cust = await env.DB.prepare(`SELECT id, phone FROM customers WHERE id = ? LIMIT 1`)
      .bind(custId)
      .first<{ id: number; phone: string }>();
    if (!cust) return errorResponse('Customer not found.', 404, requestId, corsOrigin);

    await env.DB.prepare(`UPDATE customers SET trust_status = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(status, custId)
      .run();

    const vars = phoneVariants(cust.phone || '');
    const rxVerified = status === 'trusted' ? 2 : status === 'blocked' ? 0 : 1;
    if (vars.length > 0) {
      await env.DB.prepare(
        `UPDATE prescriptions SET customer_trust_status = ?, is_verified = ?, updated_at = datetime('now')
         WHERE (user_id = ? OR customer_phone IN (${vars.map(() => '?').join(', ')}))`
      )
        .bind(status, rxVerified, custId, ...vars)
        .run();
    }
    await writeAuditLog(env.DB, auth, 'customer.trust_update', 'customer', custId, { status }, requestId);
    return jsonResponse({ ok: true, id: custId, status }, 200, requestId, corsOrigin);
  }

  // ===== 8. ADMIN OTP CHANNELS SETTINGS (NEVER EXPOSES SECRET VALUES) =====
  if (path === '/api/v1/admin/otp-channels' && method === 'GET') {
    let auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) {
      auth = await requirePermission(request, env, 'orders:read_rx', requestId, corsOrigin);
      if (auth instanceof Response) return auth;
    }
    const { config, configured, available } = await getAvailableChannels(env);
    return jsonResponse(
      {
        config,
        configured,
        available,
        admin2faGlobalEnabled: String(env.ADMIN_2FA_ENABLED || '').toLowerCase() === 'true',
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/otp-channels' && method === 'PUT') {
    const auth = await requirePermission(request, env, 'settings:write', requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<Partial<OtpChannelSettings>>(request);
    if (!body) return errorResponse('Invalid JSON body.', 400, requestId, corsOrigin);
    const current = await getOtpConfig(env.DB);
    const next: OtpChannelSettings = {
      telegram: typeof body.telegram === 'boolean' ? body.telegram : current.telegram,
      email: typeof body.email === 'boolean' ? body.email : current.email,
      whatsapp: typeof body.whatsapp === 'boolean' ? body.whatsapp : current.whatsapp,
      sms: typeof body.sms === 'boolean' ? body.sms : current.sms,
      defaultChannel:
        body.defaultChannel && ALLOWED_CHANNELS.has(body.defaultChannel)
          ? body.defaultChannel
          : current.defaultChannel || 'telegram',
    };
    await env.DB.prepare(
      `INSERT INTO site_settings (key, value_json, updated_at)
       VALUES ('otp_config', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
    )
      .bind(JSON.stringify(next))
      .run();
    await writeAuditLog(env.DB, auth, 'otp_channels.update', 'setting', 'otp_config', { ...next }, requestId);
    const { configured, available } = await getAvailableChannels(env);
    return jsonResponse({ ok: true, config: next, configured, available }, 200, requestId, corsOrigin);
  }

  // ===== 9. ADMIN STAFF 2FA (TOTP — Google Authenticator) =====
  if (path === '/api/v1/admin/2fa/status' && method === 'GET') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const row = await env.DB.prepare(`SELECT is_enabled, backup_codes FROM admin_totp WHERE user_id = ? LIMIT 1`)
      .bind(auth.id)
      .first<{ is_enabled: number; backup_codes: string | null }>();
    const remaining = safeJsonParse<string[]>(row?.backup_codes, []).length;
    return jsonResponse(
      {
        enabled: Boolean(row?.is_enabled),
        backupCodesRemaining: remaining,
        globalEnabled: String(env.ADMIN_2FA_ENABLED || '').toLowerCase() === 'true',
      },
      200,
      requestId,
      corsOrigin
    );
  }

  if (path === '/api/v1/admin/2fa/setup' && method === 'POST') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const secret = generateBase32Secret(20);
    const otpauthUri = buildOtpAuthUri(secret, auth.email || auth.username, 'EISSA ALY');
    await env.DB.prepare(
      `INSERT INTO admin_totp (user_id, secret, is_enabled, backup_codes, created_at)
       VALUES (?, ?, 0, NULL, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, is_enabled = 0, backup_codes = NULL`
    )
      .bind(auth.id, secret)
      .run();
    await writeAuditLog(env.DB, auth, 'auth.2fa_setup_initiated', 'user', auth.id, {}, requestId);
    return jsonResponse({ ok: true, secret, otpauthUri }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/2fa/verify' && method === 'POST') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<{ code?: string }>(request);
    const code = cleanStr(body?.code, 12);
    const row = await env.DB.prepare(`SELECT secret, is_enabled FROM admin_totp WHERE user_id = ? LIMIT 1`)
      .bind(auth.id)
      .first<{ secret: string; is_enabled: number }>();
    if (!row) return errorResponse('Run 2FA setup first.', 400, requestId, corsOrigin);

    const valid = await verifyTotpCode(row.secret, code, 1, 30);
    if (!valid) return errorResponse('Invalid 6-digit authenticator code.', 400, requestId, corsOrigin, 'INVALID_TOTP');

    const backup = await generateBackupCodes(8);
    await env.DB.prepare(`UPDATE admin_totp SET is_enabled = 1, backup_codes = ? WHERE user_id = ?`)
      .bind(JSON.stringify(backup.hashes), auth.id)
      .run();
    await writeAuditLog(env.DB, auth, 'auth.2fa_enabled', 'user', auth.id, {}, requestId);
    return jsonResponse({ ok: true, enabled: true, backupCodes: backup.plain }, 200, requestId, corsOrigin);
  }

  if (path === '/api/v1/admin/2fa/disable' && method === 'POST') {
    const auth = await requirePermission(request, env, null, requestId, corsOrigin);
    if (auth instanceof Response) return auth;
    const body = await readJson<{ code?: string }>(request);
    const code = cleanStr(body?.code, 20);
    const row = await env.DB.prepare(`SELECT secret, is_enabled, backup_codes FROM admin_totp WHERE user_id = ? LIMIT 1`)
      .bind(auth.id)
      .first<{ secret: string; is_enabled: number; backup_codes: string | null }>();
    if (!row || !row.is_enabled) {
      return jsonResponse({ ok: true, enabled: false }, 200, requestId, corsOrigin);
    }
    const totpOk = await verifyTotpCode(row.secret, code, 1, 30);
    const backupOk = !totpOk && (await verifyAndConsumeBackupCode(code, row.backup_codes)).valid;
    if (!totpOk && !backupOk) {
      return errorResponse('Valid TOTP or backup code required to disable 2FA.', 400, requestId, corsOrigin, 'INVALID_TOTP');
    }
    await env.DB.prepare(`UPDATE admin_totp SET is_enabled = 0, backup_codes = NULL WHERE user_id = ?`)
      .bind(auth.id)
      .run();
    await writeAuditLog(env.DB, auth, 'auth.2fa_disabled', 'user', auth.id, {}, requestId);
    return jsonResponse({ ok: true, enabled: false }, 200, requestId, corsOrigin);
  }

  // Complete admin login after password verification when 2FA is enabled
  if (path === '/api/v1/admin/2fa/login' && method === 'POST') {
    const body = await readJson<{ pendingToken?: string; code?: string }>(request);
    const pendingToken = cleanStr(body?.pendingToken, 500);
    const code = cleanStr(body?.code, 20);
    if (!pendingToken || !code) {
      return errorResponse('Pending token and verification code are required.', 400, requestId, corsOrigin);
    }
    const verified = await verifyPending2faToken(pendingToken, getSessionSecret(env));
    if (!verified) {
      return errorResponse('2FA challenge expired. Please sign in again.', 401, requestId, corsOrigin, 'CHALLENGE_EXPIRED');
    }
    const user = await env.DB.prepare(
      `SELECT id, email, username, full_name, is_active, must_rotate_password FROM users WHERE id = ? LIMIT 1`
    )
      .bind(verified.uid)
      .first<{
        id: number;
        email: string;
        username: string;
        full_name: string;
        is_active: number;
        must_rotate_password: number;
      }>();
    if (!user || !user.is_active) {
      return errorResponse('Account unavailable.', 401, requestId, corsOrigin);
    }
    const totpRow = await env.DB.prepare(`SELECT secret, backup_codes FROM admin_totp WHERE user_id = ? AND is_enabled = 1 LIMIT 1`)
      .bind(user.id)
      .first<{ secret: string; backup_codes: string | null }>();
    if (!totpRow) {
      return errorResponse('2FA is not enabled for this account.', 400, requestId, corsOrigin);
    }
    const totpOk = await verifyTotpCode(totpRow.secret, code, 1, 30);
    let usedBackup = false;
    if (!totpOk) {
      const backupRes = await verifyAndConsumeBackupCode(code, totpRow.backup_codes);
      if (!backupRes.valid) {
        return errorResponse('Invalid authenticator or backup code.', 401, requestId, corsOrigin, 'INVALID_TOTP');
      }
      usedBackup = true;
      await env.DB.prepare(`UPDATE admin_totp SET backup_codes = ? WHERE user_id = ?`)
        .bind(backupRes.remainingJson, user.id)
        .run();
    }

    const sess = await createServerSession(env, user.id, request);
    const { roles, permissions } = await loadUserRolesAndPermissions(env.DB, user.id);
    await writeAuditLog(
      env.DB,
      { id: user.id, email: user.username },
      'auth.login_2fa',
      'session',
      sess.sessionId,
      { usedBackup },
      requestId
    );
    return jsonResponse(
      {
        ok: true,
        user: {
          id: user.id,
          email: user.email.endsWith('@internal.eissa-aly.local') ? '' : user.email,
          username: user.username,
          fullName: user.full_name,
          mustRotatePassword: Boolean(user.must_rotate_password),
          roles,
          permissions,
        },
        csrfToken: sess.csrfToken,
      },
      200,
      requestId,
      corsOrigin,
      { 'Set-Cookie': sess.cookie }
    );
  }

  return null;
}

// -------------------- CHANNEL START HELPERS --------------------

async function startTelegramOtp(
  env: Env,
  rawPhone: string | undefined,
  requestId: string,
  corsOrigin: string | null
): Promise<Response> {
  const phone = rawPhone ? normalizeRxPhone(rawPhone) : '';
  const rlKey = phone || `tg_${requestId}`;
  if (phone && !(await checkOtpRateLimit(env, phone))) {
    return errorResponse('Too many OTP requests. Please wait 10 minutes.', 429, requestId, corsOrigin, 'RATE_LIMITED');
  }
  const sessionId = makeSessionId();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();
  await env.DB.prepare(
    `INSERT INTO verification_sessions (id, phone, channel, is_verified, expires_at)
     VALUES (?, ?, 'telegram', 0, ?)`
  )
    .bind(sessionId, phone || null, expiresAt)
    .run();

  // Also generate optional 6-digit fallback code bound to sessionId
  const fallbackCode = generateNumericOtp(6);
  await storeOtpCode(env, sessionId, fallbackCode, 'telegram', 'prescription_verify');

  const botUsername = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || '';
  const deepLink = botUsername
    ? `https://t.me/${botUsername}?start=verify_${sessionId}`
    : '';
  void rlKey;
  return jsonResponse(
    {
      ok: true,
      channel: 'telegram',
      sessionId,
      deepLink,
      botUsername: botUsername || undefined,
      expiresAt,
    },
    200,
    requestId,
    corsOrigin
  );
}

async function startEmailOtp(
  env: Env,
  rawEmail: string | undefined,
  purpose: string | undefined,
  requestId: string,
  corsOrigin: string | null
): Promise<Response> {
  const email = normalizeEmail(rawEmail || '');
  if (!email) {
    return errorResponse('A valid email address is required.', 400, requestId, corsOrigin, 'INVALID_EMAIL');
  }
  if (!(await checkOtpRateLimit(env, email))) {
    return errorResponse('Too many OTP requests. Please wait 10 minutes.', 429, requestId, corsOrigin, 'RATE_LIMITED');
  }
  const code = generateNumericOtp(6);
  const { expiresAt } = await storeOtpCode(env, email, code, 'email', cleanStr(purpose, 40) || 'prescription_verify');
  const sent = await sendMailjetOtpEmail(env, email, code);
  if (!sent) {
    return errorResponse('Failed to send verification email. Please try another channel.', 502, requestId, corsOrigin, 'EMAIL_SEND_FAILED');
  }
  return jsonResponse({ ok: true, channel: 'email', email, expiresAt }, 200, requestId, corsOrigin);
}

async function startWhatsAppReverseOtp(
  env: Env,
  rawPhone: string | undefined,
  requestId: string,
  corsOrigin: string | null
): Promise<Response> {
  const phone = normalizeRxPhone(rawPhone || '');
  if (!phone) {
    return errorResponse('A valid phone number is required for WhatsApp verification.', 400, requestId, corsOrigin, 'INVALID_PHONE');
  }
  if (!(await checkOtpRateLimit(env, phone))) {
    return errorResponse('Too many OTP requests. Please wait 10 minutes.', 429, requestId, corsOrigin, 'RATE_LIMITED');
  }
  const digits = generateNumericOtp(6);
  const code = `VQ-${digits}`;
  const { expiresAt } = await storeOtpCode(env, phone, code, 'whatsapp', 'prescription_verify');
  const sessionId = makeSessionId();
  await env.DB.prepare(
    `INSERT INTO verification_sessions (id, phone, channel, is_verified, expires_at)
     VALUES (?, ?, 'whatsapp', 0, ?)`
  )
    .bind(sessionId, phone, expiresAt)
    .run();

  const businessNumber = (env.WHATSAPP_BUSINESS_NUMBER || env.WHATSAPP_PHONE_NUMBER_ID || '').replace(/\D/g, '');
  const waLink = businessNumber
    ? `https://wa.me/${businessNumber}?text=${encodeURIComponent(code)}`
    : '';
  return jsonResponse(
    {
      ok: true,
      channel: 'whatsapp',
      sessionId,
      code,
      waLink,
      expiresAt,
    },
    200,
    requestId,
    corsOrigin
  );
}

async function startSmsOtp(
  env: Env,
  rawPhone: string | undefined,
  requestId: string,
  corsOrigin: string | null
): Promise<Response> {
  const phone = normalizeRxPhone(rawPhone || '');
  if (!phone) {
    return errorResponse('A valid phone number is required for SMS verification.', 400, requestId, corsOrigin, 'INVALID_PHONE');
  }
  if (!(await checkOtpRateLimit(env, phone))) {
    return errorResponse('Too many OTP requests. Please wait 10 minutes.', 429, requestId, corsOrigin, 'RATE_LIMITED');
  }
  const code = generateNumericOtp(6);
  const { expiresAt } = await storeOtpCode(env, phone, code, 'sms', 'prescription_verify');
  const sent = await sendTextBeeSms(env, phone, code);
  if (!sent.ok) {
    return errorResponse(sent.error || 'SMS delivery failed.', 503, requestId, corsOrigin, 'SMS_SEND_FAILED');
  }
  return jsonResponse({ ok: true, channel: 'sms', phone, expiresAt }, 200, requestId, corsOrigin);
}
