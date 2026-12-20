import type { Env } from './types';

// Pure Web Crypto AES-256-GCM encryption for external API keys stored in D1.
// MASTER_ENCRYPTION_KEY MUST reside ONLY in Cloudflare Worker Secrets (never in D1, frontend, or logs).

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function isMasterKeyConfigured(env: Env): boolean {
  return Boolean(env.MASTER_ENCRYPTION_KEY && env.MASTER_ENCRYPTION_KEY.trim().length >= 16);
}

async function deriveAesKey(masterSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(encoder.encode(masterSecret)));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function makeKeyHint(plaintextKey: string): string {
  const trimmed = plaintextKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export async function encryptSecretValue(
  plaintext: string,
  env: Env
): Promise<{ ciphertextB64: string; ivB64: string; keyHint: string }> {
  if (!isMasterKeyConfigured(env)) {
    throw new Error(
      'MASTER_ENCRYPTION_KEY is not configured on the server. Set it as a Cloudflare Worker secret before storing API keys.'
    );
  }
  const key = await deriveAesKey(env.MASTER_ENCRYPTION_KEY!.trim());
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoder.encode(plaintext))
  );
  return {
    ciphertextB64: bytesToBase64(new Uint8Array(encrypted)),
    ivB64: bytesToBase64(iv),
    keyHint: makeKeyHint(plaintext),
  };
}

export async function decryptSecretValue(
  ciphertextB64: string,
  ivB64: string,
  env: Env
): Promise<string | null> {
  if (!ciphertextB64 || !ivB64 || !isMasterKeyConfigured(env)) return null;
  try {
    const key = await deriveAesKey(env.MASTER_ENCRYPTION_KEY!.trim());
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(ivB64)) },
      key,
      toArrayBuffer(base64ToBytes(ciphertextB64))
    );
    return decoder.decode(decrypted);
  } catch {
    return null;
  }
}
