export type PrescriptionType = 'glasses' | 'contacts';
export type TrustStatus = 'trusted' | 'new' | 'blocked';
export type OtpChannel = 'telegram' | 'email' | 'whatsapp' | 'sms';
export type VerificationChannel = OtpChannel | 'session';

export interface PrescriptionRecord {
  id: number;
  user_id: number | null;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  prescription_type: PrescriptionType;

  // Glasses fields (stored as TEXT to preserve exact decimals like +1.25 / -0.75)
  od_sphere: string | null;
  od_cylinder: string | null;
  od_axis: string | null;
  od_add: string | null;
  od_pd: string | null;
  os_sphere: string | null;
  os_cylinder: string | null;
  os_axis: string | null;
  os_add: string | null;
  os_pd: string | null;
  ipd: string | null;

  // Contacts fields
  contact_lens_brand: string | null;
  contact_lens_type: string | null;
  contact_lens_base_curve: string | null;
  contact_lens_diameter: string | null;
  od_contact_power: string | null;
  os_contact_power: string | null;
  contact_lens_quantity: string | null;
  contact_lens_usage: string | null;
  contact_lens_expiry_date: string | null;
  contact_lens_refill_qty: string | null;

  // Optional extra fields (all nullable)
  last_eye_exam_date: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  doctor_notes: string | null;

  prescription_image_url: string | null;
  prescription_image_signed_url?: string | null;
  notes: string | null;
  preferred_payment_method: string | null;
  customer_trust_status: TrustStatus;
  is_verified: number; // 0 = unverified, 1 = verified (OTP), 2 = trusted
  verification_channel: VerificationChannel | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface PrescriptionDraft {
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  prescription_type: PrescriptionType;
  od_sphere?: string;
  od_cylinder?: string;
  od_axis?: string;
  od_add?: string;
  od_pd?: string;
  os_sphere?: string;
  os_cylinder?: string;
  os_axis?: string;
  os_add?: string;
  os_pd?: string;
  ipd?: string;
  contact_lens_brand?: string;
  contact_lens_type?: string;
  contact_lens_base_curve?: string;
  contact_lens_diameter?: string;
  od_contact_power?: string;
  os_contact_power?: string;
  contact_lens_quantity?: string;
  contact_lens_usage?: string;
  contact_lens_expiry_date?: string;
  contact_lens_refill_qty?: string;
  last_eye_exam_date?: string;
  doctor_name?: string;
  clinic_name?: string;
  doctor_notes?: string;
  prescription_image_url?: string;
  notes?: string;
  preferred_payment_method?: string;
}

export interface OtpChannelSettings {
  telegram: boolean;
  email: boolean;
  whatsapp: boolean;
  sms: boolean;
  defaultChannel?: OtpChannel;
}

export interface AdminOtpChannelsResponse {
  config: OtpChannelSettings;
  configured: Record<OtpChannel, boolean>;
  available: OtpChannel[];
  admin2faGlobalEnabled: boolean;
}

export interface PublicOtpChannelsResponse {
  available: OtpChannel[];
  defaultChannel: OtpChannel | null;
  telegramBotUsername?: string;
}

export interface ExtractedRxFields {
  prescription_type: PrescriptionType | null;
  od_sphere: string | null;
  od_cylinder: string | null;
  od_axis: string | null;
  od_add: string | null;
  od_pd: string | null;
  os_sphere: string | null;
  os_cylinder: string | null;
  os_axis: string | null;
  os_add: string | null;
  os_pd: string | null;
  ipd: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  last_eye_exam_date: string | null;
  contact_lens_brand: string | null;
  contact_lens_type: string | null;
  contact_lens_base_curve: string | null;
  contact_lens_diameter: string | null;
  od_contact_power: string | null;
  os_contact_power: string | null;
}

export interface PrescriptionExtractResponse {
  ok: boolean;
  configured: boolean;
  provider?: 'workers_ai' | 'groq';
  reason?: string;
  fields: ExtractedRxFields;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  errorCode?: string;
  error?: string;
  model?: string;
}
