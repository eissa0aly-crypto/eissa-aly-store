import type { OtpChannel, TrustStatus } from '../types/prescriptions';

export const RX_SESSION_STORAGE_KEY = 'eissa_rx_session';
export const RX_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Only non-sensitive metadata and the signed X-Rx-Token are persisted.
 * Medical prescription details are NEVER stored in localStorage.
 */
export interface StoredRxSession {
  token: string;
  channel: OtpChannel;
  customerName?: string;
  phoneMasked?: string;
  emailMasked?: string;
  trustStatus: TrustStatus;
  expiresAt: number; // Unix epoch ms
}

export function maskPhone(phone?: string | null): string | undefined {
  if (!phone) return undefined;
  const trimmed = phone.trim();
  if (!trimmed) return undefined;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return trimmed;
  const head = trimmed.startsWith('+') ? `+${digits.slice(0, 3)}` : digits.slice(0, 3);
  const tail = digits.slice(-3);
  return `${head}****${tail}`;
}

export function maskEmail(email?: string | null): string | undefined {
  if (!email) return undefined;
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.indexOf('@');
  if (at <= 0) return undefined;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const prefix = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

export function isRxSessionExpired(session: Pick<StoredRxSession, 'expiresAt'> | null | undefined, now = Date.now()): boolean {
  if (!session || typeof session.expiresAt !== 'number' || !Number.isFinite(session.expiresAt)) {
    return true;
  }
  return session.expiresAt <= now;
}

export function saveRxSession(
  input: {
    token: string;
    channel: OtpChannel;
    customerName?: string;
    phone?: string;
    phoneMasked?: string;
    email?: string;
    emailMasked?: string;
    trustStatus: TrustStatus;
    expiresAt?: number;
  },
  storage: Storage | null = getStorage()
): StoredRxSession | null {
  if (!input?.token || typeof input.token !== 'string') return null;
  const stored: StoredRxSession = {
    token: input.token,
    channel: input.channel,
    customerName: input.customerName?.trim() || undefined,
    phoneMasked: input.phoneMasked || maskPhone(input.phone),
    emailMasked: input.emailMasked || maskEmail(input.email),
    trustStatus: input.trustStatus || 'new',
    expiresAt:
      typeof input.expiresAt === 'number' && Number.isFinite(input.expiresAt)
        ? input.expiresAt
        : Date.now() + RX_SESSION_TTL_MS,
  };
  try {
    storage?.setItem(RX_SESSION_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Ignore quota / privacy mode storage errors; in-memory session still works
  }
  return stored;
}

export function loadRxSession(
  storage: Storage | null = getStorage(),
  now = Date.now()
): StoredRxSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(RX_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredRxSession> | null;
    if (!parsed || typeof parsed.token !== 'string' || !parsed.token.startsWith('rxv.')) {
      storage.removeItem(RX_SESSION_STORAGE_KEY);
      return null;
    }
    if (isRxSessionExpired({ expiresAt: Number(parsed.expiresAt) }, now)) {
      storage.removeItem(RX_SESSION_STORAGE_KEY);
      return null;
    }
    const channel: OtpChannel =
      parsed.channel === 'telegram' ||
      parsed.channel === 'email' ||
      parsed.channel === 'whatsapp' ||
      parsed.channel === 'sms'
        ? parsed.channel
        : 'telegram';
    const trustStatus: TrustStatus =
      parsed.trustStatus === 'trusted' || parsed.trustStatus === 'blocked' ? parsed.trustStatus : 'new';
    return {
      token: parsed.token,
      channel,
      customerName: typeof parsed.customerName === 'string' && parsed.customerName.trim() ? parsed.customerName.trim() : undefined,
      phoneMasked: typeof parsed.phoneMasked === 'string' ? parsed.phoneMasked : undefined,
      emailMasked: typeof parsed.emailMasked === 'string' ? parsed.emailMasked : undefined,
      trustStatus,
      expiresAt: Number(parsed.expiresAt),
    };
  } catch {
    try {
      storage.removeItem(RX_SESSION_STORAGE_KEY);
    } catch {
      // Ignore
    }
    return null;
  }
}

export function clearRxSession(storage: Storage | null = getStorage()): void {
  try {
    storage?.removeItem(RX_SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function updateRxSessionMeta(
  patch: Partial<Pick<StoredRxSession, 'customerName' | 'trustStatus'>>,
  storage: Storage | null = getStorage()
): StoredRxSession | null {
  const current = loadRxSession(storage);
  if (!current) return null;
  return saveRxSession(
    {
      ...current,
      customerName: patch.customerName !== undefined ? patch.customerName : current.customerName,
      trustStatus: patch.trustStatus !== undefined ? patch.trustStatus : current.trustStatus,
    },
    storage
  );
}
