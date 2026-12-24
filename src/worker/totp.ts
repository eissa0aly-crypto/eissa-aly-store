// Pure Web Crypto RFC 6238 TOTP (Google Authenticator), Base32, Backup Codes, and signed OTP/2FA tokens
// 100% compatible with Cloudflare Workers runtime (zero Node-only dependencies).

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function toBase64Url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function generateBase32Secret(byteLen = 20): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return base32Encode(bytes);
}

export async function computeTotpCode(secretBase32: string, counter: number, digits = 6): Promise<string> {
  const keyBytes = base32Decode(secretBase32);
  const msg = new Uint8Array(8);
  let c = Math.floor(counter);
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', key, toArrayBuffer(msg)));
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binCode % mod).padStart(digits, '0');
}

export function timingSafeStrEq(a: string, b: string): boolean {
  const ba = encoder.encode(a);
  const bb = encoder.encode(b);
  const maxLen = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function verifyTotpCode(
  secretBase32: string,
  code: string,
  windowSteps = 1,
  stepSeconds = 30,
  nowMs = Date.now()
): Promise<boolean> {
  const cleanCode = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;
  const counter = Math.floor(nowMs / 1000 / stepSeconds);
  let matched = false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = await computeTotpCode(secretBase32, counter + delta, 6);
    if (timingSafeStrEq(candidate, cleanCode)) {
      matched = true;
    }
  }
  return matched;
}

export function buildOtpAuthUri(secretBase32: string, accountLabel: string, issuer = 'EISSA ALY'): string {
  const safeIssuer = encodeURIComponent(issuer);
  const safeAccount = encodeURIComponent(`${issuer}:${accountLabel}`);
  return `otpauth://totp/${safeAccount}?secret=${secretBase32}&issuer=${safeIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(encoder.encode(input)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Hex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, toArrayBuffer(encoder.encode(message)));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function generateBackupCodes(count = 8): Promise<{ plain: string[]; hashes: string[] }> {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = new Uint8Array(5);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const formatted = `${hex.slice(0, 5)}-${hex.slice(5, 10)}`;
    plain.push(formatted);
    hashes.push(await sha256Hex(`backup:${formatted}`));
  }
  return { plain, hashes };
}

export async function verifyAndConsumeBackupCode(
  inputCode: string,
  storedHashesJson: string | null
): Promise<{ valid: boolean; remainingJson: string }> {
  if (!storedHashesJson) return { valid: false, remainingJson: '[]' };
  const normalized = inputCode.trim().toUpperCase();
  if (!normalized) return { valid: false, remainingJson: storedHashesJson };
  let hashes: string[] = [];
  try {
    const parsed = JSON.parse(storedHashesJson);
    if (Array.isArray(parsed)) hashes = parsed.filter((x) => typeof x === 'string');
  } catch {
    return { valid: false, remainingJson: '[]' };
  }
  const targetHash = await sha256Hex(`backup:${normalized}`);
  const idx = hashes.findIndex((h) => timingSafeStrEq(h, targetHash));
  if (idx === -1) return { valid: false, remainingJson: JSON.stringify(hashes) };
  hashes.splice(idx, 1);
  return { valid: true, remainingJson: JSON.stringify(hashes) };
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % max).padStart(digits, '0');
}

export interface SignedVerificationPayload {
  sid: string;
  phone?: string;
  email?: string;
  channel: 'telegram' | 'email' | 'whatsapp' | 'sms' | 'session';
  exp: number;
}

export async function signVerificationToken(
  payload: Omit<SignedVerificationPayload, 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 24 // 24 hours
): Promise<string> {
  const full: SignedVerificationPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = toBase64Url(JSON.stringify(full));
  const sig = await hmacSha256Hex(`rxv.${body}`, secret);
  return `rxv.${body}.${sig}`;
}

export async function verifyVerificationToken(
  token: string,
  secret: string
): Promise<SignedVerificationPayload | null> {
  if (!token || !token.startsWith('rxv.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  try {
    const expected = await hmacSha256Hex(`rxv.${body}`, secret);
    if (!timingSafeStrEq(expected, sig)) return null;
    const parsed = JSON.parse(decoder.decode(fromBase64Url(body))) as SignedVerificationPayload;
    if (!parsed || typeof parsed.sid !== 'string' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function signPending2faToken(userId: number, secret: string, ttlSeconds = 300): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = toBase64Url(JSON.stringify({ uid: userId, exp }));
  const sig = await hmacSha256Hex(`2fa.${body}`, secret);
  return `2fa.${body}.${sig}`;
}

export async function verifyPending2faToken(token: string, secret: string): Promise<{ uid: number } | null> {
  if (!token || !token.startsWith('2fa.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  try {
    const expected = await hmacSha256Hex(`2fa.${body}`, secret);
    if (!timingSafeStrEq(expected, sig)) return null;
    const parsed = JSON.parse(decoder.decode(fromBase64Url(body))) as { uid: number; exp: number };
    if (!parsed || typeof parsed.uid !== 'number' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { uid: parsed.uid };
  } catch {
    return null;
  }
}
