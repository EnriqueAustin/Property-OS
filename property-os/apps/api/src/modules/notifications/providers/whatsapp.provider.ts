import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import axios from 'axios';

export interface WhatsappPayload {
  to: string;
  /**
   * Logical template key (e.g. 'booking_confirmation'). It is mapped to the
   * real Meta-approved template name via config (see getTemplateName), so the
   * names submitted to Meta can differ from the internal keys.
   */
  templateName: string;
  /**
   * Named params in positional order. Meta templates use positional
   * placeholders ({{1}}, {{2}}, ...), so the *insertion order* of this object
   * determines the order of the body parameters sent to WhatsApp.
   */
  templateParams: Record<string, string>;
  /** BCP-47 language code for the template. Defaults to WHATSAPP_TEMPLATE_LANG or 'en'. */
  languageCode?: string;
}

export interface WhatsappSendResult {
  success: boolean;
  providerRef?: string;
  error?: string;
  skipped?: boolean;
}

/**
 * Normalise a South African phone number to E.164.
 *   0821234567      -> +27821234567
 *   082 123 4567    -> +27821234567
 *   27821234567     -> +27821234567
 *   +27 82 123 4567 -> +27821234567
 * Returns null when the input can't be turned into a plausible SA/E.164 number.
 */
export function normalizeSaPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;

  // Keep a leading + (if any), drop every other non-digit.
  const hadPlus = raw.trim().startsWith('+');
  let digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;

  // Already in international form.
  if (hadPlus) {
    return digits.length >= 8 ? `+${digits}` : null;
  }

  // 0XXXXXXXXX (10 digits, local SA) -> +27XXXXXXXXX
  if (digits.startsWith('0') && digits.length === 10) {
    return `+27${digits.slice(1)}`;
  }

  // 27XXXXXXXXX (SA country code without +)
  if (digits.startsWith('27') && digits.length === 11) {
    return `+${digits}`;
  }

  // 9 significant digits with no leading 0 (e.g. 821234567) -> assume SA.
  if (digits.length === 9) {
    return `+27${digits}`;
  }

  // Fallback: treat as already-international if long enough.
  if (digits.length >= 10) {
    return `+${digits}`;
  }

  return null;
}

@Injectable()
export class WhatsappProvider {
  private readonly logger = new Logger(WhatsappProvider.name);

  constructor(private config: ConfigService) {}

  /** True when the Meta WhatsApp Cloud API is configured. */
  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID') &&
        this.config.get<string>('WHATSAPP_ACCESS_TOKEN'),
    );
  }

  private apiVersion(): string {
    return this.config.get<string>('WHATSAPP_API_VERSION') || 'v20.0';
  }

  /**
   * Map an internal template key to the Meta-approved template name. Each
   * template is independently overridable via
   *   WHATSAPP_TEMPLATE_<UPPER_KEY>   e.g. WHATSAPP_TEMPLATE_BOOKING_CONFIRMATION
   * Falls back to the internal key when nothing is configured.
   */
  getTemplateName(key: string): string {
    const envKey = `WHATSAPP_TEMPLATE_${key.toUpperCase()}`;
    return this.config.get<string>(envKey) || key;
  }

  async send(payload: WhatsappPayload): Promise<WhatsappSendResult> {
    const phoneNumberId = this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID');
    const accessToken = this.config.get<string>('WHATSAPP_ACCESS_TOKEN');

    if (!phoneNumberId || !accessToken) {
      // Keep the historic stub behaviour when the integration isn't configured.
      this.logger.warn(
        `[STUB] WhatsApp not sent (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN not set). To: ${payload.to}, Template: ${payload.templateName}`,
      );
      this.logger.debug(`[STUB] Template params: ${JSON.stringify(payload.templateParams)}`);
      return { success: false, error: 'WhatsApp provider not configured' };
    }

    const to = normalizeSaPhone(payload.to);
    if (!to) {
      return { success: false, error: `Invalid phone number: ${payload.to}` };
    }

    const templateName = this.getTemplateName(payload.templateName);
    const languageCode =
      payload.languageCode || this.config.get<string>('WHATSAPP_TEMPLATE_LANG') || 'en';

    // Positional body parameters, in the object's insertion order.
    const parameters = Object.values(payload.templateParams || {}).map((text) => ({
      type: 'text',
      text: String(text ?? ''),
    }));

    const components =
      parameters.length > 0 ? [{ type: 'body', parameters }] : undefined;

    const url = `https://graph.facebook.com/${this.apiVersion()}/${phoneNumberId}/messages`;
    const body: Record<string, any> = {
      messaging_product: 'whatsapp',
      // Meta accepts the number without the leading '+'.
      to: to.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        ...(components ? { components } : {}),
      },
    };

    try {
      const res = await axios.post(url, body, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      });
      const providerRef = res.data?.messages?.[0]?.id as string | undefined;
      this.logger.log(`WhatsApp template '${templateName}' sent to ${to} — id: ${providerRef}`);
      return { success: true, providerRef };
    } catch (err: any) {
      const apiError =
        err?.response?.data?.error?.message || err?.message || 'WhatsApp send failed';
      this.logger.error(`WhatsApp send failed (${templateName} -> ${to}): ${apiError}`);
      return { success: false, error: apiError };
    }
  }

  // -- Webhook helpers --------------------------------------------------------

  getVerifyToken(): string | undefined {
    return this.config.get<string>('WHATSAPP_VERIFY_TOKEN');
  }

  /**
   * Verify Meta's X-Hub-Signature-256 header against the raw request body using
   * the app secret (WHATSAPP_APP_SECRET). The header has the form
   * "sha256=<hex>". Returns false when no secret is configured (fail closed is
   * handled by the caller) or the signature doesn't match.
   */
  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader?: string): boolean {
    const appSecret = this.config.get<string>('WHATSAPP_APP_SECRET');
    if (!appSecret || !signatureHeader) return false;

    return verifyWhatsappSignature(rawBody, signatureHeader, appSecret);
  }
}

/**
 * Pure signature check (exported for testing). Computes
 * HMAC-SHA256(rawBody, appSecret) and compares it to the "sha256=<hex>" header
 * using a constant-time comparison.
 */
export function verifyWhatsappSignature(
  rawBody: string | Buffer,
  signatureHeader: string,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;

  const expected =
    'sha256=' +
    crypto
      .createHmac('sha256', appSecret)
      .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
      .digest('hex');

  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
