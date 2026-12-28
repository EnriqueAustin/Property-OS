import axios from 'axios';
import {
  generatePayfastApiSignature,
  payfastTimestamp,
  signedPayfastUrl,
} from '../../payments/utils/payfast.util';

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

const PAYFAST_API_BASE = 'https://api.payfast.co.za';

/** Link that starts a monthly subscription. Field order is part of the signature. */
export function buildPayfastSubscriptionUrl(
  payload: PayfastSubscriptionPayload,
  passphrase: string | null,
  sandbox: boolean,
): { url: string; signature: string } {
  return signedPayfastUrl(payload, passphrase, sandbox);
}

/** Stops a recurring subscription at PayFast. False means PayFast may still charge the customer. */
export async function cancelPayfastSubscription(
  token: string,
  creds: { merchantId: string; passphrase: string | null },
  sandbox: boolean,
): Promise<boolean> {
  if (!token) return false;

  const headers = { 'merchant-id': creds.merchantId, version: 'v1', timestamp: payfastTimestamp() };
  const signature = generatePayfastApiSignature(headers, creds.passphrase);
  const url = `${PAYFAST_API_BASE}/subscriptions/${encodeURIComponent(token)}/cancel${
    sandbox ? '?testing=true' : ''
  }`;

  try {
    const res = await axios.put(url, {}, { headers: { ...headers, signature }, timeout: 10000 });
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
