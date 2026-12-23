import type { Env, PaymentStatus } from '../types';

export const DEFAULT_WALLET_NUMBER = '01287556215';

export interface PaymentInitContext {
  orderNumber: string;
  amountPiastres: number;
  currency: 'EGP';
  customerName: string;
  phone: string;
  email?: string;
  walletNumber?: string;
  walletTransferred?: boolean;
  walletReference?: string;
}

export interface PaymentInitResult {
  /** Stored provider value matching existing payments.provider CHECK constraint */
  provider: 'cod' | 'bank_transfer' | 'paymob';
  /** Public/display payment method (distinguishes 'wallet' from 'bank_transfer') */
  publicMethod: 'cod' | 'bank_transfer' | 'wallet' | 'paymob';
  paymentStatus: PaymentStatus;
  instructionsNote: string;
  redirectUrl?: string;
  externalReference?: string;
  walletTransferred?: boolean;
  walletReference?: string;
}

export interface PaymentProvider {
  readonly name: 'cod' | 'bank_transfer' | 'wallet' | 'paymob';
  readonly isAvailable: (env: Env) => boolean;
  initiate(ctx: PaymentInitContext, env: Env, instructions?: string): Promise<PaymentInitResult>;
  verifyWebhook?(rawBody: string, signatureHeader: string, env: Env): Promise<{
    valid: boolean;
    orderNumber?: string;
    paymentStatus?: PaymentStatus;
    reference?: string;
  }>;
}

export function encodeWalletReference(transferred: boolean, reference?: string): string {
  const cleanRef = (reference || '').replace(/[|\r\n]/g, ' ').trim().slice(0, 80);
  const tag = transferred ? 'WALLET:TRANSFERRED' : 'WALLET:PENDING';
  return cleanRef ? `${tag}|${cleanRef}` : tag;
}

export function parseWalletPaymentMeta(
  dbProvider: unknown,
  externalRef: unknown,
  paymentStatus: unknown
): {
  paymentMethod: 'cod' | 'bank_transfer' | 'wallet' | 'paymob';
  walletTransferred: boolean;
  walletReference: string;
} {
  const prov = String(dbProvider || 'cod');
  const ref = String(externalRef || '');
  const status = String(paymentStatus || 'pending');
  if (ref.startsWith('WALLET:')) {
    const [head, ...rest] = ref.split('|');
    const walletReference = rest.join('|').trim();
    const walletTransferred = head === 'WALLET:TRANSFERRED' || status === 'paid';
    return {
      paymentMethod: 'wallet',
      walletTransferred,
      walletReference,
    };
  }
  return {
    paymentMethod:
      prov === 'bank_transfer' || prov === 'paymob' || prov === 'cod' ? prov : 'cod',
    walletTransferred: false,
    walletReference: ref,
  };
}

export const CashOnDeliveryProvider: PaymentProvider = {
  name: 'cod',
  isAvailable: () => true,
  async initiate() {
    return {
      provider: 'cod',
      publicMethod: 'cod',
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
      publicMethod: 'bank_transfer',
      paymentStatus: 'manual_review',
      instructionsNote:
        bankInstructions ||
        'Transfer the exact EGP total using your order number as reference. Staff will verify receipt manually.',
    };
  },
};

export const MobileWalletProvider: PaymentProvider = {
  name: 'wallet',
  isAvailable: () => true,
  async initiate(ctx, _env, walletInstructions) {
    const walletNumber = (ctx.walletNumber || DEFAULT_WALLET_NUMBER).trim() || DEFAULT_WALLET_NUMBER;
    const transferred = Boolean(ctx.walletTransferred);
    const ref = (ctx.walletReference || '').trim();
    return {
      // Stored as 'bank_transfer' to stay 100% compatible with existing D1 CHECK constraint
      provider: 'bank_transfer',
      publicMethod: 'wallet',
      // Customer transfer claim goes to 'manual_review' (never auto-marked 'paid')
      paymentStatus: transferred ? 'manual_review' : 'pending',
      externalReference: encodeWalletReference(transferred, ref),
      walletTransferred: transferred,
      walletReference: ref,
      instructionsNote:
        walletInstructions ||
        `قم بتحويل إجمالي المبلغ إلى المحفظة الإلكترونية رقم ${walletNumber} (فودافون كاش / أورانج / اتصالات / WE).`,
    };
  },
};

/**
 * Future Paymob Payment Gateway Adapter Placeholder.
 * NEVER simulates a successful card payment and NEVER collects raw card/CVV fields.
 */
export const PaymobPlaceholderProvider: PaymentProvider = {
  name: 'paymob',
  isAvailable: (env) => Boolean(env.PAYMOB_API_KEY && env.PAYMOB_HMAC_SECRET),
  async initiate() {
    throw new Error('Online card payments (Paymob) are not yet enabled. Choose Cash on Delivery, Mobile Wallet, or Manual Bank Transfer.');
  },
  async verifyWebhook() {
    return { valid: false };
  },
};

export function getPaymentProvider(providerName: string): PaymentProvider {
  if (providerName === 'wallet') return MobileWalletProvider;
  if (providerName === 'bank_transfer') return ManualBankTransferProvider;
  if (providerName === 'paymob') return PaymobPlaceholderProvider;
  return CashOnDeliveryProvider;
}
