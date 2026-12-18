import type { Env, PaymentStatus } from '../types';

export interface PaymentInitContext {
  orderNumber: string;
  amountPiastres: number;
  currency: 'EGP';
  customerName: string;
  phone: string;
  email?: string;
}

export interface PaymentInitResult {
  provider: 'cod' | 'bank_transfer' | 'paymob';
  paymentStatus: PaymentStatus;
  instructionsNote: string;
  redirectUrl?: string;
  externalReference?: string;
}

export interface PaymentProvider {
  readonly name: 'cod' | 'bank_transfer' | 'paymob';
  readonly isAvailable: (env: Env) => boolean;
  initiate(ctx: PaymentInitContext, env: Env, bankInstructions?: string): Promise<PaymentInitResult>;
  verifyWebhook?(rawBody: string, signatureHeader: string, env: Env): Promise<{
    valid: boolean;
    orderNumber?: string;
    paymentStatus?: PaymentStatus;
    reference?: string;
  }>;
}

export const CashOnDeliveryProvider: PaymentProvider = {
  name: 'cod',
  isAvailable: () => true,
  async initiate() {
    return {
      provider: 'cod',
      paymentStatus: 'pending',
      instructionsNote: 'Payment due in EGP upon delivery.',
    };
  },
};

export const ManualBankTransferProvider: PaymentProvider = {
  name: 'bank_transfer',
  isAvailable: () => true,
  async initiate(_ctx, _env, bankInstructions) {
    return {
      provider: 'bank_transfer',
      paymentStatus: 'manual_review',
      instructionsNote:
        bankInstructions ||
        'Transfer the exact EGP total using your order number as reference. Staff will verify receipt manually.',
    };
  },
};

/**
 * Future Paymob Payment Gateway Adapter Placeholder.
 * NEVER simulates a successful card payment and NEVER collects raw card/CVV fields.
 * Integration checklist:
 *  1. Store PAYMOB_API_KEY, PAYMOB_INTEGRATION_ID, and PAYMOB_HMAC_SECRET via `wrangler secret put`.
 *  2. Exchange API key for auth token -> register order (amount_cents = amountPiastres) -> request payment key.
 *  3. Verify Paymob webhook HMAC-SHA512 signature using Web Crypto `crypto.subtle.verify` in constant time.
 */
export const PaymobPlaceholderProvider: PaymentProvider = {
  name: 'paymob',
  isAvailable: (env) => Boolean(env.PAYMOB_API_KEY && env.PAYMOB_HMAC_SECRET),
  async initiate() {
    throw new Error('Online card payments (Paymob) are not yet enabled. Choose Cash on Delivery or Manual Bank Transfer.');
  },
  async verifyWebhook() {
    return { valid: false };
  },
};

export function getPaymentProvider(providerName: string): PaymentProvider {
  if (providerName === 'bank_transfer') return ManualBankTransferProvider;
  if (providerName === 'paymob') return PaymobPlaceholderProvider;
  return CashOnDeliveryProvider;
}
