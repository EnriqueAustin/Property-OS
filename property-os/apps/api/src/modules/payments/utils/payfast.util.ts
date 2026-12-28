import * as crypto from 'crypto';
import { resolve4 } from 'dns/promises';
import { isIPv4 } from 'net';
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
  payment_method?: string;
}

const PAYFAST_LIVE_URL = 'https://www.payfast.co.za/eng/process';
const PAYFAST_SANDBOX_URL = 'https://sandbox.payfast.co.za/eng/process';

const PAYFAST_LIVE_VALIDATE_URL = 'https://www.payfast.co.za/eng/query/validate';
const PAYFAST_SANDBOX_VALIDATE_URL =
  'https://sandbox.payfast.co.za/eng/query/validate';

/** PayFast signs PHP-urlencoded text: '+' for spaces and every symbol except - _ . as upper-case hex. */
export function payfastEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');
}

const md5 = (text: string) => crypto.createHash('md5').update(text).digest('hex');

const withPassphrase = (params: string, passphrase: string | null | undefined) =>
  passphrase ? `${params}&passphrase=${payfastEncode(passphrase.trim())}` : params;

/** Signed checkout link. Field order is part of the signature, so keep PayFast's documented order. */
export function signedPayfastUrl(
  payload: object,
  passphrase: string | null,
  sandbox: boolean,
): { url: string; signature: string } {
  const paramString = Object.entries(payload)
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `${k}=${payfastEncode(String(v).trim())}`)
    .join('&');
  const signature = md5(withPassphrase(paramString, passphrase));
  const baseUrl = sandbox ? PAYFAST_SANDBOX_URL : PAYFAST_LIVE_URL;
  return { url: `${baseUrl}?${paramString}&signature=${signature}`, signature };
}

export function buildPayfastRedirectUrl(
  payload: PayfastPayload,
  passphrase: string | null,
  sandbox: boolean,
): { url: string; signature: string } {
  return signedPayfastUrl(payload, passphrase, sandbox);
}

/** Everything PayFast posted before `signature`, in the order it arrived and including blank fields. */
function itnParamString(data: Record<string, string>): string {
  const pairs: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === 'signature') break;
    pairs.push(`${k}=${payfastEncode(String(v ?? ''))}`);
  }
  return pairs.join('&');
}

export function verifyPayfastSignature(
  data: Record<string, string>,
  passphrase: string | null,
): boolean {
  if (!data.signature) return false;
  return md5(withPassphrase(itnParamString(data), passphrase)) === data.signature;
}

/** PayFast could not be asked whether a notification is real: the answer is unknown, not "no". */
export class PayfastUnreachableError extends Error {}

/**
 * Asks PayFast itself whether it sent this notification. Throws
 * PayfastUnreachableError when there is no answer, so the caller can have it resent.
 */
export async function validatePayfastItn(
  data: Record<string, string>,
  sandbox: boolean,
): Promise<boolean> {
  const url = sandbox ? PAYFAST_SANDBOX_VALIDATE_URL : PAYFAST_LIVE_VALIDATE_URL;
  let body: unknown;
  try {
    const res = await axios.post(url, itnParamString(data), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000,
    });
    body = res.data;
  } catch (err) {
    throw new PayfastUnreachableError(err instanceof Error ? err.message : String(err));
  }
  const answer = String(body).trim().split(/\r?\n/)[0].trim().toUpperCase();
  if (answer === 'VALID') return true;
  if (answer === 'INVALID') return false;
  throw new PayfastUnreachableError('Unexpected answer from the PayFast validation service');
}

// -- Refunds API (api.payfast.co.za) ------------------------------------------

const PAYFAST_API_BASE = 'https://api.payfast.co.za';
const PAYFAST_API_VERSION = 'v1';

/** PayFast's REST API signs headers, body and passphrase together, sorted by name. */
export function generatePayfastApiSignature(
  params: Record<string, string | number | undefined>,
  passphrase: string | null,
): string {
  const all: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v) !== '') all[k] = String(v).trim();
  }
  if (passphrase) all.passphrase = passphrase.trim();
  return md5(
    Object.keys(all)
      .sort()
      .map((k) => `${k}=${payfastEncode(all[k])}`)
      .join('&'),
  );
}

/** ISO time with an offset and no milliseconds, the only form the API accepts. */
export const payfastTimestamp = (now = new Date()) =>
  now.toISOString().replace(/\.\d{3}Z$/, '+00:00');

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
  /** PayFast never answered, so the refund may or may not have gone through. */
  uncertain?: boolean;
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

  const timestamp = payfastTimestamp();
  const amountCents = Math.round(Number(opts.amount) * 100);

  const headers = { 'merchant-id': opts.merchantId, version: PAYFAST_API_VERSION, timestamp };
  const reason = (opts.reason ?? '').trim();
  const body = {
    amount: amountCents,
    reason: reason.length >= 3 ? reason.slice(0, 255) : 'Booking refund',
    notify_buyer: 1,
  };
  const signature = generatePayfastApiSignature({ ...headers, ...body }, opts.passphrase);
  const url = `${PAYFAST_API_BASE}/refunds/${encodeURIComponent(opts.pfPaymentId)}${
    opts.sandbox ? '?testing=true' : ''
  }`;

  try {
    const res = await axios.post(url, body, { headers: { ...headers, signature }, timeout: 15000 });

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
    return { success: false, error: apiError, data: err?.response?.data, uncertain: !err?.response || err.response.status >= 500 };
  }
}

const PAYFAST_RANGES: [string, number][] = [
  ['197.97.145.144', 28],
  ['41.74.179.192', 27],
  ['102.216.36.0', 28],
  ['102.216.36.128', 28],
  ['144.126.193.139', 32],
];
const PAYFAST_HOSTS = [
  'www.payfast.co.za',
  'sandbox.payfast.co.za',
  'w1w.payfast.co.za',
  'w2w.payfast.co.za',
];

const ipToInt = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/** True when the address is PayFast's, by published range or by looking up its hosts. */
export async function isPayfastAddress(rawIp: string): Promise<boolean> {
  const ip = rawIp.replace(/^::ffff:/, '');
  if (!isIPv4(ip)) return false;
  const address = ipToInt(ip);
  const inRange = PAYFAST_RANGES.some(([base, bits]) => {
    const size = 2 ** (32 - bits);
    return Math.floor(address / size) === Math.floor(ipToInt(base) / size);
  });
  if (inRange) return true;
  const found = await Promise.all(PAYFAST_HOSTS.map((h) => resolve4(h).catch(() => [] as string[])));
  return found.flat().includes(ip);
}
