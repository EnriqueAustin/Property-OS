import * as crypto from 'crypto';
import {
  normalizeSaPhone,
  verifyWhatsappSignature,
} from './whatsapp.provider';

describe('normalizeSaPhone', () => {
  it('converts a local SA number (0...) to E.164', () => {
    expect(normalizeSaPhone('0821234567')).toBe('+27821234567');
  });

  it('strips spaces, dashes and parentheses', () => {
    expect(normalizeSaPhone('082 123 4567')).toBe('+27821234567');
    expect(normalizeSaPhone('(082) 123-4567')).toBe('+27821234567');
  });

  it('keeps a number already in +27 international form', () => {
    expect(normalizeSaPhone('+27821234567')).toBe('+27821234567');
    expect(normalizeSaPhone('+27 82 123 4567')).toBe('+27821234567');
  });

  it('adds the + to a 27-prefixed number without one', () => {
    expect(normalizeSaPhone('27821234567')).toBe('+27821234567');
  });

  it('assumes SA for 9 significant digits with no leading zero', () => {
    expect(normalizeSaPhone('821234567')).toBe('+27821234567');
  });

  it('returns null for empty or too-short input', () => {
    expect(normalizeSaPhone('')).toBeNull();
    expect(normalizeSaPhone(null)).toBeNull();
    expect(normalizeSaPhone(undefined)).toBeNull();
    expect(normalizeSaPhone('123')).toBeNull();
  });
});

describe('verifyWhatsappSignature', () => {
  const appSecret = 'test-app-secret';
  const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });

  const sign = (body: string, secret: string) =>
    'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');

  it('accepts a correct X-Hub-Signature-256', () => {
    const header = sign(rawBody, appSecret);
    expect(verifyWhatsappSignature(rawBody, header, appSecret)).toBe(true);
  });

  it('accepts a Buffer raw body', () => {
    const header = sign(rawBody, appSecret);
    expect(verifyWhatsappSignature(Buffer.from(rawBody, 'utf8'), header, appSecret)).toBe(true);
  });

  it('rejects a signature made with the wrong secret', () => {
    const header = sign(rawBody, 'wrong-secret');
    expect(verifyWhatsappSignature(rawBody, header, appSecret)).toBe(false);
  });

  it('rejects a tampered body', () => {
    const header = sign(rawBody, appSecret);
    expect(verifyWhatsappSignature(rawBody + ' ', header, appSecret)).toBe(false);
  });

  it('rejects a missing header or secret', () => {
    expect(verifyWhatsappSignature(rawBody, '', appSecret)).toBe(false);
    expect(verifyWhatsappSignature(rawBody, sign(rawBody, appSecret), '')).toBe(false);
  });
});
