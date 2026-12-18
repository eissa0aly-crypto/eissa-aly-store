import type { R2Bucket } from '../types';
import { sniffFileMagicBytes } from '../validation';

// Storage abstraction: implemented on Cloudflare R2; designed so Cloudflare Images can replace public delivery later.

export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PRESCRIPTION_BYTES = 8 * 1024 * 1024; // 8 MB

export interface StoredMediaResult {
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  publicUrl?: string;
}

function generateSafeKey(prefix: 'public' | 'prescriptions', ext: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}/${id}.${ext}`;
}

export async function storePublicProductImage(
  bucket: R2Bucket,
  rawBytes: Uint8Array
): Promise<StoredMediaResult> {
  if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_PRODUCT_IMAGE_BYTES) {
    throw new Error('Image size must be between 1 byte and 5 MB.');
  }
  const detected = sniffFileMagicBytes(rawBytes, false);
  if (!detected) {
    throw new Error('Unsupported file format. Only real JPEG, PNG, or WebP images are permitted.');
  }
  const objectKey = generateSafeKey('public', detected.extension);
  await bucket.put(objectKey, rawBytes, {
    httpMetadata: { contentType: detected.mimeType },
    customMetadata: { visibility: 'public' },
  });
  return {
    objectKey,
    mimeType: detected.mimeType,
    sizeBytes: rawBytes.byteLength,
    publicUrl: `/api/v1/media/public/${objectKey.replace('public/', '')}`,
  };
}

export async function storePrivatePrescriptionFile(
  bucket: R2Bucket,
  rawBytes: Uint8Array
): Promise<StoredMediaResult> {
  if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_PRESCRIPTION_BYTES) {
    throw new Error('Prescription file size must be between 1 byte and 8 MB.');
  }
  const detected = sniffFileMagicBytes(rawBytes, true);
  if (!detected) {
    throw new Error('Unsupported file format. Only valid JPEG, PNG, WebP, or PDF files are permitted.');
  }
  const objectKey = generateSafeKey('prescriptions', detected.extension);
  await bucket.put(objectKey, rawBytes, {
    httpMetadata: { contentType: detected.mimeType },
    customMetadata: { visibility: 'private' },
  });
  return {
    objectKey,
    mimeType: detected.mimeType,
    sizeBytes: rawBytes.byteLength,
  };
}

export async function readR2Object(bucket: R2Bucket, objectKey: string) {
  if (objectKey.includes('..') || objectKey.includes('\\')) {
    return null;
  }
  return bucket.get(objectKey);
}
