import * as crypto from 'crypto';
import axios from 'axios';

export interface PayfastPayload {
  merchant_id: string;
  merchant_key: string;
  return_url: string;
  cancel_url: string;
  notify_url: string;
  name_first: string;
  name_last: string;
  email_address: string;
  m_payment_id: string;
  amount: string;
  item_name: string;
  item_description?: string;
}

const PAYFAST_LIVE_URL = 'https://www.payfast.co.za/eng/process';
const PAYFAST_SANDBOX_URL = 'https://sandbox.payfast.co.za/eng/process';

const PAYFAST_LIVE_VALIDATE_URL = 'https://www.payfast.co.za/eng/query/validate';
const PAYFAST_SANDBOX_VALIDATE_URL =
  'https://sandbox.payfast.co.za/eng/query/validate';

export function buildPayfastRedirectUrl(
  payload: PayfastPayload,
  passphrase: string | null,
  sandbox: boolean,
): { url: string; signature: string } {
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined && v !== null && v !== '') {
      params[k] = String(v).trim();
    }
  }

  const paramString = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

  const signatureInput = passphrase
    ? `${paramString}&passphrase=${encodeURIComponent(passphrase)}`
    : paramString;

  const signature = crypto
    .createHash('md5')
    .update(signatureInput)
    .digest('hex');

  const baseUrl = sandbox ? PAYFAST_SANDBOX_URL : PAYFAST_LIVE_URL;

  return { url: `${baseUrl}?${paramString}&signature=${signature}`, signature };
}

export function verifyPayfastSignature(
  data: Record<string, string>,
  passphrase: string | null,
): boolean {
  const receivedSignature = data.signature;
  if (!receivedSignature) return false;

  const params = { ...data };
  delete params.signature;

  const paramString = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v).trim())}`)
    .join('&');

  const signatureInput = passphrase
    ? `${paramString}&passphrase=${encodeURIComponent(passphrase)}`
    : paramString;

  const expected = crypto
    .createHash('md5')
    .update(signatureInput)
    .digest('hex');

  return expected === receivedSignature;
}

/**
 * Server-to-server confirmation that an ITN really originated from PayFast.
 * PayFast's docs require posting the received data back to the validate
 * endpoint and treating the payment as genuine only when the response is
 * "VALID". Returns false on any error or non-VALID response.
 */
export async function validatePayfastItn(
  data: Record<string, string>,
  sandbox: boolean,
): Promise<boolean> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) {
      params.append(k, String(v));
    }
  }

  const url = sandbox ? PAYFAST_SANDBOX_VALIDATE_URL : PAYFAST_LIVE_VALIDATE_URL;

  try {
    const res = await axios.post(url, params.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000,
    });
    const text = typeof res.data === 'string' ? res.data : String(res.data);
    const firstLine = text.trim().split(/\r?\n/)[0].trim().toUpperCase();
    return firstLine === 'VALID';
  } catch {
    return false;
  }
}

// -- Refunds API (api.payfast.co.za) ------------------------------------------

const PAYFAST_API_BASE = 'https://api.payfast.co.za';
const PAYFAST_API_VERSION = 'v1';

/**
 * Build the signature PayFast's REST API expects: an MD5 of every request
 * parameter (the merchant header fields + body fields + passphrase) sorted
 * alphabetically by key, URL-encoded with '+' for spaces. This differs from
 * the redirect/ITN signature, which is not alphabetically sorted in the same
 * way and lives in the existing functions above.
 */
export function generatePayfastApiSignature(
  params: Record<string, string | number | undefined>,
  passphrase: string | null,
): string {
  const all: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v) !== '') {
      all[k] = String(v).trim();
    }
  }
  if (passphrase) all.passphrase = passphrase.trim();

  const signatureInput = Object.keys(all)
    .sort()
    .map((k) => `${k}=${encodeURIComponent(all[k]).replace(/%20/g, '+')}`)
    .join('&');

  return crypto.createHash('md5').update(signatureInput).digest('hex');
}

export interface PayfastRefundParams {
  pfPaymentId: string;
  merchantId: string;
  passphrase: string | null;
  /** Refund amount in major units (e.g. Rands). Converted to cents for PayFast. */
  amount: number;
  reason?: string;
  sandbox?: boolean;
}

export interface PayfastRefundResult {
  success: boolean;
  providerRef?: string;
  data?: any;
  error?: string;
}

/**
 * Call PayFast's refund API to refund a completed transaction. Requires the
 * merchant's `pf_payment_id` (stored as the payment's provider_ref) and the
 * merchant passphrase (the refund API is unavailable without one). Amount is
 * sent in cents. Returns success=false with an error message on any failure,
 * so the caller can fall back to a manual refund.
 */
export async function refundPayfastPayment(
  opts: PayfastRefundParams,
): Promise<PayfastRefundResult> {
  if (!opts.pfPaymentId) {
    return { success: false, error: 'Missing PayFast pf_payment_id for this payment' };
  }
  if (!opts.passphrase) {
    return {
      success: false,
      error: 'PayFast refund API requires a merchant passphrase (not configured)',
    };
  }

  const timestamp = new Date().toISOString();
  const amountCents = Math.round(Number(opts.amount) * 100);

  // Header fields + body fields are all part of the signature.
  const signedParams: Record<string, string | number> = {
    'merchant-id': opts.merchantId,
    version: PAYFAST_API_VERSION,
    timestamp,
    amount: amountCents,
  };
  if (opts.reason) signedParams.reason = opts.reason;

  const signature = generatePayfastApiSignature(signedParams, opts.passphrase);

  const url = `${PAYFAST_API_BASE}/refunds/${encodeURIComponent(opts.pfPaymentId)}${
    opts.sandbox ? '?testing=true' : ''
  }`;

  const bodyParams = new URLSearchParams();
  bodyParams.append('amount', String(amountCents));
  if (opts.reason) bodyParams.append('reason', opts.reason);

  try {
    const res = await axios.put(url, bodyParams.toString(), {
      headers: {
        'merchant-id': opts.merchantId,
        version: PAYFAST_API_VERSION,
        timestamp,
        signature,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      timeout: 15000,
    });

    const data = res.data;
    // PayFast returns { code, status, data } — treat anything other than a
    // success code as a failure.
    const ok =
      data?.code === 200 ||
      data?.status === 'success' ||
      (res.status >= 200 && res.status < 300 && data?.code === undefined);

    if (!ok) {
      return {
        success: false,
        data,
        error: data?.data?.response || data?.status || 'PayFast refund was not accepted',
      };
    }

    return {
      success: true,
      providerRef: data?.data?.pf_refund_id ? String(data.data.pf_refund_id) : undefined,
      data,
    };
  } catch (err: any) {
    const apiError =
      err?.response?.data?.data?.response ||
      err?.response?.data?.status ||
      err?.message ||
      'PayFast refund request failed';
    return { success: false, error: apiError, data: err?.response?.data };
  }
}

export function isValidPayfastHost(ip: string): boolean {
  const validHosts = [
    '197.97.145.144',
    '197.97.145.145',
    '197.97.145.146',
    '197.97.145.147',
    '197.97.145.148',
    '197.97.145.149',
    '41.74.179.194',
    '41.74.179.195',
    '41.74.179.196',
    '41.74.179.197',
    '127.0.0.1', // local dev
  ];
  return validHosts.includes(ip);
}
