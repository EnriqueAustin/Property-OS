import * as crypto from 'crypto';
import axios from 'axios';
import {
  buildPayfastRedirectUrl,
  generatePayfastApiSignature,
  isPayfastAddress,
  payfastEncode,
  refundPayfastPayment,
  validatePayfastItn,
} from './payfast.util';

jest.mock('axios');
jest.mock('dns/promises', () => ({ resolve4: jest.fn().mockRejectedValue(new Error('offline')) }));
const post = axios.post as jest.Mock;

/**
 * Re-implement the documented algorithm independently so the test pins the
 * exact bytes PayFast signs: all params + passphrase, sorted alphabetically by
 * key, URL-encoded with '+' for spaces, MD5-hashed.
 */
function expectedSignature(
  params: Record<string, string | number>,
  passphrase: string | null,
): string {
  const all: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v) !== '') all[k] = String(v).trim();
  }
  if (passphrase) all.passphrase = passphrase.trim();
  const input = Object.keys(all)
    .sort()
    .map((k) => `${k}=${encodeURIComponent(all[k]).replace(/%20/g, '+')}`)
    .join('&');
  return crypto.createHash('md5').update(input).digest('hex');
}

describe('generatePayfastApiSignature', () => {
  const params = {
    'merchant-id': '10000100',
    version: 'v1',
    timestamp: '2026-10-14T09:00:00.000Z',
    amount: 15000,
  };

  it('produces a 32-char hex MD5', () => {
    const sig = generatePayfastApiSignature(params, 'myPassphrase');
    expect(sig).toMatch(/^[a-f0-9]{32}$/);
  });

  it('matches the documented alphabetical-sort + passphrase algorithm', () => {
    expect(generatePayfastApiSignature(params, 'myPassphrase')).toBe(
      expectedSignature(params, 'myPassphrase'),
    );
  });

  it('includes the passphrase in the signature (different passphrase => different signature)', () => {
    const a = generatePayfastApiSignature(params, 'passA');
    const b = generatePayfastApiSignature(params, 'passB');
    expect(a).not.toBe(b);
  });

  it('is order-independent for the input object (sorted by key)', () => {
    const reordered = {
      amount: 15000,
      version: 'v1',
      'merchant-id': '10000100',
      timestamp: '2026-10-14T09:00:00.000Z',
    };
    expect(generatePayfastApiSignature(reordered, 'myPassphrase')).toBe(
      generatePayfastApiSignature(params, 'myPassphrase'),
    );
  });

  it('ignores empty/undefined params', () => {
    const withEmpty = { ...params, reason: '' };
    expect(generatePayfastApiSignature(withEmpty, 'myPassphrase')).toBe(
      generatePayfastApiSignature(params, 'myPassphrase'),
    );
  });
});

describe('PayFast requests', () => {
  it('encodes text the way PHP urlencode does', () => {
    expect(payfastEncode("Booking AB-1 (O'Neil) ~é*!")).toBe('Booking+AB-1+%28O%27Neil%29+%7E%C3%A9%2A%21');
  });

  it('signs a checkout link over exactly what it sends', () => {
    const { url } = buildPayfastRedirectUrl(
      { merchant_id: '1', merchant_key: 'k', name_last: '', item_name: 'Booking AB 1' } as any,
      'pass phrase',
      true,
    );
    const [query, signature] = url.split('?')[1].split('&signature=');
    expect(query).toBe('merchant_id=1&merchant_key=k&item_name=Booking+AB+1');
    expect(signature).toBe(crypto.createHash('md5').update(`${query}&passphrase=pass+phrase`).digest('hex'));
  });

  it('posts a refund in cents and says when the outcome is unknown', async () => {
    const refund = { pfPaymentId: '99', merchantId: '1', passphrase: 'p', amount: 150.5 };
    post.mockResolvedValueOnce({ status: 200, data: { code: 200, status: 'success' } });
    expect((await refundPayfastPayment(refund)).success).toBe(true);
    const [url, body, { headers }] = post.mock.calls[0];
    expect(url).toBe('https://api.payfast.co.za/refunds/99');
    expect(body).toEqual({ amount: 15050, reason: 'Booking refund', notify_buyer: 1 });
    expect(headers.timestamp).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+00:00$/);

    post.mockRejectedValueOnce(new Error('timeout'));
    expect(await refundPayfastPayment(refund)).toMatchObject({ success: false, uncertain: true });
    post.mockRejectedValueOnce({ response: { status: 400, data: { status: 'failed' } } });
    expect(await refundPayfastPayment(refund)).toMatchObject({ success: false, uncertain: false });
  });

  it('tells "not genuine" apart from "no answer"', async () => {
    post.mockResolvedValueOnce({ data: 'INVALID' });
    expect(await validatePayfastItn({ a: '1' }, true)).toBe(false);
    post.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(validatePayfastItn({ a: '1' }, true)).rejects.toThrow('ECONNRESET');
  });

  it('knows PayFast addresses, including IPv4 seen through IPv6', async () => {
    expect(await isPayfastAddress('::ffff:102.216.36.130')).toBe(true);
    expect(await isPayfastAddress('102.216.36.200')).toBe(false);
    expect(await isPayfastAddress('127.0.0.1')).toBe(false);
  });
});
