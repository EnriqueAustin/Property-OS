import * as crypto from 'crypto';
import { generatePayfastApiSignature } from './payfast.util';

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
