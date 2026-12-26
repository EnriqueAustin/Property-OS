import * as crypto from 'crypto';
import axios from 'axios';

/**
 * Platform-level PayFast helpers for *subscription* (recurring) billing.
 *
 * These mirror the signing used by the per-property payment util
 * (`payments/utils/payfast.util.ts`) — MD5 over the URL-encoded, ordered
 * parameter string plus the passphrase — but add the recurring-billing fields
 * (`subscription_type`, `frequency`, `cycles`) and the subscription management
 * (cancel) API, which the payment util does not cover.
 *
 * Signature verification of incoming ITNs and the server-to-server validation
 * POST are reused directly from the payments util.
 */

export interface PayfastSubscriptionPayload {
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
  /** 1 = subscription. */
  subscription_type: string;
  /** Billing frequency: 3 = monthly. */
  frequency: string;
  /** 0 = indefinite until cancelled. */
  cycles: string;
  custom_str1?: string;
  custom_str2?: string;
}

const PAYFAST_LIVE_URL = 'https://www.payfast.co.za/eng/process';
const PAYFAST_SANDBOX_URL = 'https://sandbox.payfast.co.za/eng/process';

const PAYFAST_API_BASE = 'https://api.payfast.co.za';

function md5(input: string): string {
  return crypto.createHash('md5').update(input).digest('hex');
}

/**
 * Build the redirect URL that starts a recurring subscription checkout.
 * Field order matters for the signature, so the parameter string is built in
 * insertion order (the order PayFast documents for the process endpoint).
 */
export function buildPayfastSubscriptionUrl(
  payload: PayfastSubscriptionPayload,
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

  const signature = md5(signatureInput);
  const baseUrl = sandbox ? PAYFAST_SANDBOX_URL : PAYFAST_LIVE_URL;

  return { url: `${baseUrl}?${paramString}&signature=${signature}`, signature };
}

/**
 * Cancel a PayFast recurring subscription via the subscription management API.
 * Best-effort: returns true on a 200 response, false on any error. The caller
 * still marks the local subscription cancelled so the account is not billed
 * again from our side.
 *
 * The management API signs an MD5 over the alphabetically-ordered headers plus
 * the passphrase.
 */
export async function cancelPayfastSubscription(
  token: string,
  creds: { merchantId: string; merchantKey: string; passphrase: string | null },
  sandbox: boolean,
): Promise<boolean> {
  if (!token) return false;

  const timestamp = new Date().toISOString();
  const headerParams: Record<string, string> = {
    'merchant-id': creds.merchantId,
    'merchant-key': creds.merchantKey,
    timestamp,
    version: 'v1',
  };

  const ordered = Object.keys(headerParams)
    .sort((a, b) => a.localeCompare(b))
    .map((k) => `${k}=${encodeURIComponent(headerParams[k].trim())}`)
    .join('&');
  const signatureInput = creds.passphrase
    ? `${ordered}&passphrase=${encodeURIComponent(creds.passphrase)}`
    : ordered;
  const signature = md5(signatureInput);

  const url = `${PAYFAST_API_BASE}/subscriptions/${encodeURIComponent(token)}/cancel${
    sandbox ? '?testing=true' : ''
  }`;

  try {
    const res = await axios.put(
      url,
      {},
      {
        headers: { ...headerParams, signature },
        timeout: 10000,
      },
    );
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
